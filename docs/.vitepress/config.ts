import { defineConfig } from 'vitepress'

export default defineConfig({
  title: 'three-dynamic-sky',
  description: 'WebGPU + TSL dynamic sky, atmosphere, volumetric clouds, and weather system for Three.js.',
  outDir: '../dist-site',
  cleanUrls: true,
  themeConfig: {
    nav: [
      { text: '快速上手', link: '/guide/getting-started' },
      { text: '社区案例', link: '/showcase/' },
      { text: '在线示例', link: '/examples/index.html', target: '_self' },
    ],
    sidebar: {
      '/guide/': [
        {
          text: '指南',
          items: [
            { text: '快速上手', link: '/guide/getting-started' },
          ],
        },
      ],
    },
    socialLinks: [
      { icon: 'github', link: 'https://github.com/cyanfish-x/three-dynamic-sky' },
    ],
  },
})
