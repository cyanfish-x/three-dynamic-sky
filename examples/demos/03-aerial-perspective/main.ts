import {
  ACESFilmicToneMapping,
  BufferAttribute,
  Clock,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
} from 'three'
import { MeshStandardNodeMaterial, PostProcessing, WebGPURenderer } from 'three/webgpu'
import { Fn, clamp, float, mix, normalWorld, pass, positionWorld, smoothstep, vec3 } from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { DynamicSky, SKY_PRESETS } from 'three-dynamic-sky'
import { GlassPanel, createHintBar, createTitleOverlay } from '../../shared/ui/index.js'
import { attachRenderSettings, attachSkyControls } from '../../shared/debug/index.js'

function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123
  return n - Math.floor(n)
}

function noise2D(x: number, z: number): number {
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

function ridgedFbm(x: number, z: number): number {
  let sum = 0
  let amp = 0.52
  let freq = 1.0
  let weight = 1.0
  for (let i = 0; i < 6; i++) {
    let n = 1.0 - Math.abs(noise2D(x * freq, z * freq) * 2.0 - 1.0)
    n = n * n * weight
    weight = Math.max(0.25, Math.min(1.0, n * 1.6))
    sum += n * amp
    freq *= 2.05
    amp *= 0.48
  }
  return sum
}

/**
 * Create a 18 km x 18 km layered alpine mountain range to showcase physical
 * Hillaire Aerial Perspective across multiple kilometer-scale ridges.
 */
function createAlpineRange(): Mesh {
  const size = 18000
  const segments = 320
  const geometry = new PlaneGeometry(size, size, segments, segments)
  geometry.rotateX(-Math.PI / 2)

  const pos = geometry.attributes.position as BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const dist = Math.hypot(x, z)

    // Carve a sweeping valley near the camera lookout so ridges layer into the distance
    const valley = Math.min(1.0, Math.max(0.18, (dist - 350) / 1800))
    const broad = ridgedFbm(x * 0.00024 + 3.7, z * 0.00024 - 8.1)
    const ridges = ridgedFbm(x * 0.00062 - 5.2, z * 0.00062 + 2.4)
    const height = (broad * 760 + ridges * 280) * valley
    pos.setY(i, height)
  }
  geometry.computeVertexNormals()

  // Elevation & slope-based alpine rock/meadow/snow TSL material
  const alpineColor = Fn(() => {
    const h = positionWorld.y
    const slope = float(1.0).sub(clamp(normalWorld.y, float(0.0), float(1.0)))

    const valleyForest = vec3(0.065, 0.09, 0.06)
    const alpineRock = vec3(0.14, 0.135, 0.13)
    const snowCap = vec3(0.76, 0.78, 0.82)

    const rockBlend = smoothstep(float(180.0), float(460.0), h).add(slope.mul(1.2))
    const base = mix(valleyForest, alpineRock, clamp(rockBlend, float(0.0), float(1.0)))

    const snowMask = smoothstep(float(520.0), float(760.0), h).mul(
      float(1.0).sub(smoothstep(float(0.32), float(0.62), slope)),
    )
    return mix(base, snowCap, clamp(snowMask, float(0.0), float(1.0)))
  })

  const material = new MeshStandardNodeMaterial({
    roughness: 0.88,
    metalness: 0.02,
  })
  material.colorNode = alpineColor()

  const mesh = new Mesh(geometry, material)
  mesh.name = 'AlpineRange'
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

async function init(): Promise<void> {
  const container = document.getElementById('canvas-container')!

  const renderer = new WebGPURenderer({ antialias: true })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.0
  renderer.shadowMap.enabled = true
  container.appendChild(renderer.domElement)
  await renderer.init()

  const scene = new Scene()
  const camera = new PerspectiveCamera(52, window.innerWidth / window.innerHeight, 2.0, 28000)
  camera.position.set(0, 620, 1200)

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.target.set(0, 380, -3500)
  controls.maxDistance = 8000

  const sky = new DynamicSky({
    timeOfDay: SKY_PRESETS.goldenHour.timeOfDay,
    latitude: 27.7,
    dayOfYear: 172,
    domeRadius: 22000,
    lightRig: {
      lightDistance: 4500,
      csm: {
        cascades: 4,
        maxFar: 6500,
        lightMargin: 2800,
        splitLambda: 0.82,
      },
    },
    atmosphere: {
      ...SKY_PRESETS.goldenHour.atmosphere,
      cameraAltitudeKm: 0.62,
      aerialPerspectiveScale: 1.0,
      aerialPerspectiveMaxDistanceKm: 20,
    },
  })
  scene.add(sky)

  scene.add(createAlpineRange())

  // WebGPU + TSL Post-Processing: 32x32x32 Aerial Perspective + subtle Bloom
  const postProcessing = new PostProcessing(renderer)
  const scenePass = pass(scene, camera)
  const apHandle = sky.createAerialPerspectiveNode(scenePass)
  const bloomPass = bloom(apHandle.outputNode, 0.09, 0.45, 1.4)
  postProcessing.outputNode = apHandle.outputNode.add(bloomPass)

  let apEnabled = true
  let bloomEnabled = true
  let lastBloomStrength = bloomPass.strength.value

  createTitleOverlay({
    title: ['远山重峦', '空气透视'],
    subtitle: 'HILLAIRE (2020) · 32³ AERIAL PERSPECTIVE LUT',
  })
  createHintBar('18 km 多重雪山场景 · 开关「空气透视」对比近景清晰与远山融天层次')

  const panel = new GlassPanel({ title: '空气透视' })

  const apFolder = panel.addFolder('空气透视 (LUT #4)', { collapsed: false })
  apFolder.addToggle({
    title: '空气透视开关',
    description: '一键对比有/无 32³ Froxel 物理大气雾效',
    active: apEnabled,
    activeLabel: '开启',
    inactiveLabel: '关闭',
    onChange: (active) => {
      apEnabled = active
      apHandle.setEnabled(active)
    },
  })
  apFolder.addSlider({
    label: '空气透视倍率',
    min: 0.2,
    max: 4.0,
    step: 0.05,
    value: sky.getState().atmosphere.aerialPerspectiveScale,
    format: (v) => `${v.toFixed(2)}×`,
    onChange: (v) => sky.setAtmosphere({ aerialPerspectiveScale: v }),
  })
  apFolder.addSlider({
    label: 'Froxel 最大视距',
    min: 4,
    max: 40,
    step: 1,
    value: sky.getState().atmosphere.aerialPerspectiveMaxDistanceKm,
    format: (v) => `${v.toFixed(0)} km`,
    onChange: (v) => sky.setAtmosphere({ aerialPerspectiveMaxDistanceKm: v }),
  })
  apFolder.addDivider()
  apFolder.addToggle({
    title: 'HDR 镜头泛光 (Bloom)',
    active: bloomEnabled,
    activeLabel: '开启',
    inactiveLabel: '关闭',
    onChange: (active) => {
      bloomEnabled = active
      bloomPass.strength.value = active ? lastBloomStrength : 0
    },
  })
  apFolder.addSlider({
    label: '泛光强度',
    min: 0.0,
    max: 0.5,
    step: 0.01,
    value: lastBloomStrength,
    format: (v) => v.toFixed(2),
    onChange: (v) => {
      lastBloomStrength = v
      if (bloomEnabled) bloomPass.strength.value = v
    },
  })

  const skyControls = attachSkyControls(panel, sky, {
    initialPreset: 'goldenHour',
    maxAltitudeKm: 15,
    collapsed: true,
  })

  const renderSettings = attachRenderSettings(panel, {
    renderer,
    scene,
    camera,
    controls,
    sky,
    collapsed: true,
    storageKey: 'tds.renderSettings.ap.v1',
  })

  const clock = new Clock()
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.1)
    skyControls.tick(dt)
    renderSettings.tick(dt)

    controls.update()
    sky.followCamera(camera.position)
    sky.update(renderer, scene, apEnabled ? camera : undefined)

    postProcessing.render()
  })
}

void init()
