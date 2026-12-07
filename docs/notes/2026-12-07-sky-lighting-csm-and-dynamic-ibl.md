# 天空与场景光照耦合：`SkyLightRig`（4 级 CSM）+ `DynamicIBL`（PMREM）架构剖析

Hillaire (2020) 4-LUT 管线解决了“天空长什么样”，但背景球本身不会自动照亮地景、不会投射阴影、也不会让金属球反射出蓝天或晚霞。为了让 3D 场景与动态天空严丝合缝融为一体，`three-dynamic-sky` 将场景光照严格拆分为 **直射光（`SkyLightRig`）** 与 **环境光/反射（`DynamicIBL`）** 两条协同管线，完整对齐 UE5 的 **`DirectionalLight` + `SkyLight`** 架构。

---

## 一、整体分工（对比 UE5）

| 模块 | UE5 对应组件 | 核心职责 | 实现文件 |
| :--- | :--- | :--- | :--- |
| **`SkyLightRig`** | `DirectionalLight` + CSM/VSM | 太阳/月亮直射光色温与强度、远近清晰的 4 级级联阴影、无 IBL 时的半球补光 | [SkyLightRig.ts](../../src/lighting/SkyLightRig.ts) |
| **`DynamicIBL`** | `SkyLight`（Real-Time Capture） | 将实时 360° 天空球烘焙为多级粗糙度 PMREM 贴图，驱动全场景环境漫反射与金属/地板镜面反射 | [DynamicIBL.ts](../../src/lighting/DynamicIBL.ts) |

---

## 二、`SkyLightRig`：星历联动直射光与 4 级 `CSMShadowNode`

### 1. 太阳/月光色温与能量的物理耦合
- **日间与晨昏**：[atmosphere.ts](../../src/core/atmosphere.ts) 采用 Kasten-Young 大气质量公式估算海平面光谱透射率（与 GPU `TransmittanceLUT` 同源），自动驱动主方向光在正午呈清白日光、破晓/日落自动泛金橙红。
- **昼夜无缝交接**：当太阳高度角降至 `-0.03` 以下，太阳光先平滑淡出至 0，随后主方向光切换至真实月轨方向（`computeLunarPosition`）并过渡为冷银月光 `#cdd9ef`，继续走同一套 CSM 投射远山月影，零跳变、零地下反穿阴影。
- **浓雾能量守恒（Direct → Diffuse）**：当 `fog > 0` 时，直射光按雾光学厚度衰减（消除浓雾天地板上不合理的刺眼反光条），同时将散射掉的能量柔和补偿给漫反射天空光。

### 2. 4 级 `CSMShadowNode`（级联阴影贴图）
- **为什么必须用 CSM**：在 `1600m × 1600m` 大盆地场景中，若只用 1 张 `2048×2048` 阴影图，单纹素摊到地面近 1 米，近景物体阴影会碎成锯齿。
- **Practical Split（近密远疏分割）**：将相机视锥切成 4 段，每段独占一张 `2048×2048` Shadow Map——Cascade 0 聚焦近景几十米（厘米级锐利阴影），Cascade 1~2 覆盖中景盆地，Cascade 3 包住 `900m` 远山。
- **必须避开的 3 个 CSM 工程坑**：
  1. **`shadow.camera.far` 自动扩容**：`CSMShadowNode` 克隆主光源的 `shadow.camera` 时不会自动放大 `far`。阴影相机沿光线回退 `lightMargin`（`1500m`）以包住视锥外的遮挡山脉后，必须将 `far` 设为 `max(far, maxFar + lightMargin * 2)`，否则远端阴影会被远平面截断成水平直线。
  2. **平衡 `splitLambda`（`0.65`）**：若把 `splitLambda` 设得过高（如 `0.82`），78% 的阴影距离会被塞进最后一级，在低太阳高度角下产生 `4.6×` 分辨率断崖与 10m 级阶梯锯齿。
  3. **禁止对 `BackSide` 阴影使用大负 `bias`**：Three.js 默认用背面写深度图，大 `lightMargin` 下负 `bias` 会把地面采样点抬高穿透球底造成亮洞（Peter Panning）；设 `bias = 0, normalBias = 0.005` 即可保持贴合无洞。

---

## 三、`DynamicIBL`：实时 PMREM 环境反射与防双计机制

### 1. PMREM 的工作原理
- **痛点**：不同粗糙度（`roughness = 0` 光滑金属 → `roughness = 1` 哑光陶土）对 360° 天空的反射卷积核宽度完全不同，逐像素实时积分开销不可接受。
- **解法**：`PMREMGenerator` 将当前天空球渲染到微缩离屏场景，并预先按粗糙度级别过滤卷积为一张多级环境贴图挂载到 `scene.environment`。渲染时任意 PBR 材质**只需 1 次纹理采样**即可获得物理正确的天空漫反射与镜面反射。
- **零静态帧开销**：通过 `AtmosphereLUTSystem` 细粒度脏标记驱动，仅当太阳/月亮位置、雾度或大气介质变化时重烘一次，相机旋转或静止帧 **0 ms 开销**。

### 2. 防止能量失真的 4 条核心约定
1. **No Double-Counting the Sun（绝不重复计太阳）**：[skyDomeNode.ts](../../src/shaders/atmosphere/skyDomeNode.ts) 提供 `includeSunDisk` 开关。IBL 烘焙材质关闭太阳圆盘、月盘与星空，仅保留平滑大气散射；否则 IBL 会无视 Shadow Map，把高 HDR 太阳高光直接穿透山体照到阴影地面上。
2. **禁止与 `HemisphereLight` 双重叠加**：在 [DynamicSky.ts](../../src/DynamicSky.ts) 中，只要传入 `targetScene` 启用了 `DynamicIBL`，`SkyLightRig` 自动将 `HemisphereLight` 缩放到 `0.12×`，避免阴影区吃双份天空环境光而发灰。
3. **压缩地平线前向眩光**：IBL 烘焙端对极亮的地平线前向散射做柔化压缩 `sky / (1 + sky * 0.65)`，防止低角度破晓时阴影地面出现穿透山体的掠射反光。
4. **浓雾仅做水平方位角各向同性化，不污染天地反差**：当 `fog > 0` 时，高度雾只作用于视觉天空穹顶，不混入 IBL；IBL 仅在同纬度混合不同方位角采样，把太阳方位角上的金黄热点打散均匀，从而**同时保住金属球锐利的天地分界线，又消除浓雾天地板的金色太阳光柱**。

---

## 四、关联文档

- Hillaire (2020) 4-LUT 实时物理大气管线：[2026-12-06-hillaire-atmosphere-architecture.md](./2026-12-06-hillaire-atmosphere-architecture.md)
- 低角度远山阴影漏光与 CSM 排查复盘：[2026-12-07-low-angle-terrain-shadow-retro.md](./2026-12-07-low-angle-terrain-shadow-retro.md)
- 影视级夜空、真实星表与解析高度雾：[2026-12-07-uds-night-sky-and-fog-architecture.md](./2026-12-07-uds-night-sky-and-fog-architecture.md)
