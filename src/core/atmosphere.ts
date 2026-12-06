import { Color } from 'three'
import type { AtmosphereParams } from '../types/sky.js'

/**
 * Hillaire (2020) Earth atmosphere physical constants (units in km^-1 and km).
 */
export const EARTH_RAYLEIGH_SCATTERING = Object.freeze([5.802e-3, 13.558e-3, 33.1e-3] as const)
export const EARTH_MIE_SCATTERING = 3.996e-3
export const EARTH_MIE_EXTINCTION = 4.4e-3
export const EARTH_OZONE_ABSORPTION = Object.freeze([0.65e-3, 1.881e-3, 0.085e-3] as const)
export const EARTH_RAYLEIGH_SCALE_HEIGHT_KM = 8.0
export const EARTH_MIE_SCALE_HEIGHT_KM = 1.2
export const EARTH_OZONE_CENTER_KM = 25.0
export const EARTH_OZONE_WIDTH_KM = 15.0

export const DEFAULT_ATMOSPHERE_PARAMS: Readonly<AtmosphereParams> = Object.freeze({
  turbidity: 1.5,
  rayleigh: 1.0,
  mieCoefficient: 0.004,
  mieDirectionalG: 0.8,
  ozone: 1.0,
  exposure: 1.0,
  starIntensity: 0.85,
  planetRadiusKm: 6360,
  atmosphereHeightKm: 100,
  cameraAltitudeKm: 0.1,
  groundAlbedo: [0.22, 0.31, 0.44] as [number, number, number],
  aerialPerspectiveScale: 1.0,
  aerialPerspectiveMaxDistanceKm: 32.0,
})

const NIGHT_MOON_COLOR = new Color('#7ea2d6')
const DAY_ZENITH_COLOR = new Color('#6fa6e8')
const TWILIGHT_ZENITH_COLOR = new Color('#293459')
const NIGHT_ZENITH_COLOR = new Color('#0c1224')
const DAY_GROUND_COLOR = new Color('#7a7064')
const NIGHT_GROUND_COLOR = new Color('#0b0e18')

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/**
 * Compute approximate spectral transmittance along a ray from sea level
 * at a given solar elevation angle (radians). Matches the GPU Transmittance LUT
 * for physically-grounded sun DirectionalLight color reddening near the horizon.
 */
export function computeSolarTransmittance(
  solarElevation: number,
  params: AtmosphereParams = DEFAULT_ATMOSPHERE_PARAMS,
  target = new Color(),
): Color {
  const sinElev = Math.sin(solarElevation)
  if (sinElev < -0.08) {
    return target.setRGB(0, 0, 0)
  }

  // Kasten-Young air mass approximation clamped near horizon
  const elevDeg = Math.max(0.2, (solarElevation * 180) / Math.PI)
  const airMass = 1 / (Math.sin((elevDeg * Math.PI) / 180) + 0.50572 * Math.pow(elevDeg + 6.07995, -1.6364))

  const rayleighDepth = EARTH_RAYLEIGH_SCALE_HEIGHT_KM * airMass * params.rayleigh
  const mieScale = (params.mieCoefficient / EARTH_MIE_SCATTERING) * Math.max(0.2, params.turbidity * 0.65)
  const mieDepth = EARTH_MIE_SCALE_HEIGHT_KM * airMass * EARTH_MIE_EXTINCTION * mieScale
  const ozoneDepth = EARTH_OZONE_WIDTH_KM * airMass * params.ozone * 0.65

  const tauR = EARTH_RAYLEIGH_SCATTERING[0] * rayleighDepth + mieDepth + EARTH_OZONE_ABSORPTION[0] * ozoneDepth
  const tauG = EARTH_RAYLEIGH_SCATTERING[1] * rayleighDepth + mieDepth + EARTH_OZONE_ABSORPTION[1] * ozoneDepth
  const tauB = EARTH_RAYLEIGH_SCATTERING[2] * rayleighDepth + mieDepth + EARTH_OZONE_ABSORPTION[2] * ozoneDepth

  const horizonFade = smoothstep(-0.04, 0.02, sinElev)
  target.setRGB(
    Math.exp(-tauR) * horizonFade,
    Math.exp(-tauG) * horizonFade,
    Math.exp(-tauB) * horizonFade,
  )
  return target
}

export interface SkyLightSample {
  sunColor: Color
  sunIntensity: number
  skyColor: Color
  groundColor: Color
  hemisphereIntensity: number
}

const tempTransmittance = new Color()

/**
 * Sample physically-grounded direct sun & hemisphere light colors/intensities
 * from the current solar elevation angle (radians) and atmosphere parameters.
 */
export function sampleSkyLighting(
  solarElevation: number,
  params: AtmosphereParams = DEFAULT_ATMOSPHERE_PARAMS,
  out?: SkyLightSample,
): SkyLightSample {
  const target: SkyLightSample = out ?? {
    sunColor: new Color(),
    sunIntensity: 0,
    skyColor: new Color(),
    groundColor: new Color(),
    hemisphereIntensity: 0,
  }

  const sinElev = Math.sin(solarElevation)
  const dayFactor = smoothstep(-0.04, 0.28, sinElev)
  const twilightFactor = smoothstep(-0.18, 0.08, sinElev)

  if (sinElev >= -0.02) {
    const trans = computeSolarTransmittance(solarElevation, params, tempTransmittance)
    const maxCh = Math.max(trans.r, trans.g, trans.b, 1e-4)
    target.sunColor.setRGB(trans.r / maxCh, trans.g / maxCh, trans.b / maxCh)
    target.sunIntensity = 0.18 + 3.1 * maxCh * (0.35 + 0.65 * dayFactor)
  } else {
    target.sunColor.copy(NIGHT_MOON_COLOR)
    target.sunIntensity = 0.24 * (1 - twilightFactor)
  }

  if (sinElev >= 0) {
    target.skyColor.copy(TWILIGHT_ZENITH_COLOR).lerp(DAY_ZENITH_COLOR, dayFactor)
  } else {
    target.skyColor.copy(NIGHT_ZENITH_COLOR).lerp(TWILIGHT_ZENITH_COLOR, twilightFactor)
  }

  target.groundColor.copy(NIGHT_GROUND_COLOR).lerp(DAY_GROUND_COLOR, twilightFactor)
  target.hemisphereIntensity = 0.2 + 0.78 * dayFactor

  return target
}
