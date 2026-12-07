import {
  ACESFilmicToneMapping,
  Clock,
  Mesh,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
} from 'three'
import { MeshStandardNodeMaterial, PostProcessing, WebGPURenderer } from 'three/webgpu'
import { pass } from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { DynamicSky, SKY_PRESETS } from 'three-dynamic-sky'
import { GlassPanel, createHintBar, createTitleOverlay } from '../../shared/ui/index.js'
import { attachRenderSettings, attachSkyControls } from '../../shared/debug/index.js'
import { createUETemplateTerrain } from '../../shared/world/ueTemplateTerrain.js'

async function init(): Promise<void> {
  const container = document.getElementById('canvas-container')!

  const renderer = new WebGPURenderer({ antialias: true })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.0
  renderer.shadowMap.enabled = true
  container.appendChild(renderer.domElement)
  await renderer.init()

  const scene = new Scene()
  const camera = new PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 10000)
  camera.position.set(0, 4.2, 18)

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.target.set(0, 2.2, 0)
  controls.maxPolarAngle = Math.PI * 0.495

  // Dynamic Sky (WebGPU + TSL)
  const sky = new DynamicSky({
    timeOfDay: SKY_PRESETS.dawn.timeOfDay,
    latitude: 27.7,
    dayOfYear: 172,
    atmosphere: SKY_PRESETS.dawn.atmosphere,
  })
  scene.add(sky)

  if (sky.lightRig) {
    sky.lightRig.setLightDistance(700)
    sky.setTimeOfDay(sky.currentTimeOfDay)
  }

  // UE5-style square-cropped Open World basin terrain with TSL WorldGrid material
  const terrain = createUETemplateTerrain({ size: 1600, segments: 280, maxHeight: 125, tileSize: 1.2 })
  scene.add(terrain)

  // 3-sphere PBR calibration lineup floating cleanly above the flat basin plaza
  const sphereGeo = new SphereGeometry(1.45, 64, 48)
  const sphereY = 2.6

  const matteSphere = new Mesh(
    sphereGeo,
    new MeshStandardNodeMaterial({ color: 0xeae7e1, roughness: 0.9, metalness: 0.0 }),
  )
  matteSphere.position.set(-3.8, sphereY, 0)
  matteSphere.castShadow = true
  matteSphere.receiveShadow = true
  scene.add(matteSphere)

  const mirrorSphere = new Mesh(
    sphereGeo,
    new MeshStandardNodeMaterial({
      color: 0xffffff,
      roughness: 0.02,
      metalness: 1.0,
      envMapIntensity: 1.2,
    }),
  )
  mirrorSphere.position.set(0, sphereY, 0)
  mirrorSphere.castShadow = true
  mirrorSphere.receiveShadow = true
  scene.add(mirrorSphere)

  const satinMetalSphere = new Mesh(
    sphereGeo,
    new MeshStandardNodeMaterial({
      color: 0xf2ece2,
      roughness: 0.28,
      metalness: 0.95,
      envMapIntensity: 1.1,
    }),
  )
  satinMetalSphere.position.set(3.8, sphereY, 0)
  satinMetalSphere.castShadow = true
  satinMetalSphere.receiveShadow = true
  scene.add(satinMetalSphere)

  // WebGPU + TSL Post-Processing: Aerial Perspective (LUT #4, 1:1 physical scale) + restrained HDR Bloom
  sky.setAtmosphere({ aerialPerspectiveScale: 1.0, aerialPerspectiveMaxDistanceKm: 16 })
  const postProcessing = new PostProcessing(renderer)
  const scenePass = pass(scene, camera)
  const apHandle = sky.createAerialPerspectiveNode(scenePass)
  const bloomPass = bloom(apHandle.outputNode, 0.09, 0.45, 1.4)
  let bloomEnabled = true
  let apEnabled = true
  postProcessing.outputNode = apHandle.outputNode.add(bloomPass)

  // Shared twilight glassmorphism UI + debug folders
  createTitleOverlay({
    title: ['破晓', '动态天空'],
    subtitle: 'THREE-DYNAMIC-SKY · WEBGPU + TSL',
  })
  createHintBar('拖拽旋转视角 · 滚轮缩放 · 右上角调节天空、画质、相机与线框')

  const panel = new GlassPanel({ title: '场景调试' })

  const skyControls = attachSkyControls(panel, sky, {
    initialPreset: 'dawn',
    maxAltitudeKm: 45,
  })

  const postFolder = panel.addFolder('后处理与空气透视', { collapsed: true })
  postFolder.addToggle({
    title: '空气透视 (Aerial Perspective)',
    description: 'Hillaire 第 4 张 32³ Froxel LUT',
    active: apEnabled,
    activeLabel: '开启',
    inactiveLabel: '关闭',
    onChange: (active) => {
      apEnabled = active
      apHandle.setEnabled(active)
    },
  })
  postFolder.addSlider({
    label: '空气透视倍率',
    min: 0.2,
    max: 8.0,
    step: 0.1,
    value: sky.getState().atmosphere.aerialPerspectiveScale,
    format: (v) => `${v.toFixed(1)}×`,
    onChange: (v) => sky.setAtmosphere({ aerialPerspectiveScale: v }),
  })
  postFolder.addDivider()
  let lastBloomStrength = bloomPass.strength.value
  postFolder.addToggle({
    title: 'HDR 镜头泛光 (Bloom)',
    description: '模拟真实太阳眩光与地面高光辉光',
    active: bloomEnabled,
    activeLabel: '开启',
    inactiveLabel: '关闭',
    onChange: (active) => {
      bloomEnabled = active
      bloomPass.strength.value = active ? lastBloomStrength : 0
    },
  })
  postFolder.addSlider({
    label: '泛光强度',
    min: 0.0,
    max: 0.6,
    step: 0.01,
    value: lastBloomStrength,
    format: (v) => v.toFixed(2),
    onChange: (v) => {
      lastBloomStrength = v
      if (bloomEnabled) bloomPass.strength.value = v
    },
  })
  postFolder.addSlider({
    label: '泛光阈值',
    min: 0.5,
    max: 3.0,
    step: 0.05,
    value: bloomPass.threshold.value,
    format: (v) => v.toFixed(2),
    onChange: (v) => {
      bloomPass.threshold.value = v
    },
  })

  const renderSettings = attachRenderSettings(panel, {
    renderer,
    scene,
    camera,
    controls,
    sky,
    collapsed: true,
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
