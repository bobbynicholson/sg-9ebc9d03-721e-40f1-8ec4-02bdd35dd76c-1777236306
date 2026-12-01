# CateringMS guided tutorial template

Current verified exports: 16 expanded numbered tutorials in product-journey order, plus INTRODUCTION.mp4 and the standalone logo (18 MP4 files). See the delivery README.md and SERIES_REVIEW.md for the new titles, learning order and before/after lengths. Previous edits are archived. Delivery: `C:/Users/raj/OneDrive/Pictures/CateringMS Marketing Videos/`.

Use this template for a short product tutorial with a branded opening and closing, narration matched to each scene, a full product screen, route labels, and one highlighted control at a time.

## Production pattern

1. State the task and its outcome.
2. Show the sidebar route before the destination screen.
3. Highlight the control named by the voiceover.
4. Explain the field or decision in one or two sentences.
5. Show the real result and invitation/payment/save status.
6. End with a short recap and the CateringMS logo.

Keep all claims tied to captured behavior. If the final state is unverified, label it in both the narration and closing card. Keep loading screens and unrelated customer data out of the edit.

## Configuration

Copy `menu-and-roles.json` for the next topic.

Set the episode's `title`, `subtitle`, `section`, `workflow`, `tenantLabel`, `openingSteps` and `closingSteps` in the configuration. These control the presentation copy without changing the renderer. Use up to three short labels for each opening/closing overview. Set a distinct `work` directory and `output` path for each new episode. The current topic has nine guided steps.

Each scene contains:

- `source`, `start`, `end`: the real recording and the exact usable range, in seconds.
- `heading`, `route`, `hint`: the action name, navigation path and short instruction.
- `focus`: `[x, y, width, height]` in the original 1440 x 900 recording. The renderer dims the surrounding screen and outlines this area.
- `narration`: plain language describing only the visible action and verified result.
- `type: "card"`: a branded opening or closing instead of a recording.

Use the existing logo. Match tenant colors in the app. Keep the CateringMS presentation frame, light guidance panel and logo accents consistent across the series. Keep text neutral and readable. Avoid covering fields with callouts.

## Shared series defaults

`brand-defaults.json` is the source of truth for every episode. Both the narration generator and the renderer load it automatically. Keep shared choices here instead of repeating them in each episode configuration.

- Voice: `en-US-JennyNeural`, an American English female voice, at normal speed. Use this voice for future videos unless the user requests another one.
- Logo colors: green `#4BB102`, yellow `#FBD301`, orange `#FD5000`, dark ink `#01191D`, sampled from opaque pixels in the CateringMS logo.
- Right guidance panel: pale green `#F6FAEF`, dark readable text, a soft yellow action box, and small logo-color accents. Avoid returning to a dark right panel.
- Narration: consistent volume normalized to -16 LUFS in the finished MP4.

An episode may override shared settings explicitly. Regenerate narration after changing the voice, speed, pitch or volume. The renderer verifies those settings against the saved audio timing so a previous voice cannot be reused accidentally.

## Build

The shared `logoMotion` settings enable a reusable four-second logo reveal at both ends of every rendered tutorial. `logo-motion.mjs` animates the original CateringMS ring and wordmark on a light background with green, yellow and orange glows. It includes a quiet, original air-and-chime sound. The standalone logo MP4 is exported to `logoMotion.output`; it can also be built with `node video-templates/cateringms-tutorial/logo-motion.mjs`. Set `logoMotion.enabled` to `false` in an episode to omit the intro and outro. The renderer caches the asset and rebuilds it when the artwork, palette or animation settings change.

From the project root:

```powershell
python video-templates/cateringms-tutorial/voice.py video-templates/cateringms-tutorial/menu-and-roles.json
node video-templates/cateringms-tutorial/render.mjs video-templates/cateringms-tutorial/menu-and-roles.json
```

`FFMPEG_PATH` can override the encoder location. Temporary narration, scenes and timing stay under `tmp/cateringms-video-work/guided-template`. Only the finished MP4 is written to the delivery folder.

The renderer uses the installed `sharp` package and FFmpeg (discovered through Python's `imageio_ffmpeg` package). Narration uses `edge_tts` and requires a working connection. Keep screen recordings moving for the full narration. Choose a real capture range at least as long as its spoken line, or shorten the narration. Re-record a longer real action when needed; do not leave the voice continuing over a frozen frame. Avoid including a loading frame at the end of a selected range. The finished MP4 is 1920 x 1080, 25 fps, H.264/AAC, with voice loudness normalized to -16 LUFS.

Generate layout previews before rendering:

```powershell
node video-templates/cateringms-tutorial/render.mjs video-templates/cateringms-tutorial/menu-and-roles.json --preview
```

Previews, the scene timing manifest and the encoder work files stay in the work directory. `previewAt` can optionally specify a representative source timestamp for a scene. `focus` uses the original 1440 x 900 capture coordinates. Re-run `voice.py` whenever the narration changes; the renderer checks the narration text against the timing file.

## Saved video references

See `references.json` for verified reference links and visual observations. [Dig Insights Video by Elegant Seagulls](https://dribbble.com/shots/27739737-Dig-Insights-Video) was opened in Chrome and its embedded video playback was verified on November 28, 2026. Use its typography, collage composition and animated concept presentation as inspiration when developing future treatments, while retaining the CateringMS brand and narration defaults. The reference link is saved; its media file has not been downloaded.

## Review before delivery

For module storytelling, also see the Timeframe reference in `references.json`: present the task, reveal the active control, explain the input or decision, and show the outcome. Keep each information reveal tied to visible product behavior. Playback and selected module/text frames were inspected in Chrome. Useful patterns include one rounded module panel, a prominent cursor cue, short text interludes and a light canvas.

Check a sidebar highlight, a form highlight, the opening and ending logo, narration timing, and the actual final state. Keep the introduction video. Never mark a pending operation as complete. Use the same template for later chapters, with fresh recordings and topic-specific narration.

Episode 1 now includes all 13 roles and their use cases, invitation preparation, and an unsaved preview of adding Kitchen Team to an existing Driver and selecting a primary portal. Work files: `tmp/cateringms-video-work/episode-01-all-roles`. Optional `totalSteps` preserves the series step counter when rendering one replacement scene.

Use optional scene `durationSeconds` when a real operation needs longer than the spoken instruction. Keep enough source footage for the entire scene and show the actual result before cutting.

Narration timing now includes per-word `words` boundaries. Pace recorded field actions using those cues and inspect the rendered frames at each named control. Scene `playbackRate` adjusts screen footage only; audit source coverage after dividing the selected range by that rate.

Before each recording, verify the Training Kitchen palette has loaded (`--brand-primary: #3B82F6`, secondary `#10B981`). Any capture-only mutation guard must allow read-only branding RPC requests. Orange fallback captures must not be mixed into this series.

Expanded teaching cards use `type: "card", layout: "lesson"` with three `lessonPoints`. These explain purpose, decisions and handoffs without extending or freezing a real screen recording. Narration caching preserves previously verified action audio when text and voice settings match.

Expanded teaching cards use `type: "card", layout: "lesson"` with three `lessonPoints`. These explain purpose, decisions and handoffs without extending or freezing a real screen recording. Narration caching preserves previously verified action audio when text and voice settings match.
