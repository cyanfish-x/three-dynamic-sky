import {
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from 'three'
import { DEFAULT_MOON_TEXTURE_DATA_URI } from './moonTextureData.js'

/**
 * Create the default NASA LRO Public Domain nearside Moon texture.
 * Works out-of-the-box in browsers (instant in-memory data URI decode) and falls
 * back gracefully to a 1x1 neutral DataTexture in headless Node/SSR environments.
 */
export function createDefaultMoonTexture(): Texture {
  if (typeof Image === 'undefined') {
    const fallback = new DataTexture(new Uint8Array([208, 212, 220, 255]), 1, 1)
    fallback.colorSpace = SRGBColorSpace
    fallback.needsUpdate = true
    return fallback
  }

  const loader = new TextureLoader()
  const tex = loader.load(DEFAULT_MOON_TEXTURE_DATA_URI)
  tex.colorSpace = SRGBColorSpace
  tex.wrapS = ClampToEdgeWrapping
  tex.wrapT = ClampToEdgeWrapping
  tex.minFilter = LinearMipmapLinearFilter
  tex.magFilter = LinearFilter
  tex.generateMipmaps = true
  return tex
}
