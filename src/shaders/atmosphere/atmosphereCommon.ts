import { Vector3 } from 'three'
import {
  abs,
  clamp,
  dot,
  exp,
  float,
  max,
  mix,
  pow,
  select,
  sign,
  sqrt,
  uniform,
  vec2,
  vec3,
} from 'three/tsl'
import {
  EARTH_MIE_EXTINCTION,
  EARTH_MIE_SCALE_HEIGHT_KM,
  EARTH_MIE_SCATTERING,
  EARTH_OZONE_ABSORPTION,
  EARTH_OZONE_CENTER_KM,
  EARTH_OZONE_WIDTH_KM,
  EARTH_RAYLEIGH_SCALE_HEIGHT_KM,
  EARTH_RAYLEIGH_SCATTERING,
} from '../../core/atmosphere.js'
import type { AtmosphereParams } from '../../types/sky.js'

export const PI = Math.PI
export const HALF_PI = Math.PI * 0.5
export const INV_FOUR_PI = 1 / (4 * Math.PI)

export function createAtmosphereUniforms(
  sunDirection: Vector3,
  params: AtmosphereParams,
  moonDirection?: Vector3,
) {
  const mieScale = (params.mieCoefficient / EARTH_MIE_SCATTERING) * Math.max(0.2, params.turbidity * 0.65)
  const initialMoonDir = moonDirection
    ? moonDirection.clone()
    : sunDirection.clone().negate().normalize()
  return {
    sunDirection: uniform(sunDirection.clone()),
    moonDirection: uniform(initialMoonDir),
    planetRadius: uniform(params.planetRadiusKm),
    atmosphereTopRadius: uniform(params.planetRadiusKm + params.atmosphereHeightKm),
    cameraAltitude: uniform(Math.max(0.005, params.cameraAltitudeKm)),
    rayleighScale: uniform(params.rayleigh),
    mieScale: uniform(mieScale),
    mieG: uniform(params.mieDirectionalG),
    ozoneScale: uniform(params.ozone),
    fog: uniform(params.fog),
    exposure: uniform(params.exposure),
    contrast: uniform(params.contrast),
    saturation: uniform(params.saturation),
    starIntensity: uniform(params.starIntensity),
    milkyWayIntensity: uniform(params.milkyWayIntensity),
    nightBrightness: uniform(params.nightBrightness),
    moonPhase: uniform(params.moonPhase),
    moonIntensity: uniform(params.moonIntensity),
    moonScale: uniform(params.moonScale),
    groundAlbedo: uniform(
      new Vector3(params.groundAlbedo[0], params.groundAlbedo[1], params.groundAlbedo[2]),
    ),
    aerialPerspectiveScale: uniform(params.aerialPerspectiveScale),
    aerialPerspectiveMaxDistanceKm: uniform(params.aerialPerspectiveMaxDistanceKm),
  }
}

/**
 * Shared uniform bag referenced by all 4 Hillaire LUT passes and the sky dome.
 */
export type AtmosphereUniforms = ReturnType<typeof createAtmosphereUniforms>

export function syncAtmosphereUniforms(
  u: AtmosphereUniforms,
  sunDirection: Vector3,
  params: AtmosphereParams,
  moonDirection?: Vector3,
): void {
  const mieScale = (params.mieCoefficient / EARTH_MIE_SCATTERING) * Math.max(0.2, params.turbidity * 0.65)
  u.sunDirection.value.copy(sunDirection)
  if (moonDirection) {
    u.moonDirection.value.copy(moonDirection)
  }
  u.planetRadius.value = params.planetRadiusKm
  u.atmosphereTopRadius.value = params.planetRadiusKm + params.atmosphereHeightKm
  u.cameraAltitude.value = Math.max(0.005, params.cameraAltitudeKm)
  u.rayleighScale.value = params.rayleigh
  u.mieScale.value = mieScale
  u.mieG.value = params.mieDirectionalG
  u.ozoneScale.value = params.ozone
  u.fog.value = params.fog
  u.exposure.value = params.exposure
  u.contrast.value = params.contrast
  u.saturation.value = params.saturation
  u.starIntensity.value = params.starIntensity
  u.milkyWayIntensity.value = params.milkyWayIntensity
  u.nightBrightness.value = params.nightBrightness
  u.moonPhase.value = params.moonPhase
  u.moonIntensity.value = params.moonIntensity
  u.moonScale.value = params.moonScale
  u.groundAlbedo.value.set(params.groundAlbedo[0], params.groundAlbedo[1], params.groundAlbedo[2])
  u.aerialPerspectiveScale.value = params.aerialPerspectiveScale
  u.aerialPerspectiveMaxDistanceKm.value = params.aerialPerspectiveMaxDistanceKm
}

/**
 * Nearest positive intersection distance with a sphere centered at origin.
 * Returns -1.0 when there is no forward intersection.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function raySphereIntersectNearest(origin: any, dir: any, radius: any): any {
  const b = dot(origin, dir)
  const c = dot(origin, origin).sub(radius.mul(radius))
  const disc = b.mul(b).sub(c)
  const hasHit = disc.greaterThanEqual(0.0)
  const sqrtDisc = sqrt(max(disc, float(0.0)))
  const t0 = b.negate().sub(sqrtDisc)
  const t1 = b.negate().add(sqrtDisc)
  const t = select(t0.greaterThanEqual(0.0), t0, t1)
  return select(hasHit.and(t.greaterThanEqual(0.0)), t, float(-1.0))
}

/**
 * Distance to the outer boundary of a sphere (positive exit distance).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function raySphereIntersectExit(origin: any, dir: any, radius: any): any {
  const b = dot(origin, dir)
  const c = dot(origin, origin).sub(radius.mul(radius))
  const disc = max(b.mul(b).sub(c), float(0.0))
  return max(b.negate().add(sqrt(disc)), float(0.0))
}

/**
 * Sample atmospheric medium (Rayleigh, Mie, Ozone) at altitude (km above planet surface).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function sampleMediumAtAltitude(altitudeKm: any, u: AtmosphereUniforms): {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rayleighScattering: any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mieScattering: any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  extinction: any
} {
  const h = max(altitudeKm, float(0.0))
  const rayleighDensity = exp(h.negate().div(EARTH_RAYLEIGH_SCALE_HEIGHT_KM))
  const mieDensity = exp(h.negate().div(EARTH_MIE_SCALE_HEIGHT_KM))
  const ozoneDensity = max(
    float(0.0),
    float(1.0).sub(abs(h.sub(EARTH_OZONE_CENTER_KM)).div(EARTH_OZONE_WIDTH_KM)),
  )

  const rayleighBase = vec3(
    EARTH_RAYLEIGH_SCATTERING[0],
    EARTH_RAYLEIGH_SCATTERING[1],
    EARTH_RAYLEIGH_SCATTERING[2],
  ).mul(u.rayleighScale)

  const mieScatBase = vec3(EARTH_MIE_SCATTERING).mul(u.mieScale)
  const mieExtBase = vec3(EARTH_MIE_EXTINCTION).mul(u.mieScale)

  const ozoneBase = vec3(
    EARTH_OZONE_ABSORPTION[0],
    EARTH_OZONE_ABSORPTION[1],
    EARTH_OZONE_ABSORPTION[2],
  ).mul(u.ozoneScale)

  const rayleighScattering = rayleighBase.mul(rayleighDensity)
  const mieScattering = mieScatBase.mul(mieDensity)
  const mieExtinction = mieExtBase.mul(mieDensity)
  const ozoneAbsorption = ozoneBase.mul(ozoneDensity)

  const extinction = rayleighScattering.add(mieExtinction).add(ozoneAbsorption)
  return { rayleighScattering, mieScattering, extinction }
}

/**
 * Rayleigh phase function: 3 / (16 * pi) * (1 + cos^2(theta)).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function rayleighPhase(cosTheta: any): any {
  return float(3.0 / (16.0 * PI)).mul(float(1.0).add(cosTheta.mul(cosTheta)))
}

/**
 * Cornette-Shanks / Henyey-Greenstein Mie phase function.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function miePhase(cosTheta: any, gNode: any): any {
  const ct = float(cosTheta)
  const g = clamp(float(gNode), float(-0.98), float(0.98))
  const g2 = g.mul(g)
  const num = float(3.0 / (8.0 * PI)).mul(float(1.0).sub(g2)).mul(float(1.0).add(ct.mul(ct)))
  const denom = float(2.0)
    .add(g2)
    .mul(pow(max(float(1.0).add(g2).sub(g.mul(2.0).mul(ct)), float(0.0005)), float(1.5)))
  return num.div(denom)
}

/**
 * Bruneton / Hillaire transmittance LUT parameterization: (r, cosZenith) -> uv in [0, 1]^2.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function transmittanceParamsToUv(r: any, cosZenith: any, bottomR: any, topR: any): any {
  const H = sqrt(max(float(topR.mul(topR).sub(bottomR.mul(bottomR))), float(1e-4)))
  const rho = sqrt(max(float(r.mul(r).sub(bottomR.mul(bottomR))), float(0.0)))
  const disc = r.mul(r).mul(cosZenith.mul(cosZenith).sub(1.0)).add(topR.mul(topR))
  const d = max(float(0.0), float(r.negate().mul(cosZenith).add(sqrt(max(float(disc), float(0.0))))))

  const dMin = topR.sub(r)
  const dMax = rho.add(H)
  const u = clamp(float(d.sub(dMin).div(max(float(dMax.sub(dMin)), float(1e-4)))), float(0.0), float(1.0))
  const v = clamp(float(rho.div(H)), float(0.0), float(1.0))
  return vec2(u, v)
}

/**
 * Inverse transmittance LUT parameterization: uv in [0, 1]^2 -> { r, cosZenith }.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function uvToTransmittanceParams(uvNode: any, bottomR: any, topR: any): {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  r: any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cosZenith: any
} {
  const rb = float(bottomR)
  const rt = float(topR)
  const ux = float(uvNode.x)
  const uy = float(uvNode.y)

  const H = sqrt(max(rt.mul(rt).sub(rb.mul(rb)), float(1e-4)))
  const rho = H.mul(uy)
  const r = sqrt(rho.mul(rho).add(rb.mul(rb)))

  const dMin = rt.sub(r)
  const dMax = rho.add(H)
  const d = dMin.add(ux.mul(dMax.sub(dMin)))

  const cosZenithRaw = select(
    d.equal(0.0),
    float(1.0),
    H.mul(H).sub(rho.mul(rho)).sub(d.mul(d)).div(max(r.mul(2.0).mul(d), float(1e-4))),
  )
  const cosZenith = clamp(cosZenithRaw, float(-1.0), float(1.0))
  return { r, cosZenith }
}

/**
 * Hillaire non-linear Sky-View LUT latitude mapping:
 * concentrates texel density around the horizon (latitude = 0).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function skyViewLatToV(latRad: any): any {
  const norm = clamp(float(abs(latRad).div(HALF_PI)), float(0.0), float(1.0))
  return float(0.5).add(float(0.5).mul(sign(latRad)).mul(sqrt(norm)))
}

/**
 * Inverse Sky-View LUT latitude mapping: v in [0, 1] -> latitude in [-PI/2, PI/2].
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function skyViewVToLat(v: any): any {
  const centered = v.mul(2.0).sub(1.0)
  return sign(centered).mul(centered.mul(centered)).mul(HALF_PI)
}

/**
 * Component-wise exponential for vec3 TSL nodes.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function expVec3(v: any): any {
  return vec3(exp(v.x), exp(v.y), exp(v.z))
}

/**
 * UDS-style global sky color grading (contrast pivoted around 18% middle grey +
 * Rec.709 luminance saturation). Applied uniformly to SkyViewLUT and AerialPerspectiveLUT
 * so the sky dome, DynamicIBL, and distant mountain mist always stay color-locked.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applySkyColorGrading(color: any, contrastNode: any, saturationNode: any): any {
  const safe = max(color, vec3(0.0))
  const c = clamp(float(contrastNode), float(0.2), float(2.5))
  const pivot = float(0.18)
  const r = pow(max(safe.x.div(pivot), float(1e-5)), c).mul(pivot)
  const g = pow(max(safe.y.div(pivot), float(1e-5)), c).mul(pivot)
  const b = pow(max(safe.z.div(pivot), float(1e-5)), c).mul(pivot)
  const contrasted = select(
    safe.x.add(safe.y).add(safe.z).greaterThan(1e-6),
    vec3(r, g, b),
    vec3(0.0),
  )
  const luma = dot(contrasted, vec3(0.2126, 0.7152, 0.0722))
  return max(mix(vec3(luma), contrasted, clamp(float(saturationNode), float(0.0), float(2.5))), vec3(0.0))
}

const FOG_SIGMA_PER_UNIT_KM = 0.26
const FOG_SCALE_HEIGHT_KM = 0.85

/**
 * Analytical transmittance along an infinite sky ray through exponential height fog
 * (used to physically veil the sun, moon, stars, and Milky Way when `fog > 0`).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function computeSkyFogTransmittance(dirY: any, fogNode: any): any {
  const sigma0 = max(float(fogNode), float(0.0)).mul(FOG_SIGMA_PER_UNIT_KM)
  const sinElev = max(float(dirY), float(0.035))
  const tau = sigma0.mul(FOG_SCALE_HEIGHT_KM).div(sinElev)
  return exp(tau.negate())
}

/**
 * Analytical optical depth along a finite ray segment [0, distKm] through
 * exponential height fog (smoothly matches computeSkyFogTransmittance as distKm -> inf).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function computeSegmentFogOpticalDepth(distKm: any, dirY: any, fogNode: any): any {
  const sigma0 = max(float(fogNode), float(0.0)).mul(FOG_SIGMA_PER_UNIT_KM)
  const d = max(float(distKm), float(0.0))
  const dy = float(dirY)
  const b = dy.div(FOG_SCALE_HEIGHT_KM)
  const bd = clamp(b.mul(d), float(-20.0), float(20.0))
  const nearFlat = abs(bd).lessThan(0.001)
  const factor = select(nearFlat, d, float(1.0).sub(exp(bd.negate())).div(max(abs(b), float(1e-5))).mul(sign(b)))
  return max(sigma0.mul(factor), float(0.0))
}
