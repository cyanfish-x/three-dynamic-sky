# three-dynamic-sky Repository Guidelines

## Architecture
- Single-package TypeScript library targeting **Three.js WebGPU + TSL** (`three/webgpu`, `three/tsl`) with WebGL2 fallback.
- `src/` holds pure library source (`core/`, `passes/`, `lighting/`, `shaders/`, `types/`, `utils/`).
- `examples/` holds lightweight demos, shared twilight glassmorphism UI (`examples/shared/ui/`), and reusable debug controls (`examples/shared/debug/`).
- `docs/` holds the VitePress portal, guides, showcase links, and technical notes (`docs/notes/`).
- `tests/unit/` holds fast unit tests; `tests/contract/` holds built `dist/` API surface contract tests.

## Verification Tiers
- **Routine commits (fast path)**: run `pnpm type-check && pnpm test:unit` only. Do **not** run `pnpm build` or `pnpm build:site` on routine commits unless build config or package exports changed.
- **NPM release**: run `pnpm release:check` (`type-check` + `build` + `test:run` + `pack --dry-run`).
- **Site deployment**: run `pnpm build:site` before deploying `dist-site/`.

## Code Review
- Before committing core rendering or shader changes, check both `graphics-review` (coordinate/UV hygiene, color space & energy conservation, numerical stability & filtering, render state & shadow geometry, GPU lifecycle/budget, WebGPU/WebGL2 portability) and `code-review-and-quality`.
