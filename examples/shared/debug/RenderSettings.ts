import {
  ACESFilmicToneMapping,
  AgXToneMapping,
  Mesh,
  NeutralToneMapping,
  NoToneMapping,
  type PerspectiveCamera,
  type Scene,
  type ToneMapping,
  Vector3,
} from 'three'
import type { WebGPURenderer } from 'three/webgpu'
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { DynamicSky } from 'three-dynamic-sky'
import type { GlassPanel } from '../ui/index.js'

type ResolutionPreset = '0.5' | '0.75' | '1.0' | '2.0'
type ToneMappingPreset = 'aces' | 'agx' | 'neutral' | 'none'

interface PersistedRenderSettings {
  pixelRatio: ResolutionPreset
  toneMapping: ToneMappingPreset
  toneMappingExposure: number
  shadows: boolean
  wireframe: boolean
  fov: number
}

const TONE_MAPPING_MAP: Record<ToneMappingPreset, ToneMapping> = {
  aces: ACESFilmicToneMapping,
  agx: AgXToneMapping,
  neutral: NeutralToneMapping,
  none: NoToneMapping,
}

export interface RenderSettingsOptions {
  renderer: WebGPURenderer
  scene: Scene
  camera: PerspectiveCamera
  controls?: OrbitControls
  sky?: DynamicSky
  /** Storage key for persisting debug settings across reloads. Pass null to disable. */
  storageKey?: string | null
  /** Whether the Render & Camera folders start collapsed. Defaults to true. */
  collapsed?: boolean
  /** Optional callback invoked after resize/resolution updates (e.g. HUD relayout). */
  onResize?: () => void
}

export interface RenderSettingsHandle {
  /** Call once per frame with frame delta seconds to update FPS/ms readout. */
  tick(dtSeconds: number): void
  /** Apply current viewport size & pixel ratio (also bound to window resize). */
  handleResize(): void
  /** Clean up window listeners. */
  dispose(): void
}

function loadSettings(key: string | null): Partial<PersistedRenderSettings> {
  if (!key || typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return {}
    return JSON.parse(raw) as Partial<PersistedRenderSettings>
  } catch {
    return {}
  }
}

function saveSettings(key: string | null, data: PersistedRenderSettings): void {
  if (!key || typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify(data))
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function setSceneWireframe(scene: Scene, enabled: boolean): void {
  scene.traverse((obj) => {
    if (!(obj instanceof Mesh)) return
    if (obj.name === 'DynamicSkyDome' || obj.name === 'DynamicStarfield') return
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
    for (const mat of mats) {
      if (mat && 'wireframe' in mat) {
        ;(mat as { wireframe: boolean }).wireframe = enabled
      }
    }
  })
}

/**
 * Attach reusable rendering, quality, wireframe, camera, and telemetry controls
 * to any GlassPanel across examples and future showcase demos.
 */
export function attachRenderSettings(
  panel: GlassPanel,
  options: RenderSettingsOptions,
): RenderSettingsHandle {
  const { renderer, scene, camera, controls, sky, onResize } = options
  const storageKey = options.storageKey === undefined ? 'tds.renderSettings.v1' : options.storageKey
  const startCollapsed = options.collapsed ?? true

  const initialCameraPos = camera.position.clone()
  const initialTarget = controls ? controls.target.clone() : new Vector3()
  const initialFov = camera.fov

  const defaultDpr: ResolutionPreset =
    typeof window !== 'undefined' && window.devicePixelRatio >= 1.75 ? '2.0' : '1.0'

  const saved = loadSettings(storageKey)
  const state: PersistedRenderSettings = {
    pixelRatio:
      saved.pixelRatio === '0.5' ||
      saved.pixelRatio === '0.75' ||
      saved.pixelRatio === '1.0' ||
      saved.pixelRatio === '2.0'
        ? saved.pixelRatio
        : defaultDpr,
    toneMapping:
      saved.toneMapping && saved.toneMapping in TONE_MAPPING_MAP ? saved.toneMapping : 'aces',
    toneMappingExposure:
      typeof saved.toneMappingExposure === 'number'
        ? Math.max(0.3, Math.min(2.5, saved.toneMappingExposure))
        : renderer.toneMappingExposure,
    shadows: typeof saved.shadows === 'boolean' ? saved.shadows : renderer.shadowMap.enabled,
    wireframe: typeof saved.wireframe === 'boolean' ? saved.wireframe : false,
    fov: typeof saved.fov === 'number' ? Math.max(25, Math.min(95, saved.fov)) : initialFov,
  }

  // --- Folder: Rendering & Quality ---
  const renderFolder = panel.addFolder('渲染与画质', { collapsed: startCollapsed })

  const applyResolution = (preset: ResolutionPreset) => {
    state.pixelRatio = preset
    const dpr = Number(preset)
    renderer.setPixelRatio(dpr)
    renderer.setSize(window.innerWidth, window.innerHeight)
    updateResolutionReadout()
    onResize?.()
    saveSettings(storageKey, state)
  }

  const applyToneMapping = (preset: ToneMappingPreset) => {
    state.toneMapping = preset
    renderer.toneMapping = TONE_MAPPING_MAP[preset]
    saveSettings(storageKey, state)
  }

  const applyShadows = (enabled: boolean) => {
    state.shadows = enabled
    renderer.shadowMap.enabled = enabled
    if (sky?.lightRig) {
      sky.lightRig.sunLight.castShadow = enabled
    }
    saveSettings(storageKey, state)
  }

  const applyWireframe = (enabled: boolean) => {
    state.wireframe = enabled
    setSceneWireframe(scene, enabled)
    saveSettings(storageKey, state)
  }

  renderFolder.addPresets<ResolutionPreset>(
    '渲染分辨率倍率',
    [
      { value: '0.5', label: '0.5×' },
      { value: '0.75', label: '0.75×' },
      { value: '1.0', label: '1.0×' },
      { value: '2.0', label: '2.0×' },
    ],
    state.pixelRatio,
    applyResolution,
    4,
  )

  renderFolder.addDivider()

  renderFolder.addPresets<ToneMappingPreset>(
    '色调映射 (ToneMapping)',
    [
      { value: 'aces', label: 'ACES' },
      { value: 'agx', label: 'AgX' },
      { value: 'neutral', label: 'Neutral' },
      { value: 'none', label: 'None' },
    ],
    state.toneMapping,
    applyToneMapping,
    4,
  )

  renderFolder.addSlider({
    label: '渲染器曝光',
    min: 0.4,
    max: 2.0,
    step: 0.02,
    value: state.toneMappingExposure,
    format: (v) => v.toFixed(2),
    onChange: (v) => {
      state.toneMappingExposure = v
      renderer.toneMappingExposure = v
      saveSettings(storageKey, state)
    },
  })

  renderFolder.addDivider()

  renderFolder.addToggle({
    title: '太阳级联阴影',
    description: '开关 Shadow Map 便于评估阴影性能开销',
    active: state.shadows,
    activeLabel: '开启',
    inactiveLabel: '关闭',
    onChange: applyShadows,
  })

  renderFolder.addDivider()

  renderFolder.addToggle({
    title: '线框模式 (Wireframe)',
    description: '检视地形与模型网格密度（自动排除天空）',
    active: state.wireframe,
    activeLabel: '开启',
    inactiveLabel: '关闭',
    onChange: applyWireframe,
  })

  // --- Folder: Camera ---
  const cameraFolder = panel.addFolder('相机与视角', { collapsed: startCollapsed })

  const fovSlider = cameraFolder.addSlider({
    label: '垂直视场角 (FOV)',
    min: 25,
    max: 95,
    step: 1,
    value: state.fov,
    format: (v) => `${v.toFixed(0)}°`,
    onChange: (v) => {
      state.fov = v
      camera.fov = v
      camera.updateProjectionMatrix()
      sky?.lightRig?.updateShadowFrustums()
      saveSettings(storageKey, state)
    },
  })

  cameraFolder.addAction({
    title: '重置相机视角',
    description: '恢复初始机位、朝向与默认 FOV',
    buttonLabel: '重置',
    onClick: () => {
      camera.position.copy(initialCameraPos)
      if (controls) {
        controls.target.copy(initialTarget)
        controls.update()
      }
      state.fov = initialFov
      camera.fov = initialFov
      camera.updateProjectionMatrix()
      fovSlider.setValue(initialFov)
      sky?.lightRig?.updateShadowFrustums()
      saveSettings(storageKey, state)
    },
  })

  // --- Compact Live Telemetry Footer ---
  panel.addDivider()
  const backendName = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend
    ? 'WebGPU'
    : 'WebGL2 Fallback'
  panel.addReadout('渲染后端', backendName)
  const resolutionReadout = panel.addReadout('渲染分辨率', '—')
  const perfReadout = panel.addReadout('帧率 / 耗时', '—')

  function updateResolutionReadout(): void {
    const dpr = renderer.getPixelRatio()
    const w = Math.round(window.innerWidth * dpr)
    const h = Math.round(window.innerHeight * dpr)
    resolutionReadout.setValue(`${w} × ${h} (${dpr.toFixed(2)}×)`)
  }

  function handleResize(): void {
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(Number(state.pixelRatio))
    renderer.setSize(window.innerWidth, window.innerHeight)
    sky?.lightRig?.updateShadowFrustums()
    updateResolutionReadout()
    onResize?.()
  }

  // Apply persisted/initial state once on attach
  renderer.toneMapping = TONE_MAPPING_MAP[state.toneMapping]
  renderer.toneMappingExposure = state.toneMappingExposure
  applyShadows(state.shadows)
  applyWireframe(state.wireframe)
  camera.fov = state.fov
  camera.updateProjectionMatrix()
  handleResize()

  window.addEventListener('resize', handleResize)

  let accumTime = 0
  let accumFrames = 0

  return {
    tick(dtSeconds: number): void {
      accumTime += dtSeconds
      accumFrames += 1
      if (accumTime >= 0.35) {
        const fps = accumFrames / accumTime
        const ms = (accumTime / accumFrames) * 1000
        perfReadout.setValue(`${fps.toFixed(0)} FPS · ${ms.toFixed(1)} ms`)
        accumTime = 0
        accumFrames = 0
      }
    },
    handleResize,
    dispose(): void {
      window.removeEventListener('resize', handleResize)
    },
  }
}
