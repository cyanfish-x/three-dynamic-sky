import { Vector3 } from 'three'
import type { LunarPosition, SolarPosition } from '../types/sky.js'

const DEG2RAD = Math.PI / 180

/**
 * Normalize time-of-day into [0, 24).
 */
export function normalizeTimeOfDay(hours: number): number {
  const wrapped = hours % 24
  return wrapped < 0 ? wrapped + 24 : wrapped
}

/**
 * Compute approximate astronomical solar position for a given local solar time,
 * day of year, and observer latitude.
 *
 * Coordinate convention (Three.js Y-up):
 * - +Y = Zenith (Up)
 * - -Z = North
 * - +X = East
 */
export function computeSolarPosition(
  timeOfDay: number,
  dayOfYear = 172,
  latitudeDeg = 30,
  target = new Vector3(),
): SolarPosition {
  const hours = normalizeTimeOfDay(timeOfDay)
  const latRad = Math.max(-89.9, Math.min(89.9, latitudeDeg)) * DEG2RAD

  // Solar declination angle (Cooper's approximation)
  const declination = 23.44 * DEG2RAD * Math.sin(((2 * Math.PI) / 365) * (dayOfYear - 81))

  // Hour angle: 0 at solar noon (12:00), negative in morning, positive in afternoon
  const hourAngle = (hours - 12) * 15 * DEG2RAD

  const sinLat = Math.sin(latRad)
  const cosLat = Math.cos(latRad)
  const sinDec = Math.sin(declination)
  const cosDec = Math.cos(declination)
  const cosH = Math.cos(hourAngle)

  const sinElevation = Math.max(-1, Math.min(1, sinLat * sinDec + cosLat * cosDec * cosH))
  const elevation = Math.asin(sinElevation)
  const cosElevation = Math.max(1e-5, Math.cos(elevation))

  const cosAzimuth = Math.max(
    -1,
    Math.min(1, (sinDec - sinElevation * sinLat) / (cosElevation * cosLat)),
  )
  let azimuth = Math.acos(cosAzimuth)
  if (hourAngle > 0) {
    azimuth = 2 * Math.PI - azimuth
  }

  // Convert (elevation, azimuth) to Y-up Cartesian direction (-Z = North, +X = East)
  const x = cosElevation * Math.sin(azimuth)
  const y = sinElevation
  const z = -cosElevation * Math.cos(azimuth)

  target.set(x, y, z).normalize()

  return {
    elevation,
    azimuth,
    direction: target,
  }
}

/**
 * Normalize lunar phase into [0, 1).
 */
export function normalizeMoonPhase(phase: number): number {
  const wrapped = phase % 1
  return wrapped < 0 ? wrapped + 1 : wrapped
}

/**
 * Compute approximate astronomical lunar position from local solar time,
 * day of year, observer latitude, and lunar phase cycle [0, 1).
 *
 * At full moon (phase = 0.5), the moon lags the sun by 12 hours (rising at
 * sunset and transiting near midnight) with opposite ecliptic declination.
 */
export function computeLunarPosition(
  timeOfDay: number,
  dayOfYear = 172,
  latitudeDeg = 30,
  moonPhase = 0.5,
  target = new Vector3(),
): LunarPosition {
  const phase = normalizeMoonPhase(moonPhase)
  const lunarHours = normalizeTimeOfDay(timeOfDay - phase * 24)
  const latRad = Math.max(-89.9, Math.min(89.9, latitudeDeg)) * DEG2RAD

  // Opposite-phase ecliptic declination + subtle 5.14 deg lunar orbital inclination
  const sunDeclination = 23.44 * DEG2RAD * Math.sin(((2 * Math.PI) / 365) * (dayOfYear - 81))
  const inclination = 5.14 * DEG2RAD * Math.sin(2 * Math.PI * phase + (dayOfYear / 27.32) * 2 * Math.PI)
  const declination = sunDeclination * Math.cos(2 * Math.PI * phase) + inclination

  const hourAngle = (lunarHours - 12) * 15 * DEG2RAD

  const sinLat = Math.sin(latRad)
  const cosLat = Math.cos(latRad)
  const sinDec = Math.sin(declination)
  const cosDec = Math.cos(declination)
  const cosH = Math.cos(hourAngle)

  const sinElevation = Math.max(-1, Math.min(1, sinLat * sinDec + cosLat * cosDec * cosH))
  const elevation = Math.asin(sinElevation)
  const cosElevation = Math.max(1e-5, Math.cos(elevation))

  const cosAzimuth = Math.max(
    -1,
    Math.min(1, (sinDec - sinElevation * sinLat) / (cosElevation * cosLat)),
  )
  let azimuth = Math.acos(cosAzimuth)
  if (hourAngle > 0) {
    azimuth = 2 * Math.PI - azimuth
  }

  const x = cosElevation * Math.sin(azimuth)
  const y = sinElevation
  const z = -cosElevation * Math.cos(azimuth)

  target.set(x, y, z).normalize()

  const illumination = 0.5 * (1 - Math.cos(2 * Math.PI * phase))

  return {
    elevation,
    azimuth,
    direction: target,
    phase,
    illumination,
  }
}
