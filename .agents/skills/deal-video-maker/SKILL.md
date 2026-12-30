---
name: deal-video-maker
description: >-
  Future-ready opt-in skeleton skill for rendering 9:16 vertical (1080x1920)
  price-drop video clips (Facebook Reels / TikTok / Shorts) using
  heygen-com/hyperframes HTML composition patterns. ONLY activate when the user
  explicitly requests video generation or passes the --with-video flag; never
  alter or block the default fb-price-drop-poster photo/screenshot workflow.
---

# Deal Video Maker (Future-Ready Opt-In Extension)

> **STRICT OPT-IN GUARD:** This skill is a future-ready skeleton. It MUST ONLY run when explicitly triggered via `--with-video` (or a direct user request to render a video clip). The default `fb-price-drop-poster` photo + cropped screenshot proof workflow MUST remain fast, independent, and untouched.

## Architecture (`heygen-com/hyperframes` 9:16 Pattern)

This extension follows `heygen-com/hyperframes` declarative HTML/CSS + GSAP timeline composition conventions:

- **Aspect Ratio / Canvas:** `1080 × 1920` (9:16 vertical) declared on the root container via:
  - `data-composition-id="root"`
  - `data-width="1080"`
  - `data-height="1920"`
  - `data-duration="9"` (8–10 second punchy price-drop Reel)
- **Timed Clips:** Scene layers use `class="clip"` with `data-start`, `data-duration`, and `data-track-index`.
- **Safe Zones:** Keep product title, `₱` price drop callout, and screenshot proof inside vertical Reels safe margins (top `>= 220px`, bottom `>= 360px`, sides `>= 72px`).
- **Starter Template:** [price-drop-9x16.html](./templates/price-drop-9x16.html)

## Git Hygiene (Never Commit Rendered Videos)

All video renders MUST write into `rendered-videos/` (already listed alongside `videos/`, `*.mp4`, `*.mov`, and `*.webm` in `.gitignore`) so GitHub repositories stay lightweight and fast.

## Planned Opt-In Workflow (When `--with-video` Is Passed)

1. **Run Default Photo Proof First**
   - Always generate `public/proofs/{id}.png` and update `public/data/prices.json` first so the core photo workflow succeeds even if video rendering is skipped or fails.
2. **Hydrate the 9:16 HyperFrames Composition**
   - Populate a working copy of [price-drop-9x16.html](./templates/price-drop-9x16.html) with the verified item's name, platform badge, cropped proof PNG (`public/proofs/{id}.png`), previous vs. current `₱` price, All-Time Low badge, and PHT timestamp.
3. **Preview & Render Locally (`heygen-com/hyperframes` CLI)**
   - Interactive preview:
     ```powershell
     npx hyperframes preview
     ```
   - Draft render (fast check):
     ```powershell
     npx hyperframes render --quality draft --output rendered-videos/{id}-draft.mp4
     ```
   - Final 9:16 render (30 fps):
     ```powershell
     npx hyperframes render --fps 30 --output rendered-videos/{id}.mp4
     ```
4. **Optional Facebook Reels Upload (Future Phase)**
   - Upload `rendered-videos/{id}.mp4` via Meta Graph API Reels endpoint (`/{FB_PAGE_ID}/video_reels`) with a humanized Taglish caption from `.agents/skills/humanizer/SKILL.md`.
   - Log `video_id`, timestamps, and errors to `logs/fb-posts.log`.
