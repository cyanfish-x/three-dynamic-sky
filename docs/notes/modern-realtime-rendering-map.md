# 计算机图形学三大支柱与现代实时渲染全局地图

古典计算机图形学由 **Modeling（建模与生成）→ Simulation（物理与动画仿真）→ Rendering（渲染）** 三大支柱构成。本文给出一张涵盖三大支柱及 **UE 5.7 × Three.js WebGPU** 实时单帧流水线（Stage 0~6）的全局地图，厘清各项核心技术的边界与职责。

---

## 一、图形学三大支柱总览

| 三大支柱 | 核心回答的问题 | 运行时机 | 专题笔记 |
| :--- | :--- | :--- | :--- |
| **1. Modeling（建模与生成）** | 世界里有什么、地形和资产长什么样 | 离线 / 初始化加载期 | [几何建模与程序化生成（PCG & 地貌侵蚀）](./modeling-and-pcg.md) |
| **2. Simulation（物理与动画仿真）** | 物体、布料、流体与粒子这一帧怎么动 | 每帧渲染前（**Stage 0**） | [前置物理与动画仿真（重力 / 流体 / CFD 风场）](./physics-simulation-and-dynamics.md) |
| **3. Rendering（真实感 / 风格化渲染）** | 相机看到的每个像素最终是什么颜色 | 每帧渲染（**Stage 1~6**） | 本文第二节以下 + [风格化与 NPR 全景指南](./stylized-and-npr-rendering.md) |

---

## 二、单帧实时渲染全景流水线（Stage 0 ~ Stage 6）

```mermaid
flowchart LR
    S0["0. 物理与动画仿真<br/>重力 / 流体 / CFD 风场 / 布料"] --> S1["1. 几何与 PBR 材质<br/>Albedo / Roughness / Normal"]
    S1 --> S2["2. 直接光与阴影<br/>GGX / CSM / VSM / PCSS"]
    S2 --> S3["3. 间接光与反射<br/>IBL / AO / GI / SSR / Lumen"]
    S3 --> S4["4. 大气、体积云与雾效<br/>Hillaire 4-LUT / Clouds / Fog"]
    S4 --> S5["5. 相机光学后处理<br/>Exposure / Bloom / ACES / Grading"]
    S5 --> S6["6. 时序抗锯齿与降噪<br/>TAA / TRAA / TSR / Denoise"]
```

---

## 三、全管线逐层拆解

| 阶段 | 核心技术名词 | 人眼看到的真实视觉差异（缺了会怎样） | UE 5.7 方案 | Three.js WebGPU / 本项目 |
| :--- | :--- | :--- | :--- | :--- |
| **0. 物理与动画仿真**<br>*(前置动力学)* | **重力与刚体碰撞**、**XPBD 布料/毛发**、**CFD 风场 / 流体**、**GPU 粒子** | 决定每帧物体去哪、布料如何垂坠、风吹雨雪与流体如何运动（不负责画画，详见 [物理与动画仿真专题](./physics-simulation-and-dynamics.md)） | Chaos 物理 / Niagara GPU 仿真 | GPU 粒子重力与风场（Phase 3 天气） |
| **1. 几何与材质** | **PBR**（Albedo / Roughness / Metalness / Normal）、G-Buffer / MRT、各向异性滤波 / `fwidth` 解析抗锯齿 | 区分金属、石块、磨砂塑料的物理质感；低掠射角远景纹理不闪烁、不出莫尔纹 | Nanite + PBR G-Buffer | `MeshStandardNodeMaterial` + TSL `fwidth`（已落地） |
| **2. 直接光与阴影** | **DirectionalLight**、**GGX BRDF**、**CSM / VSM / PCSS**、Contact Shadows | 太阳/月亮的亮暗面与镜面高光、远近都清晰的实体阴影、物体接缝贴合 | VSM（虚拟阴影贴图）+ 动态 `Source Angle` 软半影 | `SkyLightRig` + 4 级 `CSMShadowNode`（已落地） |
| **3. 间接光与反射**<br>*(真实体积感核心)* | **IBL（环境光）**<br>**AO（环境光遮蔽）**<br>**GI（全局光照）**<br>**SSR / 反射探针** | ① 背光面不是死黑，被 360° 天空照亮<br>② **墙角与球底自然柔暗**（天光被遮挡）<br>③ 地面/墙面把直射光反弹到暗部、产生色彩溢出<br>④ **金属球反射棋盘格地板**、水面映远山 | **SkyLight**<br>**Lumen AO**<br>**Lumen GI**<br>**Lumen Reflections**（Screen Trace → SDF/硬件光追 → SkyLight 三层接力） | `DynamicIBL` PMREM（已落地）<br>`GTAONode`（原生可用）<br>`SSGINode`（原生可用）<br>`SSRNode` / `CubeCamera`（原生可用） |
| **4. 参与介质**<br>*(天空库主战场)* | **物理大气（Hillaire 4-LUT）**<br>**空气透视（Aerial Perspective）**<br>**体积云（Volumetric Clouds）**<br>**高度雾 / 体积雾（God Rays）** | 蓝天、晚霞、地平线渐变、远山逐层退远的淡蓝雾气、带银边与云影的立体云层、山谷丁达尔光束 | `SkyAtmosphere`<br>`VolumetricCloud`<br>`ExponentialHeightFog`<br>`VolumetricFog` | Hillaire 4-LUT + 真实月面/星表 + 解析高度雾 `fog`（已落地）<br>实时体积云（Phase 2）<br>Froxel 体积光（Phase 4） |
| **5. 相机光学后处理**<br>*(HDR → 显示器)* | **Auto Exposure（自动曝光）**<br>**Bloom（光学泛光）**<br>**动态模糊（Motion Blur）**<br>**Tone Mapping（ACES / AgX）**<br>**Color Grading（色彩分级）** | ① 昼夜或明暗场景切换自动适配亮度<br>② 太阳/亮灯周围产生柔和光学泛光<br>③ 沿 `velocity` 速度缓冲模拟快门运动拖影<br>④ 把 `0~30+` 的线性 HDR 压缩进显示器 `0~1`，防止高光死白<br>⑤ 电影感色调统一 | PostProcessVolume（Eye Adaptation + Bloom + Motion Blur + ACES） | `PostProcessing` + `bloom()` + `ACESFilmic` + 全局 `contrast` / `saturation`（已落地） |
| **6. 抗锯齿与时序降噪** | **TAA / TRAA / TSR**、**Denoise** | 消除几何边缘锯齿；更关键的是**按运动矢量复用前几帧采样结果**，让 SSGI、SSR、体积云、软阴影能以极低单帧开销跑出干净无噪点的画面 | TSR（时序超分）+ Lumen Denoiser | `TRAANode` / `DenoiseNode`（原生可用） |

---

## 四、建立渲染直觉的 4 条核心规律

1. **阶段 1 + 2 管「物理骨架」**：材质反照率是否准确、法线与阴影是否贴合不漏光，决定了画面的基础可信度。
2. **阶段 3 管「落地感与体积感」**：单靠直射光 + 天空 IBL，物体仍会有轻微的“悬浮塑料感”；加上 **AO（接触/天光遮蔽）+ GI（地面反弹光）+ SSR（真实几何反射）**，球体、建筑和山体才会真正“长”在世界里。
3. **阶段 4 管「世界尺度与情绪氛围」**：蓝天、晨雾、星夜、云海、暴雨决定了一张图的宏观空间感与时间情绪，也是 `three-dynamic-sky` 核心库聚焦的边界。
4. **阶段 5 + 6 管「胶片感与画面纯净度」**：HDR 线性管线配合 ACES/AgX 色调映射、克制的 Bloom 以及时序抗锯齿/降噪，把“计算机渲染图”变成“电影摄影机画面”。

---

## 五、前沿扩展：虚拟化渲染全家桶与神经渲染坐标

### 1. 虚拟化技术（Virtualized Rendering）的统一思想
像操作系统虚拟内存一样，不再把整个世界硬塞进显存，而是**按当前屏幕像素的可见需求做“流式分页”**：

| 技术名称 | 在 6 阶段地图中的位置 | 解决的痛点与原理 | UE 5.7 对应 |
| :--- | :--- | :--- | :--- |
| **Nanite（虚拟几何体）** | **Stage 1（几何端）** | 把亿级三角网切分为 Meshlet 簇树，按屏幕像素密度动态调度（1 三角形 ≈ 1 像素）并用 Compute 软件/硬件混合光栅化，消除手动 LOD 跳变 | `Nanite` |
| **SVT（流式虚拟纹理）** | **Stage 1（材质读取）** | 将 32K/64K 巨型贴图切成 `128×128` 瓦片页，显存只保留镜头可见页，突破显存上限 | `Streaming Virtual Texturing` |
| **RVT（运行时虚拟纹理）** | **Stage 1（材质烘焙缓存）** | 将多层地形混合、道路与贴花按视角实时烘焙进虚拟页，让每像素只需采样 1 次纹理 | `Runtime Virtual Texturing` |
| **VSM（虚拟阴影贴图）** | **Stage 2（直接光与阴影）** | 逻辑上是 `16K×16K` 巨型阴影图，物理上仅给屏幕可见像素覆盖的阴影页分配显存，替代传统级联阴影并实现像素级锐利阴影 | `Virtual Shadow Maps` |

*(注：同源思想还包括超大地形位移用的 `Virtual Heightfield Mesh`，以及体积云/体积雾里的 `Sparse Voxel / Clipmap` 稀疏体素分页。)*

### 2. 神经渲染（Neural Rendering）的两条切入路线
1. **路线 A — 替代 Stage 1（几何与材质表达）**：
   - **NeRF / 3D Gaussian Splatting (3DGS)**：跳过传统三角形与 UV 贴图，用神经网络隐式场或数百万个带球谐颜色的 3D 高斯椭球直接拟合真实扫描世界。
   - **Neural Texture Compression (NTC) / Neural Materials**：用极小神经网络压缩多张高分 PBR 贴图或复杂多层织物材质。
2. **路线 B — 加速 Stage 3（GI/反射）与 Stage 6（降噪/超分）**：
   - **Neural Radiance Caching (NRC)**：在线用轻量 MLP 缓存场景间接光辐射度，减少光追弹射次数。
   - **DLSS Ray Reconstruction / 神经超分**：在 Stage 5~6 用神经网络取代传统手写 `TRAANode` + `DenoiseNode`，将极低采样的光追、SSGI 或体积云一帧重建为锐利高分画面。

### 3. 其他核心现代渲染支柱

| 所属阶段 | 核心技术 | 解决的痛点与价值 |
| :--- | :--- | :--- |
| **Stage 1（管线底座）** | **GPU-Driven Rendering & Visibility Buffer**<br>（Compute 剔除 + `IndirectDraw` + Hi-Z） | 打破 CPU Draw Call 瓶颈：由 GPU Compute 完成视锥/Hi-Z 遮挡剔除与间接绘制调度；Visibility Buffer 仅写入三角形 ID 与实例 ID，大幅节省 G-Buffer 显存带宽 |
| **Stage 1 & 3（复杂表面）** | **SSS（次表面散射）**、**OIT（顺序无关透明）**、**扩展 PBR BRDF**（Clearcoat / Anisotropy / Iridescence） | 分别解决皮肤/雪地/树叶透光（Three.js 已内置 `SSSNode`）、多层透明穿插排序错误，以及车漆、拉丝金属、薄膜干涉等特殊表面光学 |
| **Stage 2 & 3（现代 GI 家族）** | **DDGI（动态探针 GI）**、**ReSTIR（时空蓄水池重采样）**、**Radiance Cascades（辐射级联）** | 比完整 Lumen 更易落地的现代全局光照路线：DDGI 适合 WebGPU Compute 探针网格；ReSTIR 支撑海量动态光源；Radiance Cascades 实现多尺度无噪点 GI |
| **Stage 1 / 3 / 4（跨阶段：水体与海洋）** | **Gerstner / FFT 频谱海浪**、**Fresnel 反射/折射**、**Beer-Lambert 水深吸收**、**浪尖散射 / 焦散（Caustics）** | 横跨几何动力学、界面光学与水下参与介质：Compute 2D IFFT 生成大洋波浪与泡沫；浅水清澈、深水呈青蓝；逆光浪脊透绿；水底动态焦散光网 |
| **Stage 1 / 2 / 3 / 6（跨阶段：植被与草地）** | **GPU-Driven 实例化草地**、**Two-Sided Foliage（双面透光）**、**Alpha-to-Coverage** | 支撑千万级草叶与森林：叶片背光透绿、解决 `AlphaTest` 远景缩水变秃并结合 TAA 抑制树叶闪烁（风吹与踩踏动力学见 Stage 0） |
| **Stage 1 / 2（跨阶段：大世界地形）** | **CDLOD / Geometry Clipmap**、**Triplanar 三平面映射**、**Height-Blend / 随机平铺** | 无缝衔接百公里地形细节与远山轮廓，消除陡峭崖壁 UV 拉伸与大面积草地/岩石纹理重复感 |
| **Stage 1 / 3（角色：皮肤、毛发与布料）** | **Separable SSS（皮肤次表面）**、**Marschner / Kajiya-Kay 毛发**、**Charlie Sheen 布料绒面** | 还原人像/数字人写实光学质感：皮肤耳廓透红、发丝各向异性高光带、天鹅绒/丝绸边缘泛光 |
| **Stage 1 / 4（烟雾与 VFX 着色）** | **6-Way Lightmap（六向光照烟雾）**、**光流插帧 Flipbook** | 低成本让烟雾与粒子吃上动态太阳/月光受光（粒子重力与运动仿真见 Stage 0） |
| **Stage 5（物理相机与色彩）** | **DoF（景深）**、**动态模糊（Motion Blur）**、**Lens Flare**、**AgX 色调映射** | 物理镜头光学缺陷与新一代 **AgX** Tone Mapping（改善 ACES 在极高亮高饱和光下容易发黄失真的问题） |
| **跨阶段：风格化与 NPR** | **Painterly 油画 / Low-Poly / 三渲二 / 混合管线** | 对法线、色阶与后处理做艺术化改写（如《明日方舟：终末地》写实 PBR 场景 × PBR 化二次元角色），详见 [风格化与 NPR 全景指南](./stylized-and-npr-rendering.md) |

---

## 六、关联文档

- 支柱 1 — 几何建模与程序化生成（PCG & 地貌侵蚀）：[modeling-and-pcg.md](./modeling-and-pcg.md)
- 支柱 2 — 前置物理与动画仿真（Stage 0）：[physics-simulation-and-dynamics.md](./physics-simulation-and-dynamics.md)
- 支柱 3 专项 — 风格化与非真实感渲染（NPR）：[stylized-and-npr-rendering.md](./stylized-and-npr-rendering.md)
- UE 5.7 + UDS 对标施工总表：[roadmap-ue5-uds-parity.md](./roadmap-ue5-uds-parity.md)
- Hillaire (2020) 4-LUT 实时物理大气：[2026-12-06-hillaire-atmosphere-architecture.md](./2026-12-06-hillaire-atmosphere-architecture.md)
- 天空与场景光照耦合（CSM + DynamicIBL）：[2026-12-07-sky-lighting-csm-and-dynamic-ibl.md](./2026-12-07-sky-lighting-csm-and-dynamic-ibl.md)
- 影视级夜空、真实星表与解析高度雾：[2026-12-07-uds-night-sky-and-fog-architecture.md](./2026-12-07-uds-night-sky-and-fog-architecture.md)
