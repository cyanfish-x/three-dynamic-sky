---
layout: home

hero:
  name: three-dynamic-sky
  text: Three.js 动态天空与大气系统
  tagline: 基于 WebGPU + TSL，面向现代实时渲染的物理大气、昼夜光照、体积云与动态天气底座。
  actions:
    - theme: brand
      text: 快速上手
      link: /guide/getting-started
    - theme: alt
      text: 在线示例
      link: /examples/demos/01-minimal-sky/index.html
    - theme: alt
      text: 社区案例
      link: /showcase/

features:
  - title: WebGPU + TSL 原生管线
    details: 基于 Three.js WebGPURenderer 与 TSL 节点着色器构建，自动回退 WebGL2，为体积云与天气材质联动铺平道路。
  - title: 天文轨道与光照联动
    details: 内置经纬度/日期/时间太阳轨道计算，自动驱动主光源色温、方向、阴影与半球环境光。
  - title: 为图形学研究与创作而生
    details: 核心物理数学、渲染 Pass、着色器模块清晰解耦，既可开箱即用，也可作为实时渲染实验台。
---
