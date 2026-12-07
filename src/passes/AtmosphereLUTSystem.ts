import type { PerspectiveCamera, Texture, Vector3 } from 'three'
import type { WebGPURenderer } from 'three/webgpu'
import {
  type AtmosphereUniforms,
  createAtmosphereUniforms,
  syncAtmosphereUniforms,
} from '../shaders/atmosphere/atmosphereCommon.js'
import type { AtmosphereParams } from '../types/sky.js'
import {
  AerialPerspectiveLUTPass,
  type FrustumCornerUniforms,
} from './AerialPerspectiveLUTPass.js'
import { MultiScatteringLUTPass } from './MultiScatteringLUTPass.js'
import { SkyViewLUTPass } from './SkyViewLUTPass.js'
import { TransmittanceLUTPass } from './TransmittanceLUTPass.js'

export interface AtmosphereLUTTextures {
  readonly transmittance: Texture
  readonly multiScattering: Texture
  readonly skyView: Texture
  readonly aerialPerspective: Texture
}

/**
 * Coordinates all 4 Hillaire (2020) real-time atmospheric LUT passes with
 * fine-grained dirty tracking so static frames incur zero unnecessary baking cost.
 */
export class AtmosphereLUTSystem {
  readonly uniforms: AtmosphereUniforms
  private readonly transmittancePass: TransmittanceLUTPass
  private readonly multiScatteringPass: MultiScatteringLUTPass
  private readonly skyViewPass: SkyViewLUTPass
  private readonly aerialPerspectivePass: AerialPerspectiveLUTPass

  private mediumDirty = true
  private skyViewDirty = true
  private aerialPerspectiveDirty = true

  constructor(sunDirection: Vector3, params: AtmosphereParams, moonDirection?: Vector3) {
    this.uniforms = createAtmosphereUniforms(sunDirection, params, moonDirection)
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
    this.aerialPerspectivePass = new AerialPerspectiveLUTPass(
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
      aerialPerspective: this.aerialPerspectivePass.texture,
    }
  }

  get frustumUniforms(): FrustumCornerUniforms {
    return this.aerialPerspectivePass.frustumUniforms
  }

  syncUniforms(
    sunDirection: Vector3,
    params: AtmosphereParams,
    options: {
      mediumChanged?: boolean
      skyViewChanged?: boolean
      aerialPerspectiveChanged?: boolean
      moonDirection?: Vector3
    } = {},
  ): void {
    syncAtmosphereUniforms(this.uniforms, sunDirection, params, options.moonDirection)
    if (options.mediumChanged) {
      this.mediumDirty = true
      this.skyViewDirty = true
      this.aerialPerspectiveDirty = true
    } else {
      if (options.skyViewChanged) {
        this.skyViewDirty = true
        this.aerialPerspectiveDirty = true
      }
      if (options.aerialPerspectiveChanged) {
        this.aerialPerspectiveDirty = true
      }
    }
  }

  /**
   * Re-bake only the LUTs whose inputs changed since the last update.
   * When `camera` is provided, updates the 32x32x32 Aerial Perspective LUT only if
   * the camera frustum or atmospheric inputs changed (zero GPU cost on static frames).
   * Returns true if any sky LUT (Transmittance / MultiScattering / SkyView) changed.
   */
  update(renderer: WebGPURenderer, camera?: PerspectiveCamera): boolean {
    let skyUpdated = false
    if (this.mediumDirty) {
      this.transmittancePass.render(renderer)
      this.multiScatteringPass.render(renderer)
      this.mediumDirty = false
      this.skyViewDirty = true
      this.aerialPerspectiveDirty = true
      skyUpdated = true
    }

    if (this.skyViewDirty) {
      this.skyViewPass.render(renderer)
      this.skyViewDirty = false
      this.aerialPerspectiveDirty = true
      skyUpdated = true
    }

    if (camera) {
      const rendered = this.aerialPerspectivePass.render(
        renderer,
        camera,
        this.aerialPerspectiveDirty,
      )
      if (rendered) {
        this.aerialPerspectiveDirty = false
      }
    }

    return skyUpdated
  }

  dispose(): void {
    this.aerialPerspectivePass.dispose()
    this.skyViewPass.dispose()
    this.multiScatteringPass.dispose()
    this.transmittancePass.dispose()
  }
}
