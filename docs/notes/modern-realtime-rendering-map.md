# 现代实时渲染管线全局地图（UE 5.7 × Three.js WebGPU）

从 3D 网格到屏幕最终像素，现代实时渲染引擎（Unreal Engine 5.7、Unity HDRP、Three.js WebGPU + TSL）的每一帧都可以归结为 **6 个顺序衔接的渲染阶段**。本文梳理一张完整的全局地图，讲清 PBR、CSM/VSM、IBL、AO、GI、Lumen、SSR、Hillaire 大气、体积云、Bloom、ACES、TAA/TSR 等核心技术各自所处的位置与视觉职责。

---

## 一、单帧渲染全景流水线

```mermaid
flowchart LR
    S1["1. 几何与 PBR 材质<br/>Albedo / Roughness / Normal"] --> S2["2. 直接光与阴影<br/>GGX / CSM / VSM / PCSS"]
    S2 --> S3["3. 间接光与反射<br/>IBL / AO / GI / SSR / Lumen"]
    S3 --> S4["4. 大气、体积云与雾效<br/>Hillaire 4-LUT / Clouds / Fog"]
    S4 --> S5["5. 相机光学后处理<br/>Exposure / Bloom / ACES / Grading"]
    S5 --> S6["6. 时序抗锯齿与降噪<br/>TAA / TRAA / TSR / Denoise"]
```

---

## 二、6 大阶段逐层拆解

| 阶段 | 核心技术名词 | 人眼看到的真实视觉差异（缺了会怎样） | UE 5.7 方案 | Three.js WebGPU / 本项目 |
| :--- | :--- | :--- | :--- | :--- |
| **1. 几何与材质** | **PBR**（Albedo / Roughness / Metalness / Normal）、G-Buffer / MRT、各向异性滤波 / `fwidth` 解析抗锯齿 | 区分金属、石块、磨砂塑料的物理质感；低掠射角远景纹理不闪烁、不出莫尔纹 | Nanite + PBR G-Buffer | `MeshStandardNodeMaterial` + TSL `fwidth`（已落地） |
| **2. 直接光与阴影** | **DirectionalLight**、**GGX BRDF**、**CSM / VSM / PCSS**、Contact Shadows | 太阳/月亮的亮暗面与镜面高光、远近都清晰的实体阴影、物体接缝贴合 | VSM（虚拟阴影贴图）+ 动态 `Source Angle` 软半影 | `SkyLightRig` + 4 级 `CSMShadowNode`（已落地） |
| **3. 间接光与反射**<br>*(真实体积感核心)* | **IBL（环境光）**<br>**AO（环境光遮蔽）**<br>**GI（全局光照）**<br>**SSR / 反射探针** | ① 背光面不是死黑，被 360° 天空照亮<br>② **墙角与球底自然柔暗**（天光被遮挡）<br>③ 地面/墙面把直射光反弹到暗部、产生色彩溢出<br>④ **金属球反射棋盘格地板**、水面映远山 | **SkyLight**<br>**Lumen AO**<br>**Lumen GI**<br>**Lumen Reflections**（Screen Trace → SDF/硬件光追 → SkyLight 三层接力） | `DynamicIBL` PMREM（已落地）<br>`GTAONode`（原生可用）<br>`SSGINode`（原生可用）<br>`SSRNode` / `CubeCamera`（原生可用） |
| **4. 参与介质**<br>*(天空库主战场)* | **物理大气（Hillaire 4-LUT）**<br>**空气透视（Aerial Perspective）**<br>**体积云（Volumetric Clouds）**<br>**高度雾 / 体积雾（God Rays）** | 蓝天、晚霞、地平线渐变、远山逐层退远的淡蓝雾气、带银边与云影的立体云层、山谷丁达尔光束 | `SkyAtmosphere`<br>`VolumetricCloud`<br>`ExponentialHeightFog`<br>`VolumetricFog` | Hillaire 4-LUT + 真实月面/星表 + 解析高度雾 `fog`（已落地）<br>实时体积云（Phase 2）<br>Froxel 体积光（Phase 4） |
| **5. 相机光学后处理**<br>*(HDR → 显示器)* | **Auto Exposure（自动曝光）**<br>**Bloom（光学泛光）**<br>**Tone Mapping（ACES / AgX）**<br>**Color Grading（色彩分级）** | ① 昼夜或明暗场景切换自动适配亮度<br>② 太阳/亮灯周围产生柔和光学泛光<br>③ 把 `0~30+` 的线性 HDR 物理亮度平滑压缩进显示器 `0~1`，防止高光死白断层<br>④ 电影感色调统一 | PostProcessVolume（Eye Adaptation + Bloom + ACES + Grading） | `PostProcessing` + `bloom()` + `ACESFilmic` + 全局 `contrast` / `saturation`（已落地） |
| **6. 抗锯齿与时序降噪** | **TAA / TRAA / TSR**、**Denoise** | 消除几何边缘锯齿；更关键的是**按运动矢量复用前几帧采样结果**，让 SSGI、SSR、体积云、软阴影能以极低单帧开销跑出干净无噪点的画面 | TSR（时序超分）+ Lumen Denoiser | `TRAANode` / `DenoiseNode`（原生可用） |

---

## 三、建立渲染直觉的 4 条核心规律

1. **阶段 1 + 2 管「物理骨架」**：材质反照率是否准确、法线与阴影是否贴合不漏光，决定了画面的基础可信度。
2. **阶段 3 管「落地感与体积感」**：单靠直射光 + 天空 IBL，物体仍会有轻微的“悬浮塑料感”；加上 **AO（接触/天光遮蔽）+ GI（地面反弹光）+ SSR（真实几何反射）**，球体、建筑和山体才会真正“长”在世界里。
3. **阶段 4 管「世界尺度与情绪氛围」**：蓝天、晨雾、星夜、云海、暴雨决定了一张图的宏观空间感与时间情绪，也是 `three-dynamic-sky` 核心库聚焦的边界。
4. **阶段 5 + 6 管「胶片感与画面纯净度」**：HDR 线性管线配合 ACES/AgX 色调映射、克制的 Bloom 以及时序抗锯齿/降噪，把“计算机渲染图”变成“电影摄影机画面”。

---

## 四、关联文档

- UE 5.7 + UDS 对标施工总表：[roadmap-ue5-uds-parity.md](./roadmap-ue5-uds-parity.md)
- Hillaire (2020) 4-LUT 实时物理大气：[2026-12-06-hillaire-atmosphere-architecture.md](./2026-12-06-hillaire-atmosphere-architecture.md)
- 天空与场景光照耦合（CSM + DynamicIBL）：[2026-12-07-sky-lighting-csm-and-dynamic-ibl.md](./2026-12-07-sky-lighting-csm-and-dynamic-ibl.md)
- 影视级夜空、真实星表与解析高度雾：[2026-12-07-uds-night-sky-and-fog-architecture.md](./2026-12-07-uds-night-sky-and-fog-architecture.md)
