import { ensureTwilightGlassStyles } from './styles.js'

const SVG_NS = 'http://www.w3.org/2000/svg'

function createChevronSvg(className: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('class', className)
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  const polyline = document.createElementNS(SVG_NS, 'polyline')
  polyline.setAttribute('points', '18 15 12 9 6 15')
  svg.appendChild(polyline)
  return svg
}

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
  /** Keep at most one folder expanded at a time. Defaults to true. */
  accordion?: boolean
  /** Mount container. Defaults to document.body. */
  container?: HTMLElement
}

export interface FolderOptions {
  /** Start collapsed. Defaults to false. */
  collapsed?: boolean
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

export interface ActionRowOptions {
  title: string
  description?: string
  buttonLabel: string
  onClick: () => void
}

export interface ReadoutHandle {
  setValue(text: string): void
}

/**
 * Container of controls shared by GlassPanel and collapsible GlassFolder.
 */
export class GlassSection {
  protected readonly bodyEl: HTMLElement

  constructor(bodyEl: HTMLElement) {
    this.bodyEl = bodyEl
  }

  addSectionLabel(text: string): this {
    const el = document.createElement('div')
    el.className = 'tgui-section-label'
    el.textContent = text
    this.bodyEl.appendChild(el)
    return this
  }

  addDivider(): this {
    const el = document.createElement('div')
    el.className = 'tgui-divider'
    this.bodyEl.appendChild(el)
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

    this.bodyEl.appendChild(grid)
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
    this.bodyEl.appendChild(group)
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
    this.bodyEl.appendChild(row)
    setActive(active, false)

    return { setActive }
  }

  addAction(options: ActionRowOptions): this {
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
    btn.textContent = options.buttonLabel
    btn.addEventListener('click', options.onClick)

    row.appendChild(info)
    row.appendChild(btn)
    this.bodyEl.appendChild(row)
    return this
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
    this.bodyEl.appendChild(row)

    return {
      setValue: (text: string) => {
        valEl.textContent = text
      },
    }
  }
}

export class GlassFolder extends GlassSection {
  readonly root: HTMLDivElement
  private collapsed: boolean
  private readonly onBeforeExpand?: (folder: GlassFolder) => void

  constructor(
    parentEl: HTMLElement,
    title: string,
    options: FolderOptions = {},
    onBeforeExpand?: (folder: GlassFolder) => void,
  ) {
    const root = document.createElement('div')
    root.className = 'tgui-folder'

    const header = document.createElement('button')
    header.type = 'button'
    header.className = 'tgui-folder-header'

    const labelSpan = document.createElement('span')
    labelSpan.textContent = title
    const chevron = createChevronSvg('tgui-folder-chevron')
    header.appendChild(labelSpan)
    header.appendChild(chevron)

    const collapseWrap = document.createElement('div')
    collapseWrap.className = 'tgui-folder-collapse'

    const body = document.createElement('div')
    body.className = 'tgui-folder-body'

    const content = document.createElement('div')
    content.className = 'tgui-folder-content'

    body.appendChild(content)
    collapseWrap.appendChild(body)
    root.appendChild(header)
    root.appendChild(collapseWrap)
    parentEl.appendChild(root)

    super(content)
    this.root = root
    this.onBeforeExpand = onBeforeExpand
    this.collapsed = options.collapsed ?? false
    this.setCollapsed(this.collapsed)

    header.addEventListener('click', () => this.setCollapsed(!this.collapsed))
  }

  setCollapsed(collapsed: boolean): this {
    if (!collapsed) {
      this.onBeforeExpand?.(this)
    }
    this.collapsed = collapsed
    this.root.classList.toggle('collapsed', collapsed)
    return this
  }
}

/**
 * Zero-dependency twilight glassmorphism control panel, designed to be extracted
 * as a standalone UI package in the future.
 */
export class GlassPanel extends GlassSection implements Disposable {
  readonly root: HTMLElement
  private readonly toggleBtn: HTMLButtonElement
  private readonly panelEl: HTMLDivElement
  private readonly accordion: boolean
  private readonly folders: GlassFolder[] = []
  private collapsed: boolean

  constructor(options: GlassPanelOptions = {}) {
    ensureTwilightGlassStyles()
    const parent = options.container ?? document.body

    const root = document.createElement('aside')
    root.className = 'tgui-wrapper'

    const toggleBtn = document.createElement('button')
    toggleBtn.type = 'button'
    toggleBtn.className = 'tgui-toggle-btn'
    toggleBtn.setAttribute('aria-label', '展开或收起控制面板')

    const titleSpan = document.createElement('span')
    titleSpan.textContent = options.title ?? '场景调节'
    const chevronSvg = createChevronSvg('tgui-chevron')

    toggleBtn.appendChild(titleSpan)
    toggleBtn.appendChild(chevronSvg)

    const panelEl = document.createElement('div')
    panelEl.className = 'tgui-panel'

    root.appendChild(toggleBtn)
    root.appendChild(panelEl)
    parent.appendChild(root)

    super(panelEl)
    this.root = root
    this.toggleBtn = toggleBtn
    this.panelEl = panelEl
    this.accordion = options.accordion ?? true
    this.collapsed = options.collapsed ?? false

    toggleBtn.addEventListener('click', () => this.setCollapsed(!this.collapsed))
    this.setCollapsed(this.collapsed)
  }

  addFolder(title: string, options?: FolderOptions): GlassFolder {
    const folder = new GlassFolder(this.panelEl, title, options, (expanding) => {
      if (!this.accordion) return
      for (const other of this.folders) {
        if (other !== expanding) {
          other.setCollapsed(true)
        }
      }
    })
    this.folders.push(folder)
    return folder
  }

  setCollapsed(collapsed: boolean): this {
    this.collapsed = collapsed
    this.panelEl.classList.toggle('hidden', collapsed)
    this.toggleBtn.classList.toggle('collapsed', collapsed)
    return this
  }

  dispose(): void {
    this.root.remove()
  }
}
