import { DirectionalLight, Group, HemisphereLight, Vector3 } from 'three'
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js'
import { DEFAULT_ATMOSPHERE_PARAMS, sampleSkyLighting, type SkyLightSample } from '../core/atmosphere.js'
import type { AtmosphereParams, SolarPosition } from '../types/sky.js'

export interface CSMShadowOptions {
  /** Number of shadow cascades (2–4). Defaults to 4. */
  cascades?: number
  /** Maximum shadow distance from camera in world units. Defaults to 450. */
  maxFar?: number
  /** Frustum split scheme. Defaults to 'practical'. */
  mode?: 'practical' | 'uniform' | 'logarithmic'
  /** Margin behind the frustum for off-screen shadow casters (e.g. distant hills). Defaults to 240. */
  lightMargin?: number
  /** Smoothly blend between cascade boundaries. Defaults to true. */
  fade?: boolean
}

export interface SkyLightRigOptions {
  /** Distance from origin where the directional light is positioned. Defaults to 120. */
  lightDistance?: number
  /** Enable shadow casting on the sun directional light. Defaults to true. */
  castShadow?: boolean
  /** Shadow map resolution per cascade. Defaults to 2048. */
  shadowMapSize?: number
  /** Enable WebGPU Cascaded Shadow Maps (CSMShadowNode). Defaults to true. */
  csm?: boolean | CSMShadowOptions
}

/**
 * Manages scene lighting coupled to the dynamic sky (sun DirectionalLight + HemisphereLight),
 * with built-in WebGPU Cascaded Shadow Maps (CSMShadowNode) support for crisp near & far shadows.
 */
export class SkyLightRig extends Group {
  readonly sunLight: DirectionalLight
  readonly hemisphereLight: HemisphereLight
  readonly csmNode: CSMShadowNode | null

  private lightDistance: number
  private readonly sampleCache: SkyLightSample
  private readonly tempDir = new Vector3()

  constructor(options: SkyLightRigOptions = {}) {
    super()
    this.name = 'SkyLightRig'
    this.lightDistance = options.lightDistance ?? 120

    const castShadow = options.castShadow ?? true
    const mapSize = options.shadowMapSize ?? 2048

    this.sunLight = new DirectionalLight(0xfff5e4, 2.5)
    this.sunLight.castShadow = castShadow
    this.sunLight.shadow.mapSize.set(mapSize, mapSize)
    this.sunLight.shadow.camera.near = 1
    this.sunLight.shadow.camera.far = 400
    const bounds = 45
    this.sunLight.shadow.camera.left = -bounds
    this.sunLight.shadow.camera.right = bounds
    this.sunLight.shadow.camera.top = bounds
    this.sunLight.shadow.camera.bottom = -bounds
    this.sunLight.shadow.bias = -0.0002
    this.sunLight.shadow.normalBias = 0.08
    this.sunLight.shadow.radius = 2.0

    const useCsm = castShadow && (options.csm ?? true) !== false
    if (useCsm) {
      const csmOpts: CSMShadowOptions = typeof options.csm === 'object' ? options.csm : {}
      const csm = new CSMShadowNode(this.sunLight, {
        cascades: csmOpts.cascades ?? 4,
        maxFar: csmOpts.maxFar ?? 450,
        mode: csmOpts.mode ?? 'practical',
        lightMargin: csmOpts.lightMargin ?? 240,
      })
      csm.fade = csmOpts.fade ?? true
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ;(this.sunLight.shadow as any).shadowNode = csm
      this.csmNode = csm
    } else {
      this.csmNode = null
    }

    this.hemisphereLight = new HemisphereLight(0x6fa6e8, 0x3b3732, 0.75)

    this.add(this.sunLight)
    this.add(this.sunLight.target)
    this.add(this.hemisphereLight)

    this.sampleCache = sampleSkyLighting(0.5, DEFAULT_ATMOSPHERE_PARAMS)
  }

  /**
   * Recompute CSM cascade frustums after camera FOV, aspect ratio, or near/far changes.
   */
  updateShadowFrustums(): this {
    if (this.csmNode && this.csmNode.camera) {
      this.csmNode.updateFrustums()
    }
    return this
  }

  setLightDistance(distance: number): this {
    this.lightDistance = Math.max(10, distance)
    return this
  }

  updateFromSolar(solar: SolarPosition, atmosphere: AtmosphereParams = DEFAULT_ATMOSPHERE_PARAMS): void {
    const sample = sampleSkyLighting(solar.elevation, atmosphere, this.sampleCache)

    // When sun is below horizon, place cool moonlight opposite-high so night scenes stay legible
    if (solar.direction.y >= -0.02) {
      this.tempDir.copy(solar.direction)
    } else {
      this.tempDir.set(-solar.direction.x, Math.max(0.25, -solar.direction.y), -solar.direction.z).normalize()
    }

    this.sunLight.position.copy(this.tempDir).multiplyScalar(this.lightDistance)
    this.sunLight.color.copy(sample.sunColor)
    this.sunLight.intensity = sample.sunIntensity

    this.hemisphereLight.color.copy(sample.skyColor)
    this.hemisphereLight.groundColor.copy(sample.groundColor)
    this.hemisphereLight.intensity = sample.hemisphereIntensity
  }

  dispose(): void {
    this.csmNode?.dispose()
    this.sunLight.dispose()
    this.hemisphereLight.dispose()
  }
}
