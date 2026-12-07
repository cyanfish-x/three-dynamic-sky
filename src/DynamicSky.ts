import {
  Group,
  Mesh,
  type PerspectiveCamera,
  type Scene,
  SphereGeometry,
  type Texture,
  Vector3,
} from 'three'
import type { MeshBasicNodeMaterial, WebGPURenderer } from 'three/webgpu'
import { createDefaultMoonTexture } from './assets/moonTexture.js'
import { DEFAULT_ATMOSPHERE_PARAMS } from './core/atmosphere.js'
import { computeLunarPosition, computeSolarPosition, normalizeTimeOfDay } from './core/ephemeris.js'
import { SKY_PRESETS } from './core/presets.js'
import { DynamicIBL } from './lighting/DynamicIBL.js'
import { SkyLightRig } from './lighting/SkyLightRig.js'
import { StarfieldMesh } from './lighting/StarfieldMesh.js'
import { AtmosphereLUTSystem, type AtmosphereLUTTextures } from './passes/AtmosphereLUTSystem.js'
import {
  createAerialPerspectiveNode,
  type AerialPerspectiveNodeHandle,
  type AerialPerspectivePassLike,
} from './shaders/atmosphere/aerialPerspectiveNode.js'
import { createSkyDomeMaterial } from './shaders/atmosphere/skyDomeNode.js'
import type {
  AtmosphereParams,
  DynamicSkyOptions,
  LunarPosition,
  SkyPresetName,
  SkyState,
  SolarPosition,
} from './types/sky.js'

const MEDIUM_KEYS: ReadonlySet<keyof AtmosphereParams> = new Set([
  'turbidity',
  'rayleigh',
  'mieCoefficient',
  'ozone',
  'planetRadiusKm',
  'atmosphereHeightKm',
  'groundAlbedo',
])

const SKY_VIEW_KEYS: ReadonlySet<keyof AtmosphereParams> = new Set([
  'mieDirectionalG',
  'cameraAltitudeKm',
  'fog',
  'contrast',
  'saturation',
  'nightBrightness',
  'moonPhase',
  'moonIntensity',
])

const AP_ONLY_KEYS: ReadonlySet<keyof AtmosphereParams> = new Set([
  'aerialPerspectiveScale',
  'aerialPerspectiveMaxDistanceKm',
])

/**
 * Top-level controller for three-dynamic-sky (WebGPU + TSL).
 * Coordinates astronomical ephemeris, Hillaire (2020) real-time LUTs,
 * atmospheric sky dome rendering, and scene lighting.
 */
export class DynamicSky extends Group {
  readonly skyDome: Mesh
  readonly starfield: StarfieldMesh
  readonly lightRig: SkyLightRig | null

  private readonly domeGeometry: SphereGeometry
  private readonly domeMaterial: MeshBasicNodeMaterial
  private readonly iblMaterial: MeshBasicNodeMaterial
  private readonly ownedMoonTexture: Texture | null
  private readonly lutSystem: AtmosphereLUTSystem
  private readonly ibl: DynamicIBL
  private readonly sunDirection = new Vector3(0, 1, 0)
  private readonly moonDirection = new Vector3(0, 1, 0)
  private iblDirty = true

  private timeOfDay: number
  private dayOfYear: number
  private latitude: number
  private solar: SolarPosition
  private lunar: LunarPosition
  private readonly atmosphere: AtmosphereParams

  constructor(options: DynamicSkyOptions = {}) {
    super()
    this.name = 'DynamicSky'

    this.timeOfDay = normalizeTimeOfDay(options.timeOfDay ?? SKY_PRESETS.dawn.timeOfDay)
    this.dayOfYear = options.dayOfYear ?? 172
    this.latitude = options.latitude ?? 27.7
    this.atmosphere = {
      ...DEFAULT_ATMOSPHERE_PARAMS,
      ...options.atmosphere,
    }

    this.solar = computeSolarPosition(this.timeOfDay, this.dayOfYear, this.latitude, this.sunDirection)
    this.lunar = computeLunarPosition(
      this.timeOfDay,
      this.dayOfYear,
      this.latitude,
      this.atmosphere.moonPhase,
      this.moonDirection,
    )

    this.lutSystem = new AtmosphereLUTSystem(this.sunDirection, this.atmosphere, this.moonDirection)

    const domeRadius = options.domeRadius ?? 4500
    this.domeGeometry = new SphereGeometry(domeRadius, 64, 32)
    this.ownedMoonTexture = options.moonTexture ? null : createDefaultMoonTexture()
    const moonTexture = options.moonTexture ?? this.ownedMoonTexture!
    this.domeMaterial = createSkyDomeMaterial(this.lutSystem.uniforms, this.lutSystem.textures, {
      includeSunDisk: true,
      moonTexture,
    })
    this.iblMaterial = createSkyDomeMaterial(this.lutSystem.uniforms, this.lutSystem.textures, {
      includeSunDisk: false,
    })
    this.ibl = new DynamicIBL(this.iblMaterial)

    this.skyDome = new Mesh(this.domeGeometry, this.domeMaterial)
    this.skyDome.name = 'DynamicSkyDome'
    this.skyDome.frustumCulled = false
    this.add(this.skyDome)

    this.starfield = new StarfieldMesh(this.lutSystem.uniforms, domeRadius * 0.985)
    this.add(this.starfield)

    if (options.enableLights ?? true) {
      this.lightRig = new SkyLightRig(options.lightRig)
      this.add(this.lightRig)
    } else {
      this.lightRig = null
    }

    this.syncState(true)
  }

  /**
   * Expose the live Hillaire (2020) LUT textures for debugging or custom shaders.
   */
  get luts(): AtmosphereLUTTextures {
    return this.lutSystem.textures
  }

  /**
   * Latest baked PMREM environment texture (available after calling `update(renderer, scene)`).
   */
  get environmentTexture(): Texture | null {
    return this.ibl.texture
  }

  /**
   * Create a TSL post-processing node that composites the 32x32x32 Aerial Perspective
   * Froxel LUT over a `pass(scene, camera)` output. Remember to pass `camera` into
   * `sky.update(renderer, scene, camera)` each frame when using aerial perspective.
   */
  createAerialPerspectiveNode(scenePass: AerialPerspectivePassLike): AerialPerspectiveNodeHandle {
    return createAerialPerspectiveNode(
      scenePass,
      this.lutSystem.uniforms,
      this.lutSystem.textures.aerialPerspective,
      this.lutSystem.frustumUniforms,
      this.lutSystem.textures.skyView,
    )
  }

  /**
   * Bake any dirty atmospheric LUTs on the GPU.
   * - When `targetScene` is passed, also updates `targetScene.environment` via PMREM
   *   whenever the sky changes (zero GPU cost on static frames).
   * - When `camera` is passed, also updates the camera-aligned Aerial Perspective Froxel LUT.
   */
  update(renderer: WebGPURenderer, targetScene?: Scene, camera?: PerspectiveCamera): this {
    const lutUpdated = this.lutSystem.update(renderer, camera)
    if (targetScene) {
      // Avoid double-counting HemisphereLight on top of scene.environment PMREM IBL
      this.lightRig?.setAmbientScale(0.12)
      if (lutUpdated || this.iblDirty) {
        targetScene.environment = this.ibl.update(renderer)
        this.iblDirty = false
      }
    } else {
      this.lightRig?.setAmbientScale(1.0)
    }
    return this
  }

  setTimeOfDay(hours: number): this {
    this.timeOfDay = normalizeTimeOfDay(hours)
    this.syncState(false)
    return this
  }

  setDateAndLocation(dayOfYear: number, latitude: number): this {
    this.dayOfYear = Math.max(1, Math.min(366, dayOfYear))
    this.latitude = Math.max(-90, Math.min(90, latitude))
    this.syncState(false)
    return this
  }

  setCameraAltitude(altitudeKm: number): this {
    this.atmosphere.cameraAltitudeKm = Math.max(0.005, altitudeKm)
    this.lutSystem.syncUniforms(this.sunDirection, this.atmosphere, {
      skyViewChanged: true,
      aerialPerspectiveChanged: true,
    })
    return this
  }

  setAtmosphere(params: Partial<AtmosphereParams>): this {
    let mediumChanged = false
    let skyViewChanged = false
    let aerialPerspectiveChanged = false
    const moonPhaseChanged = params.moonPhase !== undefined
    for (const key of Object.keys(params) as (keyof AtmosphereParams)[]) {
      if (MEDIUM_KEYS.has(key)) mediumChanged = true
      if (SKY_VIEW_KEYS.has(key)) skyViewChanged = true
      if (AP_ONLY_KEYS.has(key)) aerialPerspectiveChanged = true
    }
    Object.assign(this.atmosphere, params)
    if (moonPhaseChanged) {
      this.lunar = computeLunarPosition(
        this.timeOfDay,
        this.dayOfYear,
        this.latitude,
        this.atmosphere.moonPhase,
        this.moonDirection,
      )
    }
    this.lutSystem.syncUniforms(this.sunDirection, this.atmosphere, {
      mediumChanged,
      skyViewChanged,
      aerialPerspectiveChanged,
      moonDirection: this.moonDirection,
    })
    if (mediumChanged || skyViewChanged) {
      this.lightRig?.updateFromSolar(this.solar, this.atmosphere, this.lunar)
    }
    return this
  }

  applyPreset(name: SkyPresetName): this {
    const preset = SKY_PRESETS[name]
    this.timeOfDay = normalizeTimeOfDay(preset.timeOfDay)
    Object.assign(this.atmosphere, preset.atmosphere)
    this.syncState(true)
    return this
  }

  /**
   * Advance time-of-day smoothly by deltaHours (e.g. for animated day/night cycle).
   */
  advanceTime(deltaHours: number): this {
    return this.setTimeOfDay(this.timeOfDay + deltaHours)
  }

  /**
   * Keep sky dome and starfield centered on the active camera so they always appear at infinity.
   */
  followCamera(cameraPosition: Vector3): this {
    this.skyDome.position.copy(cameraPosition)
    this.starfield.position.copy(cameraPosition)
    return this
  }

  /**
   * Current solar elevation in radians (zero-allocation hot-path getter).
   */
  get solarElevation(): number {
    return this.solar.elevation
  }

  /**
   * Current lunar elevation in radians (zero-allocation hot-path getter).
   */
  get lunarElevation(): number {
    return this.lunar.elevation
  }

  /**
   * Current local solar time in hours [0, 24) (zero-allocation hot-path getter).
   */
  get currentTimeOfDay(): number {
    return this.timeOfDay
  }

  getState(): Readonly<SkyState> {
    return {
      timeOfDay: this.timeOfDay,
      dayOfYear: this.dayOfYear,
      latitude: this.latitude,
      solar: {
        elevation: this.solar.elevation,
        azimuth: this.solar.azimuth,
        direction: this.solar.direction.clone(),
      },
      lunar: {
        elevation: this.lunar.elevation,
        azimuth: this.lunar.azimuth,
        direction: this.lunar.direction.clone(),
        phase: this.lunar.phase,
        illumination: this.lunar.illumination,
      },
      atmosphere: { ...this.atmosphere },
    }
  }

  dispose(): void {
    this.domeGeometry.dispose()
    this.domeMaterial.dispose()
    this.iblMaterial.dispose()
    this.starfield.dispose()
    this.ownedMoonTexture?.dispose()
    this.lutSystem.dispose()
    this.ibl.dispose()
    this.lightRig?.dispose()
  }

  private syncState(mediumChanged: boolean): void {
    this.solar = computeSolarPosition(this.timeOfDay, this.dayOfYear, this.latitude, this.sunDirection)
    this.lunar = computeLunarPosition(
      this.timeOfDay,
      this.dayOfYear,
      this.latitude,
      this.atmosphere.moonPhase,
      this.moonDirection,
    )
    this.starfield.updateSiderealOrientation(this.timeOfDay, this.dayOfYear, this.latitude)
    this.lutSystem.syncUniforms(this.sunDirection, this.atmosphere, {
      mediumChanged,
      skyViewChanged: true,
      aerialPerspectiveChanged: true,
      moonDirection: this.moonDirection,
    })
    this.lightRig?.updateFromSolar(this.solar, this.atmosphere, this.lunar)
  }
}
