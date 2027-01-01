import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import os from "node:os";
import { chromium } from "playwright";

const PORT = 4173;
const BASE = `http://127.0.0.1:${PORT}`;
const SAMPLE_MS = 6000;
const WARMUP_MS = 2000;

function stopPreview(preview) {
  if (!preview.pid) {
    return;
  }
  try {
    process.kill(-preview.pid, "SIGTERM");
  } catch {
    preview.kill("SIGTERM");
  }
}

function waitForServer(url, timeoutMs) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const res = await fetch(url);
        if (res.ok) {
          resolve();
          return;
        }
      } catch {
        // retry
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`Server did not start at ${url}`));
        return;
      }
      setTimeout(tick, 150);
    };
    void tick();
  });
}

function fmt(n, digits = 1) {
  return Number.isFinite(n) ? n.toFixed(digits) : "n/a";
}

async function main() {
  const preview = spawn(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["vite", "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort", "--bypass-lock"],
    { stdio: "pipe", detached: true },
  );

  let previewLog = "";
  preview.stdout.on("data", (d) => {
    previewLog += d.toString();
  });
  preview.stderr.on("data", (d) => {
    previewLog += d.toString();
  });

  try {
    await waitForServer(BASE, 20000);
  } catch (err) {
    stopPreview(preview);
    throw new Error(`${err instanceof Error ? err.message : err}\n${previewLog}`);
  }

  const browser = await chromium.launch({
    headless: true,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--enable-unsafe-swiftshader",
    ],
  });

  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const consoleErrors = [];
  page.on("pageerror", (err) => consoleErrors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });

  const results = [];
  let renderer = "unknown";

  for (const n of [1, 5, 10]) {
    await page.goto(`${BASE}/?autostart=1&perf=1`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => window.__rubblekin && window.__rubblekin.ready, {
      timeout: 30000,
    });
    await page.waitForTimeout(WARMUP_MS);
    await page.evaluate((count) => {
      window.__rubblekin.resetPerf();
      window.__rubblekin.triggerExplosions(count);
    }, n);
    await page.waitForTimeout(SAMPLE_MS);
    const stats = await page.evaluate(() => window.__rubblekin.getStats());
    renderer = stats.renderer || renderer;
    results.push({ n, ...stats });
    console.log(
      `boom=${n} avgFps=${fmt(stats.avgFps)} low1=${fmt(stats.low1Fps)} worst=${fmt(stats.worstFrameMs, 2)}ms remesh=${fmt(stats.remeshAvgMs, 2)}/${fmt(stats.remeshWorstMs, 2)}ms`,
    );
  }

  await browser.close();
  stopPreview(preview);

  const software = /swiftshader|llvmpipe|softpipe|software/i.test(renderer);
  const holds = results.every((r) => r.avgFps >= 30 && r.remeshWorstMs < 16);
  const verdict = holds
    ? "Verdict: on this machine the browser build stays above 30 average FPS for 1, 5, and 10 simultaneous explosions, and remesh stays well under a frame; 1% lows can dip during the carve."
    : "Verdict: the browser build stays interactive, but frame rate dips under simultaneous explosions on this machine.";

  const lines = [
    "# RUBBLEKIN Three.js engine check — performance",
    "",
    "Automated headless measurement of simultaneous voxel explosions.",
    "",
    "## Environment",
    "",
    `- Browser: Playwright Chromium (headless)`,
    `- Renderer: ${renderer}`,
    `- GPU or software: ${software ? "software rendering" : "GPU rendering"}`,
    `- Machine: ${os.type()} ${os.release()} ${os.arch()}, ${os.cpus().length} CPUs, ${Math.round(os.totalmem() / 1024 / 1024 / 1024)} GiB RAM`,
    `- CPU model: ${os.cpus()[0]?.model ?? "unknown"}`,
    `- Viewport: 1280x720, internal pixel target 480x270`,
    `- Warmup: ${WARMUP_MS} ms, sample window: ${SAMPLE_MS} ms after the explosions`,
    `- Console errors during run: ${consoleErrors.length === 0 ? "none" : consoleErrors.join(" | ")}`,
    "",
    "## Results",
    "",
    "| Explosions | Avg FPS | 1% low FPS | Worst frame (ms) | Remesh avg (ms/chunk) | Remesh worst (ms/chunk) | Remesh samples | Rubble |",
    "| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];

  for (const r of results) {
    lines.push(
      `| ${r.n} | ${fmt(r.avgFps)} | ${fmt(r.low1Fps)} | ${fmt(r.worstFrameMs, 2)} | ${fmt(r.remeshAvgMs, 2)} | ${fmt(r.remeshWorstMs, 2)} | ${r.remeshCount} | ${r.rubble} |`,
    );
  }

  lines.push("", verdict, "");
  writeFileSync("PERF.md", lines.join("\n"));
  console.log("Wrote PERF.md");
  if (consoleErrors.length > 0) {
    console.error("Console errors:", consoleErrors);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
