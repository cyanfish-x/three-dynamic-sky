import { Mesh, Scene, SphereGeometry, type RenderTarget, type Texture } from 'three'
import { type MeshBasicNodeMaterial, PMREMGenerator, type WebGPURenderer } from 'three/webgpu'

/**
 * Bakes the live Hillaire physical sky into a PMREM cubemap environment texture
 * so metallic and rough PBR materials reflect the sky in real time.
 */
export class DynamicIBL {
  private readonly envScene: Scene
  private readonly envGeo: SphereGeometry
  private readonly envMesh: Mesh

  private pmremGenerator: PMREMGenerator | null = null
  private currentTarget: RenderTarget | null = null

  constructor(skyDomeMaterial: MeshBasicNodeMaterial) {
    this.envScene = new Scene()
    this.envGeo = new SphereGeometry(10, 32, 16)
    this.envMesh = new Mesh(this.envGeo, skyDomeMaterial)
    this.envScene.add(this.envMesh)
  }

  get texture(): Texture | null {
    return this.currentTarget?.texture ?? null
  }

  update(renderer: WebGPURenderer): Texture {
    if (!this.pmremGenerator) {
      this.pmremGenerator = new PMREMGenerator(renderer)
    }

    const nextTarget = this.pmremGenerator.fromScene(this.envScene, 0.0, 0.1, 100)
    if (this.currentTarget) {
      this.currentTarget.dispose()
    }
    this.currentTarget = nextTarget
    return nextTarget.texture
  }

  dispose(): void {
    this.currentTarget?.dispose()
    this.currentTarget = null
    this.pmremGenerator?.dispose()
    this.pmremGenerator = null
    this.envGeo.dispose()
  }
}
