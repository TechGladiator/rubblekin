import { meshPaddedChunk } from "./mesh";

type MeshRequest = {
  type: "mesh";
  jobId: number;
  key: string;
  padded: Uint8Array;
};

type WorkerIn = MeshRequest;

self.onmessage = (event: MessageEvent<WorkerIn>) => {
  const msg = event.data;
  switch (msg.type) {
    case "mesh": {
      const t0 = performance.now();
      const buffers = meshPaddedChunk(msg.padded);
      const ms = performance.now() - t0;
      const response = {
        type: "mesh" as const,
        jobId: msg.jobId,
        key: msg.key,
        ms,
        positions: buffers.positions,
        normals: buffers.normals,
        colors: buffers.colors,
        indices: buffers.indices,
      };
      self.postMessage(response, [
        buffers.positions.buffer,
        buffers.normals.buffer,
        buffers.colors.buffer,
        buffers.indices.buffer,
      ]);
      break;
    }
    default: {
      const exhaustive: never = msg.type;
      throw new Error(`Unknown worker message: ${String(exhaustive)}`);
    }
  }
};
