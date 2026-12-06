# Phase 1 技术方案与渲染难点剖析

## 一、项目技术方案

| 模块 | 选型 | 理由 |
| :--- | :--- | :--- |
| **仓库结构** | 单包仓库（`src/` + `tests/` + `docs/` + `examples/`） | `files` 白名单仅发布 `dist/`，核心库与示例同仓零延迟联调 |
| **渲染管线** | WebGPU + TSL（`WebGPURenderer`，自动回退 WebGL2） | 原生支持节点材质扩展与后续 3D 体积云/Froxel 管线；Phase 1 全 Fragment Pass 双端兼容 |
| **物理大气** | Hillaire (2020) 实时 LUT（Phase 1 已落地前 3 张 2D LUT） | 零外部离线资产、全参数实时重算、保留 Three.js Y-up 局部坐标系 |
| **光照与反射** | `SkyLightRig`（4 级 `CSMShadowNode`）+ `DynamicIBL`（PMREM） | 脏标记按需烘焙（静态帧 0 开销），天空、主光、阴影与反射闭环 |
| **示例 UI** | 零依赖自研磨砂玻璃面板（`examples/shared/ui/`） | 轻量无外部面板依赖，CSS 变量驱动，便于后续独立演进 |

---

## 二、渲染难点：问题、原理与解法

| 实际问题 | 原理剖析 | 解决方案 |
| :--- | :--- | :--- |
| **WebGPU 下天空上下颠倒** | WebGPU `RenderTarget` 纹理原点在左上角，而 `PlaneGeometry` 的 `uv().y` 原点在左下角，导致 3 张 LUT 写入与采样在 Y 轴反向 | 所有全屏离屏 LUT Pass 改用 TSL `screenUV`，与 `texture()` 采样坐标系在 WebGPU/WebGL2 双端对齐 |
| **离屏 LUT 能量失真/发灰** | 离屏烘焙线性 HDR 物理量（透射率、辐射亮度）时若未关 ToneMapping，数值会被 ACES 非线性压缩 | `FullscreenPass` 渲染前临时设 `renderer.toneMapping = NoToneMapping` 且材质 `toneMapped = false`，渲染后还原状态 |
| **地平线出现过曝白带** | 近地米氏气溶胶标高极低（`H_m = 1.2 km`），等距 Raymarching 在贴近地平线长光程下会严重过采样积分 | `SkyViewLUTPass` 改用 Hillaire 二次方非均匀步长（近地加密、高空放宽），并校准太阳辐照度常量 |
| **地平线以下纯黑、镜面球下半球发黑** | 向下视线击中虚拟星球地表时空气光程极短，仅积分空气散射几乎为零，缺少地表受光反弹 | 击中虚拟地表时叠加 `GroundAlbedo` 受太阳直射透射光 + `MultiScatteringLUT` 照亮的漫反射辐射 |
| **太阳被山体遮挡后地面仍穿山反光** | IBL 环境贴图不走 Shadow Map；将高 HDR 太阳圆盘一并烘进 PMREM 会造成 Double-Counting the Sun，无视遮挡漏出高光 | `createSkyDomeMaterial` 增加 `includeSunDisk` 开关：`DynamicIBL` 关闭太阳圆盘，直射高光统一交由带阴影的 `DirectionalLight` |
| **太阳像硬边白色贴图、缺乏眩光** | `192×108` 低分 `SkyViewLUT` 抹平了太阳周边 `0.5°~4°` 尖锐米氏峰；缺少日面边缘昏暗与 HDR 光学泛光 | 逐像素穹顶叠加三层衰减（Limb Darkening 核心盘 + 内/外层米氏日冕），并接入 WebGPU TSL `PostProcessing` + `bloom()` |
| **低掠射角远景棋盘格出现马赛克与莫尔纹** | `floor / fract` 是无限高频硬阶跃，远景单像素覆盖多格违反奈奎斯特采样定理，单点采样产生剧烈走样 | 采用 TSL `fwidth` 屏幕空间导数 + Inigo Quilez 解析盒式滤波棋盘格 + 按轴标量 `smoothstep` 能量守恒网格线（复杂写实贴图仍走 Mipmap） |
| **大地形下近景阴影锯齿、远山漏光** | 单张 Shadow Map 覆盖 720m 地形时纹素被摊薄到 30cm+；平行光距离落在山脉环内时外围山脊掉出阴影视锥 | 拉远光源距离包住整座山脉，并启用 4 级 `CSMShadowNode` + 近景偏置 Practical 分割（`splitLambda = 0.84`，第 0 级聚焦 `0~18m`） |
| **拉远镜头出现水平阴影截断线 / 调大 `lightMargin` 后阴影全灭** | `CSMShadowNode` 克隆主光源的 `shadow.camera` 但不会自动放大其 `far`；阴影相机被退后 `lightMargin` 后，若 `far` 未覆盖 `lightMargin + 视锥深度`，远端或全场景会被阴影相机远平面沿相机等深线直接裁切 | 初始化 `CSMShadowNode` 前自动设置 `shadow.camera.far = max(far, maxFar + lightMargin * 2)`，并配合 `maxFar = 950`、`lightMargin = 450`、`splitLambda = 0.88` |
| **正午球底正下方阴影出现亮白圆洞** | Three.js 默认以物体背面写深度图；大 `lightMargin`（240m）下负 `shadow.bias` 换算成世界深度达数厘米，使地面采样点抬高穿透球底背面（Peter Panning） | `shadow.bias` 归零，仅保留极小 `normalBias = 0.002` |
| **渲染循环热路径每帧 GC 分配** | 每帧调用 `sky.getState()` 会 `clone` 向量并新建多个对象字面量 | `DynamicSky` 提供零分配只读属性 `solarElevation` 与 `currentTimeOfDay` 供渲染循环直接读取 |

---

## 三、后续路线

1. **Aerial Perspective 3D Froxel LUT**（补齐 Hillaire 第 4 张 LUT，实现远景空气透视）
2. **Phase 2 实时体积云**（3D Perlin-Worley 噪声 + Raymarching + Beer-Powder + 云影）
3. **TSL PCSS 物理软阴影**（在 CSM 之上叠加面光源近实远虚半影）
