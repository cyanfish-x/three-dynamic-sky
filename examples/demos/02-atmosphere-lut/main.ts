import {
  ACESFilmicToneMapping,
  Clock,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
} from 'three'
import { MeshBasicNodeMaterial, WebGPURenderer } from 'three/webgpu'
import { float, texture, uv, vec2 } from 'three/tsl'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { DynamicSky, SKY_PRESETS, type SkyPresetName } from 'three-dynamic-sky'
import { GlassPanel, createHintBar, createTitleOverlay } from '../../shared/ui/index.js'

function formatHours(hours: number): string {
  const normalized = ((hours % 24) + 24) % 24
  const h = Math.floor(normalized)
  const m = Math.floor((normalized - h) * 60)
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

interface LutPreviewSpec {
  label: string
  width: number
  height: number
  gain: number
}

async function init(): Promise<void> {
  const container = document.getElementById('canvas-container')!
  const labelsEl = document.getElementById('lut-labels')!

  const renderer = new WebGPURenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.setSize(window.innerWidth, window.innerHeight)
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.0
  container.appendChild(renderer.domElement)
  await renderer.init()

  const scene = new Scene()
  const camera = new PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.1, 10000)
  camera.position.set(0, 2, 10)

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.target.set(0, 2.5, 0)

  const sky = new DynamicSky({
    timeOfDay: SKY_PRESETS.goldenHour.timeOfDay,
    latitude: 27.7,
    dayOfYear: 172,
    atmosphere: SKY_PRESETS.goldenHour.atmosphere,
  })
  scene.add(sky)

  // HUD overlay scene to visualize all 3 live Hillaire LUTs directly on GPU
  const hudScene = new Scene()
  const hudCamera = new OrthographicCamera(0, window.innerWidth, window.innerHeight, 0, -1, 1)

  const lutSpecs: LutPreviewSpec[] = [
    { label: '1. Transmittance (256×64)', width: 224, height: 84, gain: 1.0 },
    { label: '2. Multi-Scattering (32×32)', width: 112, height: 84, gain: 3.0 },
    { label: '3. Sky-View (192×108)', width: 184, height: 84, gain: 1.0 },
  ]
  const lutTextures = [sky.luts.transmittance, sky.luts.multiScattering, sky.luts.skyView]
  const hudMeshes: Mesh[] = []

  const marginLeft = 24
  const marginBottom = 24
  const gap = 14
  const captionHeight = 24

  lutSpecs.forEach((spec, idx) => {
    const mat = new MeshBasicNodeMaterial({ depthTest: false, depthWrite: false })
    const previewUv = vec2(uv().x, float(1.0).sub(uv().y))
    mat.colorNode = texture(lutTextures[idx], previewUv).rgb.mul(spec.gain)

    const mesh = new Mesh(new PlaneGeometry(spec.width, spec.height), mat)
    hudScene.add(mesh)
    hudMeshes.push(mesh)

    const frame = document.createElement('div')
    frame.className = 'lut-frame'
    frame.style.width = `${spec.width}px`
    frame.style.height = `${spec.height + captionHeight}px`
    const caption = document.createElement('div')
    caption.className = 'lut-caption'
    caption.textContent = spec.label
    frame.appendChild(caption)
    labelsEl.appendChild(frame)
  })

  function layoutHud(): void {
    hudCamera.right = window.innerWidth
    hudCamera.top = window.innerHeight
    hudCamera.updateProjectionMatrix()

    let cursorX = marginLeft
    lutSpecs.forEach((spec, idx) => {
      const mesh = hudMeshes[idx]
      mesh.position.set(
        cursorX + spec.width * 0.5,
        marginBottom + captionHeight + spec.height * 0.5,
        0,
      )
      cursorX += spec.width + gap
    })
  }
  layoutHud()

  // Custom twilight glassmorphism UI
  createTitleOverlay({
    title: ['物理大气', 'LUT 调试台'],
    subtitle: 'HILLAIRE (2020) · 3 REAL-TIME LUTS',
  })
  createHintBar('左下角实时显示 3 张 GPU LUT 纹理 · 拖动参数观察物理响应')

  const panel = new GlassPanel({ title: 'LUT 参数' })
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

  panel.addPresets('时段预设', presetItems, 'goldenHour', (presetName) => {
    sky.applyPreset(presetName)
    const state = sky.getState()
    timeSlider.setValue(state.timeOfDay)
    turbiditySlider.setValue(state.atmosphere.turbidity)
    rayleighSlider.setValue(state.atmosphere.rayleigh)
    ozoneSlider.setValue(state.atmosphere.ozone)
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
    label: '米氏浊度',
    min: 0.4,
    max: 8.0,
    step: 0.05,
    value: sky.getState().atmosphere.turbidity,
    format: (v) => v.toFixed(2),
    onChange: (v) => sky.setAtmosphere({ turbidity: v }),
  })

  rayleighSlider = panel.addSlider({
    label: '瑞利散射',
    min: 0.2,
    max: 3.0,
    step: 0.05,
    value: sky.getState().atmosphere.rayleigh,
    format: (v) => v.toFixed(2),
    onChange: (v) => sky.setAtmosphere({ rayleigh: v }),
  })

  ozoneSlider = panel.addSlider({
    label: '臭氧吸收',
    min: 0.0,
    max: 3.5,
    step: 0.05,
    value: sky.getState().atmosphere.ozone,
    format: (v) => v.toFixed(2),
    onChange: (v) => sky.setAtmosphere({ ozone: v }),
  })

  panel.addSlider({
    label: '相机海拔',
    min: 0.05,
    max: 80.0,
    step: 0.1,
    value: sky.getState().atmosphere.cameraAltitudeKm,
    format: (v) => `${v.toFixed(1)} km`,
    onChange: (v) => sky.setCameraAltitude(v),
  })

  panel.addDivider()

  panel.addToggle({
    title: '昼夜时间流逝',
    description: '观察 Sky-View LUT 随太阳高度实时演变',
    active: autoCycle,
    activeLabel: '流逝中',
    inactiveLabel: '已暂停',
    onChange: (active) => {
      autoCycle = active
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
    renderer.setSize(window.innerWidth, window.innerHeight)
    layoutHud()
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
    sky.update(renderer)

    const elevDeg = (sky.solarElevation * 180) / Math.PI
    elevReadout.setValue(`${elevDeg.toFixed(1)}°`)

    renderer.autoClear = true
    renderer.render(scene, camera)
    renderer.autoClear = false
    renderer.render(hudScene, hudCamera)
    renderer.autoClear = true
  })
}

void init()
