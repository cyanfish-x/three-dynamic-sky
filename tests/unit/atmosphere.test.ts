import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ATMOSPHERE_PARAMS,
  computeSolarTransmittance,
  sampleSkyLighting,
} from 'three-dynamic-sky'

describe('atmosphere physics', () => {
  it('reddens solar transmittance near the horizon compared to zenith', () => {
    const zenith = computeSolarTransmittance(Math.PI / 2, DEFAULT_ATMOSPHERE_PARAMS)
    const horizon = computeSolarTransmittance(0.03, DEFAULT_ATMOSPHERE_PARAMS)

    // Near horizon, blue is attenuated far more strongly than red
    expect(horizon.r).toBeGreaterThan(horizon.b * 2)
    expect(zenith.b).toBeGreaterThan(horizon.b)
  })

  it('returns zero transmittance deep below the horizon', () => {
    const night = computeSolarTransmittance(-0.3, DEFAULT_ATMOSPHERE_PARAMS)
    expect(night.r).toBe(0)
    expect(night.g).toBe(0)
    expect(night.b).toBe(0)
  })

  it('produces stronger daylight intensity at noon than at night', () => {
    const noon = sampleSkyLighting(1.1, DEFAULT_ATMOSPHERE_PARAMS)
    const night = sampleSkyLighting(-0.4, DEFAULT_ATMOSPHERE_PARAMS)

    expect(noon.sunIntensity).toBeGreaterThan(night.sunIntensity * 5)
    expect(noon.hemisphereIntensity).toBeGreaterThan(night.hemisphereIntensity)
  })
})
