# 几何建模与程序化生成（Modeling & PCG）

作为计算机图形学三大支柱中的第一环，**Modeling（建模与内容生成）**在游戏/仿真开始前或资产加载阶段完成，负责回答 **“世界里有什么物体、地形长什么样、几何拓扑如何组织”**，再将网格、SDF 或高斯体输出给 Stage 0（物理仿真）与 Stage 1（几何渲染）。

---

## 一、几何表达的 4 种主流形态

| 表达方式 | 原理与优势 | 典型应用场景 |
| :--- | :--- | :--- |
| **1. 显式多边形网格**<br>*(Polygon Mesh / Nanite Meshlet)* | 顶点 + 三角面片构成边界表面，硬件光栅化原生支持；Nanite 将其切分为 Meshlet 簇树实现像素级自动 LOD | 游戏角色、建筑、载具、开放世界资产 |
| **2. 隐式曲面与有向距离场**<br>*(SDF / Voxel)* | 用空间函数 $f(x,y,z)=0$ 表达表面，天然支持布尔挖洞、平滑融合与球体追踪（Sphere Tracing） | 地形洞穴、体素破坏、Lumen Global SDF 场景代理 |
| **3. 参数化曲面**<br>*(NURBS / Subdivision)* | 数学曲线/控制网生成无限光滑曲面，按需细分成三角面 | 工业 CAD、汽车造型、影视级角色细分 |
| **4. 神经与高斯辐射场**<br>*(NeRF / 3D Gaussian Splatting)* | 跳过传统建模与 UV 贴图，用隐式 MLP 或数百万个各向异性 3D 高斯椭球直接拟合真实摄影扫描世界 | 实景三维重建、数字孪生、无人机航测实景 |

---

## 二、程序化内容生成（PCG）与地貌侵蚀

相比纯手工雕刻，大世界开发普遍使用 **PCG（Procedural Content Generation）** 通过算法自动批量生成地形、路网与植被分布：

1. **程序化地形噪声（Terrain Heightfield）**
   - 用 **FBM（分形布朗运动）**、**Ridged Multifractal（尖脊噪声）** 与 **Voronoi 板块构造** 搭出宏观盆地、山脉骨架（如 `three-dynamic-sky` 示例里的 C2 五次方平滑盆地）。
2. **物理驱动地貌侵蚀（Hydraulic & Thermal Erosion）**
   - 在生成/离线阶段借用流体思路跑上万次迭代，把死板的数学噪声雕琢出真实地质结构：
     - **水力侵蚀（Hydraulic Erosion）**：模拟降雨汇聚成径流，冲刷出树枝状峡谷与冲沟，并在坡底搬运沉积出冲积扇；
     - **热力侵蚀（Thermal Erosion）**：陡坡超过休止角时发生风化滑落，在崖壁脚下自然形成碎石坡。
3. **规则与生态散布（L-System / Poisson Disk）**
   - **L-System** 递归生长树木枝干分叉；**泊松盘采样（Poisson Disk Sampling）**结合坡度/海拔/湿度遮罩，在地形上均匀而不规则地散布森林、草丛与岩石。

---

## 三、关联文档

- 计算机图形学与实时管线全局地图：[modern-realtime-rendering-map.md](./modern-realtime-rendering-map.md)
- 前置物理与动画仿真（Stage 0）：[physics-simulation-and-dynamics.md](./physics-simulation-and-dynamics.md)
- 风格化与非真实感渲染全景指南：[stylized-and-npr-rendering.md](./stylized-and-npr-rendering.md)
