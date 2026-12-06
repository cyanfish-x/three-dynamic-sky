# 快速上手

`three-dynamic-sky` 基于 Three.js `WebGPURenderer` 与 TSL（Three Shading Language）构建，在不支持 WebGPU 的浏览器上会自动回退到 WebGL2。

## 安装

```bash
pnpm add three-dynamic-sky three
```

## 最简示例

```ts
import { Scene, PerspectiveCamera } from 'three'
import { WebGPURenderer } from 'three/webgpu'
import { DynamicSky } from 'three-dynamic-sky'

const renderer = new WebGPURenderer({ antialias: true })
await renderer.init()

const scene = new Scene()
const camera = new PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 10000)

const sky = new DynamicSky({
  timeOfDay: 6.15,
  latitude: 27.7,
})
scene.add(sky)

// 每帧在渲染前更新脏 LUT（静态帧零开销）
sky.followCamera(camera.position)
sky.update(renderer)
renderer.render(scene, camera)
```
