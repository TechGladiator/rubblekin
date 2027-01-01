export type FrameStats = {
  avgFps: number;
  low1Fps: number;
  worstFrameMs: number;
  frames: number;
};

export class PerfStats {
  private readonly frames: number[] = [];
  private readonly cap = 600;

  reset(): void {
    this.frames.length = 0;
  }

  push(frameMs: number): void {
    this.frames.push(frameMs);
    if (this.frames.length > this.cap) {
      this.frames.shift();
    }
  }

  snapshot(): FrameStats {
    if (this.frames.length === 0) {
      return { avgFps: 0, low1Fps: 0, worstFrameMs: 0, frames: 0 };
    }
    let sum = 0;
    let worst = 0;
    for (const ms of this.frames) {
      sum += ms;
      if (ms > worst) worst = ms;
    }
    const avgMs = sum / this.frames.length;
    const sorted = this.frames.slice().sort((a, b) => b - a);
    const lowCount = Math.max(1, Math.floor(sorted.length * 0.01));
    let lowSum = 0;
    for (let i = 0; i < lowCount; i++) {
      lowSum += sorted[i];
    }
    const lowMs = lowSum / lowCount;
    return {
      avgFps: avgMs > 0 ? 1000 / avgMs : 0,
      low1Fps: lowMs > 0 ? 1000 / lowMs : 0,
      worstFrameMs: worst,
      frames: this.frames.length,
    };
  }
}

export function remeshSummary(samples: number[]): { avg: number; worst: number; count: number } {
  if (samples.length === 0) {
    return { avg: 0, worst: 0, count: 0 };
  }
  let sum = 0;
  let worst = 0;
  for (const ms of samples) {
    sum += ms;
    if (ms > worst) worst = ms;
  }
  return { avg: sum / samples.length, worst, count: samples.length };
}
