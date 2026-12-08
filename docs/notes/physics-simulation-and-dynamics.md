# 前置物理与动画仿真（Stage 0）：重力、流体、CFD 风场与 GPU 动力学

在广义计算机图形学中，**物理仿真（Simulation）**位于渲染管线 Stage 1 之前（可称为 **Stage 0**）：它负责回答 **“这一帧物体、顶点、粒子和烟雾应该动到哪里”**，再把最终的变换矩阵、变形顶点与密度场交给渲染 Stage 1~6 去着色成像。

---

## 一、Stage 0 与渲染管线的职责边界

```mermaid
flowchart LR
    SIM["Stage 0: 物理与动画仿真<br/>重力 / 刚体 / 布料 / 流体 / CFD 风场"] --> R1["Stage 1: 几何与材质<br/>接收变换矩阵与变形顶点"]
    SIM -. "风场 / 密度场 / 速度场" .-> R4["Stage 4: 参与介质<br/>体积云飘动 / 烟雾 / 雨雪着色"]
```

- **游戏逻辑层物理（CPU 主导）**：影响玩法碰撞、角色站立、车辆与建筑坍塌（如 UE5 Chaos / Jolt / Rapier），算完刚体变换矩阵喂给 Stage 1。
- **装饰性视觉物理（GPU Compute / Shader 主导）**：不需要回传 CPU 参与游戏碰撞，直接在 GPU 里结合重力、风场与地形高度做百万级并行更新（如雨雪、落叶、旗帜、草叶压弯）。

---

## 二、物理仿真的 5 大核心范畴

| 仿真范畴 | 代表算法 / 引擎 | 真实效果与工程落点 |
| :--- | :--- | :--- |
| **1. 刚体、重力与破碎**<br>*(Rigid Body & Fracture)* | 牛顿力学（$F = mg$）、碰撞体（BVH/Sweep）、约束关节、Voronoi 破碎 | 角色跳跃落地、车辆翻滚、建筑动态坍塌与碎石飞溅（CPU 物理引擎主导） |
| **2. 布料、毛发与软体**<br>*(Cloth, Hair & Soft Body)* | **XPBD**（扩展位置动力学）、**Verlet 积分**、**有限元（FEM）** | 披风与裙摆在重力下自然垂落、发丝随跑动飘舞、软体弹性挤压恢复（CPU/GPU 混合） |
| **3. 流体与颗粒物质**<br>*(Fluids & Granular)* | **Eulerian 网格（Navier-Stokes）**、**SPH（光滑粒子流体）**、**FLIP**、**MPM（物质点法）** | 瀑布倾泻、浪花飞溅、泥石流与积雪受压坍塌（MPM 可统一模拟雪、沙与流体） |
| **4. 风场与 CFD 气流**<br>*(Wind Field & CFD)* | **简化 CFD 网格求解**、**速度场平流（Advection）**、**Curl Noise（旋度无散涡旋噪声）** | 模拟气流绕过山谷与建筑的涡流，同时驱动体积云飘动、烟雾卷曲、树叶摇晃与雨雪斜飞 |
| **5. GPU 粒子与植被次级物理**<br>*(GPU VFX & Foliage)* | Compute Shader 粒子重力积分 + 高度场/深度缓冲碰撞 + 弹簧阻尼 | 百万级雨雪下落（`three-dynamic-sky` Phase 3 天气）、火星弹跳、草地受风与角色踩踏回弹 |

---

## 三、与 `three-dynamic-sky` 的联动点

- **Phase 2（实时体积云）**：风场与平流（Advection）驱动云层演化和漂移。
- **Phase 3（动态天气系统）**：GPU 粒子在重力 + 风场合力下模拟暴雨斜落与飞雪飘散，并结合地形高度或深度图做轻量碰撞/消隐。

---

## 四、关联文档

- 现代实时渲染管线全局地图：[modern-realtime-rendering-map.md](./modern-realtime-rendering-map.md)
- 风格化与非真实感渲染全景指南：[stylized-and-npr-rendering.md](./stylized-and-npr-rendering.md)
- UE 5.7 + UDS 对标施工总表：[roadmap-ue5-uds-parity.md](./roadmap-ue5-uds-parity.md)
