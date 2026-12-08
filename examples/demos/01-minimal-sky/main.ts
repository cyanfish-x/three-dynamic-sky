import {
  ACESFilmicToneMapping,
  Clock,
  HalfFloatType,
  Mesh,
  PerspectiveCamera,
  RGFormat,
  Scene,
  SphereGeometry,
  UnsignedByteType,
} from 'three'
import {
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  PostProcessing,
  WebGPURenderer,
} from 'three/webgpu'
import {
  add,
  diffuseColor,
  float,
  metalness,
  min,
  mix,
  mrt,
  normalView,
  output,
  pass,
  roughness,
  select,
  smoothstep,
  uniform,
  vec2,
  vec3,
  vec4,
  velocity,
} from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { ssgi } from 'three/addons/tsl/display/SSGINode.js'
import { ssr } from 'three/addons/tsl/display/SSRNode.js'
import { traa } from 'three/addons/tsl/display/TRAANode.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { DynamicSky, SKY_PRESETS } from 'three-dynamic-sky'
import { GlassPanel, createHintBar, createTitleOverlay } from '../../shared/ui/index.js'
import { attachRenderSettings, attachSkyControls } from '../../shared/debug/index.js'
import { createUETemplateTerrain } from '../../shared/world/ueTemplateTerrain.js'

async function init(): Promise<void> {
  const container = document.getElementById('canvas-container')!

  // MSAA disabled when TRAA (Temporal Reprojection Anti-Aliasing) is active
  const renderer = new WebGPURenderer({ antialias: false })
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
  matteSphere.position.set(-5.7, sphereY, 0)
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
  mirrorSphere.position.set(-1.9, sphereY, 0)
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
  satinMetalSphere.position.set(1.9, sphereY, 0)
  satinMetalSphere.castShadow = true
  satinMetalSphere.receiveShadow = true
  scene.add(satinMetalSphere)

  const glassSphere = new Mesh(
    sphereGeo,
    new MeshPhysicalNodeMaterial({
      color: 0xffffff,
      roughness: 0.03,
      metalness: 0.0,
      transmission: 1.0,
      ior: 1.5,
      thickness: 2.4,
      attenuationColor: 0xeef6ff,
      attenuationDistance: 12,
      envMapIntensity: 1.25,
    }),
  )
  glassSphere.position.set(5.7, sphereY, 0)
  glassSphere.castShadow = true
  glassSphere.receiveShadow = true
  scene.add(glassSphere)

  // WebGPU + TSL Post-Processing: MRT Scene Pass -> SSGI + SSR -> Aerial Perspective -> TRAA -> Bloom
  // Pack 5 MRT attachments strictly into WebGPU's 32-byte limit:
  // output(8B) + normal(8B) + velocity(4B RG16F) + diffuseColor(4B) + metalrough(2B RG8) = 26 bytes.
  sky.setAtmosphere({
    aerialPerspectiveScale: 1.0,
    aerialPerspectiveMaxDistanceKm: 16,
    groundAlbedo: [0.36, 0.28, 0.2],
  })
  const postProcessing = new PostProcessing(renderer)
  const scenePass = pass(scene, camera)
  scenePass.setMRT(
    mrt({
      output,
      diffuseColor,
      normal: normalView,
      metalrough: vec2(metalness, roughness),
      velocity,
    }),
  )
  scenePass.getTexture('normal').type = HalfFloatType
  scenePass.getTexture('diffuseColor').type = UnsignedByteType
  const metalRoughTex = scenePass.getTexture('metalrough')
  metalRoughTex.format = RGFormat
  metalRoughTex.type = UnsignedByteType
  const velocityTex = scenePass.getTexture('velocity')
  velocityTex.format = RGFormat
  velocityTex.type = HalfFloatType

  const scenePassColor = scenePass.getTextureNode('output')
  const scenePassDiffuse = scenePass.getTextureNode('diffuseColor')
  const scenePassDepth = scenePass.getTextureNode('depth')
  const scenePassNormal = scenePass.getTextureNode('normal')
  const scenePassMetalRough = scenePass.getTextureNode('metalrough')
  const scenePassVelocity = scenePass.getTextureNode('velocity')
  const linearDepthNode = scenePass.getLinearDepthNode()

  // Native Three.js WebGPU SSGI (indirect bounce + sky AO) & SSR (real-time floor reflections)
  const ssgiPass = ssgi(scenePassColor, scenePassDepth, scenePassNormal, camera)
  ssgiPass.sliceCount.value = 2
  ssgiPass.stepCount.value = 10
  ssgiPass.radius.value = 4.5
  ssgiPass.aoIntensity.value = 1.0
  ssgiPass.giIntensity.value = 1.6
  ssgiPass.useTemporalFiltering = true

  const ssrPass = ssr(
    scenePassColor,
    scenePassDepth,
    scenePassNormal,
    scenePassMetalRough.r,
    scenePassMetalRough.g,
    camera,
  )
  ssrPass.maxDistance.value = 28
  ssrPass.thickness.value = 0.25
  ssrPass.opacity.value = 1.0

  const uSsgiEnabled = uniform(1.0)
  const uSsrEnabled = uniform(1.0)
  let ssgiEnabled = true
  let ssrEnabled = true

  const apHandle = sky.createAerialPerspectiveNode(scenePass)
  const isGeometry = float(linearDepthNode).lessThan(0.9995)

  // Composite SSGI (AO + indirect bounce) & premultiplied SSR onto finite geometry only.
  // Note: Three.js SSRNode outputs vec4(reflectColor * opacity * metalness, hitAlpha),
  // so dielectric surfaces (low metalness) must attenuate base color by metalness * hitAlpha
  // rather than raw hitAlpha (which would otherwise turn low-metalness floors pitch black).
  const apRgb = apHandle.outputNode.rgb
  // Physically, pure metals (metalness = 1) have 0 diffuse albedo; weighting SSGI by
  // (1 - metalness) and clamping extreme HDR fireflies removes white sparkling noise on metals.
  const diffuseWeight = float(1.0).sub(scenePassMetalRough.r)
  const clampedGi = min(ssgiPass.rgb, vec3(1.5))
  const ssgiRgb = apRgb.mul(ssgiPass.a).add(scenePassDiffuse.rgb.mul(diffuseWeight).mul(clampedGi))
  const withSsgi = mix(apRgb, ssgiRgb, select(isGeometry, uSsgiEnabled, float(0.0)))
  // Roughness cutoff (matching UE5 SSR MaxRoughness): skip sharp SSR on matte surfaces (> 0.45)
  const ssrRoughFade = smoothstep(float(0.45), float(0.22), scenePassMetalRough.g)
  const ssrHit = ssrPass.a.mul(ssrRoughFade).mul(select(isGeometry, uSsrEnabled, float(0.0)))
  const withSsr = withSsgi
    .mul(float(1.0).sub(scenePassMetalRough.r.mul(ssrHit)))
    .add(ssrPass.rgb.mul(ssrHit))
  const composedScene = vec4(withSsr, apHandle.outputNode.a)
  const traaPass = traa(composedScene, scenePassDepth, scenePassVelocity, camera)

  // TODO(three-upgrade): Remove this setViewOffset monkey-patch and restore native TRAANode
  // once Three.js is upgraded past r184 (already resolved on upstream dev).
  // Workaround: Three.js r184's camera.setViewOffset() disables WebGPU CSM shadows;
  // applying equivalent Halton subpixel jitter directly to projectionMatrix[8/9]
  // preserves shadows while keeping unjittered projection matrices synced for VelocityNode.
  const halton = (idx: number, base: number) => {
    let f = 1
    let r = 0
    let i = idx
    while (i > 0) {
      f /= base
      r += f * (i % base)
      i = Math.floor(i / base)
    }
    return r
  }
  const haltonOffsets = Array.from({ length: 32 }, (_, i) => [halton(i + 1, 2), halton(i + 1, 3)])
  const traaInternal = traaPass as unknown as {
    setViewOffset: (w: number, h: number) => void
    _originalProjectionMatrix: typeof camera.projectionMatrix
    _velocityNode: { setProjectionMatrix: (m: typeof camera.projectionMatrix) => void }
    _jitterIndex: number
  }
  traaInternal.setViewOffset = (w: number, h: number) => {
    camera.updateProjectionMatrix()
    traaInternal._originalProjectionMatrix.copy(camera.projectionMatrix)
    traaInternal._velocityNode.setProjectionMatrix(traaInternal._originalProjectionMatrix)
    const [jx, jy] = haltonOffsets[traaInternal._jitterIndex % haltonOffsets.length]
    camera.projectionMatrix.elements[8] += (2 * (jx - 0.5)) / Math.max(1, w)
    camera.projectionMatrix.elements[9] -= (2 * (jy - 0.5)) / Math.max(1, h)
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  }

  const traaNode = traaPass as unknown as ReturnType<typeof vec4>

  const bloomPass = bloom(traaNode, 0.09, 0.45, 1.4)
  let bloomEnabled = true
  let apEnabled = true
  postProcessing.outputNode = add(traaNode, bloomPass)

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

  const postFolder = panel.addFolder('后处理与画面增强', { collapsed: true })
  postFolder.addToggle({
    title: '全局光照与遮蔽 (SSGI + AO)',
    description: '屏幕空间间接光反弹与球底天光遮蔽',
    active: ssgiEnabled,
    activeLabel: '开启',
    inactiveLabel: '关闭',
    onChange: (active) => {
      ssgiEnabled = active
      uSsgiEnabled.value = active ? 1.0 : 0.0
    },
  })
  postFolder.addToggle({
    title: '屏幕空间反射 (SSR)',
    description: '金属球与光滑表面实时反射地面与远山',
    active: ssrEnabled,
    activeLabel: '开启',
    inactiveLabel: '关闭',
    onChange: (active) => {
      ssrEnabled = active
      uSsrEnabled.value = active ? 1.0 : 0.0
    },
  })
  postFolder.addDivider()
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
