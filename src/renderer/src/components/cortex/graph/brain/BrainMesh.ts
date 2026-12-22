// The real brain: parcel meshes from assets/brain/brain.glb (see assets/brain/CREDITS.md), drawn as a glass
// shell. At load the parcels are welded into one surface, subdivided once and smoothed, so the decimated
// source reads as organic folds; each vertex also gets a cavity value (how deep in a fold it sits), which
// shades the sulci. Two layers are drawn, each with a depth pre-pass so only its nearest surface is shaded
// (no sorting artefacts): the deep structures first, and the outer glass last, over the neurons, which are
// drawn in between without a depth test. So the neurons sit inside the brain, not on it.

import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { ParcelGeometry } from './placement'
import { isCerebellum, isCortex, isOuter, isSulcus, splitParcel } from './parcels'

const TISSUE_VERT = `
  in float aCavity;
  out vec3 vN;
  out vec3 vV;
  out vec3 vP;
  out float vCav;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = -mv.xyz;
    vP = position;
    vCav = aCavity;
    gl_Position = projectionMatrix * mv;
  }
`

// Frosted tissue-glass. The shell is drawn OVER the neurons with premultiplied alpha, so they glow from inside
// it: seen face-on it is nearly clear, at grazing angles it thickens into a soft rim, and the sulci are denser
// and occluded, so the folds read as dark grooves between softly lit crests. The surface is matte: wrapped
// diffuse light with a warm subsurface term and only a faint, broad sheen (no hard highlights). Light is
// fixed to the camera: one soft key from the upper left, and a cool rim from behind. Each parcel carries its
// lobe's colour; when one lobe is in focus the others fall back to grey.
const TISSUE_FRAG = `
  uniform vec3 uTint;
  uniform float uTintAmt;
  uniform vec3 uBase;
  uniform float uBaseAmt;
  uniform float uMute;
  uniform float uLife;
  uniform float uGlowAt;
  uniform float uTime;
  uniform float uCavity;
  uniform float uDeep;
  uniform float uFolia;
  uniform float uOpacity;
  uniform float uSolid;
  uniform float uFlat;
  uniform float uExposure;
  uniform float uFloor;
  in vec3 vN;
  in vec3 vV;
  in vec3 vP;
  in float vCav;
  out vec4 fragColor;
  void main() {
    vec3 N = normalize(vN);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(vV);
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    vec3 L1 = normalize(vec3(-0.5, 0.72, 0.5));
    vec3 L3 = normalize(vec3(0.45, 0.45, -0.78));
    float key = pow(clamp((dot(N, L1) + 0.6) / 1.6, 0.0, 1.0), 1.25);
    float back = pow(clamp(dot(N, L3) * 0.5 + 0.5, 0.0, 1.0), 3.0);
    float fres = pow(1.0 - ndv, 2.6);
    float sulc = smoothstep(0.0, 0.85, vCav);
    float crest = smoothstep(0.0, 0.8, -vCav);
    // The cerebellum's fine parallel folia, as bands of light and shade across it.
    float band = sin(vP.y * 3.4 + vP.z * 1.15 + sin(vP.x * 0.16) * 1.3);
    float folia = 1.0 - uFolia * 0.6 * smoothstep(-0.2, 0.9, band);
    vec3 neutral = mix(vec3(0.70, 0.72, 0.80), vec3(0.74, 0.70, 0.84), uDeep);
    // The lobe's own colour; muted to grey when another lobe is in focus.
    float own = uBaseAmt * (1.0 - uMute * (1.0 - step(0.01, uTintAmt))) * uLife;
    vec3 tint = mix(neutral, uBase, own);
    tint = mix(tint, uTint, min(1.0, uTintAmt * 1.6));
    // The body: lit crests, occluded grooves, a warm glow where the light does not reach directly.
    float occ = 1.0 - 0.72 * sulc;
    float body = (0.072 + 0.075 * crest) * occ * folia * uCavity;
    vec3 col = tint * (key * 0.95 + 0.2) * body;
    col += tint * vec3(1.0, 0.72, 0.62) * pow(1.0 - key, 2.0) * 0.022 * occ;
    // The rim: where the shell is seen edge-on, plus the light from behind.
    col += mix(vec3(0.66, 0.76, 0.96), tint, 0.72) * fres * (0.26 + 0.42 * back);
    // Travelling through time, a part of the brain that has no notes yet is dark, clear glass.
    col *= mix(0.5, 1.0, uLife);
    // A faint broad sheen only: the surface is matte.
    vec3 H = normalize(L1 + V);
    float nh = max(dot(N, H), 0.0);
    float sheen = (pow(nh, 22.0) * 0.045 + pow(nh, 6.0) * 0.02) * occ;
    col += vec3(0.95, 0.96, 1.0) * sheen;
    // A focused lobe is a little denser and brighter in its own colour; a firing parcel glows briefly.
    col += uTint * uTintAmt * (0.02 + 0.07 * key * (0.5 + crest) * occ + 0.08 * fres);
    float age = uTime - uGlowAt;
    float glow = uGlowAt > 0.0 && age >= 0.0 ? exp(-age * 2.2) : 0.0;
    col += uTint * glow * (0.04 + 0.07 * key);
    // How much the shell hides what is inside it.
    float a = clamp(0.06 + 0.46 * fres + 0.24 * sulc * (0.4 + 0.6 * ndv) + 0.05 * uTintAmt, 0.0, 0.86);
    // The cut end of the brainstem fades out instead of ending in a flat face.
    float foot = smoothstep(uFloor, uFloor + 16.0, vP.y);
    float k = uOpacity * (1.0 - uFlat) * uSolid * foot;
    fragColor = vec4(col * uExposure * k, a * k);
  }
`

/**
 * How solid the outer shell is for a library of this size. A big library fills the brain, and the shell
 * is what holds it together at 1. A small one is a few dozen points in a dark volume: if the shell is as
 * dense, the notes barely show through, so it thins out until the notes read as the content. About 40% as
 * dense at 100 notes or fewer, back to full by 400.
 */
export function shellSolidFor(notes: number): number {
  const t = Math.min(1, Math.max(0, (notes - 100) / 300))
  return 0.4 + 0.6 * t
}

export interface LoadedBrain {
  /** Add this to the scene. */
  group: THREE.Group
  /** Parcel geometry in the brain frame (mm, centred), for placing notes. */
  parcels: ParcelGeometry[]
  ids: string[]
  /** Half extents of the whole brain; its centre is (0,0,0) by construction. */
  extent: THREE.Vector3
  triangles: number
  /** Tints a set of parcels (by index) in a colour; others return to plain tissue. amount 0..1. */
  tint(indices: Iterable<number>, color: [number, number, number], amount: number): void
  clearTint(): void
  /** The resting tint of a parcel: a faint wash of its region's colour. amount 0..1. */
  setBaseTint(index: number, color: [number, number, number], amount: number): void
  /** A brief soft glow of one parcel, starting at time t (renderer clock seconds). */
  glow(index: number, color: [number, number, number], t: number): void
  /** Called every frame. */
  update(time: number, flat: number): void
  setOpacity(o: number): void
  /** How solid the outer surface is: about 1 normally, lower to see the deep structures through it. */
  setOuterSolid(o: number): void
  /** How visible the deep structures are, 0 (hidden, the default) to 1: shown when what is in focus lies deep. */
  setDeepSolid(o: number): void
  /** 0..1: how far the lobes that are not in focus fall back to grey. */
  setMute(m: number): void
  /** 0..1: how far one parcel has its colour. 1 normally; less while an earlier day is shown and its notes are still to come. */
  setLife(index: number, life: number): void
  dispose(): void
}

export interface LoadOptions {
  /** Subdivide once and smooth (4x the triangles, far rounder folds). Default true. */
  refine?: boolean
}

/** One parcel as read from the file: positions in world space (the pack's frame, metres) and its triangles. */
export interface RawParcel {
  id: string
  pos: Float32Array
  index: Uint32Array
}

/** A parcel ready to draw: centred, in millimetres, smoothed, with normals, a cavity value per vertex, and a triangle soup and anchor for placing notes. */
export interface BuiltParcel {
  id: string
  pos: Float32Array
  nor: Float32Array
  cav: Float32Array
  index: Uint32Array
  soup: Float32Array
  anchor: [number, number, number]
}

/** What buildGeometry gives: plain typed arrays, so it can be made in a worker and handed over without copying. */
export interface BrainGeometry {
  parcels: BuiltParcel[]
  /** Half extents of the whole brain (mm); its centre is (0,0,0) by construction. */
  extent: [number, number, number]
}

/** Step 1: every parcel of a loaded glTF scene as plain positions in world space. */
export function rawParcels(scene: THREE.Object3D): RawParcel[] {
  scene.updateMatrixWorld(true)
  const raw: RawParcel[] = []
  const v = new THREE.Vector3()
  scene.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const g = m.geometry
    const p = g.getAttribute('position')
    const pos = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld)
      pos[3 * i] = v.x
      pos[3 * i + 1] = v.y
      pos[3 * i + 2] = v.z
    }
    const idx = g.getIndex()
    const index = new Uint32Array(idx ? idx.count : p.count)
    for (let i = 0; i < index.length; i++) index[i] = idx ? idx.getX(i) : i
    raw.push({ id: m.name || o.parent?.name || `parcel_${raw.length}`, pos, index })
    g.dispose()
  })
  raw.sort((a, b) => (a.id < b.id ? -1 : 1))
  return raw
}

/**
 * Steps 2 to 6, plain arithmetic over the parcels: weld, subdivide once and smooth, normals and the cavity
 * value, then each parcel centred in millimetres with its triangle soup and anchor. It is the slow part of
 * loading (about 300 ms), so the view runs it in mesh.worker.ts.
 */
export function buildGeometry(raw: RawParcel[], refine = true): BrainGeometry {
  const opts = { refine }
  const v = new THREE.Vector3()
  // 2. Weld: vertices at the same place (also across parcel borders) become one global vertex.
  const gx: number[] = []
  const keyToG = new Map<string, number>()
  let tris: Uint32Array[] = raw.map((r) => {
    const local = new Uint32Array(r.pos.length / 3)
    for (let i = 0; i < local.length; i++) {
      const k = `${Math.round(r.pos[3 * i] * 20000)},${Math.round(r.pos[3 * i + 1] * 20000)},${Math.round(r.pos[3 * i + 2] * 20000)}`
      let g = keyToG.get(k)
      if (g === undefined) {
        g = gx.length / 3
        keyToG.set(k, g)
        gx.push(r.pos[3 * i], r.pos[3 * i + 1], r.pos[3 * i + 2])
      }
      local[i] = g
    }
    const t = new Uint32Array(r.index.length)
    for (let i = 0; i < t.length; i++) t[i] = local[r.index[i]]
    return t
  })

  // 3. Subdivide once: every triangle becomes four, with midpoints shared across parcels.
  if (opts.refine !== false) {
    const mid = new Map<number, number>()
    const midpoint = (a: number, b: number): number => {
      const k = a < b ? a * 4194304 + b : b * 4194304 + a
      let m = mid.get(k)
      if (m === undefined) {
        m = gx.length / 3
        mid.set(k, m)
        gx.push((gx[3 * a] + gx[3 * b]) / 2, (gx[3 * a + 1] + gx[3 * b + 1]) / 2, (gx[3 * a + 2] + gx[3 * b + 2]) / 2)
      }
      return m
    }
    tris = tris.map((t) => {
      const out = new Uint32Array(t.length * 4)
      for (let i = 0, o = 0; i < t.length; i += 3) {
        const a = t[i]
        const b = t[i + 1]
        const c = t[i + 2]
        const ab = midpoint(a, b)
        const bc = midpoint(b, c)
        const ca = midpoint(c, a)
        out.set([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca], o)
        o += 12
      }
      return out
    })
  }
  const G = gx.length / 3
  const P = Float64Array.from(gx)

  // 4. Smooth (Taubin: a shrink step and an inflate step, so the brain keeps its size).
  const sum = new Float64Array(G * 3)
  const cnt = new Float64Array(G)
  const neighbourMean = () => {
    sum.fill(0)
    cnt.fill(0)
    for (const t of tris) {
      for (let i = 0; i < t.length; i += 3) {
        for (let e = 0; e < 3; e++) {
          const a = t[i + e]
          const b = t[i + ((e + 1) % 3)]
          sum[3 * a] += P[3 * b]
          sum[3 * a + 1] += P[3 * b + 1]
          sum[3 * a + 2] += P[3 * b + 2]
          cnt[a]++
          sum[3 * b] += P[3 * a]
          sum[3 * b + 1] += P[3 * a + 1]
          sum[3 * b + 2] += P[3 * a + 2]
          cnt[b]++
        }
      }
    }
  }
  if (opts.refine !== false) {
    for (const f of [0.5, -0.53, 0.5, -0.53]) {
      neighbourMean()
      for (let i = 0; i < G; i++) {
        if (!cnt[i]) continue
        for (let k = 0; k < 3; k++) P[3 * i + k] += f * (sum[3 * i + k] / cnt[i] - P[3 * i + k])
      }
    }
  }

  // 5. Normals (area-weighted), then the cavity value: positive in a fold, negative on a crest.
  const N = new Float64Array(G * 3)
  for (const t of tris) {
    for (let i = 0; i < t.length; i += 3) {
      const a = t[i]
      const b = t[i + 1]
      const c = t[i + 2]
      const ux = P[3 * b] - P[3 * a]
      const uy = P[3 * b + 1] - P[3 * a + 1]
      const uz = P[3 * b + 2] - P[3 * a + 2]
      const vx = P[3 * c] - P[3 * a]
      const vy = P[3 * c + 1] - P[3 * a + 1]
      const vz = P[3 * c + 2] - P[3 * a + 2]
      const nx = uy * vz - uz * vy
      const ny = uz * vx - ux * vz
      const nz = ux * vy - uy * vx
      for (const j of [a, b, c]) {
        N[3 * j] += nx
        N[3 * j + 1] += ny
        N[3 * j + 2] += nz
      }
    }
  }
  const lo = new THREE.Vector3(Infinity, Infinity, Infinity)
  const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity)
  for (let i = 0; i < G; i++) {
    const L = Math.hypot(N[3 * i], N[3 * i + 1], N[3 * i + 2]) || 1
    N[3 * i] /= L
    N[3 * i + 1] /= L
    N[3 * i + 2] /= L
    lo.min(v.set(P[3 * i], P[3 * i + 1], P[3 * i + 2]))
    hi.max(v)
  }
  const centre = lo.clone().add(hi).multiplyScalar(0.5)
  neighbourMean()
  let cav = new Float32Array(G)
  let outward = 0
  for (let i = 0; i < G; i++) {
    if (!cnt[i]) continue
    const lx = sum[3 * i] / cnt[i] - P[3 * i]
    const ly = sum[3 * i + 1] / cnt[i] - P[3 * i + 1]
    const lz = sum[3 * i + 2] / cnt[i] - P[3 * i + 2]
    // Neighbours above the vertex (along its normal) mean it sits in a hollow. Scale: under a millimetre of sag.
    cav[i] = (lx * N[3 * i] + ly * N[3 * i + 1] + lz * N[3 * i + 2]) / 0.0004
    outward += N[3 * i] * (P[3 * i] - centre.x) + N[3 * i + 1] * (P[3 * i + 1] - centre.y) + N[3 * i + 2] * (P[3 * i + 2] - centre.z)
  }
  // Soften it over neighbours, twice, so the shading follows the fold and not the triangles.
  for (let pass = 0; pass < 2; pass++) {
    const acc = new Float32Array(G)
    const c2 = new Float32Array(G)
    for (const t of tris) {
      for (let i = 0; i < t.length; i += 3) {
        for (let e = 0; e < 3; e++) {
          const a = t[i + e]
          const b = t[i + ((e + 1) % 3)]
          acc[a] += cav[b]
          acc[b] += cav[a]
          c2[a]++
          c2[b]++
        }
      }
    }
    const next = new Float32Array(G)
    for (let i = 0; i < G; i++) next[i] = c2[i] ? 0.5 * cav[i] + 0.5 * (acc[i] / c2[i]) : cav[i]
    cav = next
  }
  const sign = outward >= 0 ? 1 : -1

  // 6. Per-parcel geometry in the brain frame: centred, millimetres (+X patient left, +Y up, +Z front).
  const S = 1000
  const extent = hi.clone().sub(lo).multiplyScalar(0.5 * S)
  const built = raw.map((r, pi) => {
    const t = tris[pi]
    const remap = new Map<number, number>()
    const pos: number[] = []
    const nor: number[] = []
    const cv: number[] = []
    const index = new Uint32Array(t.length)
    let cx = 0
    let cy = 0
    let cz = 0
    for (let i = 0; i < t.length; i++) {
      const g = t[i]
      let l = remap.get(g)
      if (l === undefined) {
        l = pos.length / 3
        remap.set(g, l)
        const x = (P[3 * g] - centre.x) * S
        const y = (P[3 * g + 1] - centre.y) * S
        const z = (P[3 * g + 2] - centre.z) * S
        pos.push(x, y, z)
        nor.push(N[3 * g], N[3 * g + 1], N[3 * g + 2])
        cv.push(Math.max(-1, Math.min(1, cav[g] * sign)))
        cx += x
        cy += y
        cz += z
      }
      index[i] = l
    }
    const n = pos.length / 3 || 1
    return { id: r.id, pos: Float32Array.from(pos), nor: Float32Array.from(nor), cav: Float32Array.from(cv), index, centroid: new THREE.Vector3(cx / n, cy / n, cz / n) }
  })

  // Interior anchors: the core of each hemisphere (mean of its cortex parcels, pulled inward), and the cerebellum.
  const core = { L: new THREE.Vector3(), R: new THREE.Vector3(), C: new THREE.Vector3() }
  const num = { L: 0, R: 0, C: 0 }
  for (const b of built) {
    if (isCortex(b.id)) {
      const k = b.centroid.x >= 0 ? 'L' : 'R'
      core[k].add(b.centroid)
      num[k]++
    } else if (isCerebellum(b.id)) {
      core.C.add(b.centroid)
      num.C++
    }
  }
  core.L.divideScalar(Math.max(1, num.L))
  core.R.divideScalar(Math.max(1, num.R))
  core.C.divideScalar(Math.max(1, num.C))
  core.L.x *= 0.75
  core.R.x *= 0.75

  const parcels: BuiltParcel[] = built.map((b) => {
    // Triangle soup for placing notes.
    const soup = new Float32Array(b.index.length * 3)
    for (let t = 0; t < b.index.length; t++) {
      const vi = b.index[t]
      soup[3 * t] = b.pos[3 * vi]
      soup[3 * t + 1] = b.pos[3 * vi + 1]
      soup[3 * t + 2] = b.pos[3 * vi + 2]
    }
    const side = splitParcel(b.id).side ?? (b.centroid.x >= 0 ? 'L' : 'R')
    const anchor = isCerebellum(b.id) ? core.C : isCortex(b.id) ? core[side] : b.centroid
    return { id: b.id, pos: b.pos, nor: b.nor, cav: b.cav, index: b.index, soup, anchor: [anchor.x, anchor.y, anchor.z] }
  })
  return { parcels, extent: [extent.x, extent.y, extent.z] }
}

/** The typed arrays of a geometry, to hand it from the worker without copying. */
export function transferablesOf(g: BrainGeometry): ArrayBuffer[] {
  return g.parcels.flatMap((p) => [p.pos.buffer, p.nor.buffer, p.cav.buffer, p.index.buffer, p.soup.buffer] as ArrayBuffer[])
}

/** Reads and builds the geometry in a worker, so the window never waits on it; on this thread when there is no worker. */
async function geometryOf(url: string, refine: boolean): Promise<BrainGeometry> {
  if (typeof Worker !== 'undefined') {
    try {
      return await new Promise<BrainGeometry>((resolve, reject) => {
        const w = new Worker(new URL('./mesh.worker.ts', import.meta.url), { type: 'module' })
        w.onmessage = (e: MessageEvent<{ geometry?: BrainGeometry; error?: string }>) => {
          w.terminate()
          if (e.data.geometry) resolve(e.data.geometry)
          else reject(new Error(e.data.error || 'The brain mesh could not be built.'))
        }
        w.onerror = (e) => {
          w.terminate()
          reject(new Error(e.message || 'The mesh worker failed.'))
        }
        w.postMessage({ url: new URL(url, location.href).href, refine })
      })
    } catch (e) {
      console.warn('Building the brain mesh in a worker failed; building it here.', e)
    }
  }
  const gltf = await new GLTFLoader().loadAsync(url)
  return buildGeometry(rawParcels(gltf.scene), refine)
}

export async function loadBrain(url: string, opts: LoadOptions = {}): Promise<LoadedBrain> {
  return assemble(await geometryOf(url, opts.refine !== false))
}

/** The meshes and materials over a built geometry. Quick: the arrays are used as they are. */
function assemble(geo: BrainGeometry): LoadedBrain {
  const extent = new THREE.Vector3(...geo.extent)
  const shared = { uTime: { value: 0 }, uFlat: { value: 0 }, uOpacity: { value: 1 }, uExposure: { value: 1 }, uMute: { value: 0 }, uFloor: { value: -geo.extent[1] } }
  // How dense the outer glass is: 1 normally; it thins when a deep structure or one note's surroundings are in focus.
  const outerSolid = { value: 1 }
  const deepSolid = { value: 0 }
  const deepMeshes: THREE.Mesh[] = []
  const prepass = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
  const group = new THREE.Group()
  const parcels: ParcelGeometry[] = []
  const materials: THREE.ShaderMaterial[] = []
  let triangles = 0

  for (const b of geo.parcels) {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(b.pos, 3))
    geo.setAttribute('normal', new THREE.BufferAttribute(b.nor, 3))
    geo.setAttribute('aCavity', new THREE.BufferAttribute(b.cav, 1))
    geo.setIndex(new THREE.BufferAttribute(b.index, 1))
    const outer = isOuter(b.id)
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        ...shared,
        uTint: { value: new THREE.Color(1, 1, 1) },
        uTintAmt: { value: 0 },
        uBase: { value: new THREE.Color(1, 1, 1) },
        uBaseAmt: { value: 0 },
        uLife: { value: 1 },
        uGlowAt: { value: 0 },
        uCavity: { value: isSulcus(b.id) ? 0.86 : 1 },
        uDeep: { value: outer ? 0 : 1 },
        uFolia: { value: isCerebellum(b.id) ? 1 : 0 },
        uSolid: outer ? outerSolid : deepSolid,
      },
      vertexShader: TISSUE_VERT,
      fragmentShader: TISSUE_FRAG,
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
      side: THREE.DoubleSide,
      // Premultiplied: the glass adds its own light and hides a part of what is behind it.
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    })
    materials.push(mat)
    const pre = new THREE.Mesh(geo, prepass)
    pre.renderOrder = outer ? 6 : -9
    const col = new THREE.Mesh(geo, mat)
    col.renderOrder = outer ? 7 : -8
    col.name = b.id
    pre.frustumCulled = col.frustumCulled = false
    group.add(pre, col)
    if (!outer) {
      pre.visible = col.visible = false
      deepMeshes.push(pre, col)
    }
    triangles += b.index.length / 3

    parcels.push({ id: b.id, tris: b.soup, anchor: b.anchor, deep: !isCortex(b.id) && !isCerebellum(b.id) })
  }

  // The deep structures are drawn first, then the neurons, then the outer glass over both. Before the glass the
  // depth buffer is cleared, so its own nearest surface is the one that is shaded.
  const clear = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)), new THREE.MeshBasicMaterial({ transparent: true, colorWrite: false, depthWrite: false }))
  clear.renderOrder = 5
  clear.frustumCulled = false
  clear.onBeforeRender = (renderer) => renderer.clearDepth()
  group.add(clear)
  const tinted = new Set<number>()

  return {
    group,
    parcels,
    ids: geo.parcels.map((b) => b.id),
    extent,
    triangles,
    tint(indices, color, amount) {
      for (const i of tinted) materials[i].uniforms.uTintAmt.value = 0
      tinted.clear()
      for (const i of indices) {
        if (i < 0 || i >= materials.length) continue
        ;(materials[i].uniforms.uTint.value as THREE.Color).setRGB(color[0], color[1], color[2])
        materials[i].uniforms.uTintAmt.value = amount
        tinted.add(i)
      }
    },
    clearTint() {
      for (const i of tinted) materials[i].uniforms.uTintAmt.value = 0
      tinted.clear()
    },
    setBaseTint(index, color, amount) {
      const m = materials[index]
      if (!m) return
      ;(m.uniforms.uBase.value as THREE.Color).setRGB(color[0], color[1], color[2])
      m.uniforms.uBaseAmt.value = amount
    },
    glow(index, color, t) {
      const m = materials[index]
      if (!m) return
      if (!tinted.has(index)) (m.uniforms.uTint.value as THREE.Color).setRGB(color[0], color[1], color[2])
      m.uniforms.uGlowAt.value = t
    },
    update(time, flat) {
      shared.uTime.value = time
      shared.uFlat.value = flat
      group.visible = flat < 0.98
    },
    setOpacity(o) {
      shared.uOpacity.value = o
    },
    setOuterSolid(o) {
      outerSolid.value = o
    },
    setDeepSolid(o) {
      deepSolid.value = o * 0.34
      for (const m of deepMeshes) m.visible = o > 0.01
    },
    setMute(m) {
      shared.uMute.value = m
    },
    setLife(index, life) {
      const m = materials[index]
      if (m) m.uniforms.uLife.value = life
    },
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.isMesh) m.geometry.dispose()
      })
      for (const m of materials) m.dispose()
      prepass.dispose()
    },
  }
}
