import { BufferAttribute, Mesh, PlaneGeometry } from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import {
  Fn,
  abs,
  clamp,
  float,
  fract,
  fwidth,
  max,
  mix,
  positionWorld,
  smoothstep,
  vec2,
  vec3,
} from 'three/tsl'

export interface UETemplateTerrainOptions {
  /** Total square terrain span in meters. Defaults to 1600 (UE5 Open World scale). */
  size?: number
  /** Grid subdivisions per axis. Defaults to 280. */
  segments?: number
  /** Maximum rim mountain height in meters. Defaults to 125. */
  maxHeight?: number
  /** World-space checkerboard tile size in meters. Defaults to 1.2. */
  tileSize?: number
}

function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123
  return n - Math.floor(n)
}

// Quintic C2-continuous value noise (prevents faceted triangle ridges up close)
function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = x - ix
  const fz = z - iz
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10)

  const a = hash2(ix, iz)
  const b = hash2(ix + 1, iz)
  const c = hash2(ix, iz + 1)
  const d = hash2(ix + 1, iz + 1)

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz
}

function fbm(x: number, z: number): number {
  let value = 0
  let amp = 0.54
  let freq = 1.0
  for (let i = 0; i < 5; i++) {
    value += amp * valueNoise2D(x * freq, z * freq)
    freq *= 2.02
    amp *= 0.46
  }
  return value
}

function smoothstepJS(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/**
 * Create a UE5 M_WorldGridMaterial-inspired TSL checkerboard PBR material:
 * warm sand-taupe alternating tiles, crisp dark grout lines, subtle gloss contrast,
 * and Inigo Quilez fwidth analytical box filtering so distant mountains smoothly
 * converge to solid stone-beige with zero visible grid or moire.
 */
export function createWorldGridMaterial(tileSize = 1.2): MeshStandardNodeMaterial {
  const p = positionWorld.xz.div(float(tileSize))

  // Screen-space pixel footprint in grid-cell units (handles both distance & grazing angle)
  const w = max(fwidth(p).mul(1.35), vec2(0.0005))

  // Inigo Quilez analytical box-filtered checkerboard with ANISOTROPIC per-axis Nyquist suppression:
  // preserves sharp radial perspective lines toward the vanishing point (like 16x Anisotropic Filtering)
  // while cleanly eliminating moire along the foreshortened depth axis.
  const a = p.sub(w.mul(0.5))
  const b = p.add(w.mul(0.5))
  const triA = abs(fract(a.mul(0.5)).sub(0.5))
  const triB = abs(fract(b.mul(0.5)).sub(0.5))
  const integral = triA.sub(triB).mul(2.0).div(w)
  const fadeX = float(1.0).sub(smoothstep(float(0.35), float(1.15), w.x))
  const fadeY = float(1.0).sub(smoothstep(float(0.35), float(1.15), w.y))
  const ix = integral.x.mul(fadeX)
  const iy = integral.y.mul(fadeY)
  const checker = clamp(float(0.5).sub(ix.mul(iy).mul(0.5)), float(0.0), float(1.0))

  // Analytical fwidth-filtered grout lines (per-axis scalar for strict TSL typing)
  const computeFilteredAxis = (axisCoord: typeof p.x, lineWidth: number) => {
    const fw = max(fwidth(axisCoord), float(0.0005))
    const targetW = float(lineWidth)
    const drawW = clamp(targetW, fw, float(0.5))
    const aa = fw.mul(1.5)
    const distToEdge = abs(fract(axisCoord.add(0.5)).sub(0.5))
    const line = float(1.0).sub(smoothstep(drawW.sub(aa), drawW.add(aa), distToEdge))
    const energyConserved = line.mul(clamp(targetW.div(drawW), float(0.0), float(1.0)))
    const moireFade = clamp(fw.mul(2.0).sub(1.0), float(0.0), float(1.0))
    return mix(energyConserved, targetW, moireFade)
  }

  const computeFilteredGrid = (coord: typeof p, lineWidth: number) => {
    const gx = computeFilteredAxis(coord.x, lineWidth)
    const gy = computeFilteredAxis(coord.y, lineWidth)
    return clamp(gx.add(gy).sub(gx.mul(gy)), float(0.0), float(1.0))
  }

  // Subtle fade of checkerboard on high mountain slopes so distant hills read as clean sculpted clay
  const mountainBlend = smoothstep(float(4.0), float(28.0), abs(positionWorld.y))
  const minorLine = computeFilteredGrid(p, 0.012).mul(float(1.0).sub(mountainBlend.mul(0.85)))
  const majorLine = computeFilteredGrid(p.div(5.0), 0.005).mul(float(1.0).sub(mountainBlend.mul(0.85)))

  const colorNode = Fn(() => {
    // UE5 M_WorldGridMaterial warm latte / light-coffee linear albedo
    const lightTile = vec3(0.46, 0.36, 0.25)
    const darkTile = vec3(0.32, 0.245, 0.17)
    const mountainAvg = vec3(0.39, 0.30, 0.21)
    const lineColor = vec3(0.11, 0.095, 0.08)

    const checkerColor = mix(darkTile, lightTile, checker)
    const baseColor = mix(checkerColor, mountainAvg, mountainBlend.mul(0.8))
    const lineMask = clamp(max(minorLine.mul(0.78), majorLine.mul(0.85)), float(0.0), float(1.0))
    return mix(baseColor, lineColor, lineMask)
  })

  const roughnessNode = Fn(() => {
    // Matte UE5 M_WorldGridMaterial finish so shadowed basin floor stays grounded
    // instead of washing out with grazing-angle horizon IBL Fresnel reflection
    const baseRough = mix(float(0.72), float(0.58), checker)
    const slopeRough = mountainBlend.mul(0.22)
    const lineRough = minorLine.mul(0.18)
    return clamp(baseRough.add(slopeRough).add(lineRough), float(0.52), float(0.94))
  })

  const material = new MeshStandardNodeMaterial({
    metalness: 0.03,
  })
  material.colorNode = colorNode()
  material.roughnessNode = roughnessNode()

  return material
}

/**
 * Create a UE5 Open-World-template-style square-cropped basin terrain:
 * wide flat central plaza surrounded by smooth rolling hills cropped cleanly
 * across the mountain ring (no outer drop-off back to zero).
 */
export function createUETemplateTerrain(options: UETemplateTerrainOptions = {}): Mesh {
  const size = options.size ?? 1600
  const segments = options.segments ?? 280
  const maxHeight = options.maxHeight ?? 125
  const tileSize = options.tileSize ?? 1.2

  const geometry = new PlaneGeometry(size, size, segments, segments)
  geometry.rotateX(-Math.PI / 2)

  const pos = geometry.attributes.position as BufferAttribute
  const flatRadius = size * 0.225 // ~360m flat central basin radius
  const rimFullRadius = size * 0.44 // ~704m full mountain ring

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const dist = Math.hypot(x, z)

    // Smooth radial rise from flat central basin; mountains extend cleanly to square edges
    const radialMask = smoothstepJS(flatRadius, rimFullRadius, dist)

    if (radialMask > 0.0001) {
      // Smooth low-frequency rolling hills + soft medium undulations (no sharp abs spikes)
      const broad = fbm(x * 0.0032 + 9.4, z * 0.0032 - 5.2)
      const detail = fbm(x * 0.0085 - 3.1, z * 0.0085 + 14.7)
      const blended = 0.72 * broad + 0.28 * detail
      // Gentle rolling profile matching UE5's default Open World landscape
      const height = Math.pow(Math.max(0, blended), 1.35) * maxHeight * radialMask
      pos.setY(i, height)
    } else {
      pos.setY(i, 0)
    }
  }

  geometry.computeVertexNormals()

  // Append a reversed-winding underside shell offset downward so Three.js's default
  // BackSide shadow pass renders the entire mountain solidly without culling gentle
  // slopes (slope < sunElevation) — prevents low-angle sunlight leaking through
  // single-sided heightfields while keeping zero shadow acne on the flat plaza.
  const topPos = geometry.attributes.position as BufferAttribute
  const topNorm = geometry.attributes.normal as BufferAttribute
  const topUv = geometry.attributes.uv as BufferAttribute
  const topIndex = geometry.getIndex()!
  const vCount = topPos.count
  const iCount = topIndex.count
  const shellThickness = 1.5

  const mergedPos = new Float32Array(vCount * 2 * 3)
  const mergedNorm = new Float32Array(vCount * 2 * 3)
  const mergedUv = new Float32Array(vCount * 2 * 2)

  mergedPos.set(topPos.array as Float32Array, 0)
  mergedNorm.set(topNorm.array as Float32Array, 0)
  mergedUv.set(topUv.array as Float32Array, 0)

  for (let i = 0; i < vCount; i++) {
    const i3 = i * 3
    const b3 = (vCount + i) * 3
    mergedPos[b3] = mergedPos[i3]
    mergedPos[b3 + 1] = mergedPos[i3 + 1] - shellThickness
    mergedPos[b3 + 2] = mergedPos[i3 + 2]
    mergedNorm[b3] = -mergedNorm[i3]
    mergedNorm[b3 + 1] = -mergedNorm[i3 + 1]
    mergedNorm[b3 + 2] = -mergedNorm[i3 + 2]

    const i2 = i * 2
    const b2 = (vCount + i) * 2
    mergedUv[b2] = mergedUv[i2]
    mergedUv[b2 + 1] = mergedUv[i2 + 1]
  }

  const mergedIndex = new Uint32Array(iCount * 2)
  for (let i = 0; i < iCount; i++) {
    mergedIndex[i] = topIndex.getX(i)
  }
  for (let i = 0; i < iCount; i += 3) {
    // Reversed winding for underside shell
    mergedIndex[iCount + i] = topIndex.getX(i) + vCount
    mergedIndex[iCount + i + 1] = topIndex.getX(i + 2) + vCount
    mergedIndex[iCount + i + 2] = topIndex.getX(i + 1) + vCount
  }

  geometry.setAttribute('position', new BufferAttribute(mergedPos, 3))
  geometry.setAttribute('normal', new BufferAttribute(mergedNorm, 3))
  geometry.setAttribute('uv', new BufferAttribute(mergedUv, 2))
  geometry.setIndex(new BufferAttribute(mergedIndex, 1))
  geometry.computeBoundingSphere()
  geometry.computeBoundingBox()

  const material = createWorldGridMaterial(tileSize)
  const mesh = new Mesh(geometry, material)
  mesh.name = 'UETemplateTerrain'
  mesh.receiveShadow = true
  mesh.castShadow = true

  return mesh
}
