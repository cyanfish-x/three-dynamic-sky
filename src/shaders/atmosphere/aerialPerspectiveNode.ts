import type { Texture } from 'three'
import {
  Fn,
  atan,
  clamp,
  dot,
  exp,
  float,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  screenUV,
  select,
  sqrt,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import {
  AP_SLICE_COUNT,
  AP_SLICE_SIZE,
  type FrustumCornerUniforms,
} from '../../passes/AerialPerspectiveLUTPass.js'
import {
  type AtmosphereUniforms,
  PI,
  computeSegmentFogOpticalDepth,
  skyViewLatToV,
} from './atmosphereCommon.js'

export interface AerialPerspectivePassLike {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getTextureNode(name?: string): any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getViewZNode(name?: string): any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getLinearDepthNode(name?: string): any
}

export interface AerialPerspectiveNodeHandle {
  /** TSL node outputting the scene color composited with physical aerial perspective. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  outputNode: any
  /** Runtime enable/disable switch (1 = enabled, 0 = bypass without rebuilding pipeline). */
  setEnabled(enabled: boolean): void
}

/**
 * Create a WebGPU + TSL post-processing node that composites Hillaire's 32x32x32
 * Aerial Perspective Froxel LUT over finite-depth scene geometry while leaving
 * the infinite sky dome untouched.
 */
export function createAerialPerspectiveNode(
  scenePass: AerialPerspectivePassLike,
  u: AtmosphereUniforms,
  apTexture: Texture,
  frustum: FrustumCornerUniforms,
  skyViewTexture?: Texture,
): AerialPerspectiveNodeHandle {
  const uEnabled = uniform(1.0)

  const sceneColorNode = scenePass.getTextureNode('output')
  const viewZNode = scenePass.getViewZNode()
  const linearDepthNode = scenePass.getLinearDepthNode()

  const halfTexel = 0.5 / AP_SLICE_SIZE
  const maxInnerU = 1.0 - halfTexel
  const invSliceCount = 1.0 / AP_SLICE_COUNT

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sampleSlice = (sliceIdx: any, innerU: any, v: any) => {
    const atlasU = float(sliceIdx).add(float(innerU)).mul(invSliceCount)
    return texture(apTexture, vec2(atlasU, float(v)))
  }

  const apComposite = Fn(() => {
    const baseColor = sceneColorNode
    const coord = screenUV

    // Reconstruct world ray length factor at viewZ = -1 (matches AerialPerspectiveLUTPass)
    const topRay = mix(frustum.topLeft, frustum.topRight, coord.x)
    const bottomRay = mix(frustum.bottomLeft, frustum.bottomRight, coord.x)
    const rayVec = mix(topRay, bottomRay, coord.y)
    const rayLenFactor = length(rayVec)

    // True distance along view ray in kilometers (viewZ is negative in front of camera)
    const viewDistMeters = max(float(viewZNode).negate(), float(0.0))
    const rayDistKm = viewDistMeters.mul(rayLenFactor).mul(0.001)

    // Invert quadratic slice mapping: d = maxDist * ((s + 0.5) / N)^2
    const normDist = clamp(
      rayDistKm.div(max(u.aerialPerspectiveMaxDistanceKm, float(0.1))),
      float(0.0),
      float(1.0),
    )
    const sliceF = sqrt(normDist).mul(float(AP_SLICE_COUNT)).sub(0.5)

    // Clamp innerU to [0.5/32, 31.5/32] so bilinear filtering never bleeds across adjacent slices
    const innerU = clamp(coord.x, float(halfTexel), float(maxInnerU))
    const innerV = clamp(coord.y, float(halfTexel), float(maxInnerU))

    const s0 = clamp(floor(sliceF), float(0.0), float(AP_SLICE_COUNT - 1))
    const s1 = min(s0.add(1.0), float(AP_SLICE_COUNT - 1))
    const frac = clamp(fract(max(sliceF, float(0.0))), float(0.0), float(1.0))

    const ap0 = sampleSlice(s0, innerU, innerV)
    const ap1 = sampleSlice(s1, innerU, innerV)
    const apTrilinear = mix(ap0, ap1, frac)

    // Smoothly ramp from (inScatter = 0, transmittance = 1) between camera (0) and slice 0 center
    const nearWeight = clamp(sliceF.add(0.5), float(0.0), float(1.0))
    const apFinal = mix(vec4(0.0, 0.0, 0.0, 1.0), apTrilinear, nearWeight)

    // Only apply to finite scene geometry (sky dome leaves depth = 1.0)
    const isGeometry = float(linearDepthNode).lessThan(0.9995)
    const activeWeight = select(isGeometry, uEnabled, float(0.0))

    const inScatter = apFinal.rgb.mul(u.exposure)
    const trans = clamp(apFinal.a, float(0.0), float(1.0))

    // Analytical exponential height fog integrated beyond a UE5-style 35m start distance
    // so foreground objects stay crisp and never turn milky grey
    const viewDir = rayVec.div(max(rayLenFactor, float(1e-4)))
    const fogDistKm = max(rayDistKm.sub(0.035), float(0.0))
    const fogTau = computeSegmentFogOpticalDepth(fogDistKm, viewDir.y, u.fog)
    const fogTrans = exp(fogTau.negate())

    // Sample sky-synchronized horizon fog color from SkyViewLUT (zero hardcoded day/night colors)
    const fogAzimuth = atan(viewDir.x, viewDir.z.negate())
    const fogUv = vec2(fogAzimuth.add(PI).div(2.0 * PI), skyViewLatToV(float(0.045)))
    const fogHorizon = skyViewTexture ? texture(skyViewTexture, fogUv).rgb : apFinal.rgb
    const fogLuma = dot(fogHorizon, vec3(0.2126, 0.7152, 0.0722))
    const fogColor = mix(fogHorizon, vec3(fogLuma), float(0.28)).mul(1.06).mul(u.exposure)

    const apComposited = baseColor.rgb.mul(trans).add(inScatter)
    const compositedRgb = mix(fogColor, apComposited, fogTrans)
    const finalRgb = mix(baseColor.rgb, compositedRgb, activeWeight)

    return vec4(finalRgb, baseColor.a)
  })

  return {
    outputNode: apComposite(),
    setEnabled(enabled: boolean): void {
      uEnabled.value = enabled ? 1.0 : 0.0
    },
  }
}
