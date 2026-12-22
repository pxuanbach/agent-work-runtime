# Proposal: 9:16 dialogue-free fantasy Reels pipeline (MOSS T2I, MiniMax H3, ACE-Step 1.5, Stable Audio 3)

Task: T-0002. Research and design only. No local ComfyUI, audio, or VoiceStudio tool was run. All facts come from public documentation fetched on 2026-12-22; items marked **[unverified]** were not confirmed in a primary source and need a one-time check on the host before relying on them.

## 1. Tool capability matrix

| Tool | Role | Input | Output | 9:16 readiness | Duration | Key constraints |
|---|---|---|---|---|---|---|
| MOSS-Image (ComfyUI, 5B DiT) | Keyframes | Caption prompt (up to ~4K tokens); optional layout JSON; edit LoRA with up to 4 reference images | PNG | Any size with width and height multiples of 16; recommended 1 to 2 MP. 768x1344 (~1.03 MP) is valid 9:16 | n/a | T2I has no image input (ref image only feeds the prompt enhancer). Consistency comes from the Edit LoRA and Color/Depth control, not from T2I itself |
| MiniMax H3 (video, 33B, open weights + hosted API) | Animate keyframes into clips | T2V, first frame, last frame, first+last, or reference (up to 9 images, 3 videos, 3 audio) | MP4, 24 fps, 32 kHz stereo native audio | Yes. T2V needs an explicit ratio; I2V ratio follows the input image (adaptive). Image sides 256 to 5760, ratio between 2:5 and 5:2 | 4 to 15 s, integer seconds | Local weights give 768p; 2K needs the hosted regenerate step. Heavy: reference serving example uses 4 GPUs. No VRAM figure published. Community license, some regions need an application |
| ACE-Step 1.5 | Music bed | Caption (max 512 chars), lyrics (max 4096), bpm 30 to 300, keyscale, timesignature 2/3/4/6 | flac, mp3, opus, aac, wav, wav32; 48 kHz stereo | n/a | 10 to 600 s | Instrumental via `[Instrumental]` lyrics or `instrumental=True`. Fixed seed gives reproducibility, not guaranteed bit-identical. MIT. Runs under 4 GB VRAM with small tier. Official ComfyUI node not found; use the community node or the Gradio/API path **[unverified]** |
| Stable Audio 3 (Small-SFX, Small-Music, Medium) | SFX and ambience | Text prompt + duration; inpainting supported | Stereo WAV, 44.1 kHz **[unverified, secondary sources]** | n/a | Small-SFX up to 2:00; Medium up to ~6:20 | Small-SFX runs on CPU. Few-step sampler (8 steps, CFG 1.0, pingpong in the reference example). License is Stability Community License; ComfyUI docs say commercial use is allowed while the model card points to a separate commercial license, so read https://stability.ai/license before monetising |
| VoxCPM2 (VoiceStudio) | Optional narration only | Text, optional voice-design description or reference clip | WAV, 48 kHz (`model.tts_model.sample_rate`) | n/a | 8192-token context | Speech only; no SFX or music. 30 languages, ~8 GB VRAM, Apache-2.0. Output varies between runs on voice design and style control |

## 2. Role boundary for VoxCPM2

Excluded from the primary path. The Reel is a dialogue-free montage, and VoxCPM2 produces speech only, so it adds nothing to the music, SFX, or ambience layers.

Add it as an optional narration layer only when all of these hold:
1. The concept needs spoken words (a short lore line, a title card read aloud) and captions alone would not carry it.
2. The line is under about 8 seconds and fits a gap in the score.
3. The voice comes from voice design (no real person cloned) and the output is labelled as AI-generated, as the model card requires.

Handoff when used: `narration.wav` (48 kHz mono or stereo) enters the mix as a dialogue bus and triggers ducking on the music bus (section 6).

## 3. Pipeline overview

Target: 15 to 45 s Reel, 1080x1920, 30 fps, H.264/AAC. One concept, 5 to 9 shots, cuts on the beat.

```
Stage 0 Concept + shot list + style bible
Stage 1 MOSS keyframes (ComfyUI)      -> keyframe_SXX.png
Stage 2 MiniMax H3 image-to-video     -> clip_SXX.mp4 (video only, generate_audio=false)
Stage 3 ACE-Step music bed            -> score.wav (instrumental, 48 kHz)
Stage 4 Stable Audio 3 SFX + ambience -> sfx_*.wav, ambience.wav
Stage 5 Assembly, mix, export         -> reel_final.mp4
(Optional) VoxCPM2 narration          -> narration.wav
```

Stages 1 and 3 and 4 are independent and can run in parallel. Stage 2 depends on 1. Stage 5 depends on all.

### Stage 0: Plan (human + agent, no tools)

Inputs: one-line concept. Outputs: `shotlist.md`, `style_bible.md`, `bpm.txt`.

- Pick the tempo first (see Stage 3) and compute beat length: `beat_s = 60 / bpm`. At 100 bpm one bar of 4/4 is 2.4 s.
- Plan shots to land on bar boundaries. Example for 30 s at 100 bpm (12.5 bars): 7 shots of 2 bars (4.8 s) plus one 2-bar outro. H3 minimum is 4 s, so most shots should be 4 to 6 s of generated footage, trimmed in the edit. Generate 1 s of handles beyond the planned length.
- Style bible (reuse verbatim in every prompt): subject design, palette (3 named colours), lighting, lens, medium, and a negative list.

### Stage 1: MOSS keyframes (ComfyUI)

Settings:
- Size: **768x1344** (1.03 MP, 9:16, multiples of 16). For crisper keyframes use 1088x1920 (~2.09 MP, slightly above the 2 MP recommended range but inside the 4 MP extrapolation range); the H3 local path outputs 768p anyway, so 768x1344 is the default.
- Sampler (template defaults): 25 steps, CFG 2.5, `er_sde`, scheduler `simple`, shift 5.0. Official Base: 50 steps, CFG 3.0 to 6.0, `euler`.
- Negative prompt from the template: `nsfw, worst quality, bad anatomy, watermark, jpeg artifact`. Add `text, logo, extra limbs` per project.
- Prompt enhancer: turn **off** for style-bible shots so wording stays fixed; turn on only for exploration, and save the enhanced text it prints so the shot is reproducible.
- Save: PNG, lossless, name `keyframe_S01_v01.png`, plus the workflow JSON and seed in `keyframe_S01_v01.json`.

Prompt structure (describe the finished image, not the request):

```
[STYLE BLOCK, identical every shot]
[SUBJECT: fixed descriptor, e.g. "a silver-haired immortal swordsman in layered indigo robes with a jade hair crown"]
[ACTION/POSE for this shot]
[ENVIRONMENT: sea of clouds, floating peaks, ancient pavilion]
[LIGHT/COLOUR: gold dawn rim light, teal mist]
[COMPOSITION: vertical frame, subject in lower third, headroom for motion, 9:16]
```

Consistency method (the main lever, since T2I has no reference input):
1. Generate one **hero keyframe** for the character.
2. Derive every other pose or setting from it with the **MOSS-Image Edit LoRA** (needs ComfyUI 0.43.0 or later). Use the documented phrasing: `Change only the X to Y. Keep the character, face, hair, pose, background and composition unchanged.` Edit CFG 4.0. Attach the hero as a reference slot and state its purpose in the prompt.
3. Use Color & Depth control (MoGe depth) when a pose or silhouette must be held across shots.
4. Pure T2I shots (establishing landscapes) can reuse the style block and a locked seed family.

Composition rules for vertical video: keep the subject inside the centre 80 percent width and above the bottom 20 percent (Instagram UI overlays caption and buttons there), leave empty space in the direction of planned camera motion.

### Stage 2: MiniMax H3 image-to-video

Settings:
- Mode: first frame (FL2VA with one image) for most shots. Use first+last frame for transitions and loops where the end state matters.
- Aspect ratio: follows the keyframe (768x1344 gives 9:16). For T2V shots set ratio `9:16` explicitly, never `adaptive`.
- Resolution: 768p local, 2K only through the hosted path. 24 fps. Duration 4 to 15 s, integers; plan 5 s per shot.
- **Set `generate_audio=false`** so clips arrive silent. Native H3 audio is 32 kHz stereo and would fight the designed mix. Keep it on only when auditioning ideas.
- Output: `clip_S01_v01.mp4`, H.264/HEVC. Record prompt, seed, and keyframe name beside it.

Prompt template (natural-language motion, per the H3 prompt guide):

```
Cinematic [live-action | 2D-animated | painterly] fantasy, <style block>.
<Subject descriptor identical to keyframe> <one action, slow>.
The camera [pushes in | pans right | tracks] with small amplitude at slow speed toward <focal point>.
Ambient motion: drifting mist, falling petals, flickering lantern light.
```

Rules:
- One action and one camera move per clip. Stack no more than one ambient effect.
- Use `small amplitude` and `slow speed` by default; big motion is where warping appears.
- Do not restate the subject's appearance beyond the keyframe descriptor; the image is the source of truth.
- Bracket tags such as `[pan]` and natural-language motion are both documented; prefer natural language (more detail in the guide).

Handoff: all clips are normalized in Stage 5 to 1080x1920, 30 fps (see section 6 for the 24 to 30 fps rule).

### Stage 3: ACE-Step 1.5 score

- Mode: `text2music`, instrumental (`instrumental=True` or lyrics `[Instrumental]`).
- Duration: Reel length + 4 s tail, within 10 to 600 s. Docs suggest 30 to 180 s for instrumentals; for a 30 s Reel generate 40 s.
- Fixed `bpm`, `keyscale`, `timesignature=4`. Choose bpm so that bar length divides the cut grid: 96, 100, 120 bpm are easy (2.5 s, 2.4 s, 2.0 s bars).
- Caption (max 512 chars) structure: `genre, instruments, mood, tempo word, texture, arc`. Example: `cinematic orchestral, guzheng, erhu, deep taiko, airy choir pad, ethereal, slow build to a heroic swell, 100 bpm, spacious reverb`.
- Format: request `wav` (or `flac`) at 48 kHz. Do not use mp3 for the master.
- Iterate with fixed seed while changing one caption element; batch 4 seeds for variety, audition, keep one.
- Stems for mixing control: use `lego`/`extract` (base model only, needs the base checkpoint) to split drums, strings, etc. so drums can be ducked under SFX hits. Optional; a single stereo score is fine for v1.
- Fix timing problems with `repaint` on a start/end range rather than regenerating the full track.
- Output: `score_v01.wav`, plus params JSON.

### Stage 4: Stable Audio 3 SFX and ambience

- Models: Small-SFX for hits, whooshes, magic, impacts, and ambience beds (CPU-capable, up to 2:00); Medium only if a musical texture is wanted.
- Ambience bed: one 30 to 45 s file for the whole Reel (wind, distant chimes, crackling qi). Prompt: `distant mountain wind, soft temple bell, sparse high chimes, no music, no voice, seamless ambience`.
- Hits: 1 to 3 s each, one file per cut or event (`sfx_cut_whoosh_01.wav`, `sfx_sword_ring_01.wav`, `sfx_magic_swell_01.wav`). Describe source, material, distance, and decay, e.g. `single deep gong strike, long metallic decay, close mic`.
- Use few-step settings from the reference example (8 steps, CFG 1.0, `pingpong`) as the starting point **[verify in the ComfyUI template]**.
- Use inpainting to extend or fix a hit rather than regenerating.
- Output: stereo WAV per event, 44.1 kHz **[unverified]**; resample to 48 kHz in assembly.
- Naming includes the shot id so the edit can place sounds by name.

### Stage 5: Assembly, mix, export

Tooling: any NLE (DaVinci Resolve, CapCut) or an ffmpeg script; the proposal does not assume which one is installed.

1. **Normalize clips**: scale to 1080x1920 (Lanczos), 30 fps. H3 renders 24 fps. Either keep the timeline at 24 fps and let Instagram handle it, or conform to 30 fps with frame blending off (duplicate frames) to avoid ghosting. Recommended: 24 fps timeline end to end if the NLE supports it; Instagram accepts 23 to 60 fps **[unverified, check current Instagram specs]**.
2. **Cut on the beat**: place cuts on bar or beat lines from Stage 0. Trim handle frames at head and tail; cut out of motion, not into stillness.
3. **Transitions**: hard cut or short (4 to 8 frame) dissolve; a whoosh SFX from Stage 4 over each cut.
4. **Audio buses** (48 kHz):
   - Music: -18 to -16 LUFS short-term under the SFX; master final around the target below.
   - Ambience: about -28 LUFS, low-passed above 12 kHz.
   - SFX: peaks -6 to -3 dBFS, placed 2 to 4 frames before the visual hit (sound leads picture slightly).
   - Optional narration: -16 LUFS, with 3 to 4 dB music ducking, 20 ms attack, 300 ms release.
5. **Master**: limiter at -1.0 dBTP true peak. Integrated loudness about **-14 LUFS** **[unverified: platform target, widely cited; confirm]**. Add a 1 s fade out and 0.3 s fade in.
6. **Export**: MP4, H.264 High profile, yuv420p, 1080x1920, CRF 17 to 20 (or about 8 to 12 Mbps), progressive, AAC-LC 48 kHz stereo 192 to 256 kbps, `+faststart`. Keep the length within the Reel limit for the account **[unverified: check current limit]**.
7. **Safe zones**: no critical content in the top ~14 percent or bottom ~20 percent (UI overlay).

Reference ffmpeg export (for a finished intermediate `master.mov` and `mix.wav`):

```
ffmpeg -i master.mov -i mix.wav -map 0:v -map 1:a -c:v libx264 -profile:v high -pix_fmt yuv420p -crf 18 -preset slow -r 30 -c:a aac -b:a 224k -ar 48000 -movflags +faststart reel_final.mp4
```

## 4. Handoff formats

| From | To | File | Spec |
|---|---|---|---|
| Stage 0 | All | `shotlist.md`, `style_bible.md`, `bpm.txt` | Plain text; shot id, duration in beats, prompt fragments |
| MOSS | H3 | `keyframe_SXX_vNN.png` | PNG, 768x1344, 9:16, sidecar JSON with prompt, seed, workflow |
| H3 | Assembly | `clip_SXX_vNN.mp4` | 768p, 24 fps, H.264, no audio, 4 to 6 s |
| ACE-Step | Assembly | `score_vNN.wav` | 48 kHz stereo, instrumental, length = Reel + 4 s |
| Stable Audio 3 | Assembly | `sfx_*.wav`, `ambience.wav` | Stereo WAV, resampled to 48 kHz |
| VoxCPM2 (optional) | Assembly | `narration.wav` | 48 kHz, one file per line |
| Assembly | Instagram | `reel_final.mp4` | 1080x1920, H.264/AAC, +faststart |

## 5. Bottlenecks, failure modes, mitigations

| Risk | Where | Cause | Mitigation |
|---|---|---|---|
| Character drift across shots | Stage 1 | T2I has no identity input; each seed reinterprets the description | Hero keyframe + Edit LoRA for all variants; fixed style block and subject descriptor; Color/Depth control for pose; reject keyframes before animating (cheap to regenerate, expensive in H3) |
| Style drift | Stage 1 and 2 | Prompt wording varies, enhancer rewrites text | Enhancer off for production shots; style block copied verbatim; one palette of 3 named colours; lock negative prompt |
| Motion warping, extra limbs, melting detail | Stage 2 | Large motion, many subjects, fast camera | One action and one camera move; `small amplitude, slow speed`; single subject; 4 to 6 s clips; use first+last frame for controlled endpoints; generate 2 takes and pick; trim the first and last 0.5 s where artifacts concentrate |
| Resolution softness | Stage 2 | Local H3 outputs 768p | Upscale once in assembly (or use hosted 2K for hero shots); add light grain to mask softness; avoid hard text in frame |
| Native audio clashes with the mix | Stage 2 | H3 generates audio by default | `generate_audio=false` |
| Frame-rate mismatch | Stage 5 | 24 fps clips vs 30 fps export | Pick one rate project-wide; avoid frame blending |
| Music does not hit the cuts | Stage 3 and 5 | Model drift from the requested tempo; auto bpm | Set bpm, keyscale, timesignature explicitly; build the cut grid from the measured tempo of the chosen take (check on a waveform), not the requested one; `repaint` to fix a section; nudge cuts, not audio |
| SFX feel disconnected | Stage 4 and 5 | Generic prompts, wrong timing | Source/material/distance wording; place 2 to 4 frames early; share one ambience bed across all shots to glue them |
| Loudness inconsistency | Stage 5 | Different stage loudness | Mix on buses with the targets above; limiter last; check on phone speakers |
| Licensing | All | H3 community license (regional application), Stable Audio community license, VoxCPM2 labelling rule | Record licences in the project README before publishing; label AI content where Instagram requires it |
| Compute | Stage 2 | H3 is 33B with a multi-GPU reference stack | Check host capability once before committing; fall back to the hosted API if local serving is not feasible |

## 6. Open items for the human (no blocker, all verifiable in minutes)

1. Confirm how H3 is actually run locally (ComfyUI template, hosted API, or both) and its max resolution there.
2. Confirm the ACE-Step ComfyUI node being used (the official repo documents only the Gradio/API paths).
3. Confirm Instagram's current Reel length, loudness, and frame-rate guidance.
4. Confirm Stable Audio 3 commercial terms for the intended use.

## 7. Sources

- MOSS-Image ComfyUI tutorial: https://docs.comfy.org/tutorials/image/moss-image/moss-image
- MiniMax H3 docs and model card: https://platform.minimax.io/docs/guides/video-generation , https://huggingface.co/Xdp99/MiniMax-H3 (mirror)
- ACE-Step 1.5: https://github.com/ACE-Step/ACE-Step-1.5 , https://arxiv.org/abs/2602.00744
- Stable Audio 3: https://docs.comfy.org/tutorials/audio/stable-audio/stable-audio-3 , https://huggingface.co/stabilityai/stable-audio-3-medium , https://arxiv.org/abs/2605.17991
- VoxCPM2: https://huggingface.co/openbmb/VoxCPM2
