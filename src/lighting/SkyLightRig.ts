import { DirectionalLight, Group, HemisphereLight, Vector3 } from 'three'
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js'
import { DEFAULT_ATMOSPHERE_PARAMS, sampleSkyLighting, type SkyLightSample } from '../core/atmosphere.js'
import type { AtmosphereParams, LunarPosition, SolarPosition } from '../types/sky.js'

export interface CSMShadowOptions {
  /** Number of shadow cascades (2–4). Defaults to 4. */
  cascades?: number
  /** Maximum shadow distance from camera in world units. Defaults to 900. */
  maxFar?: number
  /** Frustum split scheme. Defaults to 'custom' (near-biased practical split). */
  mode?: 'practical' | 'uniform' | 'logarithmic' | 'custom'
  /** Practical split lambda in [0, 1] when mode is 'custom' (higher = crisper near cascade). Defaults to 0.65. */
  splitLambda?: number
  /** Extrusion distance toward sun to capture off-frustum mountain/building casters. Defaults to 1500. */
  lightMargin?: number
  /** Smoothly blend between cascade boundaries. Defaults to false (avoids upstream Three.js CSM bounds mismatch when camera.far > maxFar). */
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
  private ambientScale = 1.0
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
    this.sunLight.shadow.bias = 0
    this.sunLight.shadow.normalBias = 0.005
    this.sunLight.shadow.radius = 2.0

    const useCsm = castShadow && (options.csm ?? true) !== false
    if (useCsm) {
      const csmOpts: CSMShadowOptions = typeof options.csm === 'object' ? options.csm : {}
      const splitLambda = Math.max(0, Math.min(1, csmOpts.splitLambda ?? 0.65))
      const mode = csmOpts.mode ?? 'custom'
      const maxFar = csmOpts.maxFar ?? 900
      const lightMargin = csmOpts.lightMargin ?? 1500

      // Ensure cloned cascade shadow cameras have enough depth range to cover lightMargin + maxFar
      this.sunLight.shadow.camera.far = Math.max(this.sunLight.shadow.camera.far, maxFar + lightMargin * 2)

      const csm = new CSMShadowNode(this.sunLight, {
        cascades: csmOpts.cascades ?? 4,
        maxFar,
        mode,
        lightMargin,
        customSplitsCallback:
          mode === 'custom'
            ? (amount: number, near: number, far: number, target: number[]) => {
                for (let i = 1; i < amount; i++) {
                  const p = i / amount
                  const uni = (near + (far - near) * p) / far
                  const log = (near * Math.pow(far / Math.max(near, 1e-4), p)) / far
                  target.push(uni + (log - uni) * splitLambda)
                }
                target.push(1)
              }
            : undefined,
      })
      // TODO(three-upgrade): Default `fade` back to `true` after upgrading past mrdoob/three.js#35889
      // (fixes CSMShadowNode._updateShadowBounds using Math.max instead of Math.min for fade margin).
      csm.fade = csmOpts.fade ?? false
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

  /**
   * Scale HemisphereLight fill intensity (automatically lowered when DynamicIBL is active
   * on scene.environment so shadowed areas do not receive double sky ambient).
   */
  setAmbientScale(scale: number): this {
    const clamped = Math.max(0, Math.min(2, scale))
    if (this.ambientScale !== clamped) {
      this.ambientScale = clamped
      this.hemisphereLight.intensity = this.sampleCache.hemisphereIntensity * this.ambientScale
    }
    return this
  }

  updateFromSolar(
    solar: SolarPosition,
    atmosphere: AtmosphereParams = DEFAULT_ATMOSPHERE_PARAMS,
    lunar?: LunarPosition,
  ): void {
    const sample = sampleSkyLighting(
      solar.elevation,
      atmosphere,
      this.sampleCache,
      lunar?.elevation,
      lunar?.illumination,
    )

    // When sun is below horizon, smoothly switch directional shadow caster to actual moon direction
    if (solar.direction.y >= -0.03) {
      this.tempDir.copy(solar.direction)
    } else if (lunar && lunar.direction.y > 0.04) {
      this.tempDir.copy(lunar.direction)
    } else {
      this.tempDir.set(-solar.direction.x, Math.max(0.25, -solar.direction.y), -solar.direction.z).normalize()
    }

    this.sunLight.position.copy(this.tempDir).multiplyScalar(this.lightDistance)
    this.sunLight.color.copy(sample.sunColor)
    this.sunLight.intensity = sample.sunIntensity

    this.hemisphereLight.color.copy(sample.skyColor)
    this.hemisphereLight.groundColor.copy(sample.groundColor)
    this.hemisphereLight.intensity = sample.hemisphereIntensity * this.ambientScale
  }

  dispose(): void {
    this.csmNode?.dispose()
    this.sunLight.dispose()
    this.hemisphereLight.dispose()
  }
}
