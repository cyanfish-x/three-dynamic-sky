import type { Texture, Vector3 } from 'three'
import type { WebGPURenderer } from 'three/webgpu'
import {
  type AtmosphereUniforms,
  createAtmosphereUniforms,
  syncAtmosphereUniforms,
} from '../shaders/atmosphere/atmosphereCommon.js'
import type { AtmosphereParams } from '../types/sky.js'
import { MultiScatteringLUTPass } from './MultiScatteringLUTPass.js'
import { SkyViewLUTPass } from './SkyViewLUTPass.js'
import { TransmittanceLUTPass } from './TransmittanceLUTPass.js'

export interface AtmosphereLUTTextures {
  readonly transmittance: Texture
  readonly multiScattering: Texture
  readonly skyView: Texture
}

/**
 * Coordinates the 3 Hillaire (2020) real-time atmospheric LUT passes with
 * fine-grained dirty tracking so static frames incur zero LUT baking cost.
 */
export class AtmosphereLUTSystem {
  readonly uniforms: AtmosphereUniforms
  private readonly transmittancePass: TransmittanceLUTPass
  private readonly multiScatteringPass: MultiScatteringLUTPass
  private readonly skyViewPass: SkyViewLUTPass

  private mediumDirty = true
  private skyViewDirty = true

  constructor(sunDirection: Vector3, params: AtmosphereParams) {
    this.uniforms = createAtmosphereUniforms(sunDirection, params)
    this.transmittancePass = new TransmittanceLUTPass(this.uniforms)
    this.multiScatteringPass = new MultiScatteringLUTPass(
      this.uniforms,
      this.transmittancePass.texture,
    )
    this.skyViewPass = new SkyViewLUTPass(
      this.uniforms,
      this.transmittancePass.texture,
      this.multiScatteringPass.texture,
    )
  }

  get textures(): AtmosphereLUTTextures {
    return {
      transmittance: this.transmittancePass.texture,
      multiScattering: this.multiScatteringPass.texture,
      skyView: this.skyViewPass.texture,
    }
  }

  syncUniforms(sunDirection: Vector3, params: AtmosphereParams, mediumChanged: boolean): void {
    syncAtmosphereUniforms(this.uniforms, sunDirection, params)
    if (mediumChanged) {
      this.mediumDirty = true
    }
    this.skyViewDirty = true
  }

  /**
   * Re-bake only the LUTs whose inputs changed since the last update.
   * Returns true if any LUT was updated on this call.
   */
  update(renderer: WebGPURenderer): boolean {
    let updated = false
    if (this.mediumDirty) {
      this.transmittancePass.render(renderer)
      this.multiScatteringPass.render(renderer)
      this.mediumDirty = false
      this.skyViewDirty = true
      updated = true
    }

    if (this.skyViewDirty) {
      this.skyViewPass.render(renderer)
      this.skyViewDirty = false
      updated = true
    }

    return updated
  }

  dispose(): void {
    this.skyViewPass.dispose()
    this.multiScatteringPass.dispose()
    this.transmittancePass.dispose()
  }
}
