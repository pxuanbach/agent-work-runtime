# Lighter image-to-video options for this host

Requested by the human on 2026-12-22, because MiniMax H3 at 20 steps is too heavy. Host: RTX 5060 Ti 16 GB, 32 GB RAM, about 48 GB free on D:. File sizes were read from the Hugging Face API on 2026-12-22 (decimal GB). Nothing was downloaded.

| Option | True first frame | Clip length | New download | Native nodes | Evidence of speed |
|---|---|---|---|---|---|
| H3 ref2va + 4-step turbo LoRA (installed) | No, but the first frame matched the keyframe in every smoke test | up to 362 frames (15 s) | none | yes | measured in this task, see `report.md` |
| Wan 2.2 TI2V-5B | Yes | about 5 s is its usual clip; one 16 GB test ran 121 frames | 18.2 GB (model 10.0, text encoder 6.74, VAE 1.41) | yes | third party, RTX 4080 SUPER 16 GB: 121 frames in 70 s, resolution not stated |
| LTX-2.5 22B distilled int8 | Yes | LTX-2 family up to 20 s according to a third-party guide | about 38 GB (model 21.5, text encoder 15.4, VAE 1.5) | yes | no 16 GB timing found; guide advises 24 GB VRAM or more; GGUF builds exist |
| Wan 2.2 I2V-A14B fp8 + 4-step LoRA | Yes | about 5 s (81 frames) | about 38 GB (two models 14.29 each, LoRAs 2.46, text encoder 6.74, VAE 0.25) | yes | guides claim 2 to 4 min per 5 s at 720p on 16 GB, unconfirmed |
| H3 fl2va + 4-step LoRA | Yes | up to 362 frames | 22.9 GB (the text encoder and VAE are installed) | yes | same model size as ref2va, so no lighter |

Licences, according to tutorial3d.it: Wan 2.2 is Apache 2.0; LTX-2.x is free below 10 M USD yearly revenue; the H3 community licence excludes the EU, UK, South Korea and US.

Sources: [ComfyUI Wan 2.2](https://docs.comfy.org/tutorials/video/wan/wan2_2), [ComfyUI LTX-2.5](https://docs.comfy.org/tutorials/video/ltx/ltx-2-5), [ComfyUI H3](https://docs.comfy.org/tutorials/video/minimax/minimax-h3-native), [model overview and licences](https://www.tutorial3d.it/en/ai-artificial-intelligence/comfyui-video-models/), [16 GB guide](https://github.com/QQSSYY8818/comfyui-16gb-video-guide), [Comfy-Org Wan files](https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged), [LTX-2.5 files](https://huggingface.co/Lightricks/LTX-2.5), [H3 files](https://huggingface.co/Comfy-Org/MiniMax-H3).

Limits: no source measured an RTX 5060 Ti 16 GB. The Wan clip lengths are the models' usual use and were not confirmed in the pages read.

## Second search: low VRAM, fits in 8 GB

Measured here first: H3 ref2va with the installed 4-step turbo LoRA made a full 576x1024, 362-frame (15.08 s) clip in 679 s (11.3 min), peak VRAM 15.6 GB, peak RAM 28.2 GB (`h3_raw_a`). ComfyUI fills the VRAM it finds, so the peak is not a minimum requirement.

| Option | New download | Clip length shown | What is known | Main drawback |
|---|---|---|---|---|
| Wan 2.2 TI2V-5B Turbo GGUF, 4 steps, CFG 1 | 12.9 GB at Q8 (model 5.40, umt5 Q8 6.04, VAE 1.41); 8.5 GB at Q4_K_M/Q4_K_M | 121 frames, 24 fps (5 s), 704x1280 | The model card says it is "very much usable with an old 4GB GPU" and "especially good for I2V". Apache 2.0. The GGUF loaders and `Wan22ImageToVideoLatent` are already present in this ComfyUI | 5 s, so 15 s needs three chained clips; smaller model |
| LTX-2.5 distilled GGUF Q4_K_M | about 23.8 GB (model 13.58, text encoder GGUF Q4 8.41, VAEs 1.81) | LTX-2 family up to 20 s | The 8-10 GB figure seen in a guide is an estimate from file size. Lightricks states a 32 GB VRAM minimum | no measured time on 8 or 16 GB; whether the GGUF text encoder loads here is untested |
| H3 FL2V 8 GB workflow (`MiniMax_H3_FL2V_8GB_VRAM` is already saved in this ComfyUI) | w4a8 model, 4B text encoder, ClipProj; sizes not read | 158 frames (6.6 s), 480x864, 20 steps | Its repository reports an RTX 4060 Laptop 8 GB with 16 GB RAM | no time given; custom nodes; repository is noncommercial since 2026-12-16; out of scope for T-0003 |
| H3 FL2VA int8 + 8-step LoRA with chunking | model and LoRA about 22.9 GB | 124 frames (5 s), 1344x768 | Measured on an RTX 5070 Laptop 8 GB: text-to-video 8 min 44 s, peak RAM 29.8 GiB; image-to-video not measured | landscape default; slower than the run above |
| FramePack (HunyuanVideo 13B) | 16.33 GB plus text encoders and VAE | 60 s or more claimed | README: 6 GB minimum; about 1.5 to 2.5 s per frame on an RTX 4090 | older; about 640 px; 450 frames for 15 s at 30 fps |

Sources: [Wan 5B Turbo GGUF](https://huggingface.co/hum-ma/Wan2.2-TI2V-5B-Turbo-GGUF), [Wan 5B Turbo](https://huggingface.co/quanhaol/Wan2.2-TI2V-5B-Turbo), [umt5 GGUF](https://huggingface.co/city96/umt5-xxl-encoder-gguf), [LTX-2.5 GGUF](https://huggingface.co/unsloth/LTX-2.5-GGUF), [LTX-2.5 guide](https://vdf.ai/blog/ltx-2-5-local-comfyui/), [H3 8 GB workflow](https://github.com/reventadirecta/MiniMax-H3-ComfyUI-8GB-VRAM), [H3 low-VRAM tests](https://github.com/win520-1206/ComfyUI-H3-LowVRAM-Workflows), [FramePack review](https://chatforest.com/reviews/framepack-lllyasviel-long-video-generation-consumer-gpu/).

No source measured a 10 to 15 s, 9:16, first-frame clip on an 8 GB card.
