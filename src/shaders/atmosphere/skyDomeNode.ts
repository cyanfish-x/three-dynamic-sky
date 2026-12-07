import { BackSide } from 'three'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import {
  Fn,
  asin,
  atan,
  clamp,
  dot,
  float,
  floor,
  fract,
  max,
  normalize,
  positionLocal,
  pow,
  select,
  sin,
  smoothstep,
  sqrt,
  texture,
  vec2,
  vec3,
} from 'three/tsl'
import type { AtmosphereLUTTextures } from '../../passes/AtmosphereLUTSystem.js'
import {
  type AtmosphereUniforms,
  PI,
  raySphereIntersectNearest,
  skyViewLatToV,
  transmittanceParamsToUv,
} from './atmosphereCommon.js'

export interface SkyDomeMaterialOptions {
  /** Include analytical solar disk & circumsolar corona. Set false for IBL baking to avoid double-counting the sun. Defaults to true. */
  includeSunDisk?: boolean
}

/**
 * Create the WebGPU + TSL sky dome material backed by Hillaire (2020) LUTs.
 *
 * Each screen pixel performs a single 2D lookup into the Sky-View LUT, then
 * composites the analytical transmittance-attenuated solar disk and night starfield.
 */
export function createSkyDomeMaterial(
  u: AtmosphereUniforms,
  luts: AtmosphereLUTTextures,
  options: SkyDomeMaterialOptions = {},
): MeshBasicNodeMaterial {
  const includeSunDisk = options.includeSunDisk ?? true
  const skyColorNode = Fn(() => {
    const viewDir = normalize(positionLocal)
    const sunDir = normalize(u.sunDirection)

    // 1. Sample Sky-View LUT using Hillaire's non-linear horizon parameterization
    const latitude = asin(clamp(viewDir.y, float(-1.0), float(1.0)))
    const azimuth = atan(viewDir.x, viewDir.z.negate())
    const skyUv = vec2(
      azimuth.add(PI).div(2.0 * PI),
      skyViewLatToV(latitude),
    )
    const skyRadiance = texture(luts.skyView, skyUv).rgb

    // 2. Physically-attenuated 3-layer sun (limb-darkened disk + inner corona + soft Mie halo)
    const origin = vec3(0.0, u.planetRadius.add(u.cameraAltitude), 0.0)
    const groundHit = raySphereIntersectNearest(origin, viewDir, u.planetRadius)
    const abovePlanet = groundHit.lessThan(0.0)

    const cosTheta = dot(viewDir, sunDir)
    const cosPos = max(cosTheta, float(0.0))

    // Limb-darkened solar disk (angular radius ~0.55 deg)
    const diskEdge = smoothstep(float(0.99988), float(0.999985), cosTheta)
    const limbProfile = sqrt(clamp(cosTheta.sub(0.99988).div(0.00012), float(0.0), float(1.0)))
    const coreDisk = diskEdge.mul(float(0.45).add(limbProfile.mul(0.55))).mul(28.0)

    // Tight circumsolar corona & soft outer aureole filling SkyViewLUT's sub-texel Mie peak
    const innerCorona = pow(cosPos, float(1800.0)).mul(4.5)
    const midCorona = pow(cosPos, float(180.0)).mul(0.55)
    const outerHalo = pow(cosPos, float(22.0)).mul(0.09)

    const sunTransUv = transmittanceParamsToUv(
      u.planetRadius.add(u.cameraAltitude),
      clamp(sunDir.y, float(-1.0), float(1.0)),
      u.planetRadius,
      u.atmosphereTopRadius,
    )
    const sunTrans = texture(luts.transmittance, sunTransUv).rgb
    const sunRadiance = select(
      abovePlanet,
      sunTrans.mul(coreDisk.add(innerCorona).add(midCorona).add(outerHalo)),
      vec3(0.0),
    )

    // 3. Subtle night sky ambient + procedural starfield when sun drops below horizon
    const nightFactor = float(1.0).sub(smoothstep(float(-0.16), float(0.04), sunDir.y))
    const aboveHorizon = smoothstep(float(-0.02), float(0.22), viewDir.y)
    const nightAmbient = vec3(0.004, 0.007, 0.016).mul(nightFactor).mul(aboveHorizon)

    const starGrid = floor(viewDir.mul(260.0))
    const starHash = fract(
      sin(dot(starGrid, vec3(12.9898, 78.233, 37.719))).mul(43758.5453),
    )
    const starMask = smoothstep(float(0.9968), float(0.9998), starHash)
      .mul(aboveHorizon)
      .mul(nightFactor)
      .mul(u.starIntensity)
    const stars = vec3(0.9, 0.94, 1.0).mul(starMask).mul(1.8)

    // Linear HDR radiance scaled by exposure (tone-mapped by WebGPURenderer ACESFilmic).
    // For unshadowed IBL baking (includeSunDisk = false), softly compress directional
    // forward-scattered horizon glare so shadowed surfaces don't glow through mountains,
    // letting the CSM-shadowed DirectionalLight own directional sun highlights.
    if (includeSunDisk) {
      return skyRadiance.add(sunRadiance).add(nightAmbient).add(stars).mul(u.exposure)
    }
    const ambientSky = skyRadiance.div(vec3(1.0).add(skyRadiance.mul(0.65)))
    return ambientSky.add(nightAmbient).mul(u.exposure)
  })

  const material = new MeshBasicNodeMaterial({
    side: BackSide,
    depthWrite: false,
  })
  material.colorNode = skyColorNode()
  return material
}
