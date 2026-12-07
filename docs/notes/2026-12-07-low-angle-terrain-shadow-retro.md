# 低角度远山阴影漏光与失真排查复盘

## 一、问题现象

在破晓低太阳高度角（`5.13°`）下，面向太阳观察 `1600m × 1600m` 盆地地形时，远山投射到平地的阴影同时出现三个异常现象：

1. **山脚孤立高光斑**：山脚阴影带内部凭空出现一块明亮的受光反光斑，看起来像阳光穿山漏光。
2. **水平截断线与巨型锯齿块**：抬高相机视角俯视盆地时，阴影前缘出现一条锐利的水平分界线，分界线远端阴影边缘呈 10m 级巨型阶梯方块。
3. **阴影发灰、缺乏对比度**：与 UE5 参考图相比，盆地阴影整体发灰，不够沉稳。

---

## 二、前几轮弯路与教训

在引入定量探针前，曾凭直觉做过多轮尝试，均未能根除主问题：

| 尝试方向 | 结果 | 失败原因 |
| :--- | :--- | :--- |
| 将地形材质设为 `shadowSide = DoubleSide` | 平地出现满屏斑马纹 **Shadow Acne** | Three.js `CSMShadowNode` 仅缩放 `bias`，**不会按级联纹素尺寸缩放 `normalBias`**。Cascade 3 在 `5.13°` 掠射角下单纹素地面投影长达 `~10.4m`，`normalBias = 0.005` 完全压不住自阴影；若把 `normalBias` 调大到能压住 Cascade 3，又会导致 Cascade 0 近景标定球严重 **Peter Panning** |
| 拉大 `lightMargin` / 调整 `HemisphereLight` / 调低 Aerial Perspective | 阴影整体明暗微调，但山脚孤立高光斑纹丝不动 | 误以为是山脊超出阴影视锥或环境光过亮，未用数据验证几何遮挡与 Shadow Map 写入状态 |

---

## 三、定量探针定位根因

通过假设驱动探针（射线遮挡 `H1` + CSM 级联边界投影 `H2` + 光照状态 `H3` + IBL/AP 状态 `H4`）一次性采集到关键数值：

- **`H1`（地形射线遮挡采样）**：
  - `sunElevDeg = 5.13°`，沿太阳方位角的山脊最高约 `30m`（位于 `d ≈ 574m`）。
  - `d = 0..160m` 未命中山体（$\arctan(30 / 574) \approx 2.99^\circ < 5.13^\circ$，前景确实处于太阳直射区）。
  - `d = 360m`（盆地边缘，`y = 0`）到 `d = 453.8m`（山脚坡面，`y = 6.8m`）之间的平均坡度仅为：
    $$\theta_{\text{slope}} = \arctan\left(\frac{6.8}{453.8 - 360}\right) = \mathbf{4.15^\circ < 5.13^\circ}$$
- **`H2`（CSM 级联边界）**：
  - `breaks = [0.046, 0.098, 0.217, 1.0]`，`maxFar = 1000`。
  - Cascade 2（`98m~217m`）宽 `411.7m`，而 Cascade 3（`217m~1000m`）一口气塞入 **78% 的阴影距离**，宽达 `1896.7m`（`4.6×` 分辨率断崖）。

---

## 四、三大根因与最终解法

| 异常现象 | 底层物理 / 管线根因 | 最终解法 |
| :--- | :--- | :--- |
| **山脚阴影内孤立高光斑** | `PlaneGeometry` 地形是零厚度单面网格，而 Three.js WebGPU 阴影通道默认 **`BackSide` 剔除**。凡是 `dot(N, L) > 0` 的三角面（整面迎光坡 + 坡度 `4.15° < 5.13°` 的山脚缓坡）对太阳而言都是 Front-Facing，在 Shadow Map 中被直接剔除挖出空洞，阳光穿山打在山脚 | 在 [ueTemplateTerrain.ts](../../examples/shared/world/ueTemplateTerrain.ts) 中将地形合并为**闭合双壳网格**（在单次 Draw Call 内追加一层向下偏移 `1.5m`、法线与绕序翻转的底壳）。主相机俯视时底壳背面剔除零 Overdraw；`BackSide` 阴影通道可完整写入所有迎光坡与缓坡，且平地底壳位于 `y = -1.5m`，彻底杜绝穿山漏光的同时保持 **0 Shadow Acne、0 Peter Panning** |
| **水平级联接缝 + 巨型阶梯方块** | `splitLambda = 0.82` 将 `217m~1000m` 全部压进 Cascade 3，造成 `217m` 处 `4.6×` 纹素断崖；在 `5.13°` 掠射角下，单纹素投影到地面长达 `0.93m / sin(5.13°) ≈ 10.4m`。此外上游 `CSMShadowNode._setupFade()` 存在 `Math.max` 与 `Math.min` 不一致的边界问题 | 在 [SkyLightRig.ts](../../src/lighting/SkyLightRig.ts) 中平衡默认 CSM 参数：`splitLambda = 0.65`、`maxFar = 900`、`lightMargin = 1500`、`radius = 2.0`、`fade = false`，让 Cascade 2 覆盖中景阴影边界，Cascade 3 有效分辨率提升近 `2×` |
| **阴影发灰、缺乏层次** | ① `DynamicIBL`（`scene.environment`）与 `HemisphereLight` 同时照亮阴影区造成双重环境光叠加；② 晨曦地平线在 PMREM 烘焙中亮度过高；③ 广场地面原先 `roughness = 0.27~0.38` 偏镜面，在阴影区仍对未受遮挡的 IBL 产生极强掠射菲涅尔反射 | ① [DynamicSky.ts](../../src/DynamicSky.ts) 启用 `DynamicIBL` 时自动将 `HemisphereLight` 缩放到 `0.12×`；② [skyDomeNode.ts](../../src/shaders/atmosphere/skyDomeNode.ts) 在 IBL 烘焙通道加入地平线柔光压缩；③ [ueTemplateTerrain.ts](../../examples/shared/world/ueTemplateTerrain.ts) 将广场粗糙度校准至 UE5 `M_WorldGridMaterial` 哑光区间 `0.58~0.72` |

---

## 五、可复用的图形学排查原则

1. **开放单面高度场 ≠ 闭合实体**：在默认 `BackSide` 阴影剔除的渲染管线中，任何无厚度的单面地形在低太阳高度角下都会因 `slope < sunElevation` 出现穿山漏光；闭合底壳/裙边比强行切 `DoubleSide` + 硬调 `bias` 更稳健。
2. **CSM 级联要算掠射投影纹素**：平地低角度阴影的真实地面误差是 `texelSize / sin(sunElevation)`，而不仅是 `texelSize`；过度偏置 `splitLambda` 会把远端级联压垮。
3. **先量化再改代码**：遇到多重视觉伪影叠加时，优先用脚本探针分离「几何遮挡 / Shadow Map 边界 / 光照与 IBL 能量」三层变量，能避免多轮盲调。
