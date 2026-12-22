// GLSL for the brain view (GLSL 3.00 ES through three.js). Data lives in float textures indexed by
// node or edge number, so a change of colour, firing, growth or visibility is a texture write, not a
// geometry rebuild. The vertex shaders compute the curved axons and the glowing somata from them.

/** Index → texel, for a texture of width uW. */
const TEXEL = `
  uniform int uW;
  ivec2 texel(float i) {
    int k = int(i + 0.5);
    return ivec2(k - (k / uW) * uW, k / uW);
  }
`

export const NODE_VERT = `
  uniform sampler2D uPos;
  uniform sampler2D uColor;
  uniform sampler2D uState;
  uniform float uTime;
  uniform float uGrow;
  uniform float uFlat;
  uniform float uSizeMul;
  uniform float uRest;
  uniform float uFade;
  uniform vec3 uFresh;
  ${TEXEL}
  in float aIndex;
  in float aSize;
  in float aHub;
  out vec2 vUv;
  out float vRest;
  out vec3 vCol;
  out float vFire;
  out float vHeat;
  out float vKind;
  out float vAlive;
  out float vDepth;
  out float vDim;
  out float vFresh;
  void main() {
    ivec2 c = texel(aIndex);
    vec4 p = texelFetch(uPos, c, 0);
    vec4 col = texelFetch(uColor, c, 0);
    vec4 st = texelFetch(uState, c, 0);
    // The day it was written, counted in days (time travel). Negative: a day it shares with many through an import.
    float birth = abs(st.y);
    float dim = st.z;
    float heat = st.w;
    float born = step(birth, uGrow + 0.0005);
    float grow = clamp((uGrow - birth) / uFade, 0.0, 1.0);
    // New on the day being looked at, or just grown while it plays. An import is never lit as a day's work.
    float fresh = uFresh.x * step(0.5, st.y) * born * (1.0 - clamp((uGrow - birth - uFresh.y) / uFresh.z, 0.0, 1.0));
    float fa = uTime - st.x;
    float fire = fa >= 0.0 ? exp(-fa * 2.4) : 0.0;
    float hidden = step(0.99, dim);
    vec3 pos = vec3(p.x, p.y, p.z * (1.0 - uFlat));
    float alive = born * grow * (1.0 - hidden);
    // At rest only the hubs are full somas. Every other neuron is a faint point, until it fires, an agent
    // touches it, or the view moves in or focuses (uRest falls to 0).
    float rest = (1.0 - aHub) * uRest * (1.0 - clamp(heat * 1.6 + fire * 2.0 + fresh * 2.0, 0.0, 1.0));
    float size = aSize * uSizeMul * alive * (1.0 + 1.1 * fire + 0.45 * heat + 0.6 * fresh) * (1.0 - 0.45 * clamp(dim, 0.0, 1.0)) * mix(1.0, 0.5, rest) * (1.0 + 0.18 * aHub * uRest);
    vRest = rest;
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    mv.xy += position.xy * size;
    gl_Position = projectionMatrix * mv;
    vUv = position.xy;
    vCol = col.rgb;
    vKind = col.a;
    vFire = fire;
    vHeat = heat;
    vAlive = alive;
    vDepth = -mv.z;
    vDim = dim;
    vFresh = fresh;
  }
`

export const NODE_FRAG = `
  uniform float uPast;
  uniform float uFog;
  uniform float uFogNear;
  uniform float uFogRange;
  uniform float uFogCut;
  uniform float uDimAll;
  in vec2 vUv;
  in vec3 vCol;
  in float vFire;
  in float vHeat;
  in float vKind;
  in float vAlive;
  in float vDepth;
  in float vDim;
  in float vRest;
  in float vFresh;
  out vec4 fragColor;
  void main() {
    float d = length(vUv);
    if (d > 1.0 || vAlive <= 0.0) discard;
    vec3 warm = vec3(1.0, 0.6, 0.25);
    vec3 base = mix(vCol, warm, clamp(vHeat * 0.75, 0.0, 1.0));
    // A neuron: a crisp coloured soma (drawn over the tissue) inside a soft glow (added to it).
    float soma = 1.0 - smoothstep(0.24, 0.31, d);
    float halo = exp(-d * d * 7.0) * mix(0.16, 0.05, vRest);
    vec3 hot = vec3(1.0, 0.97, 0.9);
    float vis = (1.0 - vDim * 0.95) * (1.0 - uDimAll) * mix(1.0, 0.34, vRest) * (1.0 - uPast * (1.0 - clamp(vFresh * 1.5 + vHeat * 1.4, 0.0, 1.0)));
    // A lit bead: brighter toward the centre, with a small highlight; a thin dark rim sets it off the tissue.
    vec3 body = base * (1.05 + 0.75 * (1.0 - d / 0.31)) * (1.0 + vFire * 0.9) + hot * (0.10 * (1.0 - smoothstep(0.0, 0.14, length(vUv - vec2(-0.07, 0.08)))) + vFire * 0.22);
    float rim = (1.0 - smoothstep(0.31, 0.44, d)) * 0.5 * (1.0 - vRest);
    vec3 c = (body * soma + base * halo * (1.0 + vFire * 2.2)) * vis;
    float a = max(soma * mix(0.96, 0.5, vRest), rim) * vis;
    // Fresh: a warm white ring around it, told apart from the orange of what changed by its shape as well.
    c += (hot * 0.75 + base * 0.35) * smoothstep(0.42, 0.48, d) * (1.0 - smoothstep(0.54, 0.62, d)) * vFresh * vis + base * vFresh * halo * 1.4 * vis;
    float isGhost = step(abs(vKind - 0.5), 0.1);
    float isOrphan = step(abs(vKind - 0.25), 0.1);
    if (isGhost > 0.5) {
      float ring = smoothstep(0.55, 0.68, d) * (1.0 - smoothstep(0.86, 0.96, d));
      c = vCol * ring * 0.5 * vis;
      a = 0.0;
    }
    if (isOrphan > 0.5) {
      c *= 0.55;
    }
    float fog = clamp(1.0 - (vDepth - uFogNear) / uFogRange * uFogCut, 0.0, 1.0);

    // Premultiplied: the soma covers what is behind it, the glow adds to it.
    fragColor = vec4(c * fog, a * fog);
  }
`

export const EDGE_VERT = `
  uniform sampler2D uPos;
  uniform sampler2D uColor;
  uniform sampler2D uState;
  uniform sampler2D uEdge;
  uniform float uTime;
  uniform float uGrow;
  uniform float uFlat;
  uniform float uEdgeGain;
  uniform float uPulseSpeed;
  uniform float uRoute;
  uniform float uRest;
  uniform vec2 uOffset;
  uniform float uThickOnly;
  uniform float uFade;
  uniform vec3 uFresh;
  uniform float uFreshEdge;
  uniform float uPast;
  ${TEXEL}
  in float aEdge;
  in float aT;
  in float aSrc;
  in float aDst;
  out vec3 vCa;
  out vec3 vCb;
  out float vT;
  out float vA;
  out float vPulse;
  out float vDepth;
  out float vHl;
  void main() {
    ivec2 cs = texel(aSrc);
    ivec2 cd = texel(aDst);
    vec3 ps = texelFetch(uPos, cs, 0).xyz;
    vec3 pd = texelFetch(uPos, cd, 0).xyz;
    ps.z *= (1.0 - uFlat);
    pd.z *= (1.0 - uFlat);
    vec4 sa = texelFetch(uState, cs, 0);
    vec4 sb = texelFetch(uState, cd, 0);
    vec4 fe = texelFetch(uEdge, texel(aEdge), 0);
    // A link is there once both notes are, or later when the day it was made is known. The fourth channel holds that
    // day plus one, negative for a tract.
    float ba = abs(sa.y);
    float bb = abs(sb.y);
    float be = max(abs(fe.w) - 1.0, 0.0);
    float tract = step(fe.w, -0.5);
    float bmax = max(max(ba, bb), be);
    float old = uGrow - bmax;
    float shared = be >= bmax ? 0.0 : (ba >= bmax && sa.y < 0.0) || (bb >= bmax && sb.y < 0.0) ? 1.0 : 0.0;
    float hub = 1.0 / (1.0 + 0.6 * sqrt(max(texelFetch(uPos, cs, 0).w, texelFetch(uPos, cd, 0).w)));
    // It grows out of the newer note toward the older one.
    float along = ba >= bb ? aT : 1.0 - aT;
    float reach = clamp((clamp(old / (uFade * 1.4), 0.0, 1.0) * 1.2 - along) / 0.2, 0.0, 1.0);
    float fresh = uFresh.x * uFreshEdge * (1.0 - shared) * step(0.5, bmax) * step(0.0, old) * (1.0 - clamp((old - uFresh.y) / uFresh.z, 0.0, 1.0));
    float born = step(bmax, uGrow + 0.0005);
    float dimE = max(sa.z, sb.z);
    float hidden = step(0.99, dimE);
    vec3 dir = pd - ps;
    float L = length(dir) + 1e-4;
    vec3 mid = (ps + pd) * 0.5;
    float h = fract(sin(aEdge * 12.9898) * 43758.5453);
    float h2 = fract(sin(aEdge * 78.233) * 12345.678);
    vec3 axis = abs(dir.z) < 0.9 * L ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
    vec3 side = normalize(cross(dir, axis) + vec3(1e-4));
    vec3 up = normalize(cross(side, dir) + vec3(1e-4));
    vec3 ctrl = mid + (side * (h - 0.5) + up * (h2 - 0.5)) * L * 0.42;
    if (uRoute > 0.5) {
      // White-matter routing: long axons dive toward the core of the brain (through the corpus callosum
      // when they cross hemispheres); short ones stay as shallow local arcs.
      vec3 inner = vec3(mid.x * 0.35, 8.0, mid.z * 0.45);
      float deepen = clamp(L / 70.0, 0.0, 1.0) * 0.7;
      ctrl = mix(mid, inner, deepen) + (side * (h - 0.5) + up * (h2 - 0.5)) * L * 0.14;
    }
    float t = aT;
    vec3 p = (1.0 - t) * (1.0 - t) * ps + 2.0 * (1.0 - t) * t * ctrl + t * t * pd;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    float taper = pow(sin(3.14159265 * t), 0.7);
    float age = uTime - fe.x;
    float tt = mix(t, 1.0 - t, fe.y);
    float head = age * uPulseSpeed;
    // The action potential: a bright head with a short fading tail behind it.
    float ahead = tt - head;
    float pulse = age >= 0.0 && age < 2.2 ? exp(-pow(ahead * 6.0, 2.0)) + (ahead < 0.0 ? 0.45 * exp(ahead * 7.0) : 0.0) : 0.0;
    vCa = texelFetch(uColor, cs, 0).rgb;
    vCb = texelFetch(uColor, cd, 0).rgb;
    vT = t;
    float hl = max(fe.z, fresh * 0.5);
    vA = taper * reach * born * (1.0 - hidden) * (1.0 - dimE * 0.9 * (1.0 - hl)) * uEdgeGain * max(hub, hl) * (1.0 - 0.6 * uPast * (1.0 - fresh));
    // Tracts: in the resting view the strongest links between hubs are drawn a little bolder than the rest.
    vA += tract * uRest * (1.0 - uPast) * taper * reach * born * (1.0 - hidden) * 2.6;
    vHl = hl * taper * reach * born;
    // Pulses ignore the hub thinning: firing must stay visible on any axon.
    vPulse = pulse * taper * reach * born * (1.0 - hidden) * (1.0 - dimE * 0.6);
    vDepth = -(modelViewMatrix * vec4(p, 1.0)).z;
    // Thick pass: the same strand drawn again a pixel to the side, only where it is lit (a pulse or a
    // highlight), so firing and paths read as bold strands while resting axons stay hair-thin.
    if (uThickOnly > 0.5) {
      vA = 0.0;
      if (vPulse < 0.03 && vHl < 0.03) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      else gl_Position.xy += uOffset * gl_Position.w;
    }
  }
`

export const EDGE_FRAG = `
  uniform float uFog;
  uniform float uFogNear;
  uniform float uFogRange;
  uniform float uFogCut;
  uniform float uBaseAlpha;
  in vec3 vCa;
  in vec3 vCb;
  in float vT;
  in float vA;
  in float vPulse;
  in float vDepth;
  in float vHl;
  out vec4 fragColor;
  void main() {
    vec3 base = mix(vCa, vCb, vT);
    vec3 hot = vec3(1.0, 0.95, 0.85);
    // A pulse is bright but never white: colour first, a touch of warmth at the head.
    vec3 c = base * uBaseAlpha * vA + (base * 1.15 + hot * 0.07) * vPulse + (base * 0.95 + hot * 0.04) * vHl;
    float fog = clamp(1.0 - (vDepth - uFogNear) / uFogRange * uFogCut, 0.0, 1.0);

    fragColor = vec4(c * fog, 1.0);
  }
`

export const SUGG_VERT = `
  uniform sampler2D uPos;
  uniform sampler2D uState;
  uniform float uFlat;
  ${TEXEL}
  in float aSrc;
  in float aDst;
  in float aT;
  in float aLen;
  out float vDist;
  out float vA;
  void main() {
    ivec2 cs = texel(aSrc);
    ivec2 cd = texel(aDst);
    vec3 ps = texelFetch(uPos, cs, 0).xyz;
    vec3 pd = texelFetch(uPos, cd, 0).xyz;
    ps.z *= (1.0 - uFlat);
    pd.z *= (1.0 - uFlat);
    float dimE = max(texelFetch(uState, cs, 0).z, texelFetch(uState, cd, 0).z);
    vec3 p = mix(ps, pd, aT);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    vDist = aT * aLen;
    vA = 1.0 - min(dimE, 1.0);
  }
`

export const SUGG_FRAG = `
  uniform vec3 uColor;
  uniform float uOpacity;
  in float vDist;
  in float vA;
  out vec4 fragColor;
  void main() {
    float dash = step(0.35, fract(vDist / 18.0));
    float a = dash * uOpacity * vA;
    if (a <= 0.001) discard;
    fragColor = vec4(uColor * a, 1.0);
  }
`

export const HALO_VERT = `
  uniform float uFlat;
  in vec3 aCenter;
  in float aRadius;
  in vec3 aColor;
  out vec2 vUv;
  out vec3 vCol;
  void main() {
    vec3 c = vec3(aCenter.xy, aCenter.z * (1.0 - uFlat));
    vec4 mv = modelViewMatrix * vec4(c, 1.0);
    mv.xy += position.xy * aRadius;
    gl_Position = projectionMatrix * mv;
    vUv = position.xy;
    vCol = aColor;
  }
`

export const HALO_FRAG = `
  uniform float uOpacity;
  in vec2 vUv;
  in vec3 vCol;
  out vec4 fragColor;
  void main() {
    float d = length(vUv);
    if (d > 1.0) discard;
    float a = pow(1.0 - d, 2.2) * uOpacity;
    fragColor = vec4(vCol * a, 1.0);
  }
`

export const HULL_VERT = `
  uniform float uFlat;
  out vec3 vN;
  out vec3 vV;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`

export const HULL_FRAG = `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uFlat;
  in vec3 vN;
  in vec3 vV;
  out vec4 fragColor;
  void main() {
    float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 4.0);
    float a = rim * uOpacity * (1.0 - uFlat);
    fragColor = vec4(uColor * a, 1.0);
  }
`
