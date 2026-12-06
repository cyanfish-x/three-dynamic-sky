import { ensureTwilightGlassStyles } from './styles.js'

export interface TitleOverlayOptions {
  /** Primary title parts joined by a glowing dot (e.g. ['破晓', '动态天空']). */
  title: string | string[]
  /** Uppercase subtitle beneath the main title. */
  subtitle?: string
  container?: HTMLElement
}

export interface Disposable {
  dispose(): void
}

export function createTitleOverlay(options: TitleOverlayOptions): Disposable {
  ensureTwilightGlassStyles()
  const parent = options.container ?? document.body

  const header = document.createElement('header')
  header.className = 'tgui-title-overlay'

  const h1 = document.createElement('h1')
  h1.className = 'tgui-title-main'

  const parts = Array.isArray(options.title) ? options.title : [options.title]
  parts.forEach((part, index) => {
    if (index > 0) {
      const dot = document.createElement('span')
      dot.className = 'tgui-title-dot'
      h1.appendChild(dot)
    }
    h1.appendChild(document.createTextNode(part))
  })
  header.appendChild(h1)

  if (options.subtitle) {
    const sub = document.createElement('p')
    sub.className = 'tgui-title-sub'
    sub.textContent = options.subtitle
    header.appendChild(sub)
  }

  parent.appendChild(header)
  return {
    dispose: () => header.remove(),
  }
}

export function createHintBar(text: string, container?: HTMLElement): Disposable {
  ensureTwilightGlassStyles()
  const parent = container ?? document.body
  const bar = document.createElement('div')
  bar.className = 'tgui-hint-bar'
  bar.textContent = text
  parent.appendChild(bar)
  return {
    dispose: () => bar.remove(),
  }
}

export interface GlassPanelOptions {
  /** Label on the top-right pill toggle button. Defaults to '场景调节'. */
  title?: string
  /** Start collapsed. Defaults to false. */
  collapsed?: boolean
  /** Mount container. Defaults to document.body. */
  container?: HTMLElement
}

export interface PresetItem<T extends string = string> {
  value: T
  label: string
}

export interface PresetGroupHandle<T extends string = string> {
  setValue(value: T, emit?: boolean): void
}

export interface SliderOptions {
  label: string
  min: number
  max: number
  step?: number
  value: number
  format?: (value: number) => string
  onChange: (value: number) => void
}

export interface SliderHandle {
  setValue(value: number, emit?: boolean): void
}

export interface ToggleRowOptions {
  title: string
  description?: string
  active?: boolean
  activeLabel?: string
  inactiveLabel?: string
  onChange: (active: boolean) => void
}

export interface ToggleRowHandle {
  setActive(active: boolean, emit?: boolean): void
}

export interface ReadoutHandle {
  setValue(text: string): void
}

/**
 * Zero-dependency twilight glassmorphism control panel, designed to be extracted
 * as a standalone UI package in the future.
 */
export class GlassPanel implements Disposable {
  readonly root: HTMLElement
  private readonly toggleBtn: HTMLButtonElement
  private readonly panelEl: HTMLDivElement
  private collapsed: boolean

  constructor(options: GlassPanelOptions = {}) {
    ensureTwilightGlassStyles()
    const parent = options.container ?? document.body
    this.collapsed = options.collapsed ?? false

    this.root = document.createElement('aside')
    this.root.className = 'tgui-wrapper'

    this.toggleBtn = document.createElement('button')
    this.toggleBtn.type = 'button'
    this.toggleBtn.className = 'tgui-toggle-btn'
    this.toggleBtn.setAttribute('aria-label', '展开或收起控制面板')

    const titleSpan = document.createElement('span')
    titleSpan.textContent = options.title ?? '场景调节'
    const svgNS = 'http://www.w3.org/2000/svg'
    const chevronSvg = document.createElementNS(svgNS, 'svg')
    chevronSvg.setAttribute('class', 'tgui-chevron')
    chevronSvg.setAttribute('viewBox', '0 0 24 24')
    chevronSvg.setAttribute('fill', 'none')
    chevronSvg.setAttribute('stroke-width', '2')
    chevronSvg.setAttribute('stroke-linecap', 'round')
    chevronSvg.setAttribute('stroke-linejoin', 'round')
    const polyline = document.createElementNS(svgNS, 'polyline')
    polyline.setAttribute('points', '18 15 12 9 6 15')
    chevronSvg.appendChild(polyline)

    this.toggleBtn.appendChild(titleSpan)
    this.toggleBtn.appendChild(chevronSvg)
    this.toggleBtn.addEventListener('click', () => this.setCollapsed(!this.collapsed))

    this.panelEl = document.createElement('div')
    this.panelEl.className = 'tgui-panel'

    this.root.appendChild(this.toggleBtn)
    this.root.appendChild(this.panelEl)
    parent.appendChild(this.root)

    this.setCollapsed(this.collapsed)
  }

  setCollapsed(collapsed: boolean): this {
    this.collapsed = collapsed
    this.panelEl.classList.toggle('hidden', collapsed)
    this.toggleBtn.classList.toggle('collapsed', collapsed)
    return this
  }

  addSectionLabel(text: string): this {
    const el = document.createElement('div')
    el.className = 'tgui-section-label'
    el.textContent = text
    this.panelEl.appendChild(el)
    return this
  }

  addDivider(): this {
    const el = document.createElement('div')
    el.className = 'tgui-divider'
    this.panelEl.appendChild(el)
    return this
  }

  addPresets<T extends string>(
    label: string,
    items: readonly PresetItem<T>[],
    initialValue: T,
    onChange: (value: T) => void,
    columns = 3,
  ): PresetGroupHandle<T> {
    this.addSectionLabel(label)
    const grid = document.createElement('div')
    grid.className = 'tgui-preset-grid'
    grid.style.gridTemplateColumns = `repeat(${columns}, 1fr)`

    const buttons = new Map<T, HTMLButtonElement>()
    const setValue = (value: T, emit = false) => {
      buttons.forEach((btn, key) => {
        btn.classList.toggle('active', key === value)
      })
      if (emit) onChange(value)
    }

    for (const item of items) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'tgui-preset-btn'
      btn.textContent = item.label
      btn.addEventListener('click', () => setValue(item.value, true))
      buttons.set(item.value, btn)
      grid.appendChild(btn)
    }

    this.panelEl.appendChild(grid)
    setValue(initialValue, false)

    return { setValue }
  }

  addSlider(options: SliderOptions): SliderHandle {
    const group = document.createElement('div')
    group.className = 'tgui-slider-group'

    const header = document.createElement('div')
    header.className = 'tgui-slider-header'

    const labelEl = document.createElement('span')
    labelEl.textContent = options.label

    const valEl = document.createElement('span')
    valEl.className = 'tgui-slider-val'

    header.appendChild(labelEl)
    header.appendChild(valEl)

    const input = document.createElement('input')
    input.type = 'range'
    input.className = 'tgui-range'
    input.min = String(options.min)
    input.max = String(options.max)
    input.step = String(options.step ?? 0.01)

    const format = options.format ?? ((v: number) => v.toFixed(2))
    const setValue = (value: number, emit = false) => {
      input.value = String(value)
      valEl.textContent = format(value)
      if (emit) options.onChange(value)
    }

    input.addEventListener('input', () => {
      const v = Number(input.value)
      valEl.textContent = format(v)
      options.onChange(v)
    })

    group.appendChild(header)
    group.appendChild(input)
    this.panelEl.appendChild(group)
    setValue(options.value, false)

    return { setValue }
  }

  addToggle(options: ToggleRowOptions): ToggleRowHandle {
    const row = document.createElement('div')
    row.className = 'tgui-action-row'

    const info = document.createElement('div')
    info.className = 'tgui-action-info'

    const titleEl = document.createElement('span')
    titleEl.className = 'tgui-action-title'
    titleEl.textContent = options.title
    info.appendChild(titleEl)

    if (options.description) {
      const descEl = document.createElement('span')
      descEl.className = 'tgui-action-desc'
      descEl.textContent = options.description
      info.appendChild(descEl)
    }

    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'tgui-pill-btn'

    let active = options.active ?? false
    const activeLabel = options.activeLabel ?? '开启'
    const inactiveLabel = options.inactiveLabel ?? '暂停'

    const setActive = (next: boolean, emit = false) => {
      active = next
      btn.classList.toggle('active', active)
      btn.textContent = active ? activeLabel : inactiveLabel
      if (emit) options.onChange(active)
    }

    btn.addEventListener('click', () => setActive(!active, true))

    row.appendChild(info)
    row.appendChild(btn)
    this.panelEl.appendChild(row)
    setActive(active, false)

    return { setActive }
  }

  addReadout(label: string, initialValue = '—'): ReadoutHandle {
    const row = document.createElement('div')
    row.className = 'tgui-readout-row'

    const labelEl = document.createElement('span')
    labelEl.textContent = label

    const valEl = document.createElement('span')
    valEl.className = 'tgui-readout-val'
    valEl.textContent = initialValue

    row.appendChild(labelEl)
    row.appendChild(valEl)
    this.panelEl.appendChild(row)

    return {
      setValue: (text: string) => {
        valEl.textContent = text
      },
    }
  }

  dispose(): void {
    this.root.remove()
  }
}
