# three-dynamic-sky 仓库规范

## 架构概览
- 单包 TypeScript 库，面向 **Three.js WebGPU + TSL**（`three/webgpu`、`three/tsl`），并提供 WebGL2 回退支持。
- `src/` 存放纯库源码（`core/`、`passes/`、`lighting/`、`shaders/`、`types/`、`utils/`）。
- `examples/` 存放轻量示例、共享暮光玻璃拟态 UI（`examples/shared/ui/`）与可复用调试控件（`examples/shared/debug/`）。
- `docs/` 存放 VitePress 文档站、指南、展示链接与技术笔记（`docs/notes/`）。
- `tests/unit/` 存放快速单元测试；`tests/contract/` 存放针对构建产物 `dist/` 的 API 契约测试。

## 验证分级
- **日常提交（快路径）**：仅运行 `pnpm type-check && pnpm test:unit`；除非改动了构建配置或包导出入口，否则不要跑 `pnpm build` 或 `pnpm build:site`。
- **NPM 发版**：运行 `pnpm release:check`（包含 `type-check` + `build` + `test:run` + `pack --dry-run`）。
- **文档站部署**：部署 `dist-site/` 前运行 `pnpm build:site`。

## 代码审查
- 提交核心渲染或 Shader 改动前，对照检查 `graphics-review`（坐标/UV 规范、色彩空间与能量守恒、数值稳定性与过滤、渲染状态与阴影几何、GPU 生命周期与预算、WebGPU/WebGL2 可移植性）与 `code-review-and-quality`。
