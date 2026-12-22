---
id: D-0004
type: decision
title: "Download Wan 2.2 5B Turbo into ComfyUI for a trial?"
status: deprecated
summary: "T-0003 forbids downloading models. Allow three files (12.9 GB) into the ComfyUI models folder to test Wan 2.2 TI2V-5B Turbo as a lighter image-to-video option?"
created_at: 2026-12-22T10:14:10+07:00
updated_at: 2026-12-22T10:27:13+07:00
tags: []
links: [T-0003]
depends_on: []
---

# Download Wan 2.2 5B Turbo into ComfyUI for a trial?

T-0003 forbids downloading models. Allow three files (12.9 GB) into the ComfyUI models folder to test Wan 2.2 TI2V-5B Turbo as a lighter image-to-video option?

## Context

Raised while working on T-0003.

## Options considered

## Context

The human asked in the session on 2026-12-22 for a lighter image-to-video workflow than MiniMax H3, and then to try Wan 2.2 5B Turbo. T-0003 says not to download models into ComfyUI and to escalate if something is missing. Its expected output also says that nothing was downloaded. This decision asks for an exception.

H3 with the installed 4-step turbo LoRA made a 15 s clip at 576x1024 in 11.3 minutes, using 15.6 GB of VRAM and 28 GB of RAM. The human found it not sharp enough. Wan 2.2 5B Turbo was trained for 704x1280 at 121 frames and 24 fps (5 s) in 4 steps.

## Options considered

1. **Allow the three files below (recommended).** 12.9 GB, with about 48 GB free on D:. No custom node is needed, because the GGUF loaders and `Wan22ImageToVideoLatent` are already installed.

   | File | Size | Folder under `ComfyUI/models/` |
   |---|---|---|
   | `Wan2_2-TI2V-5B-Turbo-Q8_0.gguf` from `hum-ma/Wan2.2-TI2V-5B-Turbo-GGUF` (Apache 2.0) | 5.40 GB | `unet/` |
   | `umt5-xxl-encoder-Q8_0.gguf` from `city96/umt5-xxl-encoder-gguf` | 6.04 GB | `text_encoders/` |
   | `Wan2.2_VAE.safetensors` from `QuantStack/Wan2.2-TI2V-5B-GGUF` | 1.41 GB | `vae/` |

2. **Smaller Q4_K_M files.** 8.5 GB in total, with lower quality. This host does not need the saving.
3. **Do not download.** Stay with H3 turbo and raise its render size.

## Recommendation

Option 1, limited to exactly these three files. If approved:

- Run both chosen keyframes at 704x1280, 121 frames, 4 steps, CFG 1, and record runtime, peak VRAM and sharpness next to H3.
- Treat Wan as a comparison. It makes 5 s clips, so the 15 s single-shot reels stay on H3 unless chained Wan clips join without a visible seam.
- The report lists the three files as an approved exception to "nothing was downloaded". The saved workflows stay unchanged.

## Consequences

- T-0003 stays blocked until a human approves or deprecates this decision.
- The files stay in ComfyUI after the task unless the human asks to delete them.

## Decision

_Pending human approval._
