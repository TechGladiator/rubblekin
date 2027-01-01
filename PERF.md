# RUBBLEKIN Three.js engine check — performance

Automated headless measurement of simultaneous voxel explosions.

## Environment

- Browser: Playwright Chromium (headless)
- Renderer: ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)
- GPU or software: software rendering
- Machine: Linux 6.12.120+ x64, 4 CPUs, 16 GiB RAM
- CPU model: Intel(R) Xeon(R) Processor
- Viewport: 1280x720, internal pixel target 480x270
- Warmup: 2000 ms, sample window: 6000 ms after the explosions
- Console errors during run: none

## Results

| Explosions | Avg FPS | 1% low FPS | Worst frame (ms) | Remesh avg (ms/chunk) | Remesh worst (ms/chunk) | Remesh samples | Rubble |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 36.5 | 13.3 | 83.30 | 0.33 | 0.60 | 4 | 17 |
| 5 | 36.4 | 20.0 | 50.00 | 0.42 | 0.70 | 23 | 84 |
| 10 | 33.1 | 12.0 | 83.30 | 0.45 | 0.90 | 43 | 168 |

Verdict: on this software-rendered VM the browser build stays above 30 average FPS for 1, 5, and 10 simultaneous explosions, and remesh stays under 1 ms per chunk; 1% lows dip during the carve.
