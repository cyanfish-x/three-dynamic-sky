import {
  AdditiveBlending,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import {
  Fn,
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  clamp,
  cos,
  dot,
  exp,
  float,
  max,
  modelWorldMatrix,
  normalize,
  positionLocal,
  pow,
  screenDPR,
  screenSize,
  select,
  smoothstep,
  sqrt,
  uniform,
  varying,
  vec2,
  vec4,
} from 'three/tsl'
import { BSC5_STAR_CATALOG_BASE64, BSC5_STAR_COUNT } from '../assets/starCatalogData.js'
import {
  type AtmosphereUniforms,
  PI,
  computeSkyFogTransmittance,
} from '../shaders/atmosphere/atmosphereCommon.js'

const DEG2RAD = Math.PI / 180
const AXIS_X = new Vector3(1, 0, 0)
const AXIS_Y = new Vector3(0, 1, 0)
const BACKGROUND_STAR_COUNT = 10000
const TOTAL_STAR_COUNT = BSC5_STAR_COUNT + BACKGROUND_STAR_COUNT

/** Deterministic Mulberry32 PRNG for reproducible background stardust (0 KB bundle overhead). */
function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(b64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i)
    }
    return bytes
  }
  return new Uint8Array(Buffer.from(b64, 'base64'))
}

/**
 * Convert astronomical B-V color index [-0.4, 2.2] to subtle, realistic
 * linear blackbody star tint (blue-white O/B -> crisp white A/F -> warm amber K/M).
 */
function bvToLinearRgb(bv: number, out: [number, number, number]): void {
  const t = Math.max(-0.4, Math.min(2.0, bv))
  let r = 1.0
  let g = 1.0
  let b = 1.0
  if (t < 0.0) {
    const k = (t + 0.4) / 0.4 // 0 at -0.4, 1 at 0.0
    r = 0.68 + 0.24 * k
    g = 0.80 + 0.16 * k
    b = 1.0
  } else if (t < 0.4) {
    const k = t / 0.4
    r = 0.92 + 0.08 * k
    g = 0.96 + 0.03 * k
    b = 1.0 - 0.06 * k
  } else if (t < 1.2) {
    const k = (t - 0.4) / 0.8
    r = 1.0
    g = 0.99 - 0.17 * k
    b = 0.94 - 0.34 * k
  } else {
    const k = (t - 1.2) / 0.8
    r = 1.0
    g = 0.82 - 0.18 * k
    b = 0.60 - 0.22 * k
  }
  out[0] = r
  out[1] = g
  out[2] = b
}

/**
 * 1-Draw-Call astronomical starfield backed by the Public Domain Yale Bright Star
 * Catalog (BSC5, 5,361 real naked-eye stars down to Vmag 6.05).
 *
 * Uses screen-space pixel-sized billboard quads (WebGPU & WebGL2 portable, immune
 * to WebGPU's 1px point-list limit) with smooth Gaussian PSF, physical B-V star
 * color temperatures, real sidereal sky rotation, horizon extinction, and lunar
 * disk occlusion.
 */
export class StarfieldMesh extends Mesh<InstancedBufferGeometry, MeshBasicNodeMaterial> {
  private readonly qSidereal = new Quaternion()
  private readonly qTilt = new Quaternion()

  constructor(u: AtmosphereUniforms, domeRadius = 4450) {
    const baseQuad = new PlaneGeometry(2, 2)
    const geometry = new InstancedBufferGeometry()
    geometry.index = baseQuad.index
    geometry.attributes.position = baseQuad.attributes.position
    geometry.instanceCount = TOTAL_STAR_COUNT

    const bytes = decodeBase64ToBytes(BSC5_STAR_CATALOG_BASE64)
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

    const dirs = new Float32Array(TOTAL_STAR_COUNT * 3)
    const colors = new Float32Array(TOTAL_STAR_COUNT * 3)
    const params = new Float32Array(TOTAL_STAR_COUNT * 2) // [brightness, pixelRadius]
    const rgb: [number, number, number] = [1, 1, 1]

    // Layer 1: 5,361 real Yale Bright Star Catalog (BSC5) stars (constellations & hero stars)
    for (let i = 0; i < BSC5_STAR_COUNT; i++) {
      const o = i * 6
      const ra = (view.getUint16(o, true) / 65535) * Math.PI * 2
      const dec = (view.getInt16(o + 2, true) / 32767) * (Math.PI * 0.5)
      const vmag = (view.getUint8(o + 4) / 255) * 8.0 - 1.5
      const bv = (view.getUint8(o + 5) / 255) * 2.6 - 0.4

      const cosDec = Math.cos(dec)
      const i3 = i * 3
      dirs[i3] = cosDec * Math.cos(ra)
      dirs[i3 + 1] = Math.sin(dec)
      dirs[i3 + 2] = -cosDec * Math.sin(ra)

      bvToLinearRgb(bv, rgb)
      colors[i3] = rgb[0]
      colors[i3 + 1] = rgb[1]
      colors[i3 + 2] = rgb[2]

      // Compress astronomical magnitude range for crisp UDS-style readability against moonlit sky
      const normMag = Math.max(0, Math.min(1, (6.05 - vmag) / 7.5))
      const brightness = 0.22 + 2.45 * Math.pow(normMag, 2.5)
      const pixelRadius = 1.2 + 1.5 * Math.pow(normMag, 2.0)

      const i2 = i * 2
      params[i2] = brightness
      params[i2 + 1] = pixelRadius
    }

    // Layer 2: 10,000 deterministic 1px background stardust instances (same 1 Draw Call,
    // gently concentrated toward the galactic plane for natural UDS-like star density)
    const rand = createSeededRandom(0x57a2f1ed)
    const galAxisX = 0.42
    const galAxisY = 0.56
    const galAxisZ = -0.71
    const galLen = Math.hypot(galAxisX, galAxisY, galAxisZ)
    const gnx = galAxisX / galLen
    const gny = galAxisY / galLen
    const gnz = galAxisZ / galLen

    for (let j = 0; j < BACKGROUND_STAR_COUNT; j++) {
      const idx = BSC5_STAR_COUNT + j
      let x = 0
      let y = 0
      let z = 0
      // 45% galactic-plane-biased stardust, 55% uniform all-sky faint stars
      for (let attempt = 0; attempt < 4; attempt++) {
        const u1 = rand() * 2 - 1
        const phi = rand() * Math.PI * 2
        const rHoriz = Math.sqrt(Math.max(0, 1 - u1 * u1))
        x = rHoriz * Math.cos(phi)
        y = u1
        z = rHoriz * Math.sin(phi)
        if (j >= BACKGROUND_STAR_COUNT * 0.45) break
        const galLat = Math.abs(x * gnx + y * gny + z * gnz)
        if (rand() < Math.exp(-galLat * galLat * 8.0) + 0.12) break
      }

      const i3 = idx * 3
      dirs[i3] = x
      dirs[i3 + 1] = y
      dirs[i3 + 2] = z

      const bv = -0.25 + rand() * 1.45
      bvToLinearRgb(bv, rgb)
      colors[i3] = rgb[0]
      colors[i3 + 1] = rgb[1]
      colors[i3 + 2] = rgb[2]

      const magRoll = rand()
      const brightness = 0.14 + 0.52 * Math.pow(magRoll, 2.8)
      const pixelRadius = 0.95 + 0.55 * Math.pow(magRoll, 2.0)

      const i2 = idx * 2
      params[i2] = brightness
      params[i2 + 1] = pixelRadius
    }

    geometry.setAttribute('aStarDir', new InstancedBufferAttribute(dirs, 3))
    geometry.setAttribute('aStarColor', new InstancedBufferAttribute(colors, 3))
    geometry.setAttribute('aStarParams', new InstancedBufferAttribute(params, 2))

    const uRadius = uniform(domeRadius)
    const aStarDir = attribute<'vec3'>('aStarDir', 'vec3')
    const aStarColor = attribute<'vec3'>('aStarColor', 'vec3')
    const aStarParams = attribute<'vec2'>('aStarParams', 'vec2')

    const worldDirExpr = normalize(modelWorldMatrix.mul(vec4(aStarDir, 0.0)).xyz)
    const vStarUv = varying(vec2(positionLocal.xy))
    const vStarDir = varying(worldDirExpr)
    const vStarColor = varying(aStarColor)
    const vStarBrightness = varying(float(aStarParams.x))

    const vertexNode = Fn(() => {
      const worldPos = cameraPosition.add(worldDirExpr.mul(uRadius))
      const clipCenter = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(worldPos, 1.0)))

      // Expand billboard quad in exact physical screen pixels (resolution & FOV independent)
      const pxRadius = aStarParams.y.mul(screenDPR)
      const ndcOffset = positionLocal.xy
        .mul(pxRadius)
        .div(max(screenSize, vec2(1.0)))
        .mul(2.0)
        .mul(clipCenter.w)

      return vec4(clipCenter.xy.add(ndcOffset), clipCenter.z, clipCenter.w)
    })

    const colorNode = Fn(() => {
      const starUv = vec2(vStarUv)
      const r2 = dot(starUv, starUv)
      // Tight Gaussian PSF fading cleanly to 0 before quad corners
      const psf = exp(r2.negate().mul(5.8)).mul(smoothstep(float(1.0), float(0.62), r2))

      const sunDir = normalize(u.sunDirection)
      const moonDir = normalize(u.moonDirection)
      const starDir = normalize(vStarDir)

      const nightFactor = float(1.0).sub(smoothstep(float(-0.15), float(0.05), sunDir.y))
      const aboveHorizon = smoothstep(float(-0.01), float(0.16), starDir.y)

      // Occlude stars behind the lunar disk & softly wash out faint stars near bright full moon
      const cosMoon = dot(starDir, moonDir)
      const sinMoon = sqrt(max(float(1.0).sub(cosMoon.mul(cosMoon)), float(0.0)))
      const moonAngRadius = float(0.024).mul(max(u.moonScale, float(0.25)))
      const outsideMoon = select(
        cosMoon.greaterThan(0.0),
        smoothstep(moonAngRadius.mul(0.98), moonAngRadius.mul(1.14), sinMoon),
        float(1.0),
      )

      const moonIllum = float(0.5).mul(float(1.0).sub(cos(u.moonPhase.mul(2.0 * PI))))
      const moonWashout = float(1.0).sub(
        pow(max(cosMoon, float(0.0)), float(10.0)).mul(0.7).mul(moonIllum).mul(u.moonIntensity),
      )

      const skyFogTrans = computeSkyFogTransmittance(starDir.y, u.fog)
      const vis = nightFactor
        .mul(aboveHorizon)
        .mul(outsideMoon)
        .mul(clamp(moonWashout, float(0.22), float(1.0)))
        .mul(skyFogTrans)
        .mul(u.starIntensity)

      return vStarColor.mul(vStarBrightness).mul(psf).mul(vis).mul(u.exposure)
    })

    const material = new MeshBasicNodeMaterial({
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      side: DoubleSide,
      fog: false,
    })
    material.vertexNode = vertexNode()
    material.colorNode = colorNode()

    super(geometry, material)
    this.name = 'DynamicStarfield'
    this.frustumCulled = false
    baseQuad.dispose()
  }

  /**
   * Align the celestial sphere to the observer's local sidereal time and latitude
   * so real constellations wheel accurately around the celestial pole.
   */
  updateSiderealOrientation(timeOfDay: number, dayOfYear: number, latitudeDeg: number): void {
    const latRad = Math.max(-89.9, Math.min(89.9, latitudeDeg)) * DEG2RAD
    const lstRad = ((dayOfYear - 80) / 365.2422 + timeOfDay / 24) * Math.PI * 2
    // Tilt celestial pole (+Y) toward North (-Z) by co-latitude (90 deg - lat)
    this.qTilt.setFromAxisAngle(AXIS_X, -(Math.PI * 0.5 - latRad))
    this.qSidereal.setFromAxisAngle(AXIS_Y, -lstRad)
    this.quaternion.multiplyQuaternions(this.qTilt, this.qSidereal)
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }
}
