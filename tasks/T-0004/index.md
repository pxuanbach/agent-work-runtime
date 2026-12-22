---
id: T-0004
type: task
cadence: one-time
title: Benchmark LTX-2 I2V and Wan 2.2 14B workflows for a 9:16 fantasy Reel
status: todo
summary: "Test LTX2_I2V_8gb_vram.json and Cordux/ComfyUI-Wan2.2-workflow on local ComfyUI using one shared 9:16 MOSS keyframe, target a 15 s fantasy Reel like T-0003, and log resource usage for each workflow."
created_at: 2026-12-22T11:25:51+07:00
updated_at: 2026-12-22T11:25:51+07:00
tags: [video, fantasy, comfyui, ltx2, wan2.2, benchmark]
links: [T-0003]
depends_on: []
task_type: experiment
project: fantasy-video
---

# Benchmark LTX-2 I2V and Wan 2.2 14B workflows for a 9:16 fantasy Reel

Test LTX2_I2V_8gb_vram.json and Cordux/ComfyUI-Wan2.2-workflow on local ComfyUI using one shared 9:16 MOSS keyframe, target a 15 s fantasy Reel like T-0003, and log resource usage for each workflow.

## Context

T-0003 tested MiniMax H3 and Wan 2.2 5B Turbo on the local ComfyUI host (`http://127.0.0.1:8188/`, RTX 5060 Ti 16 GB VRAM, 32 GB RAM) and was aborted. Its reference materials remain in `tasks/T-0003/references/`, including the 15 s 9:16 Instagram Reel sample (`1080x1920`, 30 fps) and its shot analysis (`tasks/T-0003/references/sample-video-analysis.md`).

Two other low-VRAM workflows are candidates for producing a similar 9:16 fantasy Reel:

- `C:\Users\pxuan\Downloads\LTX2_I2V_8gb_vram.json` (LTX-2 image-to-video with native audio nodes, 8 GB VRAM target).
- `https://github.com/Cordux/ComfyUI-Wan2.2-workflow` (Wan 2.2 14B low-VRAM workflow with optional last-frame chaining).

Per user approval during task creation, this task may download missing models and install missing custom nodes needed by these two workflows, provided all downloaded files, source URLs, sizes, and SHA-256 checksums are recorded.

## Task

1. Stage and inspect both workflows (`LTX2_I2V_8gb_vram.json` and the `Cordux/ComfyUI-Wan2.2-workflow` repository) under `tasks/<T-ID>/references/`.
2. Audit the local ComfyUI installation (`E:\cache\ComfyUI\models` and installed custom nodes) against both workflows. Download any missing model files and install any missing custom nodes, recording source URLs, file sizes, and SHA-256 hashes.
3. Generate one new 9:16 fantasy keyframe using the existing MOSS workflow (`image_moss_image_t2i`), following the first-person framed vista style analyzed in `tasks/T-0003/references/sample-video-analysis.md`. Do not use frames from the T-0003 sample video as generation inputs.
4. Run both workflows through the ComfyUI API on the shared keyframe. Start with a short smoke test on each workflow, then scale up toward a 15 s 9:16 clip (or the longest stable duration each workflow supports, including chaining if applicable). Leave any saved ComfyUI workflow files untouched.
5. Measure and log detailed resource consumption for every run: peak VRAM, peak system RAM, step count, wall-clock runtime, seconds per step, output resolution, frame count, and disk footprint of added models.
6. Export at least one complete 1080x1920 H.264/AAC Reel with audio (`tasks/<T-ID>/outputs/reel_final.mp4`), using LTX-2 native audio or Stable Audio 3 (`audio_stable_audio_3_medium`) for Wan 2.2.
7. Write `tasks/<T-ID>/report.md` in English comparing visual quality, temporal stability, audio, and resource consumption across both workflows, and save all run logs and generated clips under `tasks/<T-ID>/outputs/`.

## Expected Output

- [ ] `tasks/<T-ID>/references/` contains `LTX2_I2V_8gb_vram.json`, the cloned or downloaded `Cordux/ComfyUI-Wan2.2-workflow` files, and `README.md` with retrieval dates and sources.
- [ ] All downloaded models and installed custom nodes are documented with source URLs, sizes, and SHA-256 checksums in `tasks/<T-ID>/report.md`.
- [ ] Both LTX-2 I2V and Wan 2.2 14B are tested on the same MOSS 9:16 keyframe, with per-run telemetry (peak VRAM, peak RAM, runtime, resolution, frame count, disk usage) recorded.
- [ ] `tasks/<T-ID>/outputs/reel_final.mp4` exists, has audio, and is verified via `ffprobe` as `1080x1920` H.264/AAC.
- [ ] `tasks/<T-ID>/report.md` summarizes the comparison, limits found on this host, and resource table in English.
