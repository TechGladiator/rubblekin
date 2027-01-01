import * as THREE from "three";

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function transport(vec: THREE.Vector3, fromUp: THREE.Vector3, toUp: THREE.Vector3): void {
  const axis = new THREE.Vector3().crossVectors(fromUp, toUp);
  const axisLen = axis.length();
  const dot = clamp(fromUp.dot(toUp), -1, 1);
  if (axisLen < 1e-6) {
    if (dot < 0) {
      vec.negate();
    }
    return;
  }
  axis.multiplyScalar(1 / axisLen);
  const angle = Math.acos(dot);
  vec.applyAxisAngle(axis, angle);
}

export function orthonormalizeTangent(tangent: THREE.Vector3, up: THREE.Vector3): void {
  tangent.addScaledVector(up, -tangent.dot(up));
  if (tangent.lengthSq() < 1e-8) {
    if (Math.abs(up.y) < 0.9) {
      tangent.set(0, 1, 0).cross(up);
    } else {
      tangent.set(1, 0, 0).cross(up);
    }
  }
  tangent.normalize();
}

export function randomOnSphere(rng: () => number): THREE.Vector3 {
  const u = rng() * 2 - 1;
  const theta = rng() * Math.PI * 2;
  const s = Math.sqrt(Math.max(0, 1 - u * u));
  return new THREE.Vector3(s * Math.cos(theta), u, s * Math.sin(theta));
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
