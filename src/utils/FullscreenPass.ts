import {
  ClampToEdgeWrapping,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoToneMapping,
  OrthographicCamera,
  PlaneGeometry,
  RenderTarget,
  Scene,
} from 'three'
import type { WebGPURenderer } from 'three/webgpu'
import { MeshBasicNodeMaterial } from 'three/webgpu'

export interface LUTTargetOptions {
  width: number
  height: number
}

export function createLUTRenderTarget({ width, height }: LUTTargetOptions): RenderTarget {
  const target = new RenderTarget(width, height, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    wrapS: ClampToEdgeWrapping,
    wrapT: ClampToEdgeWrapping,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
  })
  return target
}

/**
 * Lightweight fullscreen quad pass for rendering linear HDR LUTs in WebGPU + TSL.
 * Preserves renderer target and disables tone mapping during offscreen LUT baking.
 */
export class FullscreenPass {
  readonly scene: Scene
  readonly camera: OrthographicCamera
  readonly geometry: PlaneGeometry
  readonly material: MeshBasicNodeMaterial
  readonly mesh: Mesh

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(colorNode: any) {
    this.scene = new Scene()
    this.camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
    this.geometry = new PlaneGeometry(2, 2)
    this.material = new MeshBasicNodeMaterial({
      depthTest: false,
      depthWrite: false,
    })
    this.material.toneMapped = false
    this.material.colorNode = colorNode

    this.mesh = new Mesh(this.geometry, this.material)
    this.mesh.frustumCulled = false
    this.scene.add(this.mesh)
  }

  render(renderer: WebGPURenderer, target: RenderTarget): void {
    const prevTarget = renderer.getRenderTarget()
    const prevToneMapping = renderer.toneMapping
    const prevAutoClear = renderer.autoClear

    renderer.toneMapping = NoToneMapping
    renderer.autoClear = true
    renderer.setRenderTarget(target)
    renderer.render(this.scene, this.camera)

    renderer.setRenderTarget(prevTarget)
    renderer.toneMapping = prevToneMapping
    renderer.autoClear = prevAutoClear
  }

  dispose(): void {
    this.geometry.dispose()
    this.material.dispose()
  }
}
