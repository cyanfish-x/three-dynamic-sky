# 影视级夜空、真实星表与解析高度雾技术复盘（对齐 UE5 UDS）

本文总结 `three-dynamic-sky` 在 Hillaire (2020) 4-LUT 物理大气之上，补齐 **UE5 Ultra Dynamic Sky (UDS)** 级昼夜闭环、真实月面、天文星空、全局色彩分级与解析指数高度雾过程中的核心图形学原理、方案对比与踩坑记录。

---

## 一、为什么纯物理夜空是黑的？—— 浦肯野效应与双大气光源

### 1. 纯物理 vs 电影感月夜（Cinematic Moonlight）
- 真实物理中，满月照度仅为太阳的约 $1 / 400,000$（`~0.25 lux` vs `100,000 lux`），且月光光谱本身接近中性甚至略偏暖。若按真实光通量 + 固定曝光渲染，夜空必然死黑。
- **浦肯野效应（Purkinje Effect / Scotopic Vision）**：人眼在暗光下由视锥细胞切换至视杆细胞，对短波蓝青光（`~507 nm`）更敏感，同时瞳孔放大、饱和度感知大幅下降。因此人眼感知到的月夜是**低饱和、偏冷银钢蓝、远山剪影清晰**的画面。

### 2. 复用 Hillaire 4-LUT 的双大气光源（Dual Atmosphere Light）
在 [SkyViewLUTPass.ts](../../src/passes/SkyViewLUTPass.ts) 与 [AerialPerspectiveLUTPass.ts](../../src/passes/AerialPerspectiveLUTPass.ts) 中，于日落后平滑接入**第二大气光源（月亮）**与高层 **Airglow** 底噪：
- 同一套瑞利 + 米氏 + 多次散射积分自动产出**柔和月晕**、**夜空渐变**、**IBL 暗蓝地面反弹**以及**远山逐层退远的深蓝雾影（Night Aerial Perspective）**。
- 白天（`sunDir.y > 0.14`）权重严格归零，对日间 Hillaire 物理精度零干扰。

### 3. 踩坑：高饱和“宝蓝塑料感”与暖色地形吃能量
- **现象**：初版给月光散射设了强蓝偏色 `vec3(0.46, 0.68, 1.0)`，天空变成荧光宝蓝，且暖棕色远山与地面几乎黑成剪影。
- **根因**：① 瑞利散射本身蓝/红比值已达 `5.7×`，再乘强蓝偏色导致蓝通道被双重放大 `12×+`；② 暖棕色地表 `(0.46, 0.36, 0.25)` 与高饱和深蓝光相乘损失约 **75% 漫反射能量**。
- **解法**：月光大气散射色与方向光色回归**中性冷银白**（`vec3(0.76, 0.84, 0.98)` / `#cdd9ef`），并对夜间大气叠加轻度暗视觉去饱和（`mix(color, luma, 0.34)`），立刻还原出 UDS 克制的冷银钢蓝质感。

---

## 二、真实月面渲染：NASA LRO 贴图 + 环形山微法线 + 抗 Bloom 洗白

1. **为什么不用纯噪声程序化月面**：人眼对月球正面的静海、风暴洋、危海、第谷辐射纹辨识度极高；由于月球潮汐锁定，永远只有一面朝向地球，仅需一张圆盘投影图。官方 **NASA LRO WAC Nearside Mosaic**（Public Domain）裁切为 `512×512` 仅 ~62 KB（[moonTextureData.ts](../../src/assets/moonTextureData.ts)）。
2. **4-tap 微法线浮雕与月相**：在 [skyDomeNode.ts](../../src/shaders/atmosphere/skyDomeNode.ts) 中对月面贴图做 4 点亮度梯度求微法线，扰动球面法线后再与月相光照方向点乘——弦月明暗交界线（Terminator）上可直接浮现真实的环形山立体凹凸；暗面叠加柔和蓝灰**地照（Earthshine）**。
3. **抗 Bloom 洗白曝光校准**：初版将月面亮度乘到 `2.6`（超过 Bloom 阈值 `1.4`），导致暗月海与亮高地一起被 ACES + Bloom 洗成白饼。校准为 `~0.22（暗月海）~ 1.30（亮高地）` 线性 HDR 后，月面纹理清晰锐利，外层柔光统一交由独立的 `Lunar Aureole` 负责。
4. **高度角色温**：保留贴近地平线（`< 8°`）的月出暖黄衰减，升高后平滑过渡为清冷银白。

---

## 三、三种星空渲染方案对比与 1-Draw-Call 落地

| 维度 | 高分星图贴图（UE5 UDS） | 真实星表 Instanced（RDR2 / 本项目） | `fwidth` 程序化星场（纯 Shader） |
| :--- | :--- | :--- | :--- |
| **GPU 耗时** | 极低（`~0.02 ms`） | 极低（`~0.03–0.05 ms`，1 Draw Call） | 中低（`~0.08–0.15 ms`，全屏像素计算） |
| **显存 / 体积** | 重（4K 贴图 `24~32 MB` VRAM / `0.5~3 MB` 文件） | 极轻（5,361 颗星二进制仅 **32 KB**） | 0 |
| **精细度与防闪烁** | 默认 FOV 极稳，但窄 FOV 拉近易发糊 | **任意 FOV 永远 1~2px 锐利高斯星点，0 闪烁，有真实星座** | 静止细腻，但晶格感强、无真实星座 |

**WebGPU 关键工程细节（[StarfieldMesh.ts](../../src/lighting/StarfieldMesh.ts)）**：
- **避开 WebGPU `point-list` 1px 硬限制**：使用 `InstancedBufferGeometry` + 屏幕空间物理像素 Billboard 展开（基于 `screenSize` 与 `screenDPR`），WebGPU / WebGL2 双端尺寸完全一致。
- **单 Draw Call 双层合批（15,361 颗星）**：
  - **Layer 1**：5,361 颗真实 **Yale Bright Star Catalog (BSC5)** 肉眼恒星（`Vmag <= 6.05`，6 字节/星紧凑二进制编码），带真实 B-V 黑体色温与基于纬度/恒星时的周日视运动旋转；
  - **Layer 2**：10,000 颗确定性 1px 背景星尘（45% 沿银道面加密，0 KB 额外包体），补齐星野密度；
  - 统一做地平线大气消光、满月近旁微弱冲淡与月盘精确遮挡。

---

## 四、UDS 全局色彩分级：`Contrast` 与 `Saturation`

UE5 UDS 顶层的 `Contrast` 与 `Saturation` 并非夜空专用，而是 **24 小时全局生效** 的天空色彩分级，直接决定白天的清透度、黄昏的浓郁度以及夜空是“清冷银灰”还是“梦幻深蓝”。

- **数学实现**（[atmosphereCommon.ts](../../src/shaders/atmosphere/atmosphereCommon.ts) `applySkyColorGrading`）：
  1. 以 `0.18`（18% 中灰）为支点做线性空间对比度幂次变换：$(C / 0.18)^{\text{contrast}} \times 0.18$，保持整体曝光稳定；
  2. 按 Rec.709 亮度 $Y$ 做饱和度混合/外推：$\max(\text{mix}(Y, C, \text{saturation}), 0)$。
- **挂载位置**：统一挂在 `SkyViewLUTPass` 与 `AerialPerspectiveLUTPass` 输出端——既保证**天空穹顶、DynamicIBL 环境反射与远山雾气**色调 100% 同步，又避开 `28.0` HDR 太阳核心盘防止炸飞 Bloom。

---

## 五、解析指数高度雾与能量守恒光照（UDS `Fog` 拆解）

### 1. 为什么 `turbidity` 盖不住太阳，而 `Fog` 可以？
- 晴空背景 Mie 气溶胶消光系数仅 $\sigma_{\text{mie}} = 4.4\times 10^{-3}\text{ km}^{-1}$，即使 `turbidity = 8` 在 `30°` 仰角仍有 `95%` 透射率。
- 贴地浓雾的消光密度高出数百倍，且沿射线积分到无穷远（覆盖天空、太阳、月亮与星空）：
  $$\tau_{\text{sky}}(\theta) = \frac{\sigma_0 \, H_{\text{fog}}}{\max(\sin\theta,\; \epsilon)}, \qquad T_{\text{fog}} = e^{-\tau_{\text{sky}}}$$
- 有限距离地景使用同源解析积分（[aerialPerspectiveNode.ts](../../src/shaders/atmosphere/aerialPerspectiveNode.ts)），地平线无缝衔接、零额外 Pass、雾色直接采样 `SkyViewLUT` 地平线自动匹配昼夜色温。

### 2. 三个必须避开的坑
1. **高度雾不能污染 `DynamicIBL` 的垂直天地对比**：若把浓雾混进 IBL 烘焙，金属球会失去天地分界线、近景物体全洗成灰汤。正确做法是视觉穹顶叠加高度雾，而 IBL 仅在同纬度做**水平方位角各向同性化**（保留垂直天地反差，打散太阳方位角上的尖锐金黄热点，防止地板在浓雾天仍反射出太阳光柱）。
2. **设置近景起始距离（`Start Distance = 35m`）**：避免相机正前方的物体和阴影被灰雾糊脸。
3. **直射 → 漫反射能量守恒转移（[atmosphere.ts](../../src/core/atmosphere.ts)）**：浓雾按太阳仰角光学厚度将直射主光衰减至 `16%~18%`（消除地板刺眼高光条），同时把散射掉的能量补偿给天空漫反射（最高 `+45%`），保持前景层次与柔和阴影。
