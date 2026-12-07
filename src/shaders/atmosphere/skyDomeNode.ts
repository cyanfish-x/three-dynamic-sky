import { BackSide, type Texture } from 'three'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import {
  Fn,
  abs,
  asin,
  atan,
  clamp,
  cos,
  cross,
  dot,
  exp,
  float,
  floor,
  fract,
  max,
  mix,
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
import { createDefaultMoonTexture } from '../../assets/moonTexture.js'
import type { AtmosphereLUTTextures } from '../../passes/AtmosphereLUTSystem.js'
import {
  type AtmosphereUniforms,
  PI,
  raySphereIntersectNearest,
  skyViewLatToV,
  transmittanceParamsToUv,
} from './atmosphereCommon.js'

export interface SkyDomeMaterialOptions {
  /** Include analytical solar/lunar disks, stars, and Milky Way. Set false for IBL baking to avoid double-counting directional lights. Defaults to true. */
  includeSunDisk?: boolean
  /** Optional custom moon disk texture (defaults to built-in NASA LRO nearside mosaic). */
  moonTexture?: Texture
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function hash31(p: any): any {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453123))
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function hash33(p: any): any {
  return vec3(
    fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453123)),
    fract(sin(dot(p, vec3(269.5, 183.3, 246.1))).mul(43758.5453123)),
    fract(sin(dot(p, vec3(113.5, 271.9, 124.6))).mul(43758.5453123)),
  )
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function valueNoise3D(p: any): any {
  const i = floor(p)
  const f = fract(p)
  const u = f.mul(f).mul(vec3(3.0).sub(f.mul(2.0)))

  const n000 = hash31(i)
  const n100 = hash31(i.add(vec3(1.0, 0.0, 0.0)))
  const n010 = hash31(i.add(vec3(0.0, 1.0, 0.0)))
  const n110 = hash31(i.add(vec3(1.0, 1.0, 0.0)))
  const n001 = hash31(i.add(vec3(0.0, 0.0, 1.0)))
  const n101 = hash31(i.add(vec3(1.0, 0.0, 1.0)))
  const n011 = hash31(i.add(vec3(0.0, 1.0, 1.0)))
  const n111 = hash31(i.add(vec3(1.0, 1.0, 1.0)))

  const nx00 = mix(n000, n100, u.x)
  const nx10 = mix(n010, n110, u.x)
  const nx01 = mix(n001, n101, u.x)
  const nx11 = mix(n011, n111, u.x)

  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z)
}

/**
 * 3D jittered spherical starfield layer (no polar pinching, smooth Gaussian pinpoints,
 * and physically-inspired blackbody star tinting from blue-white O/B to warm amber K/M).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function sampleStarLayer(viewDir: any, scale: number, threshold: number, sharpness: number): any {
  const p = vec3(viewDir).mul(scale)
  const cell = floor(p)
  const local = fract(p)
  const rnd = vec3(hash33(cell))
  const starCenter = rnd.mul(0.56).add(0.22)
  const delta = local.sub(starCenter)
  const distSq = dot(delta, delta)

  const presence = smoothstep(
    float(threshold),
    float(1.0),
    float(hash31(cell.add(vec3(17.1, 31.7, 53.3)))),
  )
  const pinpoint = exp(distSq.negate().mul(sharpness))

  const coolStar = vec3(0.72, 0.85, 1.0)
  const warmStar = vec3(1.0, 0.84, 0.64)
  const starColor = mix(coolStar, warmStar, smoothstep(float(0.35), float(0.88), rnd.x))

  return starColor.mul(presence.mul(presence).mul(pinpoint))
}

/**
 * Create the WebGPU + TSL sky dome material backed by Hillaire (2020) LUTs.
 *
 * Each screen pixel performs a single 2D lookup into the Sky-View LUT, then
 * composites the analytical transmittance-attenuated solar disk, procedural
 * lunar disk (with phase, lunar maria, earthshine & aureole), 3D starfield,
 * and procedural Milky Way band.
 */
export function createSkyDomeMaterial(
  u: AtmosphereUniforms,
  luts: AtmosphereLUTTextures,
  options: SkyDomeMaterialOptions = {},
): MeshBasicNodeMaterial {
  const includeSunDisk = options.includeSunDisk ?? true
  const moonTex = includeSunDisk ? (options.moonTexture ?? createDefaultMoonTexture()) : null
  const skyColorNode = Fn(() => {
    const viewDir = normalize(positionLocal)
    const sunDir = normalize(u.sunDirection)
    const moonDir = normalize(u.moonDirection)

    // 1. Sample Sky-View LUT using Hillaire's non-linear horizon parameterization
    const latitude = asin(clamp(viewDir.y, float(-1.0), float(1.0)))
    const azimuth = atan(viewDir.x, viewDir.z.negate())
    const skyUv = vec2(
      azimuth.add(PI).div(2.0 * PI),
      skyViewLatToV(latitude),
    )
    const skyRadiance = texture(luts.skyView, skyUv).rgb

    // Subtle night sky airglow floor (present in both sky dome and IBL)
    const nightFactor = float(1.0).sub(smoothstep(float(-0.16), float(0.05), sunDir.y))
    const aboveHorizon = smoothstep(float(-0.02), float(0.24), viewDir.y)
    const nightAmbient = vec3(0.006, 0.013, 0.032)
      .mul(nightFactor)
      .mul(aboveHorizon)
      .mul(u.nightBrightness)

    if (!includeSunDisk) {
      // For unshadowed IBL baking, softly compress directional forward-scattered
      // horizon glare so shadowed surfaces don't glow through mountains, while
      // preserving the full moonlit deep-blue night sky ambiance.
      const ambientSky = skyRadiance.div(vec3(1.0).add(skyRadiance.mul(0.65)))
      return ambientSky.add(nightAmbient).mul(u.exposure)
    }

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

    // 3. NASA LRO textured Moon (spherical phase + 4-tap crater relief normal + earthshine + lunar aureole)
    const refUp = select(
      abs(moonDir.y).greaterThan(0.98),
      vec3(1.0, 0.0, 0.0),
      vec3(0.0, 1.0, 0.0),
    )
    const moonRight = normalize(cross(refUp, moonDir))
    const moonUp = cross(moonDir, moonRight)
    const moonAngRadius = float(0.024).mul(max(u.moonScale, float(0.25)))

    const cosMoon = dot(viewDir, moonDir)
    const cosMoonPos = max(cosMoon, float(0.0))
    const moonLocalXY = vec2(dot(viewDir, moonRight), dot(viewDir, moonUp)).div(moonAngRadius)
    const moonR2 = dot(moonLocalXY, moonLocalXY)
    const moonR = sqrt(max(moonR2, float(0.0)))
    const moonInFront = cosMoon.greaterThan(0.0)
    const moonDiskMask = select(
      moonInFront.and(abovePlanet),
      smoothstep(float(1.0), float(0.955), moonR),
      float(0.0),
    )

    const nMoon = vec3(
      moonLocalXY.x,
      moonLocalXY.y,
      sqrt(max(float(1.0).sub(moonR2), float(0.0))),
    )
    const phaseAngle = u.moonPhase.mul(2.0 * PI)
    const moonLightLocal = normalize(
      vec3(sin(phaseAngle), sin(phaseAngle).mul(0.14), cos(phaseAngle).negate()),
    )

    // Sample NASA LRO nearside mosaic & derive 4-tap micro-relief normal for terminator crater depth
    const moonUv = clamp(moonLocalXY.mul(0.5).add(0.5), float(0.002), float(0.998))
    const moonAlbedoRaw = texture(moonTex!, moonUv).rgb
    const bumpEps = float(0.0039)
    const hR = texture(moonTex!, clamp(moonUv.add(vec2(bumpEps, 0.0)), float(0.002), float(0.998))).g
    const hL = texture(moonTex!, clamp(moonUv.sub(vec2(bumpEps, 0.0)), float(0.002), float(0.998))).g
    const hU = texture(moonTex!, clamp(moonUv.add(vec2(0.0, bumpEps)), float(0.002), float(0.998))).g
    const hD = texture(moonTex!, clamp(moonUv.sub(vec2(0.0, bumpEps)), float(0.002), float(0.998))).g
    const bumpGrad = vec3(hR.sub(hL).mul(-1.5), hU.sub(hD).mul(-1.5), float(0.0))
    const nMoonBumped = normalize(nMoon.add(bumpGrad))

    // Soft regolith terminator (Lommel-Seeliger-like flat limb response with crater relief)
    const moonLit = smoothstep(float(-0.06), float(0.32), dot(nMoonBumped, moonLightLocal))

    // Preserve crisp dark maria vs bright highlands below Bloom washout threshold
    const moonAlbedo = vec3(
      pow(max(moonAlbedoRaw.r, float(0.001)), float(0.85)),
      pow(max(moonAlbedoRaw.g, float(0.001)), float(0.85)),
      pow(max(moonAlbedoRaw.b, float(0.001)), float(0.85)),
    )

    // Subtle cool earthshine on the unlit lunar crescent (shows dark lunar maria faintly)
    const earthshine = vec3(0.09, 0.14, 0.25)
      .mul(moonAlbedo.add(0.15))
      .mul(float(1.0).sub(moonLit))
      .mul(u.nightBrightness)
      .mul(nightFactor)

    const moonTransUv = transmittanceParamsToUv(
      u.planetRadius.add(u.cameraAltitude),
      clamp(moonDir.y, float(-1.0), float(1.0)),
      u.planetRadius,
      u.atmosphereTopRadius,
    )
    const moonTrans = texture(luts.transmittance, moonTransUv).rgb
    const moonIllum = float(0.5).mul(float(1.0).sub(cos(phaseAngle)))
    const moonDayFade = float(1.0).sub(smoothstep(float(-0.02), float(0.22), sunDir.y))

    // Calibrated linear HDR (~0.22 dark maria to ~1.30 bright highlands) so craters stay sharp
    const moonDiskColor = vec3(0.95, 0.97, 1.0)
      .mul(moonAlbedo)
      .mul(moonLit)
      .mul(2.15)
      .add(earthshine)
    const moonDiskRadiance = moonDiskColor
      .mul(moonTrans)
      .mul(moonDiskMask)
      .mul(u.moonIntensity)
      .mul(float(0.25).add(moonDayFade.mul(0.75)))

    // Soft silver-blue lunar corona / aureole (fills sub-texel Mie peak around the moon)
    const moonCoronaScale = moonIllum
      .mul(u.moonIntensity)
      .mul(u.nightBrightness)
      .mul(nightFactor)
      .mul(smoothstep(float(-0.04), float(0.08), moonDir.y))
    const moonAureole = pow(cosMoonPos, float(130.0))
      .mul(0.36)
      .add(pow(cosMoonPos, float(18.0)).mul(0.065))
    const moonCoronaRadiance = select(
      abovePlanet,
      vec3(0.66, 0.80, 1.0).mul(moonTrans).mul(moonAureole).mul(moonCoronaScale),
      vec3(0.0),
    )

    // 4. Multi-scale 3D procedural starfield (occluded by lunar disk & softened near full moon)
    const moonWashout = float(1.0).sub(
      pow(cosMoonPos, float(10.0)).mul(0.65).mul(moonIllum).mul(u.moonIntensity),
    )
    const starVis = aboveHorizon
      .mul(nightFactor)
      .mul(u.starIntensity)
      .mul(float(1.0).sub(moonDiskMask))
      .mul(clamp(moonWashout, float(0.25), float(1.0)))

    const heroStars = sampleStarLayer(viewDir, 155.0, 0.86, 46.0).mul(2.4)
    const faintStars = sampleStarLayer(viewDir, 330.0, 0.78, 52.0).mul(0.95)
    const stars = select(abovePlanet, heroStars.add(faintStars).mul(starVis), vec3(0.0))

    // 5. Procedural Milky Way band + dark dust rift along tilted galactic plane
    const galAxis = normalize(vec3(0.42, 0.56, -0.71))
    const galLat = dot(viewDir, galAxis)
    const galBand = exp(galLat.mul(galLat).negate().mul(16.0))
    const galCore = exp(galLat.mul(galLat).negate().mul(58.0))
    const mwNoise1 = valueNoise3D(viewDir.mul(3.8).add(vec3(1.4, -2.3, 0.7)))
    const mwNoise2 = valueNoise3D(viewDir.mul(9.2).add(vec3(-3.1, 4.6, 2.2)))
    const dustRift = float(1.0).sub(
      smoothstep(float(0.36), float(0.74), mwNoise2).mul(galCore).mul(0.72),
    )
    const mwCloud = smoothstep(float(0.25), float(0.82), mwNoise1.mul(0.65).add(mwNoise2.mul(0.35)))
    const mwColor = mix(vec3(0.18, 0.28, 0.52), vec3(0.38, 0.42, 0.62), galCore)
    const milkyWay = select(
      abovePlanet,
      mwColor
        .mul(galBand)
        .mul(mwCloud)
        .mul(dustRift)
        .mul(aboveHorizon)
        .mul(nightFactor)
        .mul(u.milkyWayIntensity)
        .mul(u.nightBrightness)
        .mul(float(1.0).sub(moonDiskMask))
        .mul(clamp(moonWashout, float(0.35), float(1.0)))
        .mul(0.16),
      vec3(0.0),
    )

    return skyRadiance
      .add(sunRadiance)
      .add(moonDiskRadiance)
      .add(moonCoronaRadiance)
      .add(nightAmbient)
      .add(milkyWay)
      .add(stars)
      .mul(u.exposure)
  })

  const material = new MeshBasicNodeMaterial({
    side: BackSide,
    depthWrite: false,
  })
  material.colorNode = skyColorNode()
  return material
}
