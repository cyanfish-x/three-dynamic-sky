# Hillaire (2020) 实时物理大气 4-LUT 管线剖析（WebGPU + TSL）

本文整理 `three-dynamic-sky` Phase 1 物理大气系统的核心架构：基于 Sébastien Hillaire (EGSR 2020) *A Scalable and Production Ready Sky and Atmosphere Rendering Technique* 的完整 4 张实时 LUT 管线，在 Three.js **WebGPU + TSL** 上以纯 Fragment Pass 实现（自动兼容 WebGL2 回退），零外部离线资产、全参数实时驱动。

---

## 一、整体管线架构与 4 张核心 LUT

传统 Bruneton (2008) 方案需要 4D 预计算纹理，参数改动无法实时重算；Hillaire (2020) 将大气拆解为 **4 张轻量实时 LUT**，并配合细粒度脏标记做到**静态帧 0 GPU 烘焙开销**：

| LUT | 分辨率 | 物理含义 | 重算触发条件 | 实现文件 |
| :--- | :--- | :--- | :--- | :--- |
| **#1 Transmittance LUT** | `256×64` | 任意海拔、任意仰角到达大气层顶的瑞利 + 米氏 + 臭氧光谱透射率 $T(\mathbf{x}, \mathbf{v})$ | 大气介质参数变更（`turbidity` / `rayleigh` / `ozone` / 星球半径等） | [TransmittanceLUTPass.ts](../../src/passes/TransmittanceLUTPass.ts) |
| **#2 Multi-Scattering LUT** | `32×32` | 各向同性无限阶多次散射近似 $\psi_{\text{ms}} = L_{\text{2nd}} / (1 - f_{\text{ms}})$ | 与 LUT #1 联动（介质变更时重算） | [MultiScatteringLUTPass.ts](../../src/passes/MultiScatteringLUTPass.ts) |
| **#3 Sky-View LUT** | `192×108` | 当前相机海拔下的全天空辐射亮度，地平线采用非线性平方根加密映射 | 太阳/月亮位置、相机海拔或色彩参数变更 | [SkyViewLUTPass.ts](../../src/passes/SkyViewLUTPass.ts) |
| **#4 Aerial Perspective LUT** | `32×32×32` Froxel（展开为 `1024×32` 2D Atlas） | 相机视锥对齐的 3D 远景空气透视（`rgb` = 累计入散射，`a` = 平均透射率），深度按二次方分布近密远疏 | 相机视锥四角向量变化或大气参数变更 | [AerialPerspectiveLUTPass.ts](../../src/passes/AerialPerspectiveLUTPass.ts) |

---

## 二、大气物理模型与关键公式

1. **三组分大气介质**（[atmosphereCommon.ts](../../src/shaders/atmosphere/atmosphereCommon.ts)）
   - **Rayleigh（瑞利散射）**：标高 $H_R = 8.0\text{ km}$，系数 $(5.802, 13.558, 33.1) \times 10^{-3}\text{ km}^{-1}$，主导蓝天与红日落。
   - **Mie（米氏气溶胶）**：标高 $H_M = 1.2\text{ km}$，采用 Cornette-Shanks 相位函数（各向异性因子 $g \approx 0.8$），主导太阳周边的明亮前向散射日冕与低空薄雾。
   - **Ozone（臭氧吸收）**：25 km 处三角分布（半宽 15 km），吸收橙红/黄绿波段，在日落/蓝调暮色时呈现出深邃的紫蓝色天顶。
2. **解析积分单步能量守恒**
   - 每步光线步进不用粗糙的欧拉近似 $S \cdot \Delta t$，而是采用 Hillaire 精确解析积分：
     $$\Delta L = \text{throughput} \cdot S \cdot \frac{1 - e^{-\sigma_t \Delta t}}{\sigma_t}$$
   - 保证大步长或高消光下依然严格能量守恒、不出现过曝条带。

---

## 三、WebGPU + TSL 落地中的 7 个关键渲染难点

| 渲染难点 | 底层根因 | 解决方案 |
| :--- | :--- | :--- |
| **1. WebGPU 下天空上下颠倒** | WebGPU `RenderTarget` 纹理原点在左上角，而 `PlaneGeometry` 的 `uv().y` 原点在左下角，导致 LUT 写入与采样在 Y 轴反向 | 所有全屏离屏 LUT Pass 统一改用 TSL **`screenUV`**，在 WebGPU 与 WebGL2 双端坐标完全对齐 |
| **2. 离屏 LUT 能量失真 / 发灰** | 烘焙线性 HDR 物理量（透射率、辐射亮度）时若未关 ToneMapping，数值会被 ACES 非线性压扁 | `FullscreenPass` 渲染前临时切 `renderer.toneMapping = NoToneMapping` 且材质 `toneMapped = false`，渲染完毕立即还原 |
| **3. 地平线过曝白带** | 近地米氏气溶胶标高仅 `1.2 km`，等距步进在贴近地平线的超长光程下严重过采样积分 | `SkyViewLUTPass` 改用 Hillaire **二次方非均匀步长**（`t = s² · tMax`），近地加密、高空放宽 |
| **4. 地平线以下纯黑、金属球下半球发黑** | 向下视线击中虚拟星球地表时空气光程极短，仅积分空气散射近乎为零，缺少地表受光反弹 | 射线命中虚拟地表时叠加 `groundAlbedo` 受太阳直射透射光 + `MultiScatteringLUT` 照亮的漫反射反弹，让下半球与 IBL 反射自然真实 |
| **5. 太阳圆盘像硬边贴图、缺乏眩光** | `192×108` 低分 `SkyViewLUT` 抹平了太阳周边 `0.5°~4°` 尖锐米氏峰 | 逐像素穹顶叠加三层太阳结构（Limb Darkening 边缘昏暗核心盘 + 内/外层米氏日冕），配合 WebGPU TSL `PostProcessing` + `bloom()` |
| **6. 太阳被山遮挡后地面仍穿山反光（Double-Counting the Sun）** | `scene.environment`（PMREM IBL）不走 Shadow Map；把高 HDR 太阳圆盘一并烘进 IBL 会导致直射高光无视遮挡穿透山体 | `createSkyDomeMaterial` 拆出 `includeSunDisk` 开关：`DynamicIBL` 烘焙时关闭太阳圆盘并柔化地平线前向眩光，直射高光与阴影统一交由 `SkyLightRig`（4 级 CSM）负责 |
| **7. 3D 空气透视在 WebGL2 兼容与切片串色** | WebGL2 下 3D 纹理写入不如 2D Atlas 通用；双线性滤波若不钳制切片内 UV 会在相邻深度切片边缘漏色 | 将 `32×32×32` Froxel 水平展开为 `1024×32` 2D HalfFloat Atlas，采样时把切片内 `u` 钳制在 `[0.5/32, 31.5/32]` 再做手工三线性插值，并仅对有限深度几何体（`linearDepth < 0.9995`）合成 |

---

## 四、关联文档

- 大地形低角度阴影与 CSM 深度排查：[2026-12-07-low-angle-terrain-shadow-retro.md](./2026-12-07-low-angle-terrain-shadow-retro.md)
- 影视级夜空、真实星表与解析高度雾（对齐 UE5 UDS）：[2026-12-07-uds-night-sky-and-fog-architecture.md](./2026-12-07-uds-night-sky-and-fog-architecture.md)
