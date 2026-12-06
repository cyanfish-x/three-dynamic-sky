import { describe, expect, it } from 'vitest'
import { computeSolarPosition, normalizeTimeOfDay } from 'three-dynamic-sky'

describe('ephemeris', () => {
  it('normalizes time-of-day into [0, 24)', () => {
    expect(normalizeTimeOfDay(0)).toBe(0)
    expect(normalizeTimeOfDay(24)).toBe(0)
    expect(normalizeTimeOfDay(27.5)).toBeCloseTo(3.5, 6)
    expect(normalizeTimeOfDay(-2)).toBeCloseTo(22, 6)
  })

  it('places the sun above the horizon at solar noon and below at midnight', () => {
    const noon = computeSolarPosition(12, 172, 30)
    const midnight = computeSolarPosition(0, 172, 30)

    expect(noon.elevation).toBeGreaterThan(1.0)
    expect(noon.direction.y).toBeGreaterThan(0.8)
    expect(noon.direction.length()).toBeCloseTo(1, 5)

    expect(midnight.elevation).toBeLessThan(-0.4)
    expect(midnight.direction.y).toBeLessThan(-0.3)
    expect(midnight.direction.length()).toBeCloseTo(1, 5)
  })

  it('places the morning sun in the eastern hemisphere (+X) and afternoon sun in the western hemisphere (-X)', () => {
    const morning = computeSolarPosition(8, 172, 30)
    const afternoon = computeSolarPosition(16, 172, 30)

    expect(morning.direction.x).toBeGreaterThan(0)
    expect(afternoon.direction.x).toBeLessThan(0)
  })
})
