import type { Texture, Vector3 } from 'three'
import type { SkyLightRigOptions } from '../lighting/SkyLightRig.js'

export interface SolarPosition {
  /** Solar elevation angle above the horizon in radians (-PI/2 to PI/2). */
  elevation: number
  /** Solar azimuth angle in radians (0 = North, PI/2 = East, PI = South, 3PI/2 = West). */
  azimuth: number
  /** Normalized world-space direction vector pointing toward the sun (Y-up). */
  direction: Vector3
}

export interface LunarPosition {
  /** Lunar elevation angle above the horizon in radians (-PI/2 to PI/2). */
  elevation: number
  /** Lunar azimuth angle in radians (0 = North, PI/2 = East, PI = South, 3PI/2 = West). */
  azimuth: number
  /** Normalized world-space direction vector pointing toward the moon (Y-up). */
  direction: Vector3
  /** Lunar phase cycle in [0, 1): 0 = new moon, 0.25 = first quarter, 0.5 = full moon, 0.75 = last quarter. */
  phase: number
  /** Fraction of lunar disk illuminated in [0, 1]. */
  illumination: number
}

export interface AtmosphereParams {
  /** Atmospheric turbidity / aerosol haze multiplier (1.0 = crisp, 2.0 = standard, 6.0 = hazy). */
  turbidity: number
  /** UDS-style exponential height fog & atmospheric veil density [0, 10] (0 = clear, 8-10 = dense fog obscuring sun/moon). */
  fog: number
  /** Rayleigh scattering density multiplier (1.0 = Earth standard). */
  rayleigh: number
  /** Mie scattering coefficient multiplier (default 0.004, scaled by turbidity). */
  mieCoefficient: number
  /** Mie directional anisotropy g in [-0.99, 0.99]. */
  mieDirectionalG: number
  /** Ozone absorption multiplier (1.0 = Earth standard; controls twilight violet/blue tint). */
  ozone: number
  /** Overall sky radiance exposure multiplier. */
  exposure: number
  /** Global sky & aerial perspective contrast around 18% middle grey (1.0 = neutral, <1 = softer/airier, >1 = deeper). */
  contrast: number
  /** Global sky & aerial perspective color saturation (1.0 = neutral, 0 = monochrome, >1 = vivid). */
  saturation: number
  /** Night starfield visibility multiplier (0 = off, 1 = default). */
  starIntensity: number
  /** Procedural Milky Way band intensity at night (0 = off, 0.65 = default). */
  milkyWayIntensity: number
  /** UDS-style cinematic night brightness / Purkinje gain multiplier (0.15 = dark realistic, 1.0 = cinematic moonlit). */
  nightBrightness: number
  /** Lunar phase cycle in [0, 1): 0 = new moon, 0.25 = first quarter, 0.5 = full moon, 0.75 = last quarter. */
  moonPhase: number
  /** Moonlight & lunar atmosphere scattering intensity multiplier (default 1.0). */
  moonIntensity: number
  /** Artistic lunar disk angular scale multiplier (1.0 = cinematic UDS default). */
  moonScale: number
  /** Virtual planet radius in km (Earth = 6360). */
  planetRadiusKm: number
  /** Atmosphere thickness above planet surface in km (Earth = 100). */
  atmosphereHeightKm: number
  /** Observer camera altitude above sea level in km (default 0.1). */
  cameraAltitudeKm: number
  /** Virtual planet ground surface albedo [r, g, b] in linear [0, 1] (UE5-style lower hemisphere). */
  groundAlbedo: [number, number, number]
  /** Aerial perspective distance multiplier (1.0 = physical 1:1 km scale, >1 = stronger haze for compact scenes). */
  aerialPerspectiveScale: number
  /** Maximum distance covered by the 32-slice Aerial Perspective Froxel LUT in km. Defaults to 32. */
  aerialPerspectiveMaxDistanceKm: number
}

export type SkyPresetName = 'dawn' | 'noon' | 'goldenHour' | 'twilight' | 'night' | 'hazy'

export interface SkyPreset {
  name: SkyPresetName
  label: string
  timeOfDay: number
  atmosphere: Partial<AtmosphereParams>
}

export interface DynamicSkyOptions {
  /** Local solar time in hours [0, 24). Defaults to 6.15 (dawn). */
  timeOfDay?: number
  /** Day of year [1, 366]. Defaults to 172 (summer solstice). */
  dayOfYear?: number
  /** Observer latitude in degrees [-90, 90]. Defaults to 27.7 (Lugu Lake). */
  latitude?: number
  /** Sky dome radius in world units. Defaults to 4500. */
  domeRadius?: number
  /** Enable built-in sun directional light & hemisphere light rig. Defaults to true. */
  enableLights?: boolean
  /** Optional configuration forwarded to SkyLightRig (e.g. CSM maxFar / lightMargin for large worlds). */
  lightRig?: SkyLightRigOptions
  /** Optional custom moon disk texture (defaults to built-in NASA LRO nearside mosaic). */
  moonTexture?: Texture
  /** Initial atmosphere parameters. */
  atmosphere?: Partial<AtmosphereParams>
}

export interface SkyState {
  timeOfDay: number
  dayOfYear: number
  latitude: number
  solar: SolarPosition
  lunar: LunarPosition
  atmosphere: AtmosphereParams
}
