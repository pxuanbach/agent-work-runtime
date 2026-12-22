---
id: T-0003
type: task
cadence: one-time
title: Produce a trial 9:16 fantasy Reel on local ComfyUI
status: in_progress
summary: "Run the T-0002 workflow on the local ComfyUI to make a single-shot, 15 s, 9:16 fantasy video in the style of a sample reel, and report what works on this host."
created_at: 2026-12-22T08:14:29+07:00
updated_at: 2026-12-22T11:22:14+07:00
tags: [video, fantasy, comfyui, instagram]
links: [T-0002, D-0004, D-0005, D-0006]
depends_on: [D-0004, D-0006]
task_type: experiment
project: fantasy-video
claimed_by: cli
session_id: awr-t0003
claimed_at: 2026-12-22T08:31:58+07:00
spec_sha256: f64d0c08c892cfe209855da03ed3c20cddf18aac4bd3f85be2f78c79d5ff9a5e
---

# Produce a trial 9:16 fantasy Reel on local ComfyUI

Run the T-0002 workflow on the local ComfyUI to make a single-shot, 15 s, 9:16 fantasy video in the style of a sample reel, and report what works on this host.

## Context

T-0002 proposed a 9:16 fantasy Reel workflow (`tasks/T-0002/proposal.md`) from documentation only. This task tries it on the local ComfyUI at http://127.0.0.1:8188/ and records what works.

Sample video: https://www.instagram.com/reel/Dg98nXxg7HK/ (shared as https://www.instagram.com/share/BrqQKi43rh). Measured on 2026-12-22:

- 1080x1920, 30 fps, 15.02 s, stereo audio, no cuts detected.
- One first-person shot. A rock arch with pale blossoms frames a blue sky, large clouds, a distant white spire, a river plain and a town. A cobbled street with small walking figures fills the foreground. The camera drifts slowly forward, petals float, and a hand enters at the bottom edge near the start and near the end.
- Audio, inferred from a spectrogram and not listened to: a continuous bed, regular low pulses about every 0.67 s (possibly footsteps) and short high chirps (possibly birds). Mean level -17.0 dB, peak -0.6 dB.
- The sample, a contact sheet, four frames and an audio spectrogram are saved in `references/`; see `references/README.md`.
- To download it again, run `uvx yt-dlp -o ref.mp4 <url>` from PowerShell. The same tool failed from Git Bash on this host.

The sample is a single shot, so this task follows that format in place of the 5 to 9 shot montage in T-0002 section 3. The prompt, mix and export guidance in T-0002 still applies where it fits.

Host, checked on 2026-12-22: ComfyUI 0.47.5, RTX 5060 Ti with 16 GB VRAM, 32 GB RAM. No H3 generation has been run, so whether a 15 s clip fits is unknown.

Saved ComfyUI workflows to use, with their current defaults:

- `video_minimax_h3_r2v`: 16:9, 0.4 megapixels, 5 s, 24 fps, turbo LoRA off (20 steps), generates its own audio. It is reference-to-video, so a keyframe guides the shot but is not guaranteed to be the first frame. T-0002 Stage 2 assumed first-frame image-to-video. Separately generated clips should not be expected to join seamlessly.
- `image_moss_image_t2i`: 4:3.
- `image_flux2_klein_text_to_image`: the active branch is 1366x768. Its bypassed base-model branch names model files that are not installed.
- `audio_stable_audio_3_medium`: 150 s, saves MP3.

The model files for the active H3, MOSS and Stable Audio 3 paths are installed. ACE-Step is not in the requested workflow list, so Stable Audio 3 covers music, ambience and sound effects. The other saved workflows, including `MiniMax_H3_FL2V_8GB_VRAM` and `audio_ace_step_1_5_split`, are out of scope.

## Task

1. Write a shot description and prompts for an original scene with the same format and mood as the sample. Do not use the sample's frames or audio as generation inputs.
2. Run a short, low-resolution H3 smoke test before any full-length run. Record the runtime and peak VRAM.
3. Generate 9:16 keyframes with both the MOSS and Flux2 Klein workflows, pick one and state why.
4. Generate the video as one H3 shot of about 15 s at 9:16. If it fails or is impractically slow, fall back in this order: turbo 4-step LoRA, lower megapixels, shorter duration. Report every fallback used.
5. Generate the music bed, ambience and any sound effects with Stable Audio 3, save them losslessly, and use them in place of H3's own audio.
6. Assemble and export with ffmpeg to 1080x1920, H.264/AAC.
7. Write `tasks/<T-ID>/report.md` in English (using the created task ID) and keep the outputs under `tasks/<T-ID>/outputs/`.

Constraints:

- Submit modified copies of the workflows through the ComfyUI API, and leave the saved workflows unchanged. The saved files are in UI format, while `/prompt` expects API format.
- Do not install or download models, custom nodes or packages into ComfyUI. If something required is missing, escalate.

## Expected Output

- [ ] `tasks/<T-ID>/outputs/reel_final.mp4` is 1080x1920, H.264/AAC, a single shot of about 15 s, verified with `ffprobe`. If 15 s is not feasible, it holds the longest shot achieved and the report shows evidence of the limit.
- [ ] At least 2 concepts are delivered as `tasks/<T-ID>/outputs/reel_a.mp4` and `reel_b.mp4`, each meeting the format above; `reel_final.mp4` is the stronger of the two.
- [ ] The selected keyframe, the raw H3 clip and the lossless audio files are in `tasks/<T-ID>/outputs/`.
- [ ] The API-format JSON submitted for each final output, including seeds, is saved alongside the outputs.
- [ ] `tasks/<T-ID>/report.md` records settings, native render resolution before upscaling, runtimes, peak VRAM, failures and deviations from T-0002.
- [ ] The report includes a side-by-side contact sheet of the result and the sample, and a go/no-go recommendation on using this pipeline for further Reels.
- [ ] The saved ComfyUI workflows are unchanged, and nothing was installed or downloaded into ComfyUI.

## Plan

Decisions applied:
- D-0001 How tasks are managed
- D-0002 How decisions are managed
- D-0003 Write harness records and outputs in English

1. Start the executing session: run `boot`, `consult --task T-0003` (D-0001, D-0002, D-0003 apply), `claim T-0003`, `lessons --task T-0003`, then `use-lessons`. Confirm `http://127.0.0.1:8188/system_stats` answers and `/queue` is empty.
2. Record a baseline in `tasks/T-0003/outputs/baseline.json`: SHA-256 of the four saved workflows (read through `/userdata/workflows%2F<name>.json`), the `/models/<folder>` listings for loras, diffusion_models, text_encoders, vae, checkpoints and unet, the node class list from `/object_info`, and idle VRAM and RAM.
3. Produce at least 2 concepts (`a`, `b`), requested by the human on 2026-12-22. They differ in setting, palette and time of day, not just seed. Write `tasks/T-0003/outputs/shot.md` with each concept's shot description and all prompts. In both, keep the sample's format and mood (first person, slow forward drift, bright fantasy sky, small figures, drifting particles, a hand entering at the bottom edge near the start and near the end) but use an original composition: no rock arch with blossoms framing a white spire and town. The H3 prompt says one continuous shot with no cuts and refers to the keyframe as `<Picture 1>`. Do not copy the `CUT 1:` syntax of the template prompt. No sample frame or audio is used as an input.
4. Write `tasks/T-0003/outputs/run.py`, which holds flat API-format graphs built from the saved files, submits them to `/prompt`, checks `node_errors`, polls `/history/<id>`, fetches results through `/view`, and samples `nvidia-smi` memory and system RAM once a second. It saves each submitted graph, seeds included, as `<output-name>.api.json`, and logs runtime and peak VRAM/RAM to `runs.jsonl`. Rules for the graphs: take values from the outer subgraph widgets (the inner Flux CLIPLoader names a file that is not installed); set every seed explicitly; leave out the MOSS prompt enhancer, the Stable Audio reprompt branch, the bypassed Flux base branch and the template's two LoadImage nodes. Run long jobs as background processes, and POST `/free` between model families.
5. Generate keyframes at 768x1344 with MOSS (25 steps, CFG 2.5, `er_sde`, `simple`) and with Flux2 Klein distilled (4 steps, `flux-2-klein-4b-Q8_0.gguf`, `qwen_3_4b_fp8_mixed.safetensors`), using the same prompt and about three seeds each. Look at every image, do this for each concept, save the chosen ones as `outputs/keyframe_a.png` and `keyframe_b.png` with their API JSON, and state the reason for the pick (composition, detail, artifacts, 9:16 framing, runtime).
6. Upload the chosen keyframes through `/upload/image` under a `t0003_` name (this adds two input files; say so in the report). Run the H3 smoke test once, with concept `a`'s keyframe as the only reference image: 288x512, 124 frames (5 s), 20 steps, turbo LoRA off, `res_multistep`, `simple`, BasicScheduler on the base UNET as in the template. Record runtime, peak VRAM and peak RAM. 124 frames is the bottom of the node's trained range, so do not go shorter. Check the frames for the scene and camera motion.
7. Project the full run from the smoke test (scale by pixels, frames and steps) and record the estimate. "Impractically slow" means a projected or actual generation time above 60 minutes.
8. Run one full H3 shot per concept, `a` first, each with only its own keyframe (the 60 minute cap and seed limit apply per concept; `b` starts on the rung that worked for `a`): 576x1024 (exact 9:16), 362 frames (15.08 s), 20 steps, turbo off. On failure (OOM, crash, error) or a breach of the 60 minute cap, apply these fallbacks in order, one at a time, and log each with its evidence: (a) turbo LoRA on with 4 steps; (b) 480x864, then 288x512; (c) 243 frames (10 s), then 124 frames. If even the last rung fails, escalate with `propose-decision`. Save the unmodified H3 MP4s as `outputs/h3_raw_a.mp4` and `h3_raw_b.mp4` with their API JSON. Inspect sampled frames for cuts, warping and the hand. If quality is poor but the run works, allow at most two extra seeds and report them.
9. For each concept, generate audio with Stable Audio 3 Medium (8 steps, CFG 1, `lcm`, `simple`, reprompt off), each slightly longer than the video: a music bed, an ambience bed (breeze, birds) and footstep or other effects that match what the clip shows. Save with `SaveAudioAdvanced` as FLAC into `outputs/`, with an API JSON for each.
10. Assemble each concept with ffmpeg. Take only the video stream of its raw H3 clip, so H3 audio is dropped. Scale to cover 1080x1920 with Lanczos and center crop, never stretch. Keep 24 fps to avoid duplicated frames on the slow drift. Mix the FLAC layers at 48 kHz, trimmed to the video length with a short fade in and out, to about -14 LUFS with true peak at or below -1 dBTP. Export `outputs/reel_a.mp4` and `reel_b.mp4` with libx264 high profile, `yuv420p`, CRF 18, AAC 224k and `+faststart`. Copy the stronger one to `outputs/reel_final.mp4` and state why. Save the commands in `outputs/assemble.sh`.
11. Verify each reel: `ffprobe` (1080x1920, h264, aac, duration); `ffmpeg` scene detection at threshold 0.3 finds no cuts; `ebur128` loudness and a spectrogram of the mix; look at sampled frames. Build `outputs/compare-contact-sheet.jpg` with the same sampling for both reels and `references/sample.mp4`, side by side.
12. Repeat the step 2 checks and confirm the workflow hashes, model listings and node class list are unchanged.
13. Write `tasks/T-0003/report.md` in English: settings per concept, native render resolution before upscaling, runtimes, peak VRAM and RAM, keyframe choice, every fallback and failure, deviations from T-0002 (single shot, reference-to-video instead of first-frame, H3 audio replaced instead of disabled, Stable Audio 3 instead of ACE-Step, 24 fps, render size), a note that the audio was checked by meters only and not listened to, the contact sheet, and a go/no-go recommendation.
14. `append` the evidence with `--worker`, `propose-lesson` for what the run taught, then `validate` and `complete`.

## Unplanned Work

2026-12-22, human direction received in the session while the first full H3 run was in progress: the image does not need a road leading forward. This kind of video attracts viewers with magical, majestic, magnificent fantasy scenery, so make a beautiful image first and then add motion to it.

Effect on the plan: the first two concepts (stone skyway, wooden causeway) both use a path leading forward, so new concepts without a path are added, and the walking camera and the hand are no longer required elements (plan step 3). The full run of concept `a` that was already in progress is kept as evidence of what the host can render.

2026-12-22, further human direction in the session, and how it was applied:

- Research how stories describe fantasy worlds: saved as `references/fantasy-world-research.md`, used for concepts `f`, `g`, `h`.
- Use the MOSS workflow for images: every keyframe from concept `f` onward is MOSS only. Both MOSS and Flux2 Klein had already been compared on concepts `a` to `e`.
- Shot analysis of the sample and an example image with its prompt: the analysis is saved as `references/sample-video-analysis.md`. The example prompt was run on MOSS as a quality benchmark only (key `ref`), because its arch, blossom and castle repeat the sample. Concepts `i`, `j`, `k` reuse its formula (first person, dark framed foreground with lanterns, bright vista, anime concept art) with original scenes.
- Selected scenes: `i` (hollow of an ancient tree, floating islands, day) as reel A and `k` (monastery veranda, sky whale over a sea of clouds, sunset) as reel B. The walking path and the viewer's hand from plan step 3 are dropped.
- The first full run of the old concept `a` was interrupted by the agent at step 4 of 20 (147 s per step, about 50 minutes projected). `runs.jsonl` lists it as `error`; it was not a failure of the host.

2026-12-22, further human direction: make the images slightly more realistic, and find a video workflow that needs fewer resources than MiniMax H3.

- Scenes `i` and `k` were regenerated on MOSS as semi-realistic (`r1`) and photorealistic (`r2`); `r1` was selected ("a little more realistic").
- The second full 20-step run of reel A (anime version) was interrupted by the agent after about 30 minutes, because its keyframe was replaced. It is the second `error` entry for `h3_raw_a` in `runs.jsonl`.
- Runs now use the installed 4-step turbo LoRA, the plan's fallback (a), because the human judged the 20-step run too heavy. It was not triggered by a failure or by the 60 minute cap.
- Lighter models were researched only (`references/lighter-i2v-research.md`). Nothing was downloaded, because the task forbids it.

2026-12-22, sharpness and the Wan trial:

- The human found the 576x1024 H3 turbo clip not sharp enough. At equal size it held nearly the same detail as the keyframe, so the main cause is the render size. Scene A was rendered again at 768x1344 with turbo: 1840.7 s, peak VRAM 15.8 GB, peak RAM 29.1 GB. It is sharper, but the roots in the foreground change shape with mist around seconds 5 to 7, and the glowing seeds near the end are large with dark centres.
- D-0004 was approved by the human at 10:27. The three listed files (12.9 GB) were downloaded and their SHA-256 values match Hugging Face. ComfyUI reads its models from `E:\cache\ComfyUI\models`, so they are on drive E:, not D: as the decision text assumed.
- Wan 2.2 5B Turbo, 704x1280, 121 frames, 4 steps: 151.6 s for scene A and 122.1 s for scene B, peak VRAM 13.9 and 15.1 GB. Scene A is crisp and stable. In scene B the moon melts and a new cliff and bushes grow into the frame.
- Three chained Wan clips (15 s, scene A) keep the geometry, but contrast builds up with every clip, the foreground turns almost black, and a small red figure appears near the end. This does not meet D-0004's condition of joining without a visible seam, so the 15 s reels stay on H3.

2026-12-22, human direction: drop MiniMax H3. The H3 render of scene B was interrupted, and the final reels will be made with Wan 2.2 5B Turbo. The H3 clips and logs are kept in `outputs/h3_trial/` as evidence for the host limits, and the H3 model files were not touched. This replaces plan steps 6 to 8 for the final videos.

2026-12-22: the human aborted T-0003 in the session. All generation was stopped and the ComfyUI queue is empty. The task is not complete: no final reel, no Stable Audio 3 audio, no contact sheet, no report, and the closing check of the saved workflows against `baseline.json` was not run. The outputs made so far are kept in `outputs/`. The three Wan files approved in D-0004 are still in `E:\cache\ComfyUI\models`. The harness has no abort command, so the status was not changed.

2026-12-22, cleanup after the abort, at the human's request ("delete everything", then the models of the MiniMax H3 workflow):

- Before deletion, the four saved workflows and the node classes matched `baseline.json`. The model listing differed because of the files downloaded under D-0004.
- Deleted: `tasks/T-0003/outputs/`, the `t0003_*` files in the ComfyUI input folder, `t0003/` in its output folder, and the three Wan 2.2 5B files from D-0004.
- Deleted five H3 files (42.0 GB) from `E:\cache\ComfyUI\models`: `minimax_h3_ref2va_pruned_int8_convrot`, `qwen3vl_32b_minimax_h3_nvfp4_awq`, `minimax_h3_video_vae_int8_convrot`, `minimax_h3_audio_vae_fp32` and `minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16`. All are available from `Comfy-Org/MiniMax-H3` on Hugging Face.
- The saved workflows were not changed, but `video_minimax_h3_r2v` and `MiniMax H3 Filmmaker ref2va 8 steps` cannot run until those files are downloaded again.
- Kept: `references/`, including the research on lighter models. Mentions of `outputs/` in this task now point to deleted files.
