import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const PORT = 4174;
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = "proof";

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

async function main() {
  mkdirSync(OUT, { recursive: true });
  const preview = spawn(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["vite", "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort", "--bypass-lock"],
    { stdio: "pipe", detached: true },
  );

  try {
    await waitForServer(BASE, 20000);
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
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });

    await page.goto(`${BASE}/?autostart=1`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => window.__rubblekin && window.__rubblekin.ready, {
      timeout: 30000,
    });
    await page.waitForTimeout(600);

    await page.evaluate(() => {
      window.__rubblekin.setLook(0.7, -0.16);
      for (let i = 0; i < 55; i++) {
        window.__rubblekin.nudge(1, 0.2, false);
      }
      window.__rubblekin.lookAlongSurface(-0.16);
    });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/walk_curved_surface.png` });

    await page.evaluate(() => {
      window.__rubblekin.lookAlongSurface(-0.55);
      for (let i = 0; i < 5; i++) {
        window.__rubblekin.shoot();
      }
    });
    await page.waitForTimeout(900);
    await page.evaluate(() => {
      for (let i = 0; i < 7; i++) {
        window.__rubblekin.nudge(-1, 0, false);
      }
      window.__rubblekin.lookAlongSurface(-0.46);
    });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/carved_crater_rubble.png` });

    await page.evaluate(() => {
      for (let i = 0; i < 4; i++) {
        window.__rubblekin.nudge(1, 0, false);
      }
      window.__rubblekin.lookAlongSurface(-0.35);
    });
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      window.__rubblekin.wake();
    });
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      const g = window.__rubblekin.game;
      const enemy = g.enemies.enemies.find((e) => e.alive);
      if (!enemy) return;
      const up = g.player.position.clone().normalize();
      const to = enemy.position.clone().sub(g.player.position);
      to.addScaledVector(up, -to.dot(up));
      if (to.lengthSq() > 1e-6) {
        g.player.tangentForward.copy(to.normalize());
      }
      g.player.pitch = -0.18;
      for (let i = 0; i < 18; i++) {
        window.__rubblekin.nudge(1, 0, false);
      }
    });
    await page.waitForTimeout(2000);
    const combat = await page.evaluate(() => {
      const g = window.__rubblekin.game;
      const enemy = g.enemies.enemies.find((e) => e.alive);
      const allies = [];
      g.allies.group.children.forEach((child) => {
        allies.push(child.position.toArray());
      });
      const ally = g.allies.group.children[0];
      const focus = ally ? ally.position : enemy ? enemy.position : null;
      if (focus) {
        const up = g.player.position.clone().normalize();
        const to = focus.clone().sub(g.player.position);
        to.addScaledVector(up, -to.dot(up));
        if (to.lengthSq() > 1e-6) {
          g.player.tangentForward.copy(to.normalize());
        }
        g.player.pitch = -0.12;
        for (let i = 0; i < 3; i++) {
          window.__rubblekin.nudge(-1, 0, false);
        }
        const again = focus.clone().sub(g.player.position);
        again.addScaledVector(g.player.position.clone().normalize(), -again.dot(g.player.position.clone().normalize()));
        if (again.lengthSq() > 1e-6) {
          g.player.tangentForward.copy(again.normalize());
        }
        g.player.pitch = -0.14;
      }
      return {
        player: g.player.position.toArray(),
        enemy: enemy ? enemy.position.toArray() : null,
        allies,
        allyCount: g.allies.count,
      };
    });
    void combat;
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/allies_attack_enemy.png` });

    await page.evaluate(() => {
      window.__rubblekin.lookAlongSurface(-0.12);
      window.__rubblekin.triggerExplosions(10);
    });
    await page.waitForTimeout(1600);
    await page.screenshot({ path: `${OUT}/debug_after_10_explosions.png` });

    const stats = await page.evaluate(() => window.__rubblekin.getStats());
    await browser.close();
    if (errors.length > 0) {
      throw new Error(`Console errors: ${errors.join(" | ")}`);
    }
    console.log(JSON.stringify({ screenshots: OUT, stats }, null, 2));
  } finally {
    stopPreview(preview);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
