// Reads the brain mesh and builds its geometry off the window's thread (see BrainMesh.ts, buildGeometry).
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { buildGeometry, rawParcels, transferablesOf } from './BrainMesh'

self.onmessage = async (e: MessageEvent<{ url: string; refine: boolean }>) => {
  const post = (m: unknown, t: Transferable[] = []): void => (self as unknown as Worker).postMessage(m, t)
  try {
    const res = await fetch(e.data.url)
    if (!res.ok) throw new Error(`The brain mesh could not be read (${res.status}).`)
    const gltf = await new GLTFLoader().parseAsync(await res.arrayBuffer(), '')
    const geometry = buildGeometry(rawParcels(gltf.scene), e.data.refine)
    post({ geometry }, transferablesOf(geometry))
  } catch (err) {
    post({ error: err instanceof Error ? err.message : String(err) })
  }
}
