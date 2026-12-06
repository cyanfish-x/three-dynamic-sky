import type { RenderTarget, Texture } from 'three'
import type { WebGPURenderer } from 'three/webgpu'
import { Fn, Loop, float, length, max, screenUV, sqrt, vec3 } from 'three/tsl'
import {
  type AtmosphereUniforms,
  expVec3,
  raySphereIntersectExit,
  sampleMediumAtAltitude,
  uvToTransmittanceParams,
} from '../shaders/atmosphere/atmosphereCommon.js'
import { FullscreenPass, createLUTRenderTarget } from '../utils/FullscreenPass.js'

const TRANSMITTANCE_WIDTH = 256
const TRANSMITTANCE_HEIGHT = 64
const INTEGRATION_STEPS = 40

/**
 * Hillaire (2020) LUT #1: Transmittance LUT (256x64).
 * Precomputes optical transmittance from (altitude, cosZenith) to the top of the atmosphere.
 */
export class TransmittanceLUTPass {
  readonly target: RenderTarget
  private readonly pass: FullscreenPass

  constructor(u: AtmosphereUniforms) {
    this.target = createLUTRenderTarget({
      width: TRANSMITTANCE_WIDTH,
      height: TRANSMITTANCE_HEIGHT,
    })

    const transmittanceNode = Fn(() => {
      const { r, cosZenith } = uvToTransmittanceParams(screenUV, u.planetRadius, u.atmosphereTopRadius)
      const sinZenith = sqrt(max(float(0.0), float(1.0).sub(cosZenith.mul(cosZenith))))

      const origin = vec3(0.0, r, 0.0)
      const dir = vec3(sinZenith, cosZenith, 0.0)

      const tMax = raySphereIntersectExit(origin, dir, u.atmosphereTopRadius)
      const dt = tMax.div(float(INTEGRATION_STEPS))

      const opticalDepth = vec3(0.0).toVar()

      Loop(INTEGRATION_STEPS, ({ i }) => {
        const t = float(i).add(0.5).mul(dt)
        const samplePos = origin.add(dir.mul(t))
        const altitude = length(samplePos).sub(u.planetRadius)
        const medium = sampleMediumAtAltitude(altitude, u)
        opticalDepth.addAssign(medium.extinction.mul(dt))
      })

      return expVec3(opticalDepth.negate())
    })

    this.pass = new FullscreenPass(transmittanceNode())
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
