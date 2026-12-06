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
import { DynamicSky, SKY_PRESETS } from 'three-dynamic-sky'
import { GlassPanel, createHintBar, createTitleOverlay } from '../../shared/ui/index.js'
import { attachRenderSettings, attachSkyControls } from '../../shared/debug/index.js'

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

  createTitleOverlay({
    title: ['物理大气', 'LUT 调试台'],
    subtitle: 'HILLAIRE (2020) · 3 REAL-TIME LUTS',
  })
  createHintBar('左下角实时显示 3 张 GPU LUT 纹理 · 拖动参数观察物理响应')

  const panel = new GlassPanel({ title: 'LUT 调试' })

  const skyControls = attachSkyControls(panel, sky, {
    title: 'LUT 参数',
    initialPreset: 'goldenHour',
    maxAltitudeKm: 80,
  })

  const renderSettings = attachRenderSettings(panel, {
    renderer,
    scene,
    camera,
    controls,
    sky,
    collapsed: true,
    onResize: layoutHud,
  })

  const clock = new Clock()
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.1)
    skyControls.tick(dt)
    renderSettings.tick(dt)

    controls.update()
    sky.followCamera(camera.position)
    sky.update(renderer)

    renderer.autoClear = true
    renderer.render(scene, camera)
    renderer.autoClear = false
    renderer.render(hudScene, hudCamera)
    renderer.autoClear = true
  })
}

void init()
