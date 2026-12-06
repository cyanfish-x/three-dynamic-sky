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
import { DynamicSky, SKY_PRESETS, type SkyPresetName } from 'three-dynamic-sky'
import { GlassPanel, createHintBar, createTitleOverlay } from '../../shared/ui/index.js'
import { createUETemplateTerrain } from '../../shared/world/ueTemplateTerrain.js'

function formatHours(hours: number): string {
  const normalized = ((hours % 24) + 24) % 24
  const h = Math.floor(normalized)
  const m = Math.floor((normalized - h) * 60)
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

async function init(): Promise<void> {
  const container = document.getElementById('canvas-container')!

  const renderer = new WebGPURenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(window.innerWidth, window.innerHeight)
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

  // SkyLightRig now uses WebGPU 4-cascade CSMShadowNode automatically for crisp near & far shadows
  if (sky.lightRig) {
    sky.lightRig.setLightDistance(420)
    sky.setTimeOfDay(sky.getState().timeOfDay)
  }

  // UE5-style basin terrain with TSL WorldGrid checkerboard material
  const terrain = createUETemplateTerrain({ size: 720, segments: 220, maxHeight: 54, tileSize: 2.0 })
  scene.add(terrain)

  // 3-sphere PBR calibration lineup floating cleanly above the flat basin plaza
  const sphereGeo = new SphereGeometry(1.45, 64, 48)
  const sphereY = 2.6

  const matteSphere = new Mesh(
    sphereGeo,
    new MeshStandardNodeMaterial({
      color: 0xeae7e1,
      roughness: 0.9,
      metalness: 0.0,
    }),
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

  // WebGPU + TSL HDR Bloom post-processing (UE5-like solar veiling glare & ground specular glow)
  const postProcessing = new PostProcessing(renderer)
  const scenePass = pass(scene, camera)
  const scenePassColor = scenePass.getTextureNode('output')
  const bloomPass = bloom(scenePassColor, 0.28, 0.55, 1.0)
  postProcessing.outputNode = scenePassColor.add(bloomPass)
  let bloomEnabled = true

  // Custom twilight glassmorphism UI
  createTitleOverlay({
    title: ['破晓', '动态天空'],
    subtitle: 'THREE-DYNAMIC-SKY · WEBGPU + TSL',
  })
  createHintBar('拖拽旋转视角 · 滚轮缩放 · 右上角切换时段与大气参数')

  const panel = new GlassPanel({ title: '天空调节' })

  let autoCycle = false
  const presetItems: { value: SkyPresetName; label: string }[] = [
    { value: 'dawn', label: '破晓' },
    { value: 'noon', label: '晴午' },
    { value: 'goldenHour', label: '黄金时刻' },
    { value: 'twilight', label: '蓝调暮色' },
    { value: 'night', label: '星夜' },
    { value: 'hazy', label: '薄雾阴晴' },
  ]

  let timeSlider!: ReturnType<GlassPanel['addSlider']>
  let turbiditySlider!: ReturnType<GlassPanel['addSlider']>
  let rayleighSlider!: ReturnType<GlassPanel['addSlider']>
  let ozoneSlider!: ReturnType<GlassPanel['addSlider']>
  let exposureSlider!: ReturnType<GlassPanel['addSlider']>

  panel.addPresets('时段预设', presetItems, 'dawn', (presetName) => {
    sky.applyPreset(presetName)
    const state = sky.getState()
    timeSlider.setValue(state.timeOfDay)
    turbiditySlider.setValue(state.atmosphere.turbidity)
    rayleighSlider.setValue(state.atmosphere.rayleigh)
    ozoneSlider.setValue(state.atmosphere.ozone)
    exposureSlider.setValue(state.atmosphere.exposure)
  })

  panel.addDivider()

  timeSlider = panel.addSlider({
    label: '当地时间',
    min: 0,
    max: 24,
    step: 0.05,
    value: sky.getState().timeOfDay,
    format: formatHours,
    onChange: (v) => sky.setTimeOfDay(v),
  })

  turbiditySlider = panel.addSlider({
    label: '大气浊度',
    min: 0.4,
    max: 8.0,
    step: 0.05,
    value: sky.getState().atmosphere.turbidity,
    format: (v) => v.toFixed(2),
    onChange: (v) => sky.setAtmosphere({ turbidity: v }),
  })

  rayleighSlider = panel.addSlider({
    label: '瑞利散射',
    min: 0.3,
    max: 3.0,
    step: 0.05,
    value: sky.getState().atmosphere.rayleigh,
    format: (v) => v.toFixed(2),
    onChange: (v) => sky.setAtmosphere({ rayleigh: v }),
  })

  ozoneSlider = panel.addSlider({
    label: '臭氧吸收',
    min: 0.0,
    max: 3.0,
    step: 0.05,
    value: sky.getState().atmosphere.ozone,
    format: (v) => v.toFixed(2),
    onChange: (v) => sky.setAtmosphere({ ozone: v }),
  })

  exposureSlider = panel.addSlider({
    label: '天空曝光',
    min: 0.4,
    max: 2.2,
    step: 0.02,
    value: sky.getState().atmosphere.exposure,
    format: (v) => v.toFixed(2),
    onChange: (v) => sky.setAtmosphere({ exposure: v }),
  })

  panel.addSlider({
    label: '观察海拔',
    min: 0.05,
    max: 45,
    step: 0.05,
    value: sky.getState().atmosphere.cameraAltitudeKm,
    format: (v) => `${v.toFixed(2)} km`,
    onChange: (v) => sky.setCameraAltitude(v),
  })

  panel.addDivider()

  panel.addToggle({
    title: '昼夜时间流逝',
    description: '平滑演示 24 小时太阳与光照变化',
    active: autoCycle,
    activeLabel: '流逝中',
    inactiveLabel: '已暂停',
    onChange: (active) => {
      autoCycle = active
    },
  })

  panel.addDivider()

  panel.addToggle({
    title: 'HDR 镜头泛光 (Bloom)',
    description: '模拟真实太阳眩光与地面高光辉光',
    active: bloomEnabled,
    activeLabel: '开启',
    inactiveLabel: '关闭',
    onChange: (active) => {
      bloomEnabled = active
    },
  })

  panel.addSlider({
    label: '泛光强度',
    min: 0.0,
    max: 1.2,
    step: 0.02,
    value: bloomPass.strength.value,
    format: (v) => v.toFixed(2),
    onChange: (v) => {
      bloomPass.strength.value = v
    },
  })

  panel.addDivider()

  const backendName = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend
    ? 'WebGPU'
    : 'WebGL2 Fallback'
  panel.addReadout('渲染后端', backendName)
  const elevReadout = panel.addReadout('太阳高度角', '0.0°')

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
    sky.lightRig?.updateShadowFrustums()
    renderer.setSize(window.innerWidth, window.innerHeight)
  })

  const clock = new Clock()
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.1)
    if (autoCycle) {
      sky.advanceTime(dt * 0.45)
      timeSlider.setValue(sky.currentTimeOfDay)
    }

    controls.update()
    sky.followCamera(camera.position)
    sky.update(renderer, scene)

    const elevDeg = (sky.solarElevation * 180) / Math.PI
    elevReadout.setValue(`${elevDeg.toFixed(1)}°`)

    if (bloomEnabled) {
      postProcessing.render()
    } else {
      renderer.render(scene, camera)
    }
  })
}

void init()
