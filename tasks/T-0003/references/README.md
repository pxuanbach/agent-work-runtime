# Reference material for T-0003

- Source: https://www.instagram.com/reel/Dg98nXxg7HK/ (shared as https://www.instagram.com/share/BrqQKi43rh)
- Retrieved: 2026-12-22 with `uvx yt-dlp -o ref.mp4 <url>` from PowerShell
- Caption: "If this is a dream, please let me never wake up #Fantasy #Adventure #isekai" (start of the post description)
- Creator: `fantasydiary.world` (display name 情怀日记). The video is their work, kept for format and mood reference.

| File | Content |
|---|---|
| `sample.mp4` | The reel: 1080x1920, 30 fps, 15.02 s, stereo 44.1 kHz |
| `contact-sheet.jpg` | 24 frames sampled evenly across the video |
| `frames-0-45-225-449.jpg` | Frames 0, 45, 225 and 449, each scaled to 360 px wide |
| `audio-spectrogram.png` | Spectrogram of the audio track |

## Analysis

- No cuts detected (ffmpeg scene threshold 0.3). One first-person shot with a slow forward drift.
- Audio mean level -17.0 dB, peak -0.6 dB. Footsteps and birds are inferred from the spectrogram; nobody listened to the track.

## Added during execution

| File | Content |
|---|---|
| `fantasy-world-research.md` | How myths and novels describe grand fantasy scenery, with sources; basis for concepts `f`, `g`, `h` |
| `sample-video-analysis.md` | Shot analysis of the sample supplied by the human, and the principles taken from it |
| `lighter-i2v-research.md` | Lighter image-to-video options, with file sizes and sources |
