import type { RenderTarget, Texture } from 'three'
import type { WebGPURenderer } from 'three/webgpu'
import {
  Fn,
  Loop,
  clamp,
  cos,
  dot,
  float,
  length,
  max,
  screenUV,
  select,
  sin,
  sqrt,
  texture,
  vec3,
} from 'three/tsl'
import {
  type AtmosphereUniforms,
  INV_FOUR_PI,
  PI,
  expVec3,
  raySphereIntersectExit,
  raySphereIntersectNearest,
  sampleMediumAtAltitude,
  transmittanceParamsToUv,
} from '../shaders/atmosphere/atmosphereCommon.js'
import { FullscreenPass, createLUTRenderTarget } from '../utils/FullscreenPass.js'

const MS_SIZE = 32
const SPHERE_DIRECTIONS = 64
const RAY_STEPS = 20
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

/**
 * Hillaire (2020) LUT #2: Multi-Scattering LUT (32x32).
 * Approximates infinite-order isotropic multiple scattering via geometric series:
 *   Psi_ms = L_2nd / (1 - f_ms)
 * Parameterized by u = 0.5 + 0.5 * cosSunZenith, v = (r - R_b) / (R_t - R_b).
 */
export class MultiScatteringLUTPass {
  readonly target: RenderTarget
  private readonly pass: FullscreenPass

  constructor(u: AtmosphereUniforms, transmittanceTexture: Texture) {
    this.target = createLUTRenderTarget({
      width: MS_SIZE,
      height: MS_SIZE,
    })

    const multiScatterNode = Fn(() => {
      const coord = screenUV
      const cosSunZenith = coord.x.mul(2.0).sub(1.0)
      const sinSunZenith = sqrt(max(float(0.0), float(1.0).sub(cosSunZenith.mul(cosSunZenith))))
      const sunDir = vec3(sinSunZenith, cosSunZenith, 0.0)

      const atmosphereThickness = u.atmosphereTopRadius.sub(u.planetRadius)
      const altitude = clamp(coord.y, float(0.001), float(0.999)).mul(atmosphereThickness)
      const origin = vec3(0.0, u.planetRadius.add(altitude), 0.0)

      const lumTotal = vec3(0.0).toVar()
      const fmsTotal = vec3(0.0).toVar()
      const groundAlbedo = u.groundAlbedo

      // Integrate over uniform Fibonacci sphere directions
      Loop(SPHERE_DIRECTIONS, ({ i }) => {
        const fi = float(i)
        const y = float(1.0).sub(fi.add(0.5).div(float(SPHERE_DIRECTIONS)).mul(2.0))
        const radiusAtY = sqrt(max(float(0.0), float(1.0).sub(y.mul(y))))
        const theta = fi.mul(GOLDEN_ANGLE)
        const rayDir = vec3(cos(theta).mul(radiusAtY), y, sin(theta).mul(radiusAtY))

        const groundHit = raySphereIntersectNearest(origin, rayDir, u.planetRadius)
        const atmoExit = raySphereIntersectExit(origin, rayDir, u.atmosphereTopRadius)
        const hitGround = groundHit.greaterThanEqual(0.0)
        const tMax = select(hitGround, groundHit, atmoExit)
        const dt = tMax.div(float(RAY_STEPS))

        const throughput = vec3(1.0).toVar()
        const lum = vec3(0.0).toVar()
        const fms = vec3(0.0).toVar()

        Loop(RAY_STEPS, ({ i: stepIdx }) => {
          const t = float(stepIdx).add(0.5).mul(dt)
          const pos = origin.add(rayDir.mul(t))
          const sampleR = length(pos)
          const sampleAlt = sampleR.sub(u.planetRadius)
          const medium = sampleMediumAtAltitude(sampleAlt, u)

          const up = pos.div(sampleR)
          const sampleCosSun = dot(up, sunDir)
          const transUv = transmittanceParamsToUv(sampleR, sampleCosSun, u.planetRadius, u.atmosphereTopRadius)
          const sunTrans = texture(transmittanceTexture, transUv).rgb

          // Planet shadow check for sun ray
          const sunHitGround = raySphereIntersectNearest(pos, sunDir, u.planetRadius)
          const inShadow = sunHitGround.greaterThanEqual(0.0)
          const visibility = select(inShadow, float(0.0), float(1.0))

          const scattering = medium.rayleighScattering.add(medium.mieScattering)
          const sampleTrans = expVec3(medium.extinction.negate().mul(dt))

          // Analytical step integral: (1 - exp(-ext * dt)) / ext
          const safeExt = max(medium.extinction, vec3(1e-6))
          const stepInt = vec3(1.0).sub(sampleTrans).div(safeExt)

          const inScatter = scattering.mul(INV_FOUR_PI).mul(sunTrans).mul(visibility)
          lum.addAssign(throughput.mul(inScatter).mul(stepInt))
          fms.addAssign(throughput.mul(scattering).mul(stepInt))

          throughput.mulAssign(sampleTrans)
        })

        // Ground bounce contribution if ray hit the planet surface
        const hitPos = origin.add(rayDir.mul(tMax))
        const hitNormal = hitPos.div(max(length(hitPos), float(1e-4)))
        const nDotL = max(dot(hitNormal, sunDir), float(0.0))
        const groundTransUv = transmittanceParamsToUv(u.planetRadius, nDotL, u.planetRadius, u.atmosphereTopRadius)
        const groundSunTrans = texture(transmittanceTexture, groundTransUv).rgb
        const groundBounce = throughput.mul(groundAlbedo).mul(nDotL).mul(groundSunTrans).div(PI)
        lum.addAssign(select(hitGround, groundBounce, vec3(0.0)))

        lumTotal.addAssign(lum)
        fmsTotal.addAssign(fms)
      })

      const invDirCount = float(1.0 / SPHERE_DIRECTIONS)
      const l2nd = lumTotal.mul(invDirCount)
      const fmsAvg = fmsTotal.mul(invDirCount)
      const denom = max(vec3(1.0).sub(fmsAvg), vec3(0.05))
      return l2nd.div(denom)
    })

    this.pass = new FullscreenPass(multiScatterNode())
  }

  get texture(): Texture {
    return this.target.texture
  }

  render(renderer: WebGPURenderer): void {
    this.pass.render(renderer, this.target)
  }

  dispose(): void {
    this.pass.dispose()
    this.target.dispose()
  }
}
