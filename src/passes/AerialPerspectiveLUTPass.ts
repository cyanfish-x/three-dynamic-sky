import { MathUtils, type PerspectiveCamera, type RenderTarget, type Texture, Vector3 } from 'three'
import type { WebGPURenderer } from 'three/webgpu'
import {
  Fn,
  Loop,
  clamp,
  cos,
  dot,
  float,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  normalize,
  screenUV,
  select,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import {
  type AtmosphereUniforms,
  PI,
  applySkyColorGrading,
  expVec3,
  miePhase,
  raySphereIntersectExit,
  raySphereIntersectNearest,
  rayleighPhase,
  sampleMediumAtAltitude,
  transmittanceParamsToUv,
} from '../shaders/atmosphere/atmosphereCommon.js'
import { FullscreenPass, createLUTRenderTarget } from '../utils/FullscreenPass.js'

export const AP_SLICE_SIZE = 32
export const AP_SLICE_COUNT = 32
const AP_ATLAS_WIDTH = AP_SLICE_SIZE * AP_SLICE_COUNT // 1024
const AP_ATLAS_HEIGHT = AP_SLICE_SIZE // 32
const INTEGRATION_STEPS = 16
const SOLAR_ILLUMINANCE = 6.5

function createFrustumCornerUniforms() {
  return {
    topLeft: uniform(new Vector3(-1, 1, -1)),
    topRight: uniform(new Vector3(1, 1, -1)),
    bottomLeft: uniform(new Vector3(-1, -1, -1)),
    bottomRight: uniform(new Vector3(1, -1, -1)),
  }
}

export type FrustumCornerUniforms = ReturnType<typeof createFrustumCornerUniforms>

/**
 * Hillaire (2020) LUT #4: Aerial Perspective Volume LUT (32x32x32 Froxels),
 * packed horizontally into a 1024x32 2D HalfFloat RGBA atlas so a single TSL
 * Fragment Pass runs natively on both WebGPU and WebGL2 fallback.
 *
 * Output per froxel:
 * - rgb: accumulated linear HDR atmospheric in-scattering from camera to slice depth
 * - a:   mean spectral transmittance along the segment
 */
export class AerialPerspectiveLUTPass {
  readonly target: RenderTarget
  readonly frustumUniforms: FrustumCornerUniforms

  private readonly pass: FullscreenPass
  private readonly rightVec = new Vector3()
  private readonly upVec = new Vector3()
  private readonly forwardVec = new Vector3()
  private readonly nextTL = new Vector3()
  private readonly nextTR = new Vector3()
  private readonly nextBL = new Vector3()
  private readonly nextBR = new Vector3()
  private hasSyncedCamera = false

  constructor(
    u: AtmosphereUniforms,
    transmittanceTexture: Texture,
    multiScatteringTexture: Texture,
  ) {
    this.target = createLUTRenderTarget({
      width: AP_ATLAS_WIDTH,
      height: AP_ATLAS_HEIGHT,
    })

    this.frustumUniforms = createFrustumCornerUniforms()
    const { topLeft, topRight, bottomLeft, bottomRight } = this.frustumUniforms

    const apNode = Fn(() => {
      const coord = screenUV
      const scaledX = coord.x.mul(float(AP_SLICE_COUNT))
      const sliceIndex = clamp(floor(scaledX), float(0.0), float(AP_SLICE_COUNT - 1))
      const sliceU = fract(scaledX)
      const sliceV = coord.y

      // Reconstruct world-space view ray from the 4 camera frustum corner vectors (at viewZ = -1)
      const topRay = mix(topLeft, topRight, sliceU)
      const bottomRay = mix(bottomLeft, bottomRight, sliceU)
      const rayVec = mix(topRay, bottomRay, sliceV)
      const rayLen = max(length(rayVec), float(1e-4))
      const viewDir = rayVec.div(rayLen)

      // Quadratic depth distribution concentrates froxel resolution in foreground/midground
      const sliceNorm = sliceIndex.add(0.5).div(float(AP_SLICE_COUNT))
      const sliceDistKm = sliceNorm
        .mul(sliceNorm)
        .mul(u.aerialPerspectiveMaxDistanceKm)
        .mul(max(u.aerialPerspectiveScale, float(0.01)))

      const origin = vec3(0.0, u.planetRadius.add(u.cameraAltitude), 0.0)
      const atmoExit = raySphereIntersectExit(origin, viewDir, u.atmosphereTopRadius)
      const tMax = min(sliceDistKm, atmoExit)

      const sunDir = normalize(u.sunDirection)
      const moonDir = normalize(u.moonDirection)
      const cosTheta = dot(viewDir, sunDir)
      const phaseR = rayleighPhase(cosTheta)
      const phaseM = miePhase(cosTheta, u.mieG)

      // Dual-light lunar aerial perspective: creates UDS-style desaturated slate-blue mist on distant mountains
      const cosThetaMoon = dot(viewDir, moonDir)
      const phaseRMoon = rayleighPhase(cosThetaMoon)
      const phaseMMoon = miePhase(cosThetaMoon, clamp(u.mieG, float(-0.98), float(0.76)))
      const nightFade = float(1.0).sub(smoothstep(float(-0.06), float(0.14), sunDir.y))
      const moonIllum = float(0.5).mul(float(1.0).sub(cos(u.moonPhase.mul(2.0 * PI))))
      const moonPhaseGain = float(0.3).add(moonIllum.mul(0.7))
      const moonWeight = nightFade
        .mul(moonPhaseGain)
        .mul(u.moonIntensity)
        .mul(u.nightBrightness)
        .mul(0.32)
      const moonTint = vec3(0.76, 0.84, 0.98).mul(moonWeight)
      const airglowTint = vec3(0.018, 0.025, 0.040).mul(nightFade).mul(u.nightBrightness)

      const dt = tMax.div(float(INTEGRATION_STEPS))
      const throughput = vec3(1.0).toVar()
      const luminance = vec3(0.0).toVar()
      const atmosphereThickness = u.atmosphereTopRadius.sub(u.planetRadius)

      Loop(INTEGRATION_STEPS, ({ i }) => {
        const t = float(i).add(0.5).mul(dt)
        const pos = origin.add(viewDir.mul(t))
        const sampleR = length(pos)
        const sampleAlt = max(sampleR.sub(u.planetRadius), float(0.0))
        const medium = sampleMediumAtAltitude(sampleAlt, u)

        const up = pos.div(max(sampleR, float(1e-4)))
        const sampleCosSun = dot(up, sunDir)

        const transUv = transmittanceParamsToUv(
          max(sampleR, u.planetRadius.add(0.001)),
          clamp(sampleCosSun, float(-1.0), float(1.0)),
          u.planetRadius,
          u.atmosphereTopRadius,
        )
        const sunTrans = texture(transmittanceTexture, transUv).rgb

        const sunHitGround = raySphereIntersectNearest(pos, sunDir, u.planetRadius)
        const visibility = select(sunHitGround.greaterThanEqual(0.0), float(0.0), float(1.0))

        const msUv = vec2(
          clamp(sampleCosSun.mul(0.5).add(0.5), float(0.0), float(1.0)),
          clamp(sampleAlt.div(max(atmosphereThickness, float(1e-4))), float(0.0), float(1.0)),
        )
        const multiScatter = texture(multiScatteringTexture, msUv).rgb

        const singleScatter = medium.rayleighScattering
          .mul(phaseR)
          .add(medium.mieScattering.mul(phaseM))
          .mul(sunTrans)
          .mul(visibility)

        const totalScat = medium.rayleighScattering.add(medium.mieScattering)
        const msContribution = multiScatter.mul(totalScat)

        // Lunar in-scattering + airglow floor for moonlit mountain depth
        const sampleCosMoon = dot(up, moonDir)
        const moonTransUv = transmittanceParamsToUv(
          max(sampleR, u.planetRadius.add(0.001)),
          clamp(sampleCosMoon, float(-1.0), float(1.0)),
          u.planetRadius,
          u.atmosphereTopRadius,
        )
        const moonTrans = texture(transmittanceTexture, moonTransUv).rgb
        const moonHitGround = raySphereIntersectNearest(pos, moonDir, u.planetRadius)
        const moonVis = select(moonHitGround.greaterThanEqual(0.0), float(0.0), float(1.0))

        const moonMsUv = vec2(
          clamp(sampleCosMoon.mul(0.5).add(0.5), float(0.0), float(1.0)),
          clamp(sampleAlt.div(max(atmosphereThickness, float(1e-4))), float(0.0), float(1.0)),
        )
        const moonMultiScatter = texture(multiScatteringTexture, moonMsUv).rgb

        const moonSingleScatter = medium.rayleighScattering
          .mul(phaseRMoon)
          .add(medium.mieScattering.mul(phaseMMoon))
          .mul(moonTrans)
          .mul(moonVis)
        const moonContribution = moonSingleScatter
          .add(moonMultiScatter.mul(totalScat))
          .mul(moonTint)
        const airglowContribution = totalScat.mul(airglowTint)

        const sampleTrans = expVec3(medium.extinction.negate().mul(dt))
        const safeExt = max(medium.extinction, vec3(1e-6))
        const stepInt = vec3(1.0).sub(sampleTrans).div(safeExt)

        luminance.addAssign(
          throughput
            .mul(singleScatter.add(msContribution).add(moonContribution).add(airglowContribution))
            .mul(stepInt),
        )
        throughput.mulAssign(sampleTrans)
      })

      const meanTrans = throughput.x.add(throughput.y).add(throughput.z).div(3.0)
      const rawInScatter = luminance.mul(SOLAR_ILLUMINANCE)
      const luma = dot(rawInScatter, vec3(0.2126, 0.7152, 0.0722))
      const nightBalanced = mix(rawInScatter, vec3(luma), nightFade.mul(0.38))
      const finalInScatter = applySkyColorGrading(nightBalanced, u.contrast, u.saturation)
      return vec4(finalInScatter, clamp(meanTrans, float(0.0), float(1.0)))
    })

    this.pass = new FullscreenPass(apNode())
  }

  get texture(): Texture {
    return this.target.texture
  }

  /**
   * Update the 4 frustum corner vectors at viewZ = -1 from the active camera (zero allocations).
   * Returns true if any frustum corner changed beyond epsilon (used to skip baking on static frames).
   */
  syncCamera(camera: PerspectiveCamera): boolean {
    camera.updateMatrixWorld()
    const halfH = Math.tan(MathUtils.degToRad(camera.fov * 0.5))
    const halfW = halfH * camera.aspect

    this.rightVec.setFromMatrixColumn(camera.matrixWorld, 0).normalize().multiplyScalar(halfW)
    this.upVec.setFromMatrixColumn(camera.matrixWorld, 1).normalize().multiplyScalar(halfH)
    this.forwardVec.setFromMatrixColumn(camera.matrixWorld, 2).normalize().negate()

    this.nextTL.copy(this.forwardVec).sub(this.rightVec).add(this.upVec)
    this.nextTR.copy(this.forwardVec).add(this.rightVec).add(this.upVec)
    this.nextBL.copy(this.forwardVec).sub(this.rightVec).sub(this.upVec)
    this.nextBR.copy(this.forwardVec).add(this.rightVec).sub(this.upVec)

    const epsSq = 1e-8
    const changed =
      !this.hasSyncedCamera ||
      this.frustumUniforms.topLeft.value.distanceToSquared(this.nextTL) > epsSq ||
      this.frustumUniforms.topRight.value.distanceToSquared(this.nextTR) > epsSq ||
      this.frustumUniforms.bottomLeft.value.distanceToSquared(this.nextBL) > epsSq ||
      this.frustumUniforms.bottomRight.value.distanceToSquared(this.nextBR) > epsSq

    if (changed) {
      this.frustumUniforms.topLeft.value.copy(this.nextTL)
      this.frustumUniforms.topRight.value.copy(this.nextTR)
      this.frustumUniforms.bottomLeft.value.copy(this.nextBL)
      this.frustumUniforms.bottomRight.value.copy(this.nextBR)
      this.hasSyncedCamera = true
    }

    return changed
  }

  render(renderer: WebGPURenderer, camera: PerspectiveCamera, force = false): boolean {
    const cameraChanged = this.syncCamera(camera)
    if (!force && !cameraChanged) {
      return false
    }
    this.pass.render(renderer, this.target)
    return true
  }

  dispose(): void {
    this.pass.dispose()
    this.target.dispose()
  }
}
