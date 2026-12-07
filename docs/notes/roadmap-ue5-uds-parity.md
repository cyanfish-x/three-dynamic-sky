# UE 5.7 + UDS 对标路线图与待办清单

本文档作为 `three-dynamic-sky` 对标 **Unreal Engine 5.7 + Ultra Dynamic Sky (UDS) / Ultra Dynamic Weather (UDW)** 的长期施工总表。

架构上严格遵循职责边界：
- **Phase 1 ~ Phase 4** 属于 `three-dynamic-sky` 核心库职责（大气、昼夜、体积云、天气、光照耦合）；
- **Phase 5** 属于场景渲染底座能力（SSGI / SSR / AO），放在 `examples/` Showcase 中通过 Three.js 原生 TSL 节点组合演示，不侵入核心库解耦边界。

---

## Phase 1：物理大气与昼夜闭环（已完成）

- [x] Hillaire (2020) 4-LUT 实时物理大气（`TransmittanceLUT` / `MultiScatteringLUT` / `SkyViewLUT` / `AerialPerspectiveLUT` Froxel Atlas）
- [x] 耦合光照与反射：`SkyLightRig`（4 级 `CSMShadowNode`）+ `DynamicIBL`（PMREM，防双计太阳、静态帧 0 开销）
- [x] 影视级夜空：双大气光源 + 浦肯野去饱和 + NASA LRO 真实月面（4-tap 环形山微法线浮雕 + 地照）+ 15,361 颗 BSC5 真实星表与银道面星尘 + 程序化银河
- [x] UDS 全局色彩分级（`contrast` / `saturation`）+ 解析指数高度雾（`fog` 能量守恒联动与 IBL 水平各向同性化）
- [x] 基础工程与文档：npm 发版工作流、快速单测链路、VitePress 文档站与 Phase 1 四篇技术复盘

---

## Phase 2：实时体积云（核心里程碑，对齐 UDS Volumetric Clouds）

- [ ] **3D 云噪声预烘焙**：运行时生成 3D Perlin-Worley 基础云形纹理 + 高频细节侵蚀噪声（零外部大贴图依赖）
- [ ] **2D Weather Map 与风场**：驱动 `cloudCoverage`（云量）、云型分布、高度层范围与风速飘动
- [ ] **物理体积云 Raymarching**：双瓣 Henyey-Greenstein 银边散射 + Beer-Powder 糖粉效应 + 多重散射近似
- [ ] **蓝噪声抖动 + 时序重投影（Temporal Reprojection）**：大幅降低单帧步数并消除条纹噪点，稳住 WebGPU 60 FPS
- [ ] **月光体积云散射**：夜晚月亮为云层勾出银边，复刻 UDS 标志性月夜云景
- [ ] **实时云影投射（Cloud Shadows）**：地面流动云影 + 阴天自动柔化主方向光与提升环境漫反射

---

## Phase 3：动态天气系统（对齐 UDW — Ultra Dynamic Weather）

- [ ] **天气状态机与平滑过渡**：晴朗 / 多云 / 阴天 / 浓雾 / 小雨 / 暴雨雷电 / 降雪一键切换与参数插值
- [ ] **GPU 粒子雨雪**：相机局部循环的 `InstancedMesh` 雨丝与雪花（随风向倾斜与光照着色）
- [ ] **雷暴与云内闪电**：随机闪电脉冲实时点亮体积云内部散射与地景瞬时照明
- [ ] **地面湿滑 / 积雪材质扩展钩子**：提供可选 TSL 节点函数，让外部材质在雨雪天自动降低粗糙度、加深反照率或叠加积雪

---

## Phase 4：大气与天体进阶细节

- [ ] **Froxel 体积光（God Rays / 丁达尔光）**：在 Aerial Perspective 步进中采样 CSM Shadow Map，山谷与建筑间呈现明暗光束
- [ ] **UDS 细粒度打光参数**：分时段光照倍率（Day / Dawn-Dusk / Night）+ 无日月兜底亮度（`directionalLightsAbsentBrightness`）
- [ ] **极光（Aurora Borealis）与流星**：高纬度夜空动态极光幕布与偶发流星
- [ ] **高空 / 太空视角过渡**：高海拔自动切回逐像素 Raymarching，支持从地表无缝飞入近地轨道

---

## Phase 5：UE 5.7 引擎底座对齐（`examples/` Showcase 扩展）

- [ ] **屏幕空间全局光照与反射**：在 Showcase 示例中挂载 Three.js 原生 `SSGINode + SSRNode + GTAONode + TRAANode`，实现金属球反射地面棋盘格、球底柔和天光 AO 与间接漫反射反弹
- [ ] **雾天 / 阴天动态软阴影**：随 `fog` 与 `cloudCoverage` 动态放大阴影半影（`shadow.radius` / PCSS）
