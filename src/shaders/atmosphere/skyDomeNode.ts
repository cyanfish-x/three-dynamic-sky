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
  computeSkyFogTransmittance,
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
    const skyRadianceRaw = texture(luts.skyView, skyUv).rgb

    // Subtle desaturated slate-blue night airglow floor (present in both sky dome and IBL)
    const nightFactor = float(1.0).sub(smoothstep(float(-0.16), float(0.05), sunDir.y))
    const aboveHorizon = smoothstep(float(-0.02), float(0.24), viewDir.y)
    const nightAmbient = vec3(0.009, 0.014, 0.024)
      .mul(nightFactor)
      .mul(aboveHorizon)
      .mul(u.nightBrightness)

    if (!includeSunDisk) {
      // Match UE5 SkyLight capture: preserve crisp vertical sky-vs-ground contrast in DynamicIBL,
      // while azimuthally isotropizing the directional forward-scattered horizon hotspot as fog
      // thickens so floors don't reflect a sharp golden sun streak when fog obscures the sun.
      const fogIso = clamp(u.fog.div(7.5), float(0.0), float(0.9))
      const oppSky = texture(luts.skyView, vec2(fract(skyUv.x.add(0.5)), skyUv.y)).rgb
      const sideSky = texture(luts.skyView, vec2(fract(skyUv.x.add(0.25)), skyUv.y)).rgb
      const azimAvg = skyRadianceRaw.add(oppSky).add(sideSky).div(3.0)
      const iblSky = mix(skyRadianceRaw, azimAvg, fogIso)
      const ambientSky = iblSky.div(vec3(1.0).add(iblSky.mul(0.65)))
      return ambientSky.add(nightAmbient).mul(u.exposure)
    }

    // Analytical exponential height fog veil on visual sky dome (attenuates sun/moon/stars
    // and blends sky into milky horizon fog color when u.fog > 0, matching UE5 UDS Fog)
    const skyFogTrans = computeSkyFogTransmittance(viewDir.y, u.fog)
    const horizonUv = vec2(skyUv.x, skyViewLatToV(float(0.045)))
    const horizonColor = texture(luts.skyView, horizonUv).rgb
    const fogLuma = dot(horizonColor, vec3(0.2126, 0.7152, 0.0722))
    const fogScatterColor = mix(horizonColor, vec3(fogLuma), float(0.28)).mul(1.06)
    const skyRadiance = mix(fogScatterColor, skyRadianceRaw, skyFogTrans)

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
    const moonTransRaw = texture(luts.transmittance, moonTransUv).rgb
    // Keep warm amber moonrise right near horizon (< 8 deg), cool silver-white higher up (like UDS)
    const moonTransMean = moonTransRaw.r.add(moonTransRaw.g).add(moonTransRaw.b).div(3.0)
    const moonHorizonWarmth = float(1.0).sub(smoothstep(float(0.02), float(0.22), moonDir.y))
    const moonTrans = mix(vec3(moonTransMean), moonTransRaw, moonHorizonWarmth)

    const moonIllum = float(0.5).mul(float(1.0).sub(cos(phaseAngle)))
    const moonDayFade = float(1.0).sub(smoothstep(float(-0.02), float(0.22), sunDir.y))

    // Calibrated cool-silver linear HDR so dark maria and bright highlands stay crisp below Bloom
    const moonDiskColor = vec3(0.92, 0.96, 1.0)
      .mul(moonAlbedo)
      .mul(moonLit)
      .mul(2.35)
      .add(earthshine)
    const moonDiskRadiance = moonDiskColor
      .mul(moonTrans)
      .mul(moonDiskMask)
      .mul(u.moonIntensity)
      .mul(float(0.25).add(moonDayFade.mul(0.75)))

    // Tight, subtle silver-blue lunar corona blending cleanly into SkyViewLUT atmospheric scatter
    const moonCoronaScale = moonIllum
      .mul(u.moonIntensity)
      .mul(u.nightBrightness)
      .mul(nightFactor)
      .mul(smoothstep(float(-0.04), float(0.08), moonDir.y))
    const moonAureole = pow(cosMoonPos, float(260.0))
      .mul(0.24)
      .add(pow(cosMoonPos, float(32.0)).mul(0.032))
    const moonCoronaRadiance = select(
      abovePlanet,
      vec3(0.78, 0.86, 1.0).mul(moonTrans).mul(moonAureole).mul(moonCoronaScale),
      vec3(0.0),
    )

    // 4. Procedural Milky Way band + dark dust rift (sharp stars rendered by BSC5 StarfieldMesh)
    const moonWashout = float(1.0).sub(
      pow(cosMoonPos, float(10.0)).mul(0.65).mul(moonIllum).mul(u.moonIntensity),
    )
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
    const mwColor = mix(vec3(0.22, 0.28, 0.42), vec3(0.38, 0.41, 0.52), galCore)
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
        .mul(0.14),
      vec3(0.0),
    )

    return skyRadiance
      .add(sunRadiance.mul(skyFogTrans))
      .add(moonDiskRadiance.mul(skyFogTrans))
      .add(moonCoronaRadiance.mul(skyFogTrans))
      .add(nightAmbient.mul(skyFogTrans))
      .add(milkyWay.mul(skyFogTrans))
      .mul(u.exposure)
  })

  const material = new MeshBasicNodeMaterial({
    side: BackSide,
    depthWrite: false,
  })
  material.colorNode = skyColorNode()
  return material
}
