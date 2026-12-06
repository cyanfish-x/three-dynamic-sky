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
  /** Total square terrain span in meters. Defaults to 720. */
  size?: number
  /** Grid subdivisions per axis. Defaults to 220. */
  segments?: number
  /** Maximum rim mountain height in meters. Defaults to 54. */
  maxHeight?: number
  /** World-space checkerboard tile size in meters. Defaults to 2.0. */
  tileSize?: number
}

// Deterministic 2D hash & value noise for procedural UE5-style rolling hills
function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123
  return n - Math.floor(n)
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = x - ix
  const fz = z - iz
  const ux = fx * fx * (3 - 2 * fx)
  const uz = fz * fz * (3 - 2 * fz)

  const a = hash2(ix, iz)
  const b = hash2(ix + 1, iz)
  const c = hash2(ix, iz + 1)
  const d = hash2(ix + 1, iz + 1)

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz
}

function fbm(x: number, z: number): number {
  let value = 0
  let amp = 0.52
  let freq = 1.0
  for (let i = 0; i < 5; i++) {
    value += amp * valueNoise2D(x * freq, z * freq)
    freq *= 2.03
    amp *= 0.48
  }
  return value
}

function smoothstepJS(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/**
 * Create a UE5 M_WorldGridMaterial-inspired TSL checkerboard PBR material using
 * Inigo Quilez's analytical box-filtered checkerboard (fwidth) and screen-space
 * derivative filtered grid lines for moire-free rendering at all grazing angles.
 */
export function createWorldGridMaterial(tileSize = 2.0): MeshStandardNodeMaterial {
  const p = positionWorld.xz.div(float(tileSize))

  // Screen-space pixel footprint in grid-cell units (handles both distance & grazing angle)
  const w = max(fwidth(p), vec2(0.0005))

  // Inigo Quilez analytical box-filtered checkerboard:
  // integrates exact cell average over [p - 0.5*w, p + 0.5*w], smoothly converging to 0.5 at horizon.
  const a = p.sub(w.mul(0.5))
  const b = p.add(w.mul(0.5))
  const triA = abs(fract(a.mul(0.5)).sub(0.5))
  const triB = abs(fract(b.mul(0.5)).sub(0.5))
  const integral = triA.sub(triB).mul(2.0).div(w)
  const checker = clamp(float(0.5).sub(integral.x.mul(integral.y).mul(0.5)), float(0.0), float(1.0))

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

  const minorLine = computeFilteredGrid(p, 0.014)
  const majorLine = computeFilteredGrid(p.div(5.0), 0.006)

  const colorNode = Fn(() => {
    const lightTile = vec3(0.46, 0.445, 0.42)
    const darkTile = vec3(0.36, 0.348, 0.328)
    const lineColor = vec3(0.21, 0.205, 0.198)

    const baseColor = mix(darkTile, lightTile, checker)
    const lineMask = clamp(max(minorLine.mul(0.6), majorLine.mul(0.9)), float(0.0), float(1.0))
    return mix(baseColor, lineColor, lineMask)
  })

  const roughnessNode = Fn(() => {
    // Filtered tile roughness contrast (also moire-free at grazing angles!)
    const baseRough = mix(float(0.44), float(0.32), checker)
    const slopeRough = smoothstep(float(1.5), float(14.0), abs(positionWorld.y)).mul(0.38)
    const lineRough = minorLine.mul(0.35)
    return clamp(baseRough.add(slopeRough).add(lineRough), float(0.22), float(0.92))
  })

  const material = new MeshStandardNodeMaterial({
    metalness: 0.04,
  })
  material.colorNode = colorNode()
  material.roughnessNode = roughnessNode()

  return material
}

/**
 * Create a UE5 Open-World-template-style basin terrain mesh:
 * flat central plaza surrounded by smooth rolling hills that taper cleanly at the outer rim.
 */
export function createUETemplateTerrain(options: UETemplateTerrainOptions = {}): Mesh {
  const size = options.size ?? 720
  const segments = options.segments ?? 220
  const maxHeight = options.maxHeight ?? 54
  const tileSize = options.tileSize ?? 2.0

  const geometry = new PlaneGeometry(size, size, segments, segments)
  geometry.rotateX(-Math.PI / 2)

  const pos = geometry.attributes.position as BufferAttribute
  const half = size * 0.5
  const flatRadius = size * 0.145
  const rimPeakStart = size * 0.27
  const outerFadeStart = size * 0.41
  const outerFadeEnd = size * 0.495

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const dist = Math.hypot(x, z)
    const boxEdge = Math.max(Math.abs(x), Math.abs(z)) / half

    // Flat central basin -> rising mountain ring -> soft outer island taper
    const innerRise = smoothstepJS(flatRadius, rimPeakStart, dist)
    const outerDrop = 1.0 - smoothstepJS(outerFadeStart, outerFadeEnd, dist)
    const squareClamp = 1.0 - smoothstepJS(0.86, 0.99, boxEdge)
    const mask = innerRise * outerDrop * squareClamp

    if (mask > 0.0001) {
      const n1 = fbm(x * 0.0085 + 11.3, z * 0.0085 - 7.1)
      const n2 = fbm(x * 0.022 - 4.7, z * 0.022 + 19.2)
      // Smooth billow-like ridges characteristic of UE5's default Open World landscape
      const ridge = 1.0 - Math.abs(n2 * 2.0 - 1.0)
      const height = (0.28 + 0.72 * n1) * (0.55 + 0.45 * ridge * ridge) * maxHeight * mask
      pos.setY(i, height)
    } else {
      pos.setY(i, 0)
    }
  }

  geometry.computeVertexNormals()

  const material = createWorldGridMaterial(tileSize)
  const mesh = new Mesh(geometry, material)
  mesh.name = 'UETemplateTerrain'
  mesh.receiveShadow = true
  mesh.castShadow = true

  return mesh
}
