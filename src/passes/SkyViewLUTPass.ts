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
  mix,
  normalize,
  screenUV,
  select,
  sin,
  smoothstep,
  texture,
  vec2,
  vec3,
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
  skyViewVToLat,
  transmittanceParamsToUv,
} from '../shaders/atmosphere/atmosphereCommon.js'
import { FullscreenPass, createLUTRenderTarget } from '../utils/FullscreenPass.js'

const SKY_VIEW_WIDTH = 192
const SKY_VIEW_HEIGHT = 108
const RAY_STEPS = 32
const SOLAR_ILLUMINANCE = 6.5

/**
 * Hillaire (2020) LUT #3: Sky-View LUT (192x108).
 * Integrates single + multi-scattering for the entire sky hemisphere from the
 * current camera altitude, using non-linear latitude parameterization around the horizon.
 */
export class SkyViewLUTPass {
  readonly target: RenderTarget
  private readonly pass: FullscreenPass

  constructor(
    u: AtmosphereUniforms,
    transmittanceTexture: Texture,
    multiScatteringTexture: Texture,
  ) {
    this.target = createLUTRenderTarget({
      width: SKY_VIEW_WIDTH,
      height: SKY_VIEW_HEIGHT,
    })

    const skyViewNode = Fn(() => {
      const coord = screenUV
      const azimuth = coord.x.mul(2.0 * PI).sub(PI)
      const latitude = skyViewVToLat(coord.y)

      const cosLat = cos(latitude)
      const viewDir = vec3(
        cosLat.mul(sin(azimuth)),
        sin(latitude),
        cosLat.mul(cos(azimuth)).negate(),
      )

      const sunDir = normalize(u.sunDirection)
      const moonDir = normalize(u.moonDirection)
      const origin = vec3(0.0, u.planetRadius.add(u.cameraAltitude), 0.0)

      const groundHit = raySphereIntersectNearest(origin, viewDir, u.planetRadius)
      const atmoExit = raySphereIntersectExit(origin, viewDir, u.atmosphereTopRadius)
      const hitGround = groundHit.greaterThanEqual(0.0)
      const tMax = select(hitGround, groundHit, atmoExit)

      const cosTheta = dot(viewDir, sunDir)
      const phaseR = rayleighPhase(cosTheta)
      const phaseM = miePhase(cosTheta, u.mieG)

      // Dual-light atmosphere: desaturated silver-blue Purkinje moonlight scattering at night.
      // Rayleigh scattering already amplifies blue 5.7x over red, so moonTint stays near
      // neutral cool-silver to avoid oversaturated neon-blue skies (matching UE5 UDS).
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
        .mul(0.22)
      const moonTint = vec3(0.76, 0.84, 0.98).mul(moonWeight)
      const airglowTint = vec3(0.014, 0.021, 0.035).mul(nightFade).mul(u.nightBrightness)

      const throughput = vec3(1.0).toVar()
      const luminance = vec3(0.0).toVar()
      const atmosphereThickness = u.atmosphereTopRadius.sub(u.planetRadius)

      // Hillaire (2020) quadratic step distribution: concentrates samples near camera
      // where Mie aerosol density (H_m = 1.2 km) varies rapidly, preventing horizon blow-out.
      Loop(RAY_STEPS, ({ i }) => {
        const s0 = float(i).div(float(RAY_STEPS))
        const s1 = float(i).add(1.0).div(float(RAY_STEPS))
        const t0 = s0.mul(s0).mul(tMax)
        const t1 = s1.mul(s1).mul(tMax)
        const dt = max(t1.sub(t0), float(1e-4))
        const t = t0.add(t1).mul(0.5)

        const pos = origin.add(viewDir.mul(t))
        const sampleR = length(pos)
        const sampleAlt = sampleR.sub(u.planetRadius)
        const medium = sampleMediumAtAltitude(sampleAlt, u)

        const up = pos.div(sampleR)
        const sampleCosSun = dot(up, sunDir)

        const transUv = transmittanceParamsToUv(sampleR, sampleCosSun, u.planetRadius, u.atmosphereTopRadius)
        const sunTrans = texture(transmittanceTexture, transUv).rgb

        // Earth shadow check (sun)
        const sunHitGround = raySphereIntersectNearest(pos, sunDir, u.planetRadius)
        const visibility = select(sunHitGround.greaterThanEqual(0.0), float(0.0), float(1.0))

        // Multi-scattering lookup (sun)
        const msUv = vec2(
          clamp(sampleCosSun.mul(0.5).add(0.5), float(0.0), float(1.0)),
          clamp(sampleAlt.div(atmosphereThickness), float(0.0), float(1.0)),
        )
        const multiScatter = texture(multiScatteringTexture, msUv).rgb

        const singleScatter = medium.rayleighScattering
          .mul(phaseR)
          .add(medium.mieScattering.mul(phaseM))
          .mul(sunTrans)
          .mul(visibility)

        const totalScat = medium.rayleighScattering.add(medium.mieScattering)
        const msContribution = multiScatter.mul(totalScat)

        // Second atmosphere light: moonlight single + multi-scattering + subtle airglow
        const sampleCosMoon = dot(up, moonDir)
        const moonTransUv = transmittanceParamsToUv(
          sampleR,
          clamp(sampleCosMoon, float(-1.0), float(1.0)),
          u.planetRadius,
          u.atmosphereTopRadius,
        )
        const moonTrans = texture(transmittanceTexture, moonTransUv).rgb
        const moonHitGround = raySphereIntersectNearest(pos, moonDir, u.planetRadius)
        const moonVis = select(moonHitGround.greaterThanEqual(0.0), float(0.0), float(1.0))

        const moonMsUv = vec2(
          clamp(sampleCosMoon.mul(0.5).add(0.5), float(0.0), float(1.0)),
          clamp(sampleAlt.div(atmosphereThickness), float(0.0), float(1.0)),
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

      // UE5-style virtual planet surface bounce when view ray intersects the ground sphere
      const hitPos = origin.add(viewDir.mul(tMax))
      const hitNormal = hitPos.div(max(length(hitPos), float(1e-4)))
      const groundCosSun = dot(hitNormal, sunDir)
      const nDotL = max(groundCosSun, float(0.0))
      const groundTransUv = transmittanceParamsToUv(
        u.planetRadius,
        clamp(groundCosSun, float(-1.0), float(1.0)),
        u.planetRadius,
        u.atmosphereTopRadius,
      )
      const groundSunTrans = texture(transmittanceTexture, groundTransUv).rgb
      const groundMsUv = vec2(clamp(groundCosSun.mul(0.5).add(0.5), float(0.0), float(1.0)), float(0.0))
      const groundMs = texture(multiScatteringTexture, groundMsUv).rgb

      // Lunar ground bounce so lower hemisphere IBL stays deep indigo instead of pitch black
      const groundCosMoon = dot(hitNormal, moonDir)
      const nDotMoon = max(groundCosMoon, float(0.0))
      const groundMoonTransUv = transmittanceParamsToUv(
        u.planetRadius,
        clamp(groundCosMoon, float(-1.0), float(1.0)),
        u.planetRadius,
        u.atmosphereTopRadius,
      )
      const groundMoonTrans = texture(transmittanceTexture, groundMoonTransUv).rgb
      const groundMoonMsUv = vec2(clamp(groundCosMoon.mul(0.5).add(0.5), float(0.0), float(1.0)), float(0.0))
      const groundMoonMs = texture(multiScatteringTexture, groundMoonMsUv).rgb
      const groundMoonBounce = groundMoonTrans
        .mul(nDotMoon)
        .div(PI)
        .add(groundMoonMs.mul(1.8))
        .mul(moonTint)
        .add(airglowTint.mul(0.35))

      // Combine direct sunlight + multi-scattered sky irradiance + night moonlight reflected by groundAlbedo
      const groundDirect = groundSunTrans.mul(nDotL).div(PI)
      const groundIndirect = groundMs.mul(1.8)
      const groundRadiance = throughput
        .mul(u.groundAlbedo)
        .mul(groundDirect.add(groundIndirect).add(groundMoonBounce))
      luminance.addAssign(select(hitGround, groundRadiance, vec3(0.0)))

      const rawRadiance = luminance.mul(SOLAR_ILLUMINANCE)
      // Subtle scotopic desaturation at night + UDS-style global contrast/saturation grading
      const luma = dot(rawRadiance, vec3(0.2126, 0.7152, 0.0722))
      const nightBalanced = mix(rawRadiance, vec3(luma), nightFade.mul(0.34))
      return applySkyColorGrading(nightBalanced, u.contrast, u.saturation)
    })

    this.pass = new FullscreenPass(skyViewNode())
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
