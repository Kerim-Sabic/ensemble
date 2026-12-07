// A procedural brain surface, no textures: each hemisphere is a sphere bent into a cerebral hemisphere
// (flat medial wall, flattened base, a temporal lobe bulging down at the side, a rounder frontal pole) and
// creased with gyri; the cerebellum is creased horizontally (folia); the brainstem tapers. Drawn as a
// faint lit edge (fresnel) with a little shading, so the folds catch light.
//
// Frame as in anatomy.ts: x lateral (+ right), y up, z anterior (+ front).

import * as THREE from 'three'

/** A smooth pseudo-noise from a few sines: enough for gyri that do not repeat visibly. */
function folds(x: number, y: number, z: number): number {
  return (
    Math.sin(x * 9.1 + Math.sin(z * 3.7) * 1.6) * Math.sin(y * 8.3 + z * 2.9) * 0.5 +
    Math.sin(z * 11.7 + y * 4.3 + Math.sin(x * 5.1)) * 0.35 +
    Math.sin((x + y - z) * 6.4) * 0.15
  )
}

/** One cerebral hemisphere. side = +1 right, -1 left. */
export function hemisphereGeometry(side: 1 | -1): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 160, 112)
  const p = g.getAttribute('position') as THREE.BufferAttribute
  const v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    let { x, y, z } = v
    // Medial wall: the side facing the other hemisphere is nearly flat.
    const medial = x * side < 0
    if (medial) x *= 0.32
    // Base flatter than the dome.
    if (y < 0) y *= 0.72
    // Temporal lobe: a bulge down and out, from the middle to the front.
    const tz = Math.exp(-Math.pow((z - 0.15) / 0.38, 2))
    if (!medial && y < 0.1) {
      y -= 0.22 * tz * Math.max(0, -y + 0.25)
      x += side * 0.08 * tz
    }
    // Frontal pole rounder and a little lower than the occipital pole.
    if (z > 0.6) y -= 0.08 * (z - 0.6)
    // Gyri: radial creases, weaker on the medial wall.
    const f = folds(x * 1.0, y * 1.1, z * 0.9)
    const amp = medial ? 0.01 : 0.032
    const r = Math.hypot(x, y, z) || 1
    const k = 1 + amp * f
    v.set((x / r) * r * k, (y / r) * r * k, (z / r) * r * k)
    // Size and place: radii and centre as in anatomy.ts HULL (hemisphere ~37 x 54 x 86).
    v.set(v.x * 37 + side * 36, v.y * 54 + 10, v.z * 86)
    p.setXYZ(i, v.x, v.y, v.z)
  }
  g.computeVertexNormals()
  return g
}

/** The cerebellum (both halves as one body) with horizontal folia. */
export function cerebellumGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 128, 80)
  const p = g.getAttribute('position') as THREE.BufferAttribute
  const v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const folia = 1 + 0.02 * Math.sin(v.y * 20 + v.z * 3)
    // A notch in the middle (vermis) so it reads as two lobes.
    const notch = 1 - 0.18 * Math.exp(-Math.pow(v.x / 0.12, 2)) * Math.max(0, -v.z)
    v.multiplyScalar(folia)
    v.set(v.x * 50 * notch, v.y * 19, v.z * 22 * notch)
    v.add(new THREE.Vector3(0, -40, -62))
    p.setXYZ(i, v.x, v.y, v.z)
  }
  g.computeVertexNormals()
  return g
}

/** The brainstem: a tapering column under the middle of the brain. */
export function brainstemGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(9, 6, 58, 48, 24, false)
  g.rotateX(0.22)
  g.translate(0, -52, -24)
  return g
}

export const HULL_SHADED_VERT = `
  uniform float uFlat;
  out vec3 vN;
  out vec3 vV;
  out vec3 vWN;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vWN = normalize(normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`

export const HULL_SHADED_FRAG = `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uFlat;
  in vec3 vN;
  in vec3 vV;
  in vec3 vWN;
  out vec4 fragColor;
  void main() {
    vec3 n = normalize(vN);
    float facing = abs(dot(n, normalize(vV)));
    float rim = pow(1.0 - facing, 3.2);
    // A light from above-front makes the gyri visible as faint ridges.
    float lit = pow(max(dot(normalize(vWN), normalize(vec3(-0.3, 0.8, 0.5))), 0.0), 3.0);
    float a = (rim * 0.9 + lit * 0.12) * uOpacity * (1.0 - uFlat);
    fragColor = vec4(uColor * a, 1.0);
  }
`
