import { Group, Mesh, type Scene, SphereGeometry, type Texture, Vector3 } from 'three'
import type { MeshBasicNodeMaterial, WebGPURenderer } from 'three/webgpu'
import { DEFAULT_ATMOSPHERE_PARAMS } from './core/atmosphere.js'
import { computeSolarPosition, normalizeTimeOfDay } from './core/ephemeris.js'
import { SKY_PRESETS } from './core/presets.js'
import { DynamicIBL } from './lighting/DynamicIBL.js'
import { SkyLightRig } from './lighting/SkyLightRig.js'
import { AtmosphereLUTSystem, type AtmosphereLUTTextures } from './passes/AtmosphereLUTSystem.js'
import { createSkyDomeMaterial } from './shaders/atmosphere/skyDomeNode.js'
import type {
  AtmosphereParams,
  DynamicSkyOptions,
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

/**
 * Top-level controller for three-dynamic-sky (WebGPU + TSL).
 * Coordinates astronomical ephemeris, Hillaire (2020) real-time LUTs,
 * atmospheric sky dome rendering, and scene lighting.
 */
export class DynamicSky extends Group {
  readonly skyDome: Mesh
  readonly lightRig: SkyLightRig | null

  private readonly domeGeometry: SphereGeometry
  private readonly domeMaterial: MeshBasicNodeMaterial
  private readonly iblMaterial: MeshBasicNodeMaterial
  private readonly lutSystem: AtmosphereLUTSystem
  private readonly ibl: DynamicIBL
  private readonly sunDirection = new Vector3(0, 1, 0)
  private iblDirty = true

  private timeOfDay: number
  private dayOfYear: number
  private latitude: number
  private solar: SolarPosition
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

    this.lutSystem = new AtmosphereLUTSystem(this.sunDirection, this.atmosphere)

    const domeRadius = options.domeRadius ?? 4500
    this.domeGeometry = new SphereGeometry(domeRadius, 64, 32)
    this.domeMaterial = createSkyDomeMaterial(this.lutSystem.uniforms, this.lutSystem.textures, {
      includeSunDisk: true,
    })
    this.iblMaterial = createSkyDomeMaterial(this.lutSystem.uniforms, this.lutSystem.textures, {
      includeSunDisk: false,
    })
    this.ibl = new DynamicIBL(this.iblMaterial)

    this.skyDome = new Mesh(this.domeGeometry, this.domeMaterial)
    this.skyDome.name = 'DynamicSkyDome'
    this.skyDome.frustumCulled = false
    this.add(this.skyDome)

    if (options.enableLights ?? true) {
      this.lightRig = new SkyLightRig()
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
   * Bake any dirty atmospheric LUTs on the GPU.
   * When `targetScene` is passed, also updates `targetScene.environment` via PMREM
   * whenever the sky changes (zero GPU cost on static frames).
   */
  update(renderer: WebGPURenderer, targetScene?: Scene): this {
    const lutUpdated = this.lutSystem.update(renderer)
    if (targetScene && (lutUpdated || this.iblDirty)) {
      targetScene.environment = this.ibl.update(renderer)
      this.iblDirty = false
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
    this.lutSystem.syncUniforms(this.sunDirection, this.atmosphere, false)
    return this
  }

  setAtmosphere(params: Partial<AtmosphereParams>): this {
    let mediumChanged = false
    for (const key of Object.keys(params) as (keyof AtmosphereParams)[]) {
      if (MEDIUM_KEYS.has(key)) {
        mediumChanged = true
      }
    }
    Object.assign(this.atmosphere, params)
    this.lutSystem.syncUniforms(this.sunDirection, this.atmosphere, mediumChanged)
    this.lightRig?.updateFromSolar(this.solar, this.atmosphere)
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
   * Keep sky dome centered on the active camera so it always appears at infinity.
   */
  followCamera(cameraPosition: Vector3): this {
    this.skyDome.position.copy(cameraPosition)
    return this
  }

  /**
   * Current solar elevation in radians (zero-allocation hot-path getter).
   */
  get solarElevation(): number {
    return this.solar.elevation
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
      atmosphere: { ...this.atmosphere },
    }
  }

  dispose(): void {
    this.domeGeometry.dispose()
    this.domeMaterial.dispose()
    this.iblMaterial.dispose()
    this.lutSystem.dispose()
    this.ibl.dispose()
    this.lightRig?.dispose()
  }

  private syncState(mediumChanged: boolean): void {
    this.solar = computeSolarPosition(this.timeOfDay, this.dayOfYear, this.latitude, this.sunDirection)
    this.lutSystem.syncUniforms(this.sunDirection, this.atmosphere, mediumChanged)
    this.lightRig?.updateFromSolar(this.solar, this.atmosphere)
  }
}
