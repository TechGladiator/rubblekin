#!/usr/bin/env python3
"""Deterministic chiptune + stone-percussion SFX generator for Rubblekin.

Run from anywhere:
    python3 tools/assetgen/generate_audio.py

Writes 24 mono 16-bit 44.1 kHz WAV files into <project_root>/assets/audio/sfx/.
Uses only the Python 3 standard library and a fixed seed.
"""

import math
import random
import struct
import wave
from pathlib import Path

SR = 44100
SEED = 2112027
TWO_PI = 2.0 * math.pi
ROOT = Path(__file__).resolve().parent.parent.parent
AUDIO_DIR = ROOT / "assets" / "audio" / "sfx"


# ---------------------------------------------------------------------------
# Synthesis helpers
# ---------------------------------------------------------------------------

def new_buf(dur):
    """Create a silent float buffer of `dur` seconds."""
    return [0.0] * max(1, int(round(dur * SR)))


def place(buf, sig, start=0.0, gain=1.0):
    """Mix `sig` into `buf` at `start` seconds with a gain multiplier."""
    i0 = int(round(start * SR))
    n = len(buf)
    for i, x in enumerate(sig):
        j = i0 + i
        if 0 <= j < n:
            buf[j] += x * gain


def envelope(n, attack=0.003, release=0.03, decay=0.0):
    """Linear attack, linear release, optional exponential decay."""
    env = [1.0] * n
    a = min(n, int(round(attack * SR)))
    r = min(n, int(round(release * SR)))
    for i in range(a):
        env[i] *= i / a
    for i in range(r):
        env[n - 1 - i] *= i / r
    if decay:
        for i in range(n):
            env[i] *= math.exp(-decay * i / SR)
    return env


def normalize(sig, peak=1.0):
    """Scale a signal list so its largest absolute sample equals `peak`."""
    m = 0.0
    for x in sig:
        ax = abs(x)
        if ax > m:
            m = ax
    if m == 0.0:
        return [0.0] * len(sig)
    k = peak / m
    return [x * k for x in sig]


def tone(dur, f0, f1=None, wave="sine", attack=0.003, release=0.03,
         decay=0.0, gain=1.0, curve="exp", duty=0.5, vibrato=None):
    """Oscillator with exponential/linear pitch sweep and envelope.

    wave: 'sine', 'square' (duty), 'triangle', or 'saw'.
    vibrato: optional (rate_hz, depth_fraction).
    """
    if f1 is None:
        f1 = f0
    n = max(1, int(round(dur * SR)))
    env = envelope(n, attack, release, decay)
    out = [0.0] * n
    phase = 0.0
    denom = (n - 1) if n > 1 else 1
    for i in range(n):
        u = i / denom
        if curve == "exp" and f0 > 0.0 and f1 > 0.0:
            f = f0 * (f1 / f0) ** u
        else:
            f = f0 + (f1 - f0) * u
        if vibrato is not None:
            rate, depth = vibrato
            f *= 1.0 + depth * math.sin(TWO_PI * rate * i / SR)
        p = phase % 1.0
        if wave == "sine":
            s = math.sin(TWO_PI * p)
        elif wave == "square":
            s = 1.0 if p < duty else -1.0
        elif wave == "triangle":
            s = 1.0 - 4.0 * abs(p - 0.5)
        elif wave == "saw":
            s = 2.0 * p - 1.0
        else:
            raise ValueError("unknown waveform: %r" % (wave,))
        out[i] = s * env[i] * gain
        phase += f / SR
    return out


def biquad_filter(sig, kind, cutoff, q=0.7071):
    """Simple RBJ biquad: 'lowpass', 'highpass', or 'bandpass'."""
    fc = min(max(cutoff, 20.0), SR * 0.45)
    w0 = TWO_PI * fc / SR
    c = math.cos(w0)
    alpha = math.sin(w0) / (2.0 * max(q, 0.05))
    a0 = 1.0 + alpha
    if kind == "lowpass":
        b0 = (1.0 - c) * 0.5
        b1 = 1.0 - c
        b2 = b0
    elif kind == "highpass":
        b0 = (1.0 + c) * 0.5
        b1 = -(1.0 + c)
        b2 = b0
    elif kind == "bandpass":
        b0 = alpha
        b1 = 0.0
        b2 = -alpha
    else:
        raise ValueError("unknown filter kind: %r" % (kind,))
    a1 = -2.0 * c
    a2 = 1.0 - alpha
    b0 /= a0
    b1 /= a0
    b2 /= a0
    a1 /= a0
    a2 /= a0
    out = [0.0] * len(sig)
    x1 = x2 = y1 = y2 = 0.0
    for i, x in enumerate(sig):
        y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        out[i] = y
        x2, x1 = x1, x
        y2, y1 = y1, y
    return out


def noise(dur, rng, kind="white", cutoff=2000.0, q=0.7071,
          attack=0.002, release=0.03, decay=0.0, gain=1.0):
    """Enveloped white or filtered noise, peak-normalized before gain."""
    n = max(1, int(round(dur * SR)))
    sig = [rng.uniform(-1.0, 1.0) for _ in range(n)]
    if kind != "white":
        sig = biquad_filter(sig, kind, cutoff, q)
    sig = normalize(sig)
    env = envelope(n, attack, release, decay)
    return [sig[i] * env[i] * gain for i in range(n)]


CHIME_PARTIALS = (
    (1.0, 1.00, 1.0),
    (2.0, 0.42, 1.5),
    (3.01, 0.20, 2.0),
    (4.2, 0.12, 2.6),
)


def chime(freq, dur, gain=1.0, decay=6.0, partials=CHIME_PARTIALS):
    """Bell/chime made from inharmonic sine partials plus a soft triangle."""
    out = new_buf(dur)
    rel = min(0.06, dur * 0.25)
    for ratio, level, decay_mult in partials:
        place(out, tone(dur, freq * ratio, wave="sine", attack=0.002,
                        release=rel, decay=decay * decay_mult,
                        gain=level * gain))
    place(out, tone(dur, freq, wave="triangle", attack=0.002, release=rel,
                    decay=decay * 0.9, gain=0.18 * gain))
    return out


def stone_hit(rng, dur=0.18, pitch=150.0, bright=0.6, gravel=0.6):
    """Small stone impact: low thump + gravel body + bright grit clicks."""
    dur = max(0.04, dur)
    out = new_buf(dur)
    place(out, tone(dur, pitch * 1.7, pitch * 0.55, wave="sine",
                    attack=0.001, release=min(0.05, dur * 0.35),
                    decay=18.0, gain=1.0))
    place(out, noise(dur, rng, kind="lowpass", cutoff=max(250.0, pitch * 6.0),
                     q=0.8, attack=0.001, release=min(0.04, dur * 0.3),
                     decay=26.0, gain=0.75 * gravel))
    place(out, noise(min(0.09, dur), rng, kind="bandpass",
                     cutoff=min(5000.0, max(900.0, pitch * 14.0)), q=1.1,
                     attack=0.0008, release=min(0.025, dur * 0.25),
                     decay=50.0, gain=0.55 * bright))
    place(out, noise(min(0.045, dur), rng, kind="highpass", cutoff=2600.0,
                     q=0.7, attack=0.0005, release=0.015, decay=75.0,
                     gain=0.35 * bright))
    return normalize(out)


def finish(samples, peak=0.90, fade_in=0.002, fade_out=0.015):
    """Remove DC, fade edges, normalize, and convert to int16 samples."""
    xs = list(samples)
    n = len(xs)
    if n == 0:
        raise ValueError("empty sound")
    mean = sum(xs) / n
    xs = [x - mean for x in xs]
    fi = min(n, max(1, int(round(fade_in * SR))))
    fo = min(n, max(1, int(round(fade_out * SR))))
    for i in range(fi):
        xs[i] *= i / fi
    for i in range(fo):
        xs[n - 1 - i] *= i / fo
    m = max(abs(x) for x in xs)
    if m == 0.0:
        raise ValueError("silent sound")
    scale = peak / m
    out = []
    for x in xs:
        v = int(round(x * scale * 32767.0))
        out.append(max(-32768, min(32767, v)))
    return out


# ---------------------------------------------------------------------------
# Sound builders (each takes a dedicated deterministic RNG)
# ---------------------------------------------------------------------------

def make_gun_shot(rng):
    b = new_buf(0.32)
    # Cyan/white energy bolt: bright descending core + crack + low punch.
    place(b, tone(0.20, 2100.0, 260.0, "saw", attack=0.001, release=0.04,
                  decay=13.0, gain=0.60))
    place(b, tone(0.16, 3200.0, 900.0, "square", duty=0.25, attack=0.001,
                  release=0.03, decay=20.0, gain=0.28))
    place(b, tone(0.11, 4600.0, 1600.0, "sine", attack=0.001, release=0.025,
                  decay=28.0, gain=0.34))
    place(b, noise(0.18, rng, kind="highpass", cutoff=2400.0, q=0.7,
                   attack=0.0005, decay=34.0, release=0.03, gain=0.85))
    place(b, noise(0.22, rng, kind="bandpass", cutoff=1800.0, q=1.2,
                   attack=0.002, decay=22.0, release=0.04, gain=0.32), 0.025)
    place(b, tone(0.12, 190.0, 58.0, "sine", attack=0.001, release=0.03,
                  decay=22.0, gain=0.68))
    return b


def make_gun_overheat(rng):
    b = new_buf(1.15)
    # Swelling vent/steam hiss.
    place(b, noise(1.12, rng, kind="highpass", cutoff=1800.0, q=0.7,
                   attack=0.28, release=0.38, gain=0.65))
    place(b, noise(0.90, rng, kind="bandpass", cutoff=3200.0, q=0.9,
                   attack=0.25, release=0.30, gain=0.38), 0.10)
    # Sizzle: high noise amplitude-modulated by a fast flutter.
    sizzle = noise(0.95, rng, kind="highpass", cutoff=4200.0, q=0.7,
                   attack=0.22, release=0.30, gain=1.0)
    for i in range(len(sizzle)):
        s = math.sin(TWO_PI * 43.0 * i / SR)
        sizzle[i] *= 0.45 + 0.55 * s * s
    place(b, sizzle, 0.08, gain=0.55)
    # Rising heating whine and simmer.
    place(b, tone(0.72, 620.0, 2600.0, "triangle", attack=0.22, release=0.25,
                  gain=0.22), 0.12)
    place(b, tone(0.72, 1240.0, 5200.0, "sine", attack=0.22, release=0.22,
                  gain=0.14), 0.12)
    place(b, tone(0.86, 95.0, 74.0, "saw", attack=0.20, release=0.28,
                  gain=0.16), 0.05)
    # Pressure-release puff near the peak.
    place(b, noise(0.34, rng, kind="bandpass", cutoff=2400.0, q=0.8,
                   attack=0.02, release=0.26, decay=3.0, gain=0.45), 0.68)
    return b


def make_explosion(rng):
    b = new_buf(1.35)
    # Boom.
    place(b, tone(0.75, 125.0, 38.0, "sine", attack=0.002, release=0.22,
                  decay=5.0, gain=1.0))
    place(b, tone(1.25, 58.0, 32.0, "sine", attack=0.01, release=0.25,
                  decay=3.5, gain=0.55))
    # Initial crack.
    place(b, noise(0.25, rng, kind="highpass", cutoff=900.0, q=0.7,
                   attack=0.0008, decay=25.0, release=0.03, gain=0.90))
    place(b, noise(0.60, rng, kind="bandpass", cutoff=1800.0, q=1.1,
                   attack=0.001, decay=13.0, release=0.08, gain=0.55))
    # Roaring body.
    place(b, noise(1.28, rng, kind="lowpass", cutoff=700.0, q=0.9,
                   attack=0.002, decay=5.5, release=0.25, gain=0.95))
    place(b, noise(0.90, rng, kind="bandpass", cutoff=450.0, q=0.8,
                   attack=0.005, decay=7.0, release=0.22, gain=0.55), 0.02)
    # A few falling embers/debris pops.
    for t, p, g in ((0.18, 190.0, 0.28), (0.30, 260.0, 0.22),
                    (0.43, 150.0, 0.18), (0.58, 310.0, 0.13),
                    (0.74, 120.0, 0.10)):
        place(b, stone_hit(rng, dur=0.16, pitch=p, bright=0.9, gravel=0.5),
              t, gain=g)
    return b


def make_rock_crack(rng):
    b = new_buf(0.34)
    # Sharp stony snap followed by two breaking echoes and a low crack thump.
    place(b, noise(0.05, rng, kind="highpass", cutoff=2000.0, q=0.8,
                   attack=0.0005, decay=90.0, release=0.01, gain=1.0))
    place(b, noise(0.11, rng, kind="bandpass", cutoff=3100.0, q=1.6,
                   attack=0.0005, decay=42.0, release=0.025, gain=0.75), 0.01)
    place(b, tone(0.16, 170.0, 55.0, "sine", attack=0.001, decay=24.0,
                  release=0.04, gain=0.82), 0.005)
    place(b, tone(0.05, 1300.0, 700.0, "triangle", attack=0.001,
                  decay=55.0, release=0.02, gain=0.30), 0.03)
    place(b, noise(0.06, rng, kind="bandpass", cutoff=1800.0, q=1.2,
                   attack=0.0005, decay=65.0, release=0.02, gain=0.60), 0.055)
    place(b, noise(0.05, rng, kind="highpass", cutoff=2600.0, q=0.8,
                   attack=0.0005, decay=80.0, release=0.015, gain=0.45), 0.095)
    return b


def make_rubble_fall(rng):
    b = new_buf(1.65)
    # Low dust bed under the tumbling stones.
    place(b, noise(1.35, rng, kind="bandpass", cutoff=420.0, q=0.7,
                   attack=0.03, decay=3.4, release=0.28, gain=0.32))
    times = [0.00, 0.055, 0.115, 0.19, 0.235, 0.33, 0.41, 0.475, 0.61,
             0.74, 0.82, 0.98, 1.12, 1.23, 1.39, 1.47]
    gains = [1.00, 0.55, 0.80, 0.60, 0.50, 0.75, 0.50, 0.45, 0.62,
             0.48, 0.44, 0.40, 0.34, 0.32, 0.25, 0.22]
    for i, (t, g) in enumerate(zip(times, gains)):
        pitch = 82.0 if i == 0 else rng.uniform(150.0, 310.0)
        dur = 0.24 if i == 0 else rng.uniform(0.10, 0.19)
        bright = rng.uniform(0.45, 0.95)
        gravel = rng.uniform(0.5, 0.8)
        hit = stone_hit(rng, dur=dur, pitch=pitch, bright=bright, gravel=gravel)
        place(b, hit, t, gain=g)
    # A couple of late pebble ticks to settle the pile.
    for t, p, g in ((1.18, 360.0, 0.15), (1.33, 430.0, 0.12),
                    (1.53, 300.0, 0.09)):
        place(b, stone_hit(rng, dur=0.075, pitch=p, bright=1.0, gravel=0.4),
              t, gain=g)
    return b


def make_wake(rng):
    b = new_buf(1.40)
    # Stone grinding: filtered noise with uneven low-frequency modulation.
    grind = noise(0.98, rng, kind="bandpass", cutoff=620.0, q=0.9,
                  attack=0.24, release=0.32, gain=1.0)
    for i in range(len(grind)):
        t = i / SR
        mod = 0.52 + 0.26 * math.sin(TWO_PI * 23.0 * t) \
            + 0.20 * math.sin(TWO_PI * 47.0 * t + 0.8)
        grind[i] *= max(0.05, mod)
    place(b, grind, 0.0, gain=0.72)
    grit = noise(0.78, rng, kind="bandpass", cutoff=1300.0, q=1.2,
                 attack=0.20, release=0.25, gain=1.0)
    for i in range(len(grit)):
        t = i / SR
        grit[i] *= 0.55 + 0.45 * math.sin(TWO_PI * 31.0 * t) ** 2
    place(b, grit, 0.10, gain=0.36)
    # Rising rumble.
    place(b, tone(0.95, 48.0, 96.0, "saw", attack=0.25, release=0.26,
                  decay=0.8, gain=0.28))
    place(b, tone(0.95, 49.0, 110.0, "sine", attack=0.25, release=0.26,
                  decay=0.7, gain=0.38))
    # Small stones shifting while waking.
    for t, p, g in ((0.16, 190.0, 0.26), (0.34, 260.0, 0.22),
                    (0.52, 160.0, 0.24), (0.70, 300.0, 0.20)):
        place(b, stone_hit(rng, dur=0.12, pitch=p, bright=0.7, gravel=0.7),
              t, gain=g)
    # Short bright two-note chime.
    place(b, chime(1318.51, 0.48, gain=0.72, decay=7.0), 0.90)
    place(b, chime(1975.53, 0.39, gain=0.46, decay=8.0), 0.99)
    return b


def make_rubblekin_step(rng):
    b = new_buf(0.42)
    place(b, stone_hit(rng, dur=0.28, pitch=88.0, bright=0.6, gravel=0.75),
          0.0, gain=0.95)
    place(b, tone(0.20, 96.0, 47.0, "sine", attack=0.002, decay=20.0,
                  release=0.05, gain=0.82))
    place(b, noise(0.17, rng, kind="bandpass", cutoff=900.0, q=0.9,
                   attack=0.001, decay=24.0, release=0.04, gain=0.48), 0.01)
    # Tiny grit crunch after the footfall.
    place(b, stone_hit(rng, dur=0.075, pitch=310.0, bright=0.9, gravel=0.5),
          0.045, gain=0.30)
    place(b, noise(0.035, rng, kind="highpass", cutoff=2400.0, q=0.7,
                   attack=0.001, decay=85.0, release=0.015, gain=0.22), 0.085)
    return b


def make_rubblekin_punch(rng):
    b = new_buf(0.46)
    place(b, tone(0.27, 165.0, 42.0, "sine", attack=0.001, decay=16.0,
                  release=0.06, gain=1.0))
    place(b, stone_hit(rng, dur=0.30, pitch=112.0, bright=0.8, gravel=0.7),
          0.0, gain=0.95)
    place(b, noise(0.09, rng, kind="highpass", cutoff=1300.0, q=0.7,
                   attack=0.0008, decay=40.0, release=0.025, gain=0.72))
    place(b, noise(0.22, rng, kind="bandpass", cutoff=500.0, q=0.8,
                   attack=0.002, decay=20.0, release=0.05, gain=0.58), 0.005)
    place(b, stone_hit(rng, dur=0.10, pitch=280.0, bright=0.9, gravel=0.5),
          0.075, gain=0.30)
    place(b, noise(0.10, rng, kind="bandpass", cutoff=2300.0, q=1.0,
                   attack=0.002, decay=30.0, release=0.04, gain=0.25), 0.10)
    return b


def make_rubblekin_crumble(rng):
    b = new_buf(1.80)
    # Shaking phase: pulsing low grind that builds for ~0.65 s.
    shake = noise(0.76, rng, kind="bandpass", cutoff=170.0, q=0.9,
                  attack=0.08, release=0.26, gain=1.0)
    for i in range(len(shake)):
        t = i / SR
        pulse = 0.5 + 0.5 * math.sin(TWO_PI * 24.0 * t)
        grow = 0.55 + 0.45 * min(1.0, t / 0.55)
        shake[i] *= (0.35 + 0.65 * pulse) * grow
    place(b, shake, 0.0, gain=0.85)
    rattle = noise(0.72, rng, kind="bandpass", cutoff=650.0, q=1.2,
                   attack=0.10, release=0.24, gain=1.0)
    for i in range(len(rattle)):
        t = i / SR
        rattle[i] *= 0.4 + 0.6 * math.sin(TWO_PI * 31.0 * t) ** 2
    place(b, rattle, 0.02, gain=0.36)
    place(b, tone(0.74, 64.0, 48.0, "sine", attack=0.08, decay=1.0,
                  release=0.22, gain=0.36), 0.0)
    for t, p, g in ((0.12, 220.0, 0.28), (0.24, 160.0, 0.30),
                    (0.37, 290.0, 0.28), (0.49, 190.0, 0.34),
                    (0.60, 250.0, 0.32)):
        place(b, stone_hit(rng, dur=0.10, pitch=p, bright=0.8, gravel=0.7),
              t, gain=g)
    # Break-apart snap.
    place(b, noise(0.075, rng, kind="highpass", cutoff=1800.0, q=0.8,
                   attack=0.0006, decay=65.0, release=0.025, gain=0.80), 0.68)
    place(b, noise(0.14, rng, kind="bandpass", cutoff=2800.0, q=1.5,
                   attack=0.0008, decay=38.0, release=0.04, gain=0.62), 0.69)
    place(b, stone_hit(rng, dur=0.34, pitch=105.0, bright=0.85, gravel=0.75),
          0.67, gain=0.95)
    # Falling-apart rocks, thinning out into dust.
    place(b, noise(1.05, rng, kind="lowpass", cutoff=750.0, q=0.8,
                   attack=0.02, decay=3.2, release=0.35, gain=0.34), 0.70)
    falls = ((0.78, 250.0, 0.80, 0.20), (0.87, 170.0, 0.68, 0.17),
             (0.97, 300.0, 0.58, 0.16), (1.08, 210.0, 0.48, 0.15),
             (1.20, 330.0, 0.40, 0.13), (1.34, 180.0, 0.32, 0.12),
             (1.49, 280.0, 0.26, 0.10), (1.61, 350.0, 0.18, 0.08))
    for t, p, g, d in falls:
        place(b, stone_hit(rng, dur=d, pitch=p, bright=0.75, gravel=0.6),
              t, gain=g)
    return b


def make_enemy_shot(rng):
    b = new_buf(0.28)
    # Harsher, higher and more angular than the player's gun.
    place(b, tone(0.18, 3600.0, 520.0, "square", duty=0.30, attack=0.0008,
                  release=0.035, decay=15.0, gain=0.52))
    place(b, tone(0.20, 2600.0, 300.0, "saw", attack=0.0008, release=0.04,
                  decay=12.0, gain=0.42))
    place(b, tone(0.10, 5200.0, 1800.0, "square", duty=0.18, attack=0.0008,
                  release=0.025, decay=26.0, gain=0.24), 0.0)
    place(b, noise(0.08, rng, kind="highpass", cutoff=3500.0, q=0.7,
                   attack=0.0005, decay=60.0, release=0.02, gain=0.62))
    place(b, noise(0.16, rng, kind="bandpass", cutoff=1300.0, q=1.9,
                   attack=0.001, decay=25.0, release=0.035, gain=0.48))
    place(b, tone(0.08, 150.0, 55.0, "sine", attack=0.001, decay=30.0,
                  release=0.025, gain=0.35))
    return b


def make_enemy_hit(rng):
    b = new_buf(0.24)
    # Bright ascending hit blip over a compact thud.
    place(b, tone(0.10, 1400.0, 2100.0, "square", duty=0.35, attack=0.001,
                  release=0.03, decay=28.0, gain=0.58))
    place(b, tone(0.11, 2100.0, 3150.0, "sine", attack=0.001, release=0.03,
                  decay=34.0, gain=0.42))
    place(b, tone(0.14, 200.0, 75.0, "sine", attack=0.001, decay=28.0,
                  release=0.035, gain=0.82))
    place(b, noise(0.055, rng, kind="highpass", cutoff=2500.0, q=0.7,
                   attack=0.0006, decay=70.0, release=0.015, gain=0.50))
    place(b, noise(0.11, rng, kind="bandpass", cutoff=900.0, q=1.0,
                   attack=0.001, decay=35.0, release=0.03, gain=0.34), 0.005)
    return b


def make_enemy_die(rng):
    b = new_buf(0.85)
    # Descending angular stepped burst.
    steps = ((0.00, 1568.0, 0.10, 0.56), (0.075, 1175.0, 0.10, 0.54),
             (0.15, 880.0, 0.10, 0.52), (0.225, 659.0, 0.10, 0.50),
             (0.30, 494.0, 0.10, 0.47), (0.38, 349.0, 0.11, 0.44),
             (0.46, 233.0, 0.15, 0.40))
    for t, f, d, g in steps:
        place(b, tone(d, f, wave="square", duty=0.30, attack=0.001,
                      release=0.03, decay=11.0, gain=g), t)
    place(b, tone(0.55, 1200.0, 110.0, "saw", attack=0.002, decay=5.0,
                  release=0.10, gain=0.26))
    place(b, noise(0.07, rng, kind="highpass", cutoff=2800.0, q=0.7,
                   attack=0.0005, decay=55.0, release=0.02, gain=0.42))
    # Debris crumbling afterward.
    for t, p, g, d in ((0.36, 260.0, 0.46, 0.14), (0.46, 190.0, 0.42, 0.13),
                       (0.56, 310.0, 0.36, 0.12), (0.66, 140.0, 0.30, 0.12),
                       (0.75, 230.0, 0.24, 0.10)):
        place(b, stone_hit(rng, dur=d, pitch=p, bright=0.85, gravel=0.65),
              t, gain=g)
    place(b, noise(0.45, rng, kind="lowpass", cutoff=650.0, q=0.8,
                   attack=0.02, decay=4.0, release=0.15, gain=0.28), 0.34)
    return b


def make_player_hurt(rng):
    b = new_buf(0.30)
    # Two-tone descending alarm blip.
    for t, f, d, g in ((0.0, 987.77, 0.078, 0.56), (0.082, 739.99, 0.15, 0.56)):
        place(b, tone(d, f, wave="square", duty=0.40, attack=0.002,
                      release=0.03, decay=7.0, gain=g), t)
        place(b, tone(d, f, wave="triangle", attack=0.002, release=0.03,
                      decay=7.0, gain=g * 0.55), t)
    place(b, tone(0.22, 700.0, 280.0, "saw", attack=0.004, release=0.05,
                  decay=4.0, gain=0.24), 0.0)
    place(b, noise(0.05, rng, kind="highpass", cutoff=1900.0, q=0.7,
                   attack=0.0008, decay=55.0, release=0.02, gain=0.40))
    place(b, tone(0.13, 145.0, 64.0, "sine", attack=0.001, decay=24.0,
                  release=0.04, gain=0.48))
    return b


def make_player_down(rng):
    b = new_buf(1.15)
    # Power-down sweep: layered square, saw and sub sine falling together.
    place(b, tone(1.08, 880.0, 55.0, "square", duty=0.35, attack=0.004,
                  release=0.14, decay=2.6, gain=0.55))
    place(b, tone(1.08, 660.0, 41.0, "saw", attack=0.004, release=0.14,
                  decay=2.4, gain=0.30))
    place(b, tone(1.10, 220.0, 32.0, "sine", attack=0.005, release=0.16,
                  decay=2.0, gain=0.55))
    place(b, tone(0.92, 440.0, 110.0, "triangle", attack=0.006, release=0.14,
                  decay=2.2, gain=0.25, vibrato=(7.0, 0.02)))
    place(b, noise(0.60, rng, kind="highpass", cutoff=1800.0, q=0.7,
                   attack=0.001, decay=8.0, release=0.12, gain=0.24), 0.01)
    place(b, noise(0.05, rng, kind="highpass", cutoff=2000.0, q=0.7,
                   attack=0.0008, decay=55.0, release=0.02, gain=0.42))
    place(b, tone(0.22, 82.0, 34.0, "sine", attack=0.004, decay=20.0,
                  release=0.06, gain=0.30), 0.90)
    return b


def make_pickup(rng):
    b = new_buf(0.55)
    # Bright rising C-major arpeggio.
    notes = ((0.00, 1046.50, 0.24, 0.52), (0.08, 1318.51, 0.24, 0.56),
             (0.16, 1567.98, 0.25, 0.60), (0.24, 2093.00, 0.31, 0.72))
    for t, f, d, g in notes:
        place(b, chime(f, d, gain=g, decay=11.0), t)
        place(b, tone(0.075, f, wave="square", duty=0.35, attack=0.002,
                      release=0.035, decay=18.0, gain=0.18), t)
    place(b, tone(0.20, 523.25, 1046.50, "triangle", attack=0.005, decay=6.0,
                  release=0.08, gain=0.24))
    return b


def make_objective(rng):
    b = new_buf(1.10)
    # Triumphant chime arpeggio: G5 C6 E6 G6 -> C7, with a warm triangle chord.
    arp = ((0.00, 783.99, 0.24, 0.52), (0.10, 1046.50, 0.25, 0.56),
           (0.20, 1318.51, 0.27, 0.60), (0.30, 1567.98, 0.32, 0.64),
           (0.43, 2093.00, 0.66, 0.82))
    for t, f, d, g in arp:
        place(b, chime(f, d, gain=g, decay=5.2), t)
    # Short bright square/triangle grace layers on the first four notes.
    for t, f in ((0.00, 783.99), (0.10, 1046.50), (0.20, 1318.51),
                 (0.30, 1567.98)):
        place(b, tone(0.10, f, wave="triangle", attack=0.003, release=0.04,
                      decay=9.0, gain=0.28), t)
    # Final chord bed.
    for f, g in ((523.25, 0.22), (659.25, 0.19), (783.99, 0.18)):
        place(b, tone(0.55, f, wave="triangle", attack=0.01, release=0.22,
                      decay=3.4, gain=g), 0.43)
    place(b, chime(1567.98, 0.55, gain=0.30, decay=5.5), 0.46)
    return b


def make_ship_takeoff(rng):
    b = new_buf(4.60)
    # Rising engine tones.
    place(b, tone(4.25, 34.0, 150.0, "saw", attack=0.35, release=0.55,
                  gain=0.48))
    place(b, tone(4.25, 51.0, 225.0, "triangle", attack=0.35, release=0.55,
                  gain=0.34))
    place(b, tone(4.25, 68.0, 300.0, "sine", attack=0.35, release=0.55,
                  gain=0.26))
    # Low roar plus mid/high layers that enter successively.
    place(b, noise(4.30, rng, kind="lowpass", cutoff=650.0, q=0.8,
                   attack=0.50, release=0.65, gain=0.75))
    place(b, noise(3.50, rng, kind="bandpass", cutoff=1100.0, q=0.8,
                   attack=1.20, release=0.60, gain=0.45), 0.50)
    place(b, noise(2.60, rng, kind="bandpass", cutoff=1900.0, q=1.0,
                   attack=1.20, release=0.55, gain=0.42), 1.40)
    place(b, tone(3.00, 420.0, 1680.0, "saw", attack=1.40, release=0.45,
                  gain=0.12), 0.60)
    # Whoosh as the ship clears the ground.
    place(b, noise(1.85, rng, kind="highpass", cutoff=2200.0, q=0.7,
                   attack=0.65, release=0.60, gain=0.60), 2.45)
    # Lift-off boom and tail.
    place(b, tone(0.65, 130.0, 42.0, "sine", attack=0.01, release=0.25,
                  decay=5.0, gain=0.55), 3.55)
    place(b, noise(0.45, rng, kind="lowpass", cutoff=400.0, q=0.8,
                   attack=0.02, decay=7.0, release=0.20, gain=0.50), 3.55)
    return b


def make_hyperjump(rng):
    b = new_buf(1.70)
    # Fast rising core sweep.
    place(b, tone(1.02, 190.0, 3800.0, "saw", attack=0.015, release=0.16,
                  gain=0.46))
    place(b, tone(1.02, 95.0, 1900.0, "square", duty=0.30, attack=0.02,
                  release=0.16, gain=0.25))
    place(b, tone(1.02, 285.0, 5700.0, "sine", attack=0.02, release=0.16,
                  gain=0.30))
    place(b, tone(0.95, 55.0, 210.0, "sine", attack=0.03, release=0.16,
                  gain=0.42))
    # Rushing air.
    place(b, noise(1.15, rng, kind="lowpass", cutoff=900.0, q=0.8,
                   attack=0.25, release=0.30, gain=0.32))
    place(b, noise(1.35, rng, kind="highpass", cutoff=2200.0, q=0.7,
                   attack=0.65, release=0.50, gain=0.55), 0.20)
    # Arrival flash and shimmering high notes.
    place(b, chime(1567.98, 0.66, gain=0.42, decay=6.0), 0.95)
    place(b, noise(0.62, rng, kind="highpass", cutoff=4800.0, q=0.7,
                   attack=0.02, decay=6.0, release=0.25, gain=0.20), 0.96)
    shimmer = (2093.00, 2637.02, 3135.96, 3951.07, 4186.01, 4698.64,
               5274.04, 6271.93, 4186.01, 5274.04)
    for i, f in enumerate(shimmer):
        g = 0.25 if i % 2 == 0 else 0.20
        d = 0.15 if i < 8 else 0.11
        place(b, tone(d, f, wave="sine", attack=0.002, release=0.06,
                      decay=22.0, gain=g), 0.96 + i * 0.06)
    return b


def make_landing(rng):
    b = new_buf(1.40)
    # Descending touchdown thump.
    place(b, tone(0.52, 170.0, 36.0, "sine", attack=0.002, release=0.24,
                  decay=7.0, gain=0.95))
    place(b, tone(0.82, 72.0, 34.0, "sine", attack=0.01, release=0.30,
                  decay=4.0, gain=0.52))
    place(b, noise(0.42, rng, kind="lowpass", cutoff=600.0, q=0.8,
                   attack=0.002, decay=13.0, release=0.16, gain=0.72))
    place(b, noise(0.32, rng, kind="bandpass", cutoff=420.0, q=0.8,
                   attack=0.003, decay=10.0, release=0.12, gain=0.45))
    # Struts/engine winding down.
    place(b, tone(0.36, 520.0, 110.0, "saw", attack=0.006, release=0.10,
                  decay=5.0, gain=0.24), 0.04)
    place(b, noise(0.95, rng, kind="lowpass", cutoff=550.0, q=0.8,
                   attack=0.03, decay=3.2, release=0.35, gain=0.24), 0.05)
    # Rocks and dust settling around the landing legs.
    settle = ((0.33, 150.0, 0.38, 0.17), (0.48, 205.0, 0.33, 0.15),
              (0.64, 115.0, 0.27, 0.15), (0.82, 240.0, 0.20, 0.12),
              (1.01, 175.0, 0.16, 0.11), (1.19, 300.0, 0.10, 0.085))
    for t, p, g, d in settle:
        place(b, stone_hit(rng, dur=d, pitch=p, bright=0.65, gravel=0.7),
              t, gain=g)
    return b


def make_ui_move(rng):
    b = new_buf(0.07)
    place(b, tone(0.045, 1900.0, 1650.0, "triangle", attack=0.0015,
                  release=0.02, decay=45.0, gain=0.72))
    place(b, tone(0.040, 2900.0, 2600.0, "sine", attack=0.001, release=0.02,
                  decay=60.0, gain=0.28))
    place(b, tone(0.025, 1900.0, 1650.0, "square", duty=0.25, attack=0.001,
                  release=0.012, decay=70.0, gain=0.15))
    place(b, noise(0.015, rng, kind="highpass", cutoff=3500.0, q=0.7,
                   attack=0.0005, decay=120.0, release=0.006, gain=0.22))
    return b


def make_ui_select(rng):
    b = new_buf(0.19)
    # Double blip: two rising notes.
    for t, f, d in ((0.0, 880.0, 0.072), (0.065, 1318.51, 0.11)):
        place(b, tone(d, f, wave="square", duty=0.35, attack=0.002,
                      release=0.035, decay=8.0, gain=0.34), t)
        place(b, tone(d, f, wave="triangle", attack=0.002, release=0.035,
                      decay=8.0, gain=0.60), t)
        place(b, tone(d, f * 2.0, wave="sine", attack=0.002, release=0.035,
                      decay=12.0, gain=0.14), t)
    return b


def make_ui_pause(rng):
    b = new_buf(0.34)
    # Soft descending two-note blip (sine + triangle, gentle edges).
    for t, f, d, g in ((0.0, 659.25, 0.15, 0.62), (0.13, 493.88, 0.19, 0.62)):
        place(b, tone(d, f, wave="sine", attack=0.01, release=0.075,
                      decay=5.0, gain=g), t)
        place(b, tone(d, f, wave="triangle", attack=0.012, release=0.075,
                      decay=5.5, gain=g * 0.48), t)
    return b


def _fanfare_note(b, t, dur, freq, square_gain, triangle_gain,
                  decay=1.4, attack=0.006, release=0.04):
    place(b, tone(dur, freq, wave="square", duty=0.42, attack=attack,
                  release=release, decay=decay, gain=square_gain), t)
    place(b, tone(dur, freq, wave="triangle", attack=attack, release=release,
                  decay=decay, gain=triangle_gain), t)


def make_win_sting(rng):
    b = new_buf(3.20)
    # C-major square/triangle fanfare: C5 E5 G5 C6, G5 C6 E6, held G6.
    melody = ((0.00, 0.15, 523.25, 0.42, 0.30, 1.2),
              (0.16, 0.15, 659.25, 0.42, 0.30, 1.2),
              (0.32, 0.15, 783.99, 0.43, 0.31, 1.2),
              (0.48, 0.28, 1046.50, 0.45, 0.32, 1.2),
              (0.78, 0.14, 783.99, 0.43, 0.31, 1.2),
              (0.93, 0.14, 1046.50, 0.44, 0.31, 1.2),
              (1.08, 0.14, 1318.51, 0.45, 0.32, 1.2),
              (1.23, 1.82, 1567.98, 0.40, 0.34, 1.7))
    for t, d, f, sg, tg, dec in melody:
        if t > 1.0:
            _fanfare_note(b, t, d, f, sg, tg, decay=dec, attack=0.009,
                          release=0.30)
        else:
            _fanfare_note(b, t, d, f, sg, tg, decay=dec)
    # Walking bass leading into a held C3 + G3 under the final note.
    bass = ((0.00, 0.44, 130.81, 0.34, 0.46),
            (0.48, 0.28, 98.00, 0.32, 0.44),
            (0.78, 0.14, 130.81, 0.30, 0.42),
            (0.93, 0.14, 164.81, 0.30, 0.42),
            (1.08, 0.14, 196.00, 0.30, 0.42),
            (1.23, 1.62, 130.81, 0.36, 0.50))
    for t, d, f, sq, tr in bass:
        if t > 1.0:
            place(b, tone(d, f, wave="square", duty=0.45, attack=0.008,
                          release=0.30, decay=1.5, gain=sq), t)
            place(b, tone(d, f, wave="triangle", attack=0.008, release=0.30,
                          decay=1.4, gain=tr), t)
        else:
            place(b, tone(d, f, wave="square", duty=0.45, attack=0.005,
                          release=0.035, decay=1.2, gain=sq), t)
            place(b, tone(d, f, wave="triangle", attack=0.005, release=0.035,
                          decay=1.2, gain=tr), t)
    place(b, tone(1.50, 196.00, wave="triangle", attack=0.01, release=0.30,
                  decay=1.5, gain=0.34), 1.23)
    # Final C-major chime chord and a sparkling high C.
    place(b, chime(1046.50, 1.80, gain=0.34, decay=3.6), 1.23)
    place(b, chime(1318.51, 1.70, gain=0.30, decay=3.8), 1.23)
    place(b, chime(1567.98, 1.62, gain=0.28, decay=4.0), 1.23)
    place(b, chime(2093.00, 1.45, gain=0.22, decay=4.6), 1.42)
    # Stone percussion on the downbeats and a settling roll.
    for t, p, g, d in ((0.00, 100.0, 0.62, 0.22), (0.32, 135.0, 0.44, 0.16),
                       (0.48, 92.0, 0.56, 0.22), (0.78, 150.0, 0.36, 0.14),
                       (1.08, 125.0, 0.38, 0.14), (1.23, 82.0, 0.82, 0.30),
                       (1.78, 120.0, 0.34, 0.16), (2.28, 160.0, 0.22, 0.13)):
        place(b, stone_hit(rng, dur=d, pitch=p, bright=0.6, gravel=0.65),
              t, gain=g)
    for t, p, g in ((0.16, 280.0, 0.24), (0.64, 320.0, 0.22),
                    (0.96, 250.0, 0.22), (1.46, 340.0, 0.20),
                    (1.96, 290.0, 0.16), (2.52, 370.0, 0.12),
                    (2.76, 310.0, 0.09)):
        place(b, stone_hit(rng, dur=0.075, pitch=p, bright=0.95, gravel=0.45),
              t, gain=g)
    return b


def make_lose_sting(rng):
    b = new_buf(2.40)
    # Descending C-minor phrase: G4, F4, Eb4, then held C4 minor chord.
    melody = ((0.00, 0.28, 392.00, 0.40, 0.34, 1.6, 0.008, 0.05),
              (0.28, 0.28, 349.23, 0.40, 0.34, 1.6, 0.008, 0.05),
              (0.56, 0.32, 311.13, 0.42, 0.35, 1.6, 0.008, 0.06),
              (0.88, 1.30, 261.63, 0.38, 0.36, 1.8, 0.012, 0.34))
    for t, d, f, sg, tg, dec, at, rel in melody:
        place(b, tone(d, f, wave="square", duty=0.40, attack=at, release=rel,
                      decay=dec, gain=sg), t)
        place(b, tone(d, f, wave="triangle", attack=at, release=rel,
                      decay=dec, gain=tg), t)
        place(b, tone(d, f * 0.5, wave="triangle", attack=at, release=rel,
                      decay=dec, gain=tg * 0.32), t)
    # Dark held C-minor bed: C3, G3, Eb4.
    place(b, tone(1.28, 130.81, wave="triangle", attack=0.012, release=0.34,
                  decay=1.6, gain=0.46), 0.88)
    place(b, tone(1.28, 130.81, wave="sine", attack=0.012, release=0.34,
                  decay=1.5, gain=0.30), 0.88)
    place(b, tone(1.22, 196.00, wave="triangle", attack=0.02, release=0.34,
                  decay=1.9, gain=0.28), 0.88)
    place(b, tone(1.22, 311.13, wave="triangle", attack=0.02, release=0.34,
                  decay=2.0, gain=0.24), 0.88)
    # Dim, soft chime on the final minor chord.
    place(b, chime(261.63, 1.20, gain=0.34, decay=3.2), 0.88)
    place(b, chime(311.13, 1.12, gain=0.26, decay=3.6), 0.90)
    place(b, chime(392.00, 0.96, gain=0.20, decay=4.2), 0.92)
    # Muted stone thuds: heartbeat-like opening and a heavy final landing.
    for t, p, g, d, br in ((0.00, 85.0, 0.48, 0.22, 0.3),
                           (0.56, 95.0, 0.34, 0.18, 0.3),
                           (0.88, 68.0, 0.72, 0.30, 0.35),
                           (1.52, 115.0, 0.22, 0.13, 0.4)):
        place(b, stone_hit(rng, dur=d, pitch=p, bright=br, gravel=0.6),
              t, gain=g)
    place(b, noise(1.00, rng, kind="lowpass", cutoff=420.0, q=0.8,
                   attack=0.08, decay=3.0, release=0.35, gain=0.22), 0.90)
    return b


SOUND_BUILDERS = {
    "gun_shot": (make_gun_shot, 0.90, 0.002, 0.015),
    "gun_overheat": (make_gun_overheat, 0.90, 0.005, 0.020),
    "explosion": (make_explosion, 0.92, 0.002, 0.020),
    "rock_crack": (make_rock_crack, 0.90, 0.001, 0.012),
    "rubble_fall": (make_rubble_fall, 0.90, 0.004, 0.020),
    "wake": (make_wake, 0.90, 0.005, 0.020),
    "rubblekin_step": (make_rubblekin_step, 0.90, 0.002, 0.015),
    "rubblekin_punch": (make_rubblekin_punch, 0.90, 0.002, 0.015),
    "rubblekin_crumble": (make_rubblekin_crumble, 0.90, 0.005, 0.020),
    "enemy_shot": (make_enemy_shot, 0.90, 0.001, 0.012),
    "enemy_hit": (make_enemy_hit, 0.90, 0.001, 0.012),
    "enemy_die": (make_enemy_die, 0.90, 0.002, 0.018),
    "player_hurt": (make_player_hurt, 0.90, 0.002, 0.012),
    "player_down": (make_player_down, 0.90, 0.004, 0.018),
    "pickup": (make_pickup, 0.88, 0.002, 0.018),
    "objective": (make_objective, 0.90, 0.003, 0.020),
    "ship_takeoff": (make_ship_takeoff, 0.91, 0.010, 0.030),
    "hyperjump": (make_hyperjump, 0.91, 0.003, 0.020),
    "landing": (make_landing, 0.90, 0.003, 0.020),
    "ui_move": (make_ui_move, 0.86, 0.0015, 0.008),
    "ui_select": (make_ui_select, 0.88, 0.002, 0.010),
    "ui_pause": (make_ui_pause, 0.82, 0.006, 0.015),
    "win_sting": (make_win_sting, 0.92, 0.004, 0.025),
    "lose_sting": (make_lose_sting, 0.90, 0.004, 0.025),
}


def write_wav(path, frames):
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(SR)
        wav.writeframes(struct.pack("<%dh" % len(frames), *frames))


def main():
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    for index, (name, (builder, peak, fade_in, fade_out)) in enumerate(
            SOUND_BUILDERS.items(), start=1):
        rng = random.Random(SEED + index * 1000003)
        raw = builder(rng)
        frames = finish(raw, peak=peak, fade_in=fade_in, fade_out=fade_out)
        write_wav(AUDIO_DIR / (name + ".wav"), frames)
    print("Generated %d WAV files in %s" % (len(SOUND_BUILDERS), AUDIO_DIR))


if __name__ == "__main__":
    main()
