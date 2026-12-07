import type { DynamicSky, SkyPresetName } from 'three-dynamic-sky'
import type { GlassPanel } from '../ui/index.js'

export interface SkyControlsOptions {
  /** Initially highlighted preset. Defaults to 'dawn'. */
  initialPreset?: SkyPresetName
  /** Maximum altitude slider value in km. Defaults to 45. */
  maxAltitudeKm?: number
  /** Folder title. Defaults to '天空与大气'. */
  title?: string
  /** Whether folder starts collapsed. Defaults to false. */
  collapsed?: boolean
  /** Auto-cycle speed in hours per second. Defaults to 0.45. */
  cycleSpeed?: number
}

export interface SkyControlsHandle {
  /** Call once per frame with delta seconds to advance auto-cycle & update elevation readout. */
  tick(dtSeconds: number): void
}

function formatHours(hours: number): string {
  const normalized = ((hours % 24) + 24) % 24
  const h = Math.floor(normalized)
  const m = Math.floor((normalized - h) * 60)
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function formatMoonPhase(phase: number): string {
  const p = ((phase % 1) + 1) % 1
  if (p < 0.06 || p > 0.94) return `新月 ${p.toFixed(2)}`
  if (p < 0.21) return `蛾眉月 ${p.toFixed(2)}`
  if (p < 0.29) return `上弦月 ${p.toFixed(2)}`
  if (p < 0.44) return `盈凸月 ${p.toFixed(2)}`
  if (p < 0.56) return `满月 ${p.toFixed(2)}`
  if (p < 0.71) return `亏凸月 ${p.toFixed(2)}`
  if (p < 0.79) return `下弦月 ${p.toFixed(2)}`
  return `残月 ${p.toFixed(2)}`
}

const PRESET_ITEMS: readonly { value: SkyPresetName; label: string }[] = [
  { value: 'dawn', label: '破晓' },
  { value: 'noon', label: '晴午' },
  { value: 'goldenHour', label: '黄金时刻' },
  { value: 'twilight', label: '蓝调暮色' },
  { value: 'night', label: '星夜' },
  { value: 'hazy', label: '薄雾阴晴' },
]

/**
 * Attach reusable Hillaire atmosphere & time-of-day controls to a GlassPanel.
 */
export function attachSkyControls(
  panel: GlassPanel,
  sky: DynamicSky,
  options: SkyControlsOptions = {},
): SkyControlsHandle {
  const folder = panel.addFolder(options.title ?? '天空与大气', {
    collapsed: options.collapsed ?? false,
  })
  const cycleSpeed = options.cycleSpeed ?? 0.45
  const initialState = sky.getState()

  let autoCycle = false

  let timeSlider!: ReturnType<typeof folder.addSlider>
  let fogSlider!: ReturnType<typeof folder.addSlider>
  let turbiditySlider!: ReturnType<typeof folder.addSlider>
  let rayleighSlider!: ReturnType<typeof folder.addSlider>
  let ozoneSlider!: ReturnType<typeof folder.addSlider>
  let exposureSlider!: ReturnType<typeof folder.addSlider>
  let contrastSlider!: ReturnType<typeof folder.addSlider>
  let saturationSlider!: ReturnType<typeof folder.addSlider>
  let nightBrightnessSlider!: ReturnType<typeof folder.addSlider>
  let moonPhaseSlider!: ReturnType<typeof folder.addSlider>
  let starIntensitySlider!: ReturnType<typeof folder.addSlider>
  let milkyWaySlider!: ReturnType<typeof folder.addSlider>
  let moonScaleSlider!: ReturnType<typeof folder.addSlider>

  folder.addPresets('时段预设', PRESET_ITEMS, options.initialPreset ?? 'dawn', (presetName) => {
    sky.applyPreset(presetName)
    const next = sky.getState()
    timeSlider.setValue(next.timeOfDay)
    fogSlider.setValue(next.atmosphere.fog)
    turbiditySlider.setValue(next.atmosphere.turbidity)
    rayleighSlider.setValue(next.atmosphere.rayleigh)
    ozoneSlider.setValue(next.atmosphere.ozone)
    exposureSlider.setValue(next.atmosphere.exposure)
    contrastSlider.setValue(next.atmosphere.contrast)
    saturationSlider.setValue(next.atmosphere.saturation)
    nightBrightnessSlider.setValue(next.atmosphere.nightBrightness)
    moonPhaseSlider.setValue(next.atmosphere.moonPhase)
    starIntensitySlider.setValue(next.atmosphere.starIntensity)
    milkyWaySlider.setValue(next.atmosphere.milkyWayIntensity)
    moonScaleSlider.setValue(next.atmosphere.moonScale)
  })

  folder.addDivider()

  timeSlider = folder.addSlider({
    label: '当地时间',
    min: 0,
    max: 24,
    step: 0.05,
    value: initialState.timeOfDay,
    format: formatHours,
    onChange: (v) => sky.setTimeOfDay(v),
  })

  fogSlider = folder.addSlider({
    label: '场景雾度',
    min: 0.0,
    max: 10.0,
    step: 0.05,
    value: initialState.atmosphere.fog,
    format: (v) => v.toFixed(2),
    onChange: (v) => sky.setAtmosphere({ fog: v }),
  })

  turbiditySlider = folder.addSlider({
    label: '大气浊度',
    min: 0.4,
    max: 8.0,
    step: 0.05,
    value: initialState.atmosphere.turbidity,
    format: (v) => v.toFixed(2),
    onChange: (v) => sky.setAtmosphere({ turbidity: v }),
  })

  rayleighSlider = folder.addSlider({
    label: '瑞利散射',
    min: 0.2,
    max: 3.0,
    step: 0.05,
    value: initialState.atmosphere.rayleigh,
    format: (v) => v.toFixed(2),
    onChange: (v) => sky.setAtmosphere({ rayleigh: v }),
  })

  ozoneSlider = folder.addSlider({
    label: '臭氧吸收',
    min: 0.0,
    max: 3.5,
    step: 0.05,
    value: initialState.atmosphere.ozone,
    format: (v) => v.toFixed(2),
    onChange: (v) => sky.setAtmosphere({ ozone: v }),
  })

  exposureSlider = folder.addSlider({
    label: '天空曝光',
    min: 0.4,
    max: 2.2,
    step: 0.02,
    value: initialState.atmosphere.exposure,
    format: (v) => v.toFixed(2),
    onChange: (v) => sky.setAtmosphere({ exposure: v }),
  })

  contrastSlider = folder.addSlider({
    label: '色彩对比度',
    min: 0.3,
    max: 2.0,
    step: 0.02,
    value: initialState.atmosphere.contrast,
    format: (v) => v.toFixed(2),
    onChange: (v) => sky.setAtmosphere({ contrast: v }),
  })

  saturationSlider = folder.addSlider({
    label: '色彩饱和度',
    min: 0.0,
    max: 2.0,
    step: 0.02,
    value: initialState.atmosphere.saturation,
    format: (v) => v.toFixed(2),
    onChange: (v) => sky.setAtmosphere({ saturation: v }),
  })

  folder.addSlider({
    label: '观察海拔',
    min: 0.05,
    max: options.maxAltitudeKm ?? 45,
    step: 0.05,
    value: initialState.atmosphere.cameraAltitudeKm,
    format: (v) => `${v.toFixed(2)} km`,
    onChange: (v) => sky.setCameraAltitude(v),
  })

  folder.addDivider()

  folder.addToggle({
    title: '昼夜时间流逝',
    description: '平滑演示 24 小时太阳与光照变化',
    active: autoCycle,
    activeLabel: '流逝中',
    inactiveLabel: '已暂停',
    onChange: (active) => {
      autoCycle = active
    },
  })

  const elevReadout = folder.addReadout('太阳高度角', '0.0°')
  let lastElevText = ''

  const nightFolder = panel.addFolder('夜空与月相', { collapsed: true })

  moonPhaseSlider = nightFolder.addSlider({
    label: '月相周期',
    min: 0.0,
    max: 1.0,
    step: 0.01,
    value: initialState.atmosphere.moonPhase,
    format: formatMoonPhase,
    onChange: (v) => sky.setAtmosphere({ moonPhase: v }),
  })

  nightBrightnessSlider = nightFolder.addSlider({
    label: '夜空亮度',
    min: 0.1,
    max: 2.0,
    step: 0.05,
    value: initialState.atmosphere.nightBrightness,
    format: (v) => v.toFixed(2),
    onChange: (v) => sky.setAtmosphere({ nightBrightness: v }),
  })

  starIntensitySlider = nightFolder.addSlider({
    label: '星光强度',
    min: 0.0,
    max: 2.0,
    step: 0.05,
    value: initialState.atmosphere.starIntensity,
    format: (v) => v.toFixed(2),
    onChange: (v) => sky.setAtmosphere({ starIntensity: v }),
  })

  milkyWaySlider = nightFolder.addSlider({
    label: '银河强度',
    min: 0.0,
    max: 1.5,
    step: 0.05,
    value: initialState.atmosphere.milkyWayIntensity,
    format: (v) => v.toFixed(2),
    onChange: (v) => sky.setAtmosphere({ milkyWayIntensity: v }),
  })

  moonScaleSlider = nightFolder.addSlider({
    label: '月亮大小',
    min: 0.5,
    max: 2.5,
    step: 0.05,
    value: initialState.atmosphere.moonScale,
    format: (v) => `${v.toFixed(2)}×`,
    onChange: (v) => sky.setAtmosphere({ moonScale: v }),
  })

  return {
    tick(dtSeconds: number): void {
      if (autoCycle) {
        sky.advanceTime(dtSeconds * cycleSpeed)
        timeSlider.setValue(sky.currentTimeOfDay)
      }
      const elevText = `${((sky.solarElevation * 180) / Math.PI).toFixed(1)}°`
      if (elevText !== lastElevText) {
        elevReadout.setValue(elevText)
        lastElevText = elevText
      }
    },
  }
}
