import * as THREE from "three";
import { CHUNK_SIZE } from "./constants";
import { meshPaddedChunk, type MeshBuffers } from "./mesh";
import { VoxelWorld, type ChunkKey } from "./world";

type MeshResult = {
  type: "mesh";
  jobId: number;
  key: string;
  ms: number;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
};

type PendingJob = {
  jobId: number;
  key: ChunkKey;
};

export type RemeshStats = {
  samples: number[];
  lastMs: number;
};

export class ChunkMesher {
  readonly group = new THREE.Group();
  readonly stats: RemeshStats = { samples: [], lastMs: 0 };
  private readonly meshes = new Map<ChunkKey, THREE.Mesh>();
  private readonly queue: ChunkKey[] = [];
  private readonly queued = new Set<ChunkKey>();
  private readonly workers: Worker[] = [];
  private readonly busy = new Set<Worker>();
  private readonly inflight = new Map<Worker, PendingJob>();
  private jobId = 1;
  private readonly material: THREE.MeshLambertMaterial;
  private fallback = false;
  ready = false;

  constructor(private readonly world: VoxelWorld) {
    this.material = new THREE.MeshLambertMaterial({
      vertexColors: true,
      flatShading: true,
    });
    try {
      const count = Math.min(2, Math.max(1, navigator.hardwareConcurrency || 2));
      for (let i = 0; i < count; i++) {
        const worker = new Worker(new URL("./meshWorker.ts", import.meta.url), {
          type: "module",
        });
        worker.onmessage = (event: MessageEvent<MeshResult>) => {
          this.onWorkerMessage(worker, event.data);
        };
        worker.onerror = () => {
          this.fallback = true;
        };
        this.workers.push(worker);
      }
    } catch {
      this.fallback = true;
    }
  }

  enqueueAll(): void {
    for (const chunk of this.world.chunks.values()) {
      this.enqueue(chunk.key);
    }
  }

  enqueue(key: ChunkKey): void {
    if (this.queued.has(key)) {
      return;
    }
    this.queued.add(key);
    this.queue.push(key);
  }

  enqueueMany(keys: Iterable<ChunkKey>): void {
    for (const key of keys) {
      if (this.world.chunks.has(key) || this.meshes.has(key)) {
        this.enqueue(key);
      }
    }
  }

  get pendingCount(): number {
    return this.queue.length + this.busy.size;
  }

  update(maxApply: number): void {
    this.pump();
    if (this.fallback) {
      this.meshOnMain(maxApply);
    }
    if (!this.ready && this.pendingCount === 0) {
      this.ready = true;
    }
  }

  dispose(): void {
    for (const worker of this.workers) {
      worker.terminate();
    }
    for (const mesh of this.meshes.values()) {
      mesh.geometry.dispose();
      this.group.remove(mesh);
    }
    this.meshes.clear();
    this.material.dispose();
  }

  private pump(): void {
    if (this.fallback) {
      return;
    }
    for (const worker of this.workers) {
      if (this.busy.has(worker)) {
        continue;
      }
      const key = this.queue.shift();
      if (!key) {
        return;
      }
      this.queued.delete(key);
      const chunk = this.world.chunks.get(key);
      if (!chunk) {
        this.removeMesh(key);
        continue;
      }
      this.world.refreshEmpty(chunk);
      if (chunk.empty) {
        this.removeMesh(key);
        continue;
      }
      const padded = this.world.buildPadded(chunk.cx, chunk.cy, chunk.cz);
      const jobId = this.jobId++;
      this.busy.add(worker);
      this.inflight.set(worker, { jobId, key });
      worker.postMessage({ type: "mesh", jobId, key, padded }, [padded.buffer]);
    }
  }

  private meshOnMain(maxApply: number): void {
    let applied = 0;
    while (this.queue.length > 0 && applied < maxApply) {
      const key = this.queue.shift();
      if (!key) {
        break;
      }
      this.queued.delete(key);
      const chunk = this.world.chunks.get(key);
      if (!chunk) {
        this.removeMesh(key);
        continue;
      }
      const t0 = performance.now();
      const padded = this.world.buildPadded(chunk.cx, chunk.cy, chunk.cz);
      const buffers = meshPaddedChunk(padded);
      const ms = performance.now() - t0;
      this.applyMesh(key, chunk.cx, chunk.cy, chunk.cz, buffers, ms);
      applied++;
    }
  }

  private onWorkerMessage(worker: Worker, msg: MeshResult): void {
    const job = this.inflight.get(worker);
    this.busy.delete(worker);
    this.inflight.delete(worker);
    if (!job || job.jobId !== msg.jobId) {
      this.pump();
      return;
    }
    const chunk = this.world.chunks.get(msg.key);
    if (chunk) {
      this.applyMesh(msg.key, chunk.cx, chunk.cy, chunk.cz, msg, msg.ms);
    } else {
      this.removeMesh(msg.key);
    }
    this.pump();
  }

  private applyMesh(
    key: ChunkKey,
    cx: number,
    cy: number,
    cz: number,
    buffers: MeshBuffers,
    ms: number,
  ): void {
    this.stats.lastMs = ms;
    this.stats.samples.push(ms);
    if (this.stats.samples.length > 400) {
      this.stats.samples.shift();
    }

    if (buffers.indices.length === 0) {
      this.removeMesh(key);
      return;
    }

    let mesh = this.meshes.get(key);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(buffers.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(buffers.normals, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(buffers.colors, 3));
    geometry.setIndex(new THREE.BufferAttribute(buffers.indices, 1));
    geometry.computeBoundingSphere();

    if (!mesh) {
      mesh = new THREE.Mesh(geometry, this.material);
      mesh.position.set(cx * CHUNK_SIZE, cy * CHUNK_SIZE, cz * CHUNK_SIZE);
      this.meshes.set(key, mesh);
      this.group.add(mesh);
    } else {
      mesh.geometry.dispose();
      mesh.geometry = geometry;
    }
  }

  private removeMesh(key: ChunkKey): void {
    const mesh = this.meshes.get(key);
    if (!mesh) {
      return;
    }
    mesh.geometry.dispose();
    this.group.remove(mesh);
    this.meshes.delete(key);
  }
}
