// The brain renderer: three.js on raw instanced geometry. Neurons are instanced billboards with a glowing
// soma; axons are curved line strands drawn in the vertex shader from node positions. All state (position,
// colour, firing, growth, dimming, heat) lives in float textures, so interaction is a texture write.
// Bloom and orbit controls come from three's addons.

import { centreShift, wholeBrainReach } from './framing'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { cerebellumGeometry, brainstemGeometry, hemisphereGeometry, HULL_SHADED_FRAG, HULL_SHADED_VERT } from './hull'
import type { LoadedBrain } from './BrainMesh'
import { EDGE_FRAG, EDGE_VERT, HALO_FRAG, HALO_VERT, HULL_FRAG, HULL_VERT, NODE_FRAG, NODE_VERT, SUGG_FRAG, SUGG_VERT } from './shaders'

const TEX_W = 1024
const NO_FIRE = -1e9
/** Every day there is. */
const EVERYTHING = 1e9

export interface BrainGraph {
  /** Number of nodes. Node index = position in every array below. */
  n: number
  /** Edge endpoints: src[e], dst[e] are node indices. */
  src: Int32Array
  dst: Int32Array
  /** Node colour, rgb in 0..1 (n*3). */
  colors: Float32Array
  /** 1 = note, 0.5 = ghost, 0.25 = orphan. */
  kind: Float32Array
  /** Soma size in world units. */
  size: Float32Array
  /** The day each node was written, counted in days (see setTime); absent: all of them are simply there. */
  birth?: Float32Array
}

export interface RendererOptions {
  /** Upper bound for devicePixelRatio. */
  maxPixelRatio?: number
  bloom?: boolean
  /** MSAA samples for the scene target (0 turns it off). */
  msaa?: number
  /** Segments per axon. Fewer for big graphs. */
  axonSegments?: number
  background?: string
}

export interface Lobe {
  center: [number, number, number]
  radius: number
  color: [number, number, number]
}

export class BrainRenderer {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera: THREE.PerspectiveCamera
  readonly controls: OrbitControls
  private readonly controlsRoot: Node
  private composer: EffectComposer
  private bloom: UnrealBloomPass | null
  private clock = new THREE.Clock()
  private raf = 0
  private disposed = false

  private g: BrainGraph | null = null
  private n = 0
  private e = 0
  private texH = 1
  private edgeTexH = 1
  private pos = new Float32Array(0)
  private nodeState = new Float32Array(0)
  private edgeState = new Float32Array(0)
  private adjOff = new Uint32Array(0)
  private adjEdge = new Uint32Array(0)
  private posTex!: THREE.DataTexture
  private colorTex!: THREE.DataTexture
  private stateTex!: THREE.DataTexture
  private edgeTex!: THREE.DataTexture
  private nodeMesh: THREE.Mesh | null = null
  private edgeLines: THREE.LineSegments | null = null
  private suggLines: THREE.LineSegments | null = null
  private haloMesh: THREE.Mesh | null = null
  private suggMat: THREE.ShaderMaterial | null = null
  private stateDirty = false
  private edgeDirty = false
  private waves: { node: number; at: number; hops: number; seen: Set<number> }[] = []

  /** Uniforms shared by every material. */
  private U: Record<string, THREE.IUniform> = {
    uPos: { value: null },
    uColor: { value: null },
    uState: { value: null },
    uEdge: { value: null },
    uW: { value: TEX_W },
    uTime: { value: 0 },
    uGrow: { value: EVERYTHING },
    /** Days a note takes to fade in: a sliver when standing on a day, more the faster time runs. */
    uFade: { value: 0.28 },
    /** What just appeared: how strongly it is lit, for how many days fully, and over how many it fades. */
    uFresh: { value: new THREE.Vector3(0, 1, 0.001) },
    uFreshEdge: { value: 1 },
    /** How far everything older steps back while a day is looked at. */
    uPast: { value: 0 },
    uFlat: { value: 0 },
    uSizeMul: { value: 1 },
    uFog: { value: 0.0015 },
    uFogNear: { value: 0 },
    uFogRange: { value: 400 },
    uFogCut: { value: 0.95 },
    uDimAll: { value: 0 },
    uPulseSpeed: { value: 1.6 },
    uEdgeGain: { value: 1 },
    uBaseAlpha: { value: 0.028 },
    uRoute: { value: 0 },
    uRest: { value: 1 },
  }

  private flatTarget = 0
  private flatT = 0
  private fly: { t0: number; dur: number; from: THREE.Vector3; to: THREE.Vector3; target0: THREE.Vector3; target1: THREE.Vector3 } | null = null
  private center = new THREE.Vector3()
  private radius = 100
  private screen = new Float32Array(0)
  private screenKey = ''
  private frames = 0
  private frameMs = 0
  private lastFrame = 0
  /** Average frame time over the last ~1 s, in ms. */
  get frameTime(): number {
    return this.frameMs
  }

  constructor(
    private container: HTMLElement,
    private opts: RendererOptions = {},
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.maxPixelRatio ?? 2))
    this.renderer.setSize(container.clientWidth || 800, container.clientHeight || 600)
    this.renderer.setClearColor(opts.background ?? '#05060a', 1)
    this.scene.add(this.backdrop())
    // Filmic tone mapping (applied by the output pass): highlights roll off instead of clipping to white.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.0
    container.appendChild(this.renderer.domElement)
    this.renderer.domElement.style.display = 'block'
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'

    const aspect = (container.clientWidth || 800) / (container.clientHeight || 600)
    // A narrow field of view: less perspective, so the far hemisphere does not look like a second shell.
    this.camera = new THREE.PerspectiveCamera(32, aspect, 1, 20000)
    this.camera.position.set(0, 0, 300)
    this.controlsRoot = this.renderer.domElement.getRootNode()
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.rotateSpeed = 0.6
    this.controls.zoomSpeed = 0.9
    // A slow idle rotation shows the brain in 3D; any input stops it. Not under reduced motion.
    this.controls.autoRotate = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    this.controls.autoRotateSpeed = 0.8
    this.controls.addEventListener('start', () => {
      this.stopAutoRotate()
      this.cancelMoves()
    })

    // Multisampled, half-float target: clean edges on the brain's silhouette, and headroom for the glow.
    const rt = new THREE.WebGLRenderTarget(1, 1, { samples: opts.msaa ?? 4, type: THREE.HalfFloatType })
    this.composer = new EffectComposer(this.renderer, rt)
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    const size = this.renderer.getSize(new THREE.Vector2())
    // Restrained: only what is really bright (a firing neuron, a lit axon) blooms, and only a little.
    this.bloom = opts.bloom === false ? null : new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.26, 0.35, 0.95)
    if (this.bloom) this.composer.addPass(this.bloom)
    this.composer.addPass(new OutputPass())
    this.resize()
  }

  /**
   * The backdrop: a soft glow of deep blue behind the brain that falls off to near black at the corners.
   * Drawn in the scene (not CSS), so the glass of the brain is lit against it and the recording has it too.
   */
  private backdrop(): THREE.Mesh {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
    const mat = new THREE.ShaderMaterial({
      uniforms: { uCentre: this.bgCentre, uAspect: this.bgAspect },
      vertexShader: `out vec2 vUv; void main() { vUv = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `
        uniform vec2 uCentre;
        uniform float uAspect;
        in vec2 vUv;
        out vec4 fragColor;
        void main() {
          vec2 q = vUv - uCentre;
          q.x *= uAspect;
          float d = length(q);
          vec3 inner = vec3(0.034, 0.042, 0.070);
          vec3 mid = vec3(0.016, 0.020, 0.038);
          vec3 outer = vec3(0.005, 0.006, 0.012);
          vec3 c = mix(inner, mid, smoothstep(0.0, 0.75, d));
          c = mix(c, outer, smoothstep(0.6, 1.7, d));
          // A hint of warmth low in the frame, as if the brain stood over a dim surface.
          c += vec3(0.020, 0.010, 0.022) * smoothstep(0.2, -1.0, vUv.y) * (1.0 - smoothstep(0.0, 1.4, abs(q.x)));
          // Fine noise hides the banding a dark gradient would otherwise show.
          float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
          fragColor = vec4(c + n * 0.004, 1.0);
        }
      `,
      glslVersion: THREE.GLSL3,
      depthTest: false,
      depthWrite: false,
    })
    const m = new THREE.Mesh(geo, mat)
    m.frustumCulled = false
    m.renderOrder = -100
    return m
  }
  private bgCentre = { value: new THREE.Vector2(0, 0) }
  private bgAspect = { value: 1.6 }

  // ── data ────────────────────────────────────────────────────────────────────────────────────

  /** Builds the geometry for a graph. Positions are set separately (see setPositions). */
  setGraph(g: BrainGraph): void {
    this.clearMeshes()
    this.g = g
    this.n = g.n
    this.e = g.src.length
    this.texH = Math.max(1, Math.ceil(this.n / TEX_W))
    this.edgeTexH = Math.max(1, Math.ceil(this.e / TEX_W))
    this.pos = new Float32Array(TEX_W * this.texH * 4)
    this.nodeState = new Float32Array(TEX_W * this.texH * 4)
    this.edgeState = new Float32Array(TEX_W * this.edgeTexH * 4)
    const colorData = new Float32Array(TEX_W * this.texH * 4)
    for (let i = 0; i < this.n; i++) {
      colorData[4 * i] = g.colors[3 * i]
      colorData[4 * i + 1] = g.colors[3 * i + 1]
      colorData[4 * i + 2] = g.colors[3 * i + 2]
      colorData[4 * i + 3] = g.kind[i]
      this.nodeState[4 * i] = NO_FIRE
      this.nodeState[4 * i + 1] = g.birth?.[i] ?? 0
      this.nodeState[4 * i + 2] = 0
      this.nodeState[4 * i + 3] = 0
    }
    for (let e = 0; e < this.e; e++) {
      this.edgeState[4 * e] = NO_FIRE
      this.edgeState[4 * e + 3] = 1
    }
    // Adjacency (CSR) for firing waves.
    const deg = new Uint32Array(this.n + 1)
    for (let e = 0; e < this.e; e++) {
      deg[g.src[e] + 1]++
      deg[g.dst[e] + 1]++
    }
    for (let i = 0; i < this.n; i++) deg[i + 1] += deg[i]
    this.adjOff = deg
    this.adjEdge = new Uint32Array(2 * this.e)
    const fill = new Uint32Array(this.n)
    for (let e = 0; e < this.e; e++) {
      const a = g.src[e]
      const b = g.dst[e]
      this.adjEdge[deg[a] + fill[a]++] = e
      this.adjEdge[deg[b] + fill[b]++] = e
    }

    // The spare channel of the position texture carries each note's degree; edges use it to thin hubs.
    for (let i = 0; i < this.n; i++) this.pos[4 * i + 3] = this.adjOff[i + 1] - this.adjOff[i]
    this.posTex = this.tex(this.pos, TEX_W, this.texH)
    this.colorTex = this.tex(colorData, TEX_W, this.texH)
    this.stateTex = this.tex(this.nodeState, TEX_W, this.texH)
    this.edgeTex = this.tex(this.edgeState, TEX_W, this.edgeTexH)
    this.U.uPos.value = this.posTex
    this.U.uColor.value = this.colorTex
    this.U.uState.value = this.stateTex
    this.U.uEdge.value = this.edgeTex

    this.buildNodes(g)
    this.buildEdges(g)
  }

  /** Node positions, x y z per node. Re-uploads the position texture. */
  setPositions(p: Float32Array): void {
    if (!this.g) return
    for (let i = 0; i < this.n; i++) {
      this.pos[4 * i] = p[3 * i]
      this.pos[4 * i + 1] = p[3 * i + 1]
      this.pos[4 * i + 2] = p[3 * i + 2]
    }
    this.posTex.needsUpdate = true
    this.screenKey = ''
    // Frame the bulk of the brain: the 90th-percentile radius, not the single farthest note.
    const rs = new Float32Array(this.n)
    for (let i = 0; i < this.n; i++) rs[i] = Math.hypot(p[3 * i], p[3 * i + 1], p[3 * i + 2])
    rs.sort()
    this.radius = Math.max(60, rs[Math.floor(0.9 * (this.n - 1))] ?? 60)
    // Centre and half extents from the 2nd to 98th percentile on each axis, so stray notes do not skew the fit.
    const ax = (k: number) => {
      const v = new Float32Array(this.n)
      for (let i = 0; i < this.n; i++) v[i] = p[3 * i + k]
      v.sort()
      const lo = v[Math.floor(0.02 * (this.n - 1))] ?? 0
      const hi = v[Math.floor(0.98 * (this.n - 1))] ?? 0
      return [(lo + hi) / 2, Math.max(20, (hi - lo) / 2)]
    }
    if (this.hullFramed) return
    const [cx, ex] = ax(0)
    const [cy, ey] = ax(1)
    const [cz, ez] = ax(2)
    this.centroid.set(cx, cy, cz)
    this.extent.set(ex, ey, ez)
  }

  /** Current node positions, x y z per node. */
  positions(): Float32Array {
    const out = new Float32Array(this.n * 3)
    for (let i = 0; i < this.n; i++) {
      out[3 * i] = this.pos[4 * i]
      out[3 * i + 1] = this.pos[4 * i + 1]
      out[3 * i + 2] = this.pos[4 * i + 2]
    }
    return out
  }

  setColors(colors: Float32Array): void {
    if (!this.g) return
    const tex = this.colorTex.image.data as Float32Array
    for (let i = 0; i < this.n; i++) {
      tex[4 * i] = colors[3 * i]
      tex[4 * i + 1] = colors[3 * i + 1]
      tex[4 * i + 2] = colors[3 * i + 2]
    }
    this.colorTex.needsUpdate = true
  }

  /** Dim per node: 0 normal, 0.8 faded, 1 hidden. Edges follow their endpoints. */
  setDim(dim: Float32Array): void {
    if (!this.g) return
    for (let i = 0; i < this.n; i++) this.nodeState[4 * i + 2] = dim[i]
    this.stateDirty = true
  }

  /** Heat per node, 0..1: how recently an agent touched the note. */
  setHeat(heat: Float32Array): void {
    if (!this.g) return
    for (let i = 0; i < this.n; i++) this.nodeState[4 * i + 3] = heat[i]
    this.stateDirty = true
  }

  /** Which neurons are hubs (1) and which are not (0). Hubs are full somas at rest; the others are faint points. */
  setHubs(hub: Float32Array): void {
    const a = this.nodeMesh?.geometry.getAttribute('aHub') as THREE.InstancedBufferAttribute | undefined
    if (!a) return
    ;(a.array as Float32Array).set(hub.subarray(0, a.count))
    a.needsUpdate = true
  }

  /** 1: the resting view (hubs bright, the rest faint). 0: every visible neuron is drawn in full. */
  setRest(rest: number): void {
    this.restTarget = rest
  }
  private restTarget = 1
  private restT = 1

  // ── time travel ─────────────────────────────────────────────────────────────────────────────
  /**
   * The day each note was written and, where it is known, each link was made: days counted from 1, with a fraction for
   * the order within a day; negative when a note shares its day with many through an import. Null: no days, all of it is there.
   */
  setTime(t: { node: Float32Array; edge: Float32Array } | null): void {
    if (!this.g) return
    for (let i = 0; i < this.n; i++) this.nodeState[4 * i + 1] = t ? t.node[i] : 0
    for (let e = 0; e < this.e; e++) this.edgeState[4 * e + 3] = Math.sign(this.edgeState[4 * e + 3] || 1) * ((t ? t.edge[e] : 0) + 1)
    this.end = 2
    if (t) for (const b of t.node) this.end = Math.max(this.end, Math.ceil(Math.abs(b)) + 1)
    if (!this.travelling) this.growAt = this.growTarget = EVERYTHING
    this.stateDirty = true
    this.edgeDirty = true
  }

  /**
   * Shows the brain as it was at `at` (in the same days; the end of day 5 is 6). Null: as it is now. `playing`: time
   * runs by itself, so it is followed exactly; otherwise the brain eases to it. `lit`: how strongly that day's new
   * notes and links stand out once it stands still. Only a few numbers change, whatever the size of the library.
   */
  travel(at: number | null, o: { playing?: boolean; instant?: boolean; lit?: number; litLinks?: number } = {}): void {
    if (at === null && this.growAt === EVERYTHING) return
    if (this.growAt === EVERYTHING) this.growAt = this.end
    this.growTarget = at ?? this.end
    this.travelling = at !== null
    this.playing = !!o.playing
    this.lit = o.lit ?? 1
    this.U.uFreshEdge.value = o.litLinks ?? 1
    // Nothing is drawn yet: there is nothing to follow with the eye, and no last day to go to.
    if (!this.g && at === null) this.growTarget = EVERYTHING
    if (o.instant || !this.g) this.growAt = this.growTarget
  }
  private end = 2
  private growTarget = EVERYTHING
  private growAt = EVERYTHING
  private growSpeed = 0
  private travelling = false
  private playing = false
  private lit = 1

  private stepTime(dt: number): void {
    const was = this.growAt
    const gap = this.growTarget - was
    if (this.playing || Math.abs(gap) < 0.02) this.growAt = this.growTarget
    else this.growAt = was + gap * (1 - Math.exp(-dt * 14))
    const speed = dt > 0 ? Math.abs(this.growAt - was) / dt : 0
    this.growSpeed += (Math.min(speed, 4000) - this.growSpeed) * (1 - Math.exp(-dt * 12))
    const moving = this.playing || Math.abs(this.growTarget - this.growAt) >= 0.02
    if (!moving) this.growSpeed = 0
    this.U.uGrow.value = this.growAt
    this.U.uFade.value = Math.min(60, Math.max(0.28, this.growSpeed * 0.3))
    const fresh = this.U.uFresh.value as THREE.Vector3
    const lit = !this.travelling ? 0 : moving ? 0.75 : this.lit
    fresh.x += (lit - fresh.x) * (1 - Math.exp(-dt * 10))
    if (!this.travelling && fresh.x < 0.01) fresh.x = 0
    if (moving) fresh.set(fresh.x, 0, Math.min(90, Math.max(1, this.growSpeed * 0.8)))
    else fresh.set(fresh.x, 1.001, 0.001)
    const past = this.travelling && !moving ? 0.45 : 0
    this.U.uPast.value += (past - (this.U.uPast.value as number)) * (1 - Math.exp(-dt * 6))
  }

  /** The moment being shown, in the days of setTime; past every note when the brain is as it is now. */
  shownAt(): number {
    return this.growAt
  }

  /** Whether a note was there on the day being shown. */
  isBorn(i: number): boolean {
    return Math.abs(this.nodeState[4 * i + 1]) <= this.growAt + 0.0005
  }

  /** A faint translucent brain surface: fresnel rims of a few ellipsoids, no textures. Hidden in 2D. */
  setHull(parts: { center: [number, number, number]; radii: [number, number, number] }[]): void {
    for (const m of this.hullMeshes) {
      this.scene.remove(m)
      m.geometry.dispose()
    }
    this.hullMeshes = []
    // Frame the brain by its hull, not by where the notes happen to be.
    if (parts.length) {
      const lo = new THREE.Vector3(Infinity, Infinity, Infinity)
      const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity)
      for (const p of parts) {
        lo.min(new THREE.Vector3(p.center[0] - p.radii[0], p.center[1] - p.radii[1], p.center[2] - p.radii[2]))
        hi.max(new THREE.Vector3(p.center[0] + p.radii[0], p.center[1] + p.radii[1], p.center[2] + p.radii[2]))
      }
      this.centroid.copy(lo.clone().add(hi).multiplyScalar(0.5))
      this.extent.copy(hi.clone().sub(lo).multiplyScalar(0.5))
      this.hullFramed = true
    }
    // The surface: two folded hemispheres, the cerebellum and the brainstem (hull.ts).
    const mat = new THREE.ShaderMaterial({
      uniforms: { uFlat: this.U.uFlat, uColor: { value: new THREE.Color(0.5, 0.62, 0.95) }, uOpacity: { value: 0.075 } },
      vertexShader: HULL_SHADED_VERT,
      fragmentShader: HULL_SHADED_FRAG,
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    for (const geo of [hemisphereGeometry(1), hemisphereGeometry(-1), cerebellumGeometry(), brainstemGeometry()]) {
      const m = new THREE.Mesh(geo, mat)
      m.renderOrder = -3
      m.frustumCulled = false
      this.scene.add(m)
      this.hullMeshes.push(m)
    }
  }
  private hullMeshes: THREE.Mesh[] = []
  private hullFramed = false

  /** Lobes: soft glows behind each brain region. */
  setLobes(lobes: Lobe[]): void {
    if (this.haloMesh) {
      this.scene.remove(this.haloMesh)
      this.haloMesh.geometry.dispose()
      this.haloMesh = null
    }
    if (!lobes.length) return
    const geo = new THREE.InstancedBufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1))
    const c = new Float32Array(lobes.length * 3)
    const r = new Float32Array(lobes.length)
    const col = new Float32Array(lobes.length * 3)
    lobes.forEach((l, i) => {
      c.set(l.center, 3 * i)
      r[i] = l.radius
      col.set(l.color, 3 * i)
    })
    geo.setAttribute('aCenter', new THREE.InstancedBufferAttribute(c, 3))
    geo.setAttribute('aRadius', new THREE.InstancedBufferAttribute(r, 1))
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(col, 3))
    geo.instanceCount = lobes.length
    const mat = new THREE.ShaderMaterial({
      uniforms: { uFlat: this.U.uFlat, uOpacity: { value: 0.035 } },
      vertexShader: HALO_VERT,
      fragmentShader: HALO_FRAG,
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    this.haloMesh = new THREE.Mesh(geo, mat)
    this.haloMesh.frustumCulled = false
    this.haloMesh.renderOrder = -2
    this.scene.add(this.haloMesh)
  }

  /** Dashed "potential synapse" lines between note pairs (indices into the graph). */
  setSuggestions(pairs: Int32Array): void {
    if (this.suggLines) {
      this.scene.remove(this.suggLines)
      this.suggLines.geometry.dispose()
      this.suggLines = null
    }
    if (!this.g || pairs.length < 2) return
    const k = pairs.length / 2
    const verts = k * 2
    const src = new Float32Array(verts)
    const dst = new Float32Array(verts)
    const t = new Float32Array(verts)
    const len = new Float32Array(verts)
    for (let s = 0; s < k; s++) {
      const a = pairs[2 * s]
      const b = pairs[2 * s + 1]
      const dx = this.pos[4 * a] - this.pos[4 * b]
      const dy = this.pos[4 * a + 1] - this.pos[4 * b + 1]
      const dz = this.pos[4 * a + 2] - this.pos[4 * b + 2]
      const L = Math.hypot(dx, dy, dz)
      for (let j = 0; j < 2; j++) {
        const v = 2 * s + j
        src[v] = a
        dst[v] = b
        t[v] = j
        len[v] = L
      }
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3))
    geo.setAttribute('aSrc', new THREE.BufferAttribute(src, 1))
    geo.setAttribute('aDst', new THREE.BufferAttribute(dst, 1))
    geo.setAttribute('aT', new THREE.BufferAttribute(t, 1))
    geo.setAttribute('aLen', new THREE.BufferAttribute(len, 1))
    this.suggMat = new THREE.ShaderMaterial({
      uniforms: {
        uPos: this.U.uPos,
        uState: this.U.uState,
        uW: this.U.uW,
        uFlat: this.U.uFlat,
        uColor: { value: new THREE.Color(0.55, 0.78, 1.0) },
        uOpacity: { value: 0.1 },
      },
      vertexShader: SUGG_VERT,
      fragmentShader: SUGG_FRAG,
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    this.suggLines = new THREE.LineSegments(geo, this.suggMat)
    this.suggLines.frustumCulled = false
    this.suggLines.renderOrder = 1
    this.scene.add(this.suggLines)
  }

  // ── activity ────────────────────────────────────────────────────────────────────────────────

  /** Fires one neuron now (or after `delay` seconds): it flashes, and its axons carry pulses. */
  fire(node: number, delay = 0, maxAxons = 20): number[] {
    if (!this.g || node < 0 || node >= this.n) return []
    const at = this.now() + delay
    this.nodeState[4 * node] = at
    // A hub lights only some of its axons at a time: a burst of activity must never white out the brain.
    const first = this.adjOff[node]
    const count = this.adjOff[node + 1] - first
    const step = Math.max(1, count / maxAxons)
    const start = count > maxAxons ? Math.floor(Math.random() * step) : 0
    const reached: number[] = []
    for (let f = start; f < count; f += step) {
      const e = this.adjEdge[first + Math.floor(f)]
      this.edgeState[4 * e] = at
      this.edgeState[4 * e + 1] = this.g.src[e] === node ? 0 : 1
      reached.push(this.g.src[e] === node ? this.g.dst[e] : this.g.src[e])
    }
    this.stateDirty = true
    this.edgeDirty = true
    return reached
  }

  private edgeBetween(a: number, b: number): number {
    for (let k = this.adjOff[a]; k < this.adjOff[a + 1]; k++) {
      const e = this.adjEdge[k]
      if ((this.g!.src[e] === a && this.g!.dst[e] === b) || (this.g!.src[e] === b && this.g!.dst[e] === a)) return e
    }
    return -1
  }

  /**
   * Lights axons steadily: 'path' lights the edges between consecutive nodes, 'star' every edge of each
   * node (hover). An empty list clears it.
   */
  setHighlight(nodes: number[], mode: 'path' | 'star'): void {
    if (!this.g) return
    for (let e = 0; e < this.e; e++) this.edgeState[4 * e + 2] = 0
    if (mode === 'path') {
      for (let k = 0; k + 1 < nodes.length; k++) {
        const e = this.edgeBetween(nodes[k], nodes[k + 1])
        if (e >= 0) this.edgeState[4 * e + 2] = 1
      }
    } else {
      for (const a of nodes) for (let k = this.adjOff[a]; k < this.adjOff[a + 1]; k++) this.edgeState[4 * this.adjEdge[k] + 2] = 0.55
    }
    this.edgeDirty = true
  }

  /**
   * Lights one note's surroundings: the axons of the centre note steadily. The other axons between the notes
   * of the set stay as resting hairlines, so the centre's own links read at a glance at any depth.
   */
  setHighlightAround(center: number): void {
    if (!this.g) return
    for (let e = 0; e < this.e; e++) this.edgeState[4 * e + 2] = this.g.src[e] === center || this.g.dst[e] === center ? 0.42 : 0
    this.edgeDirty = true
  }

  /**
   * Marks the axons that are drawn as faint tracts in the resting view (the strongest links between hubs),
   * so the brain shows its wiring even when nothing fires. Pass edge numbers.
   */
  setTracts(edges: number[]): void {
    if (!this.g) return
    // The channel is shared with the day a link was made (setTime): the sign says "tract".
    for (let e = 0; e < this.e; e++) this.edgeState[4 * e + 3] = Math.abs(this.edgeState[4 * e + 3]) || 1
    for (const e of edges) if (e >= 0 && e < this.e) this.edgeState[4 * e + 3] *= -1
    this.edgeDirty = true
  }

  /** The edge between two notes, or -1. */
  edgeOf(a: number, b: number): number {
    return this.g ? this.edgeBetween(a, b) : -1
  }

  /** Lights a few axons faintly on top of the current highlight (the second hop around a note). */
  addFaint(pairs: [number, number][], level = 0.028): void {
    if (!this.g) return
    for (const [a, b] of pairs) {
      const e = this.edgeBetween(a, b)
      if (e >= 0 && this.edgeState[4 * e + 2] < level) this.edgeState[4 * e + 2] = level
    }
    this.edgeDirty = true
  }

  /** A signal running down a chain of notes: each hop fires only the axon to the next note. */
  firePath(nodes: number[], hopDelay = 0.45): void {
    if (!this.g) return
    const t = this.now()
    for (let k = 0; k < nodes.length; k++) {
      this.nodeState[4 * nodes[k]] = t + k * hopDelay
      if (k + 1 < nodes.length) {
        const e = this.edgeBetween(nodes[k], nodes[k + 1])
        if (e >= 0) {
          this.edgeState[4 * e] = t + k * hopDelay
          this.edgeState[4 * e + 1] = this.g.src[e] === nodes[k] ? 0 : 1
        }
      }
    }
    this.stateDirty = true
    this.edgeDirty = true
  }

  /** An action potential: fires the node, then its neighbours a hop later, up to `hops` hops. */
  wave(node: number, hops = 3, hopDelay = 0.2): void {
    if (!this.g) return
    this.waveDelay = hopDelay
    // At most a few waves run at once; extra ones are dropped rather than piling up.
    if (this.waves.length > 60) return
    this.waves.push({ node, at: this.now(), hops, seen: new Set<number>() })
  }
  private waveDelay = 0.2

  /** Heat-up: sets heat for a node that an agent just touched. */
  touch(node: number, heat = 1): void {
    if (!this.g || node < 0 || node >= this.n) return
    this.nodeState[4 * node + 3] = Math.max(this.nodeState[4 * node + 3], heat)
    this.stateDirty = true
  }

  setFlat(flat: boolean): void {
    this.flatTarget = flat ? 1 : 0
    if (flat) this.stopAutoRotate()
    this.controls.enableRotate = !flat
  }

  get isFlat(): boolean {
    return this.flatTarget > 0.5
  }

  setSizeMul(m: number): void {
    this.U.uSizeMul.value = m
  }

  setAxonGain(g: number): void {
    this.U.uEdgeGain.value = g
  }

  setPulseSpeed(s: number): void {
    this.U.uPulseSpeed.value = s
  }

  // ── camera ──────────────────────────────────────────────────────────────────────────────────

  /** Frames the whole brain (or a set of nodes). */
  frameAll(instant = false, resetView = false): void {
    // Fill about 80% of the frame. The idle rotation can turn the long axis toward the screen, so the
    // horizontal fit uses the larger of the x and z extents.
    const tan = Math.tan((this.camera.fov * Math.PI) / 360)
    const hor = Math.max(this.extent.x, this.extent.z)
    void tan
    void hor
    const d = this.fullDistance()
    if (resetView) {
      this.controls.target.copy(this.centroid)
      this.camera.position.copy(this.centroid.clone().add(this.homeDir.clone().normalize()))
    }
    // The camera is still swinging round to the front: it goes on, and ends where the whole brain fits now.
    if (this.orbit && !instant && !resetView) {
      this.orbit.d1 = d
      this.orbit.target1 = this.centroid.clone()
      return
    }
    this.flyToPoint(this.centroid.clone(), d, instant)
  }

  /** The default viewing direction (from the brain toward the camera). */
  homeDir = new THREE.Vector3(-0.82, 0.42, 0.5)

  private fullDistance(): number {
    const tan = Math.tan((this.camera.fov * Math.PI) / 360)
    const w = this.renderer.domElement.clientWidth || 1
    return wholeBrainReach(this.extent, w, w / this.camera.aspect, this.insetSum) / tan
  }

  /** Swings the camera around the brain to a direction (an arc, not a straight line through it). */
  orbitTo(dir: [number, number, number], seconds = 1.1, distScale = 1, target?: [number, number, number]): void {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const to = new THREE.Vector3(...dir).normalize()
    const dist = this.fullDistance() * distScale
    const target1 = target ? new THREE.Vector3(...target) : this.centroid.clone()
    this.fly = null
    if (reduce || seconds <= 0) {
      this.controls.target.copy(target1)
      this.camera.position.copy(target1.clone().add(to.multiplyScalar(dist)))
      this.controls.update()
      this.orbit = null
      return
    }
    const off = this.camera.position.clone().sub(this.controls.target)
    this.orbit = { t0: this.now(), dur: seconds, from: off.clone().normalize(), to, d0: off.length(), d1: dist, target0: this.controls.target.clone(), target1 }
  }
  private orbit: { t0: number; dur: number; from: THREE.Vector3; to: THREE.Vector3; d0: number; d1: number; target0: THREE.Vector3; target1: THREE.Vector3 } | null = null

  /**
   * Flies to a group of notes: the brain turns so they face the camera, and the camera moves in until they
   * fill about `fill` of the frame (between `minZoom` and `maxZoom` times the whole-brain view).
   */
  flyToNodes(nodes: number[], opts: { fill?: number; maxZoom?: number; minZoom?: number; seconds?: number } = {}): void {
    if (!nodes.length) return
    const c = new THREE.Vector3()
    for (const i of nodes) c.add(new THREE.Vector3(this.pos[4 * i], this.pos[4 * i + 1], this.pos[4 * i + 2]))
    c.divideScalar(nodes.length)
    let r = 0
    for (const i of nodes) r = Math.max(r, Math.hypot(this.pos[4 * i] - c.x, this.pos[4 * i + 1] - c.y, this.pos[4 * i + 2] - c.z))
    this.stopAutoRotate()
    const full = this.fullDistance()
    const tan = Math.tan((this.camera.fov * Math.PI) / 360)
    const fit = Math.max(r, 14) / ((opts.fill ?? 0.6) * tan)
    const dist = Math.min(full / (opts.minZoom ?? 1), Math.max(full / (opts.maxZoom ?? 2.6), fit))
    // Mostly from the side the notes are on, and a little from above; a group near the midline keeps the current side.
    const rel = c.clone().sub(this.centroid)
    const side = Math.abs(rel.x) < 6 ? Math.sign(this.camera.position.x - this.centroid.x) || 1 : Math.sign(rel.x)
    const dir: [number, number, number] = [side * (Math.abs(rel.x) + 55), rel.y * 0.5 + 14, rel.z * 0.8]
    // The closer the camera goes, the more it looks at the notes themselves rather than at the brain's centre.
    const t = Math.min(1, Math.max(0, (full / dist - 1) / 1.2))
    const target = this.centroid.clone().lerp(c, 0.25 + 0.75 * t)
    this.orbitTo(dir, opts.seconds ?? 1.0, dist / full, [target.x, target.y, target.z])
  }

  /** Named views. In the brain frame +X is the patient's left, +Y up, +Z the front. */
  view(name: 'left' | 'right' | 'top' | 'front' | 'home'): void {
    this.stopAutoRotate()
    const dirs: Record<string, [number, number, number]> = { left: [1, 0.04, 0.02], right: [-1, 0.04, 0.02], top: [0, 1, -0.14], front: [0.03, 0.08, 1], home: [this.homeDir.x, this.homeDir.y, this.homeDir.z] }
    this.orbitTo(dirs[name], 1.1)
  }

  /** A slow cinematic sweep from behind and above to the home view; the idle rotation carries on from there. */
  intro(seconds = 5): void {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return this.frameAll(true, true)
    const start = new THREE.Vector3(-this.homeDir.x * 0.25, 0.3, -1).normalize()
    this.controls.target.copy(this.centroid)
    this.camera.position.copy(this.centroid.clone().add(start.multiplyScalar(this.fullDistance() * 1.3)))
    this.orbitTo([this.homeDir.x, this.homeDir.y, this.homeDir.z], seconds)
  }

  /**
   * Compiles the brain's shaders before it is shown, in parallel where the GPU driver allows
   * (KHR_parallel_shader_compile), so attaching it does not stall a frame.
   */
  async prepareBrain(brain: LoadedBrain): Promise<void> {
    try {
      await this.renderer.compileAsync(brain.group, this.camera, this.scene)
    } catch {
      /* compiled on first draw instead */
    }
  }

  /** Attaches the real brain mesh; the camera frames it, and the procedural hull is not used. */
  attachBrain(brain: LoadedBrain): void {
    for (const m of this.hullMeshes) {
      this.scene.remove(m)
      m.geometry.dispose()
    }
    this.hullMeshes = []
    this.brain = brain
    this.scene.add(brain.group)
    this.centroid.set(0, 0, 0)
    this.extent.copy(brain.extent)
    this.hullFramed = true
    this.resize() // where the brain sits depends on how big it is
    this.homeDir.set(1, 0.3, 0.38)
    this.U.uRoute.value = 1
    // Inside the glass the far side stays visible, but faint: depth reads as brightness.
    this.U.uFogCut.value = 1.12
  }
  brain: LoadedBrain | null = null

  /** How far the camera has moved in: 1 = the whole brain framed, 2 = twice as close. */
  zoomRatio(): number {
    return this.fullDistance() / Math.max(1, this.camera.position.distanceTo(this.controls.target))
  }

  /** A brief glow of one brain parcel (when a neuron in it fires). */
  glowParcel(index: number, color: [number, number, number]): void {
    this.brain?.glow(index, color, this.now())
  }

  private centroid = new THREE.Vector3()
  private extent = new THREE.Vector3(100, 100, 100)

  stopAutoRotate(): void {
    this.controls.autoRotate = false
  }

  /** Any user input also cancels a running intro or preset swing. */
  cancelMoves(): void {
    this.orbit = null
    this.fly = null
  }

  /** Screen position of a world point, or null when behind the camera. */
  projectWorld(p: [number, number, number]): { x: number; y: number } | null {
    const v = new THREE.Vector3(p[0], p[1], p[2] * (1 - this.flatT)).project(this.camera)
    if (v.z > 1) return null
    const w = this.renderer.domElement.clientWidth
    const h = this.renderer.domElement.clientHeight
    return { x: (v.x * 0.5 + 0.5) * w, y: (0.5 - v.y * 0.5) * h }
  }

  /** Region focus: turns toward the nodes' centre and moves in a little, keeping the brain in view. */
  focusNodes(nodes: number[]): void {
    if (!nodes.length) return
    const c = new THREE.Vector3()
    for (const i of nodes) c.add(new THREE.Vector3(this.pos[4 * i], this.pos[4 * i + 1], this.pos[4 * i + 2] * (1 - this.flatT)))
    c.divideScalar(nodes.length)
    const tan = Math.tan((this.camera.fov * Math.PI) / 360)
    const hor = Math.max(this.extent.x, this.extent.z)
    const full = Math.max(hor / (0.86 * this.camera.aspect), this.extent.y / 0.86) / tan
    this.stopAutoRotate()
    this.flyToPoint(c.lerp(this.centroid, 0.35), full * 0.72, false)
  }

  /** Turns the whole brain so that the given nodes face the camera; the brain stays framed. */
  faceNodes(nodes: number[]): void {
    if (!nodes.length) return
    const c = new THREE.Vector3()
    for (const i of nodes) c.add(new THREE.Vector3(this.pos[4 * i], this.pos[4 * i + 1], this.pos[4 * i + 2]))
    c.divideScalar(nodes.length)
    this.stopAutoRotate()
    if (c.length() < 12) return
    // Mostly sideways and a little from above: a top-down or bottom-up view is rarely the readable one.
    const side = Math.abs(c.x) < 6 ? Math.sign(this.camera.position.x - this.centroid.x) || 1 : Math.sign(c.x)
    this.orbitTo([side * (Math.abs(c.x) + 55), c.y * 0.5 + 14, c.z * 0.8], 1.0, 1)
  }

  /** Flies so that the given nodes fill most of the frame. */
  frameNodes(nodes: number[]): void {
    if (!nodes.length) return
    const lo = new THREE.Vector3(Infinity, Infinity, Infinity)
    const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity)
    for (const i of nodes) {
      const q = new THREE.Vector3(this.pos[4 * i], this.pos[4 * i + 1], this.pos[4 * i + 2] * (1 - this.flatT))
      lo.min(q)
      hi.max(q)
    }
    const c = lo.clone().add(hi).multiplyScalar(0.5)
    const r = Math.max(25, hi.clone().sub(lo).length() / 2)
    this.stopAutoRotate()
    this.flyToPoint(c, Math.max(0.8 * this.fullDistance(), (1.5 * r) / Math.tan((this.camera.fov * Math.PI) / 360)), false)
  }

  /** Flies to a world point at a given distance (used for region focus). */
  flyTo(target: [number, number, number], dist: number): void {
    this.stopAutoRotate()
    this.flyToPoint(new THREE.Vector3(...target), dist, false)
  }

  /** Flies the camera to a node and zooms in. */
  flyToNode(i: number, instant = false): void {
    if (i < 0 || i >= this.n) return
    const p = new THREE.Vector3(this.pos[4 * i], this.pos[4 * i + 1], this.pos[4 * i + 2] * (1 - this.flatT))
    this.flyToPoint(p, Math.max(40, this.radius * 0.35), instant)
  }

  private flyToPoint(target: THREE.Vector3, dist: number, instant: boolean): void {
    const dir = this.camera.position.clone().sub(this.controls.target)
    if (dir.lengthSq() < 1e-6 || this.isFlat) dir.set(0, 0, 1)
    dir.normalize()
    const to = target.clone().add(dir.multiplyScalar(dist))
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (instant || reduce) {
      this.camera.position.copy(to)
      this.controls.target.copy(target)
      this.controls.update()
      this.fly = null
      return
    }
    this.fly = {
      t0: this.now(),
      dur: 0.9,
      from: this.camera.position.clone(),
      to,
      target0: this.controls.target.clone(),
      target1: target.clone(),
    }
  }

  /** Projects node positions to screen pixels (cached until the camera moves). */
  private projectAll(): Float32Array {
    const w = this.renderer.domElement.clientWidth
    const h = this.renderer.domElement.clientHeight
    const key = [this.camera.matrixWorld.elements.join(), this.camera.projectionMatrix.elements[0], this.flatT.toFixed(3), w, h, this.n].join('|')
    if (key === this.screenKey && this.screen.length === this.n * 3) return this.screen
    this.camera.updateMatrixWorld()
    const m = new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).elements
    if (this.screen.length !== this.n * 3) this.screen = new Float32Array(this.n * 3)
    const s = this.screen
    const f = 1 - this.flatT
    for (let i = 0; i < this.n; i++) {
      const x = this.pos[4 * i]
      const y = this.pos[4 * i + 1]
      const z = this.pos[4 * i + 2] * f
      const cx = m[0] * x + m[4] * y + m[8] * z + m[12]
      const cy = m[1] * x + m[5] * y + m[9] * z + m[13]
      const cw = m[3] * x + m[7] * y + m[11] * z + m[15]
      s[3 * i] = ((cx / cw) * 0.5 + 0.5) * w
      s[3 * i + 1] = (0.5 - (cy / cw) * 0.5) * h
      s[3 * i + 2] = cw
    }
    this.screenKey = key
    return s
  }

  /** Screen position of a node in CSS pixels, or null when behind the camera. */
  project(i: number): { x: number; y: number } | null {
    if (!this.g || i < 0 || i >= this.n || !this.isBorn(i)) return null
    const s = this.projectAll()
    if (s[3 * i + 2] <= 0) return null
    return { x: s[3 * i], y: s[3 * i + 1] }
  }

  /** Projected screen positions for all nodes (x, y, w), for keyboard navigation and labels. */
  screenPositions(): Float32Array {
    return this.projectAll()
  }

  /** The nearest visible node within `radius` pixels of (x, y), or -1. */
  pick(x: number, y: number, radius = 9): number {
    if (!this.g) return -1
    const s = this.projectAll()
    let best = -1
    let bestD = radius * radius
    for (let i = 0; i < this.n; i++) {
      if (s[3 * i + 2] <= 0) continue
      if (this.nodeState[4 * i + 2] >= 0.99 || !this.isBorn(i)) continue
      // Neurons faded out on the far side of the brain cannot be picked either.
      if (1 - ((s[3 * i + 2] - (this.U.uFogNear.value as number)) / (this.U.uFogRange.value as number)) * (this.U.uFogCut.value as number) <= 0.05) continue
      const dx = s[3 * i] - x
      const dy = s[3 * i + 1] - y
      const d = dx * dx + dy * dy
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    return best
  }

  // ── loop ────────────────────────────────────────────────────────────────────────────────────

  start(): void {
    const loop = () => {
      if (this.disposed) return
      this.raf = requestAnimationFrame(loop)
      this.frame()
    }
    this.raf = requestAnimationFrame(loop)
  }

  private frame(): void {
    const now = this.now()
    const passed = Math.max(0, now - this.lastFrame)
    const dt = Math.min(0.05, passed)
    this.lastFrame = now
    this.frames++
    this.frameMs = this.frameMs * 0.9 + dt * 1000 * 0.1
    this.U.uTime.value = now
    this.brain?.update(now, this.flatT)
    // In real time, also while frames are slow: the day named on the timeline is the day that is drawn.
    this.stepTime(Math.min(0.5, passed))
    // Depth fog relative to the brain: the near side full, the far side about a third.
    const R = Math.max(this.extent.x, this.extent.y, this.extent.z)
    this.U.uFogNear.value = this.camera.position.distanceTo(this.centroid) - R
    this.U.uFogRange.value = 2 * R

    // The faint neurons brighten as the camera moves in, and at once when the view focuses.
    const zoom = this.zoomRatio()
    const want = this.restTarget * (1 - Math.min(1, Math.max(0, (zoom - 1.25) / 0.9)))
    this.restT += (want - this.restT) * (1 - Math.exp(-dt * 6))
    this.U.uRest.value = this.restT
    // The backdrop glows behind the brain, wherever it is on screen.
    const c = this.centroid.clone().project(this.camera)
    this.bgCentre.value.set(Math.max(-0.6, Math.min(0.6, c.x)), Math.max(-0.5, Math.min(0.5, c.y)) + 0.05)
    this.bgAspect.value = this.camera.aspect

    // Flat/3D transition.
    const k = 1 - Math.exp(-dt * 7)
    this.flatT += (this.flatTarget - this.flatT) * k
    this.U.uFlat.value = this.flatT
    if (this.isFlat && this.flatT > 0.5) {
      const off = this.camera.position.clone().sub(this.controls.target)
      const ideal = new THREE.Vector3(0, 0, Math.max(off.length(), 1))
      this.camera.position.lerp(this.controls.target.clone().add(ideal), k * 0.8)
    }

    // Camera orbit (presets and the intro): an arc around the brain.
    if (this.orbit) {
      const o = this.orbit
      const t = Math.min(1, (now - o.t0) / o.dur)
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
      const q = new THREE.Quaternion().setFromUnitVectors(o.from, o.to)
      const dir = o.from.clone().applyQuaternion(new THREE.Quaternion().slerp(q, e))
      const target = o.target0.clone().lerp(o.target1, e)
      this.controls.target.copy(target)
      this.camera.position.copy(target.clone().add(dir.multiplyScalar(o.d0 + (o.d1 - o.d0) * e)))
      if (t >= 1) this.orbit = null
    }
    // Camera fly-to.
    if (this.fly) {
      const t = Math.min(1, (now - this.fly.t0) / this.fly.dur)
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
      this.camera.position.lerpVectors(this.fly.from, this.fly.to, e)
      this.controls.target.lerpVectors(this.fly.target0, this.fly.target1, e)
      if (t >= 1) this.fly = null
    }
    // With a time step the idle rotation runs at the same speed on a 60 Hz and a 144 Hz display.
    this.controls.update(dt)

    // Waves: fire neighbours one hop later.
    if (this.waves.length) {
      const pending = this.waves
      this.waves = []
      for (const w of pending) {
        if (w.at > now) {
          this.waves.push(w)
          continue
        }
        if (w.seen.has(w.node)) continue
        w.seen.add(w.node)
        const reached = this.fire(w.node, 0, w.seen.size === 1 ? 12 : 4)
        if (w.hops > 0) {
          // The signal carries on from a few of the neurons it reached, one hop later.
          for (const other of reached.slice(0, 5)) {
            if (!w.seen.has(other)) this.waves.push({ node: other, at: now + this.waveDelay, hops: w.hops - 1, seen: w.seen })
          }
        }
      }
    }

    if (this.stateDirty) {
      this.stateTex.needsUpdate = true
      this.stateDirty = false
    }
    if (this.edgeDirty) {
      this.edgeTex.needsUpdate = true
      this.edgeDirty = false
    }
    this.composer.render(dt)
  }

  private now(): number {
    return this.clock.getElapsedTime()
  }

  resize(): void {
    const w = Math.max(1, this.container.clientWidth)
    const h = Math.max(1, this.container.clientHeight)
    this.renderer.setSize(w, h, false)
    this.composer.setSize(w, h)
    this.camera.aspect = w / h
    // The picture is shifted sideways so the brain sits in the middle of the canvas, and clear of the panels.
    this.setThickOffsets()
    const shift = centreShift(w, h, this.insetLeft, this.insetRight, this.extent)
    if (shift && w > 560) this.camera.setViewOffset(w, h, -shift, 0, w, h)
    else this.camera.clearViewOffset()
    this.camera.updateProjectionMatrix()
  }

  private insetLeft = 0
  private insetRight = 0
  private insetSum = 0

  /** The widths of the panels on the left and right, in CSS pixels: the brain is centred in what is left of the canvas. */
  setInsets(left: number, right: number): void {
    if (this.insetLeft === left && this.insetRight === right) return
    this.insetLeft = left
    this.insetRight = right
    this.insetSum = left + right
    this.resize()
  }

  /** How strongly depth dims the far side: about 1.1 normally, lower to see a whole neighbourhood at once. */
  setDepthFade(cut: number): void {
    this.U.uFogCut.value = cut
  }

  /** How bright a note is drawn for its depth, 0 (lost on the far side) to 1 (nearest). */
  nearness(i: number): number {
    const s = this.projectAll()
    return Math.max(0, Math.min(1, 1 - ((s[3 * i + 2] - (this.U.uFogNear.value as number)) / (this.U.uFogRange.value as number)) * (this.U.uFogCut.value as number)))
  }

  /** Lowers the render cost: pixel ratio and bloom. For weak GPUs. */
  setQuality(level: 'high' | 'medium' | 'low'): void {
    const pr = level === 'high' ? Math.min(window.devicePixelRatio || 1, this.opts.maxPixelRatio ?? 2) : level === 'medium' ? 1 : 0.75
    this.renderer.setPixelRatio(pr)
    if (this.bloom) this.bloom.enabled = level !== 'low'
    this.resize()
  }

  /** Draws one frame now (used by screenshots and benchmarks). */
  renderNow(): void {
    this.frame()
  }

  // ── geometry ────────────────────────────────────────────────────────────────────────────────

  private buildNodes(g: BrainGraph): void {
    const aIndex = new Float32Array(g.n)
    for (let i = 0; i < g.n; i++) aIndex[i] = i
    const geo = new THREE.InstancedBufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1))
    geo.setAttribute('aIndex', new THREE.InstancedBufferAttribute(aIndex, 1))
    geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(g.size, 1))
    geo.setAttribute('aHub', new THREE.InstancedBufferAttribute(new Float32Array(g.n), 1))
    geo.instanceCount = g.n
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uPos: this.U.uPos,
        uColor: this.U.uColor,
        uState: this.U.uState,
        uW: this.U.uW,
        uTime: this.U.uTime,
        uGrow: this.U.uGrow,
        uFlat: this.U.uFlat,
        uSizeMul: this.U.uSizeMul,
        uRest: this.U.uRest,
        uFade: this.U.uFade,
        uFresh: this.U.uFresh,
        uPast: this.U.uPast,
        uFog: this.U.uFog,
        uFogNear: this.U.uFogNear,
        uFogRange: this.U.uFogRange,
        uFogCut: this.U.uFogCut,
        uDimAll: this.U.uDimAll,
      },
      vertexShader: NODE_VERT,
      fragmentShader: NODE_FRAG,
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    })
    this.nodeMesh = new THREE.Mesh(geo, mat)
    this.nodeMesh.frustumCulled = false
    this.nodeMesh.renderOrder = 3
    this.scene.add(this.nodeMesh)
  }

  private thickLines: THREE.LineSegments[] = []
  private setThickOffsets(): void {
    const w = Math.max(1, this.container.clientWidth)
    const h = Math.max(1, this.container.clientHeight)
    const px = [[1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1]]
    this.thickLines.forEach((l, k) => ((l.material as THREE.ShaderMaterial).uniforms.uOffset.value as THREE.Vector2).set((px[k][0] * 2) / w, (px[k][1] * 2) / h))
  }

  private buildEdges(g: BrainGraph): void {
    const S = this.opts.axonSegments ?? (g.src.length > 60000 ? 4 : 8)
    const E = g.src.length
    const verts = E * S * 2
    const aEdge = new Float32Array(verts)
    const aT = new Float32Array(verts)
    const aSrc = new Float32Array(verts)
    const aDst = new Float32Array(verts)
    let v = 0
    for (let e = 0; e < E; e++) {
      for (let s = 0; s < S; s++) {
        for (let k = 0; k < 2; k++) {
          aEdge[v] = e
          aT[v] = (s + k) / S
          aSrc[v] = g.src[e]
          aDst[v] = g.dst[e]
          v++
        }
      }
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3))
    geo.setAttribute('aEdge', new THREE.BufferAttribute(aEdge, 1))
    geo.setAttribute('aT', new THREE.BufferAttribute(aT, 1))
    geo.setAttribute('aSrc', new THREE.BufferAttribute(aSrc, 1))
    geo.setAttribute('aDst', new THREE.BufferAttribute(aDst, 1))
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uPos: this.U.uPos,
        uColor: this.U.uColor,
        uState: this.U.uState,
        uEdge: this.U.uEdge,
        uW: this.U.uW,
        uTime: this.U.uTime,
        uGrow: this.U.uGrow,
        uFlat: this.U.uFlat,
        uEdgeGain: this.U.uEdgeGain,
        uPulseSpeed: this.U.uPulseSpeed,
        uFog: this.U.uFog,
        uFogNear: this.U.uFogNear,
        uFogRange: this.U.uFogRange,
        uFogCut: this.U.uFogCut,
        uBaseAlpha: this.U.uBaseAlpha,
        uRoute: this.U.uRoute,
        uRest: this.U.uRest,
        uFade: this.U.uFade,
        uFresh: this.U.uFresh,
        uFreshEdge: this.U.uFreshEdge,
        uPast: this.U.uPast,
        uThickOnly: { value: 0 },
        uOffset: { value: new THREE.Vector2() },
      },
      vertexShader: EDGE_VERT,
      fragmentShader: EDGE_FRAG,
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    this.edgeLines = new THREE.LineSegments(geo, mat)
    this.edgeLines.frustumCulled = false
    this.edgeLines.renderOrder = 2
    this.scene.add(this.edgeLines)
    // Four more passes, each a pixel or so off, draw the lit strands bold. Skipped for very large graphs.
    this.thickLines = []
    if (E <= 90000) {
      for (let k = 0; k < 4; k++) {
        const m = mat.clone()
        m.uniforms = { ...mat.uniforms, uThickOnly: { value: 1 }, uOffset: { value: new THREE.Vector2() } }
        const l = new THREE.LineSegments(geo, m)
        l.frustumCulled = false
        l.renderOrder = 2
        this.scene.add(l)
        this.thickLines.push(l)
      }
      this.setThickOffsets()
    }
  }

  private tex(data: Float32Array, w: number, h: number): THREE.DataTexture {
    const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType)
    t.minFilter = THREE.NearestFilter
    t.magFilter = THREE.NearestFilter
    t.generateMipmaps = false
    t.needsUpdate = true
    return t
  }

  private clearMeshes(): void {
    for (const l of this.thickLines) {
      this.scene.remove(l)
      ;(l.material as THREE.Material).dispose()
    }
    this.thickLines = []
    for (const o of [this.nodeMesh, this.edgeLines, this.suggLines]) {
      if (!o) continue
      this.scene.remove(o)
      o.geometry.dispose()
      ;(o.material as THREE.Material).dispose()
    }
    this.nodeMesh = null
    this.edgeLines = null
    this.suggLines = null
    this.posTex?.dispose()
    this.colorTex?.dispose()
    this.stateTex?.dispose()
    this.edgeTex?.dispose()
  }

  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.clearMeshes()
    this.controls.dispose()
    // Three r180 checks the canvas's current root on dispose, after React may have detached it.
    // Remove both Control listeners from the original root in case the key is still held.
    const { _interceptControlDown, _interceptControlUp } = this.controls as OrbitControls & {
      _interceptControlDown: EventListener
      _interceptControlUp: EventListener
    }
    this.controlsRoot.removeEventListener('keydown', _interceptControlDown, true)
    this.controlsRoot.removeEventListener('keyup', _interceptControlUp, true)
    this.composer.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
