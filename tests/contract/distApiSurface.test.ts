import { describe, expect, it } from 'vitest'

describe('dist public API surface', () => {
  it('exports the core facade, ephemeris, presets, and atmosphere defaults', async () => {
    const distUrl = new URL('../../dist/index.js', import.meta.url).href
    const mod = await import(distUrl)

    expect(typeof mod.DynamicSky).toBe('function')
    expect(typeof mod.DynamicIBL).toBe('function')
    expect(typeof mod.SkyLightRig).toBe('function')
    expect(typeof mod.AtmosphereLUTSystem).toBe('function')
    expect(typeof mod.AerialPerspectiveLUTPass).toBe('function')
    expect(typeof mod.createAerialPerspectiveNode).toBe('function')
    expect(typeof mod.computeSolarPosition).toBe('function')
    expect(typeof mod.computeSolarTransmittance).toBe('function')
    expect(typeof mod.createSkyDomeMaterial).toBe('function')
    expect(mod.DEFAULT_ATMOSPHERE_PARAMS).toBeDefined()
    expect(mod.SKY_PRESETS.dawn).toBeDefined()
    expect(mod.SKY_PRESETS.noon).toBeDefined()
    expect(mod.SKY_PRESETS.night).toBeDefined()
  })
})
