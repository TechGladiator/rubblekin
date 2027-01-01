import { CHUNK_SIZE, PADDED_SIZE, VOXEL_AIR } from "./constants";
import { materialColor } from "./palette";

export type MeshBuffers = {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
};

function paddedIndex(x: number, y: number, z: number): number {
  return x + y * PADDED_SIZE + z * PADDED_SIZE * PADDED_SIZE;
}

export function paddedVoxel(padded: Uint8Array, x: number, y: number, z: number): number {
  return padded[paddedIndex(x + 1, y + 1, z + 1)] ?? VOXEL_AIR;
}

export function meshPaddedChunk(padded: Uint8Array): MeshBuffers {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const dims = [CHUNK_SIZE, CHUNK_SIZE, CHUNK_SIZE];
  const x = [0, 0, 0];
  const q = [0, 0, 0];
  const du = [0, 0, 0];
  const dv = [0, 0, 0];

  for (let d = 0; d < 3; d++) {
    const u = (d + 1) % 3;
    const v = (d + 2) % 3;
    q[0] = 0;
    q[1] = 0;
    q[2] = 0;
    q[d] = 1;

    const mask = new Int32Array(dims[u] * dims[v]);

    for (x[d] = -1; x[d] < dims[d]; ) {
      let n = 0;
      for (x[v] = 0; x[v] < dims[v]; x[v]++) {
        for (x[u] = 0; x[u] < dims[u]; x[u]++) {
          const a = sample(padded, x[0], x[1], x[2]);
          const b = sample(padded, x[0] + q[0], x[1] + q[1], x[2] + q[2]);
          const aSolid = a !== VOXEL_AIR;
          const bSolid = b !== VOXEL_AIR;
          if (aSolid === bSolid) {
            mask[n++] = 0;
          } else if (aSolid) {
            mask[n++] = a;
          } else {
            mask[n++] = -b;
          }
        }
      }

      x[d]++;

      n = 0;
      for (let j = 0; j < dims[v]; j++) {
        for (let i = 0; i < dims[u]; ) {
          const c = mask[n];
          if (c === 0) {
            i++;
            n++;
            continue;
          }

          let w = 1;
          while (i + w < dims[u] && mask[n + w] === c) {
            w++;
          }

          let h = 1;
          outer: for (; j + h < dims[v]; h++) {
            for (let k = 0; k < w; k++) {
              if (mask[n + k + h * dims[u]] !== c) {
                break outer;
              }
            }
          }

          x[u] = i;
          x[v] = j;
          du[0] = 0;
          du[1] = 0;
          du[2] = 0;
          dv[0] = 0;
          dv[1] = 0;
          dv[2] = 0;
          du[u] = w;
          dv[v] = h;

          const material = Math.abs(c);
          const backFace = c < 0;
          emitQuad(
            positions,
            normals,
            colors,
            indices,
            x,
            du,
            dv,
            d,
            backFace,
            material,
          );

          for (let hh = 0; hh < h; hh++) {
            for (let ww = 0; ww < w; ww++) {
              mask[n + ww + hh * dims[u]] = 0;
            }
          }

          i += w;
          n += w;
        }
      }
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    colors: new Float32Array(colors),
    indices: new Uint32Array(indices),
  };
}

function sample(padded: Uint8Array, x: number, y: number, z: number): number {
  if (x < -1 || y < -1 || z < -1 || x > CHUNK_SIZE || y > CHUNK_SIZE || z > CHUNK_SIZE) {
    return VOXEL_AIR;
  }
  return paddedVoxel(padded, x, y, z);
}

function emitQuad(
  positions: number[],
  normals: number[],
  colors: number[],
  indices: number[],
  x: number[],
  du: number[],
  dv: number[],
  axis: number,
  backFace: boolean,
  material: number,
): void {
  const [r, g, b] = materialColor(material);
  const nx = axis === 0 ? (backFace ? -1 : 1) : 0;
  const ny = axis === 1 ? (backFace ? -1 : 1) : 0;
  const nz = axis === 2 ? (backFace ? -1 : 1) : 0;

  const v0 = [x[0], x[1], x[2]];
  const v1 = [x[0] + du[0], x[1] + du[1], x[2] + du[2]];
  const v2 = [x[0] + du[0] + dv[0], x[1] + du[1] + dv[1], x[2] + du[2] + dv[2]];
  const v3 = [x[0] + dv[0], x[1] + dv[1], x[2] + dv[2]];

  const base = positions.length / 3;
  const verts = backFace ? [v0, v3, v2, v1] : [v0, v1, v2, v3];
  for (const vert of verts) {
    positions.push(vert[0], vert[1], vert[2]);
    normals.push(nx, ny, nz);
    colors.push(r, g, b);
  }
  indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}
