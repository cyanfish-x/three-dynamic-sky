const STYLE_ID = 'twilight-glass-ui-styles'

const CSS_TEXT = `
:root {
  --tgui-font-sans: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  --tgui-font-serif: 'Noto Serif SC', 'Songti SC', Georgia, serif;
  --tgui-bg-pill: rgba(24, 27, 42, 0.48);
  --tgui-bg-pill-hover: rgba(34, 38, 58, 0.68);
  --tgui-bg-panel: rgba(20, 23, 36, 0.56);
  --tgui-bg-hint: rgba(18, 20, 32, 0.36);
  --tgui-border: rgba(255, 255, 255, 0.13);
  --tgui-border-subtle: rgba(255, 255, 255, 0.09);
  --tgui-accent: #faf0d4;
  --tgui-accent-bg: rgba(250, 240, 212, 0.18);
  --tgui-accent-border: rgba(250, 240, 212, 0.45);
  --tgui-accent-glow: rgba(250, 240, 212, 0.45);
  --tgui-text-primary: rgba(248, 246, 240, 0.94);
  --tgui-text-secondary: rgba(232, 235, 246, 0.85);
  --tgui-text-muted: rgba(215, 220, 238, 0.62);
}

.tgui-title-overlay {
  position: fixed;
  top: 28px;
  left: 32px;
  z-index: 10;
  pointer-events: none;
  font-family: var(--tgui-font-sans);
  text-shadow: 0 2px 16px rgba(10, 12, 22, 0.55);
  user-select: none;
}

.tgui-title-main {
  margin: 0;
  font-family: var(--tgui-font-serif);
  font-size: clamp(1.35rem, 2.4vw, 1.85rem);
  font-weight: 400;
  letter-spacing: 0.22em;
  color: var(--tgui-text-primary);
  display: flex;
  align-items: center;
  gap: 10px;
}

.tgui-title-dot {
  display: inline-block;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: rgba(250, 240, 212, 0.85);
  box-shadow: 0 0 8px rgba(250, 240, 212, 0.7);
}

.tgui-title-sub {
  margin: 6px 0 0;
  font-size: 0.72rem;
  letter-spacing: 0.28em;
  color: var(--tgui-text-muted);
  font-weight: 300;
  text-transform: uppercase;
}

.tgui-wrapper {
  position: fixed;
  top: 24px;
  right: 24px;
  z-index: 20;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 10px;
  font-family: var(--tgui-font-sans);
  color: var(--tgui-text-primary);
  user-select: none;
}

.tgui-wrapper *,
.tgui-wrapper *::before,
.tgui-wrapper *::after {
  box-sizing: border-box;
}

.tgui-toggle-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 15px;
  border-radius: 999px;
  border: 1px solid var(--tgui-border);
  background: var(--tgui-bg-pill);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  color: var(--tgui-text-primary);
  font-family: inherit;
  font-size: 0.8rem;
  letter-spacing: 0.08em;
  cursor: pointer;
  transition: all 0.25s ease;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.22);
}

.tgui-toggle-btn:hover {
  background: var(--tgui-bg-pill-hover);
  border-color: rgba(250, 240, 212, 0.28);
}

.tgui-toggle-btn svg {
  width: 15px;
  height: 15px;
  stroke: currentColor;
  transition: transform 0.3s ease;
}

.tgui-toggle-btn.collapsed svg.tgui-chevron {
  transform: rotate(-180deg);
}

.tgui-panel {
  width: 288px;
  max-width: calc(100vw - 40px);
  max-height: calc(100vh - 96px);
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.18) transparent;
  padding: 16px 14px 14px;
  border-radius: 18px;
  border: 1px solid var(--tgui-border);
  background: var(--tgui-bg-panel);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.35);
  transition: opacity 0.28s ease, transform 0.28s ease, visibility 0.28s ease;
  transform-origin: top right;
}

.tgui-panel::-webkit-scrollbar {
  width: 5px;
}

.tgui-panel::-webkit-scrollbar-track {
  background: transparent;
  margin: 10px 0;
}

.tgui-panel::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.16);
  border-radius: 999px;
}

.tgui-panel::-webkit-scrollbar-thumb:hover {
  background: rgba(250, 240, 212, 0.38);
}

.tgui-panel::-webkit-scrollbar-button {
  display: none;
}

.tgui-panel.hidden {
  opacity: 0;
  transform: translateY(-8px) scale(0.97);
  visibility: hidden;
  pointer-events: none;
}

.tgui-section-label {
  font-size: 0.72rem;
  letter-spacing: 0.12em;
  color: var(--tgui-text-muted);
  margin-bottom: 10px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.tgui-preset-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
  margin-bottom: 4px;
}

.tgui-preset-btn {
  padding: 8px 4px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.05);
  color: rgba(235, 238, 248, 0.8);
  font-family: inherit;
  font-size: 0.74rem;
  cursor: pointer;
  transition: all 0.2s ease;
  text-align: center;
}

.tgui-preset-btn:hover {
  background: rgba(255, 255, 255, 0.12);
}

.tgui-preset-btn.active {
  background: var(--tgui-accent-bg);
  border-color: var(--tgui-accent-border);
  color: var(--tgui-accent);
  box-shadow: 0 0 12px rgba(250, 240, 212, 0.12);
}

.tgui-slider-group {
  margin-bottom: 14px;
}

.tgui-slider-group:last-child {
  margin-bottom: 2px;
}

.tgui-slider-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.76rem;
  color: var(--tgui-text-secondary);
  margin-bottom: 7px;
}

.tgui-slider-val {
  font-size: 0.7rem;
  color: rgba(250, 240, 212, 0.86);
  font-variant-numeric: tabular-nums;
}

.tgui-range {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.16);
  outline: none;
  cursor: pointer;
}

.tgui-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--tgui-accent);
  border: 2px solid #2a2d42;
  box-shadow: 0 0 10px var(--tgui-accent-glow);
  transition: transform 0.15s ease;
}

.tgui-range::-webkit-slider-thumb:hover {
  transform: scale(1.18);
}

.tgui-range::-moz-range-thumb {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--tgui-accent);
  border: 2px solid #2a2d42;
  box-shadow: 0 0 10px var(--tgui-accent-glow);
  transition: transform 0.15s ease;
}

.tgui-divider {
  height: 1px;
  background: var(--tgui-border-subtle);
  margin: 14px 0;
}

.tgui-action-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.tgui-action-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.tgui-action-title {
  font-size: 0.78rem;
  color: var(--tgui-text-primary);
}

.tgui-action-desc {
  font-size: 0.67rem;
  color: rgba(200, 206, 226, 0.56);
}

.tgui-pill-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border-radius: 999px;
  border: 1px solid var(--tgui-border);
  background: rgba(255, 255, 255, 0.06);
  color: rgba(235, 238, 248, 0.85);
  font-family: inherit;
  font-size: 0.74rem;
  cursor: pointer;
  transition: all 0.2s ease;
  white-space: nowrap;
}

.tgui-pill-btn:hover {
  background: rgba(255, 255, 255, 0.12);
}

.tgui-pill-btn.active {
  background: var(--tgui-accent-bg);
  border-color: var(--tgui-accent-border);
  color: var(--tgui-accent);
}

.tgui-readout-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.72rem;
  color: var(--tgui-text-muted);
  margin-top: 6px;
}

.tgui-readout-val {
  color: rgba(250, 240, 212, 0.88);
  font-variant-numeric: tabular-nums;
}

.tgui-folder {
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.025);
  margin-bottom: 10px;
  overflow: hidden;
}

.tgui-folder:last-child {
  margin-bottom: 0;
}

.tgui-folder-header {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 11px;
  border: none;
  background: transparent;
  color: var(--tgui-text-primary);
  font-family: inherit;
  font-size: 0.76rem;
  letter-spacing: 0.1em;
  cursor: pointer;
  transition: background 0.2s ease;
}

.tgui-folder-header:hover {
  background: rgba(255, 255, 255, 0.05);
}

.tgui-folder-chevron {
  width: 13px;
  height: 13px;
  stroke: var(--tgui-text-muted);
  transition: transform 0.22s ease;
}

.tgui-folder.collapsed .tgui-folder-chevron {
  transform: rotate(-90deg);
}

.tgui-folder-collapse {
  display: grid;
  grid-template-rows: 1fr;
  opacity: 1;
  transition: grid-template-rows 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s ease;
}

.tgui-folder.collapsed .tgui-folder-collapse {
  grid-template-rows: 0fr;
  opacity: 0;
}

.tgui-folder-body {
  overflow: hidden;
  min-height: 0;
}

.tgui-folder-content {
  padding: 4px 11px 12px;
}

.tgui-hint-bar {
  position: fixed;
  bottom: 18px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 10;
  padding: 6px 14px;
  border-radius: 999px;
  background: var(--tgui-bg-hint);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border: 1px solid rgba(255, 255, 255, 0.08);
  font-family: var(--tgui-font-sans);
  font-size: 0.7rem;
  letter-spacing: 0.08em;
  color: var(--tgui-text-muted);
  pointer-events: none;
  white-space: nowrap;
  user-select: none;
}

@media (max-width: 640px) {
  .tgui-title-overlay {
    top: 20px;
    left: 18px;
  }
  .tgui-wrapper {
    top: 18px;
    right: 16px;
  }
  .tgui-hint-bar {
    font-size: 0.64rem;
    bottom: 14px;
  }
}
`

export function ensureTwilightGlassStyles(): void {
  if (typeof document === 'undefined') return
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS_TEXT
  document.head.appendChild(style)
}
