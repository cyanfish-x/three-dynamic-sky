# three-dynamic-sky

An open-source **WebGPU + TSL** dynamic sky, atmosphere, volumetric clouds, and weather system for Three.js — inspired by Unreal Engine's Ultra Dynamic Sky (UDS).

## Highlights

- **WebGPU + TSL Native**: Built on `THREE.WebGPURenderer` and `three/tsl` with automatic WebGL2 fallback.
- **Astronomical Ephemeris & Coupled Lighting**: Local time, date, and latitude drive sun direction, sky radiance, directional light color/intensity, and hemisphere bounce.
- **Modular Graphics Lab**: Clean separation between pure CPU physics (`src/core/`), TSL shaders (`src/shaders/`), lighting (`src/lighting/`), and lightweight examples (`examples/`).

## Development

```bash
pnpm install
pnpm dev          # Start interactive examples (http://localhost:5173)
pnpm docs:dev     # Start VitePress portal (http://localhost:5174)
pnpm type-check   # TypeScript type check
pnpm test:run     # Unit & contract tests
pnpm build        # Build library dist/ + .d.ts + API surface test
pnpm build:site   # Build VitePress portal + examples into dist-site/
```

## License

MIT
