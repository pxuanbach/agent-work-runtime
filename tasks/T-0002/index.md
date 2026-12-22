---
id: T-0002
type: task
cadence: one-time
title: Research local media workflows and propose a 9:16 fantasy video pipeline
status: done
summary: "Research MOSS T2I, Minimax H3, Stable Audio 3, ACE Step 1.5, and VoxCPM2, then propose a dialogue-free 9:16 fantasy video workflow for Instagram Reels."
created_at: 2026-12-22T02:01:10+07:00
updated_at: 2026-12-22T02:07:23+07:00
tags: [video, fantasy, comfyui, instagram]
links: []
depends_on: []
task_type: research
project: fantasy-video
claimed_by: cli
session_id: t2-research
claimed_at: 2026-12-22T02:04:37+07:00
spec_sha256: 620bd4f2de229dcb7ede0930e0fbb027db96016f1a6d965dcf23aa8a72c1567b
completed_at: 2026-12-22T02:07:23+07:00
worker_model: sonnet 5.5
worker_effort: medium
---

# Research local media workflows and propose a 9:16 fantasy video pipeline

Research MOSS T2I, Minimax H3, Stable Audio 3, ACE Step 1.5, and VoxCPM2, then propose a dialogue-free 9:16 fantasy video workflow for Instagram Reels.

## Context

We want to produce short vertical (9:16) fantasy and immortal worldbuilding videos for Instagram Reels using tools already installed locally: ComfyUI with a MOSS text-to-image workflow, a Minimax H3 video generation workflow, Stable Audio 3, ACE Step 1.5, and VoxCPM2 in VoiceStudio. This task is research and design only; the agent must not run or interact with any of these local tools on the host system. The target format is a dialogue-free visual montage scored with background music and sound effects.

## Task

1. Research the capabilities, strengths, and constraints of the listed local tools and workflows (MOSS T2I in ComfyUI, Minimax H3 video generation, Stable Audio 3, ACE Step 1.5, and VoxCPM2 in VoiceStudio), including native aspect ratio support for 9:16, clip duration limits, consistency controls, and audio output characteristics.
2. Document the role boundary for VoxCPM2 (excluded from the primary dialogue-free montage path, with a note on when it fits as an optional narration layer).
3. Design an end-to-end 9:16 production workflow that combines MOSS T2I, Minimax H3, ACE Step 1.5, and Stable Audio 3 to create fantasy and immortal-world Reels.
4. Specify each pipeline stage: inputs, outputs, handoff formats between tools, recommended 9:16 resolution and aspect-ratio settings, prompt structure for consistent fantasy aesthetics, and final assembly and audio-mixing steps for Instagram delivery.
5. Identify practical bottlenecks (such as character or style drift across shots, motion artifacts, and audio-to-cut pacing) and propose concrete mitigations.
6. Write the complete specification to `tasks/<T-ID>/proposal.md` (using the created task ID).

## Expected Output

- [ ] `tasks/<T-ID>/proposal.md` exists and covers tool capabilities, constraints, and role assignment for MOSS T2I, Minimax H3, Stable Audio 3, ACE Step 1.5, and VoxCPM2.
- [ ] The proposed workflow targets 9:16 Instagram Reels as a dialogue-free visual montage using music and SFX, with explicit handoff formats, 9:16 settings, and prompt guidance per stage.
- [ ] Known failure modes and mitigations for visual consistency, motion quality, and audio-visual sync are documented.
- [ ] No local ComfyUI, audio, or VoiceStudio tools were executed during the task.

## Plan

Decisions applied:
- D-0001 How tasks are managed
- D-0002 How decisions are managed
- D-0003 Write harness records and outputs in English

1. Research the five listed local tools and workflows using web search and documentation only, without interacting with any local ComfyUI, audio, or VoiceStudio instances on the host machine:
   - MOSS T2I workflow in ComfyUI: native resolution and 9:16 aspect ratio support, prompt adherence, fantasy and immortal aesthetic strengths, and seed or style-consistency controls.
   - Minimax H3 video generation workflow: supported input modes (text-to-video and image-to-video), native 9:16 aspect ratio and frame rate options, clip duration limits, motion control, and temporal stability.
   - ACE Step 1.5: music generation capabilities, prompt and tag conditioning, duration limits, instrumental vs vocal control, and output format.
   - Stable Audio 3: sound effects and ambient bed generation, prompt control, clip duration, and stereo or sample-rate characteristics.
   - VoxCPM2 in VoiceStudio: voice synthesis capabilities, why it is excluded from the primary dialogue-free montage workflow, and criteria for when to add it as an optional narration layer.
2. Summarize the findings in a tool capability matrix comparing inputs, outputs, 9:16 readiness, duration limits, and known constraints for each tool.
3. Design the end-to-end 9:16 dialogue-free visual montage pipeline for Instagram Reels:
   - Define shot planning and pacing for a 15 to 45 second fantasy or immortal Reel.
   - Map keyframe generation in MOSS T2I (ComfyUI) to image-to-video animation in Minimax H3, specifying handoff file formats, 9:16 resolutions, and prompt templates for visual consistency.
   - Map background score generation in ACE Step 1.5 and layered SFX or ambience in Stable Audio 3, specifying tempo-to-cut alignment, stem handoff formats, and loudness mixing targets for Instagram Reels.
   - Document final assembly and export steps (timeline assembly, aspect-ratio and scale consistency, audio ducking and limiting, and Instagram 9:16 H.264/AAC delivery settings).
4. Document common failure modes (character or style drift across shots, motion warping, and audio-to-cut mismatch) alongside concrete mitigations for each stage.
5. Write the complete specification to `tasks/T-0002/proposal.md` in English (per D-0003), then verify all Expected Output checklist items and confirm no local media tools were executed.

## Decisions Applied

Declared by session `t2-research` at 2026-12-22T02:04:40+07:00.

- D-0001 How tasks are managed
- D-0002 How decisions are managed
- D-0003 Write harness records and outputs in English

## Evidence

Worker: sonnet 5.5 medium

- Wrote `tasks/T-0002/proposal.md` (capability matrix, VoxCPM2 role boundary, 5-stage 9:16 pipeline with handoff formats, settings, prompt templates, mix/export specs, failure-mode table, open items).
- Research used web search and doc fetches only (ComfyUI MOSS-Image docs, MiniMax H3 docs/model card, ACE-Step 1.5 repo, Stable Audio 3 docs/model card, VoxCPM2 model card).
- No local ComfyUI, audio, or VoiceStudio tool was executed.
- Unverified items are flagged in the proposal: H3 local VRAM/serving, ACE-Step ComfyUI node, SA3 sample rate and commercial terms, Instagram length/loudness/fps specs.
