---
name: fb-price-drop-poster
description: >-
  Runs the TipidTracker verified price-drop workflow for Shopee PH, Lazada PH,
  and TikTok Shop PH and publishes cropped screenshot proofs with natural Taglish
  captions and affiliate links exclusively to the configured Facebook Page via
  Meta Graph API (/{FB_PAGE_ID}/photos). Use when testing, running, or debugging
  Facebook Page price-drop posts, dry-run verifications, or post logs.
---

# Facebook Page Price-Drop Poster (`fb-price-drop-poster`)

Core publishing workflow for **TipidTracker**. **Facebook Page ONLY** — no Telegram bots, tokens, or logic.

## Prerequisites & Guardrails

- **Secrets:** Read `FB_PAGE_ID`, `FB_PAGE_ACCESS_TOKEN`, and `FB_GRAPH_VERSION` (default `v22.0`) strictly from local `.env`. Confirm `.env` is ignored by `.gitignore`.
- **Focused Watchlist:** Start with 1–3 products per platform (`shopee`, `lazada`, `tiktok` — e.g., POCO X8, Orashare power banks, Anker/Philips accessories) in `watchlist.json`.
- **Verified Drop Logic:** Compare each live price against `target_price`, `previous_price`, and `all_time_low` in `public/data/prices.json`. Capture a cropped PNG proof (`public/proofs/{id}.png`) before posting.
- **Humanized Copy:** Follow `.agents/skills/humanizer/SKILL.md` for natural, trustworthy Taglish captions.
- **Opt-In Video Only:** This skill publishes **photo + screenshot proof** by default. Only invoke `.agents/skills/deal-video-maker/SKILL.md` when `--with-video` is explicitly passed.

## Scripts

- Dry-run & safety audit (run this BEFORE scheduling or live posting):
  - [dry-run.js](./scripts/dry-run.js)
  - Command: `npm run dry-run` (or `node .agents/skills/fb-price-drop-poster/scripts/dry-run.js`)
- Standalone Facebook Page photo poster & Taglish caption builder:
  - [post-price-drop.js](./scripts/post-price-drop.js)
  - Dry-run single post preview: `node .agents/skills/fb-price-drop-poster/scripts/post-price-drop.js --dry-run`
  - Live post for a verified item from `prices.json`: `node .agents/skills/fb-price-drop-poster/scripts/post-price-drop.js --item <id>`

## Workflow Steps

1. **Dry-Run Verification (Pre-Schedule)**
   ```powershell
   npm run dry-run
   ```
   Confirms: zero Telegram code, `.env` git-ignored, valid `FB_PAGE_ID` / `FB_PAGE_ACCESS_TOKEN`, watchlist counts (1–3/platform), Taglish caption formatting, and Graph API `/{FB_PAGE_ID}/photos` payload shape without publishing.
2. **Track Prices & Capture Cropped Screenshot Proofs**
   - First-time login/session warm-up: `node tracker.js --headed --limit 1`
   - Normal scheduled run: `node tracker.js` (also supports `--dry-run` to skip live FB posts)
3. **Publish Verified Price Drop to Facebook Page**
   - Endpoint: `POST https://graph.facebook.com/{FB_GRAPH_VERSION}/{FB_PAGE_ID}/photos`
   - Multipart fields: `source` (cropped PNG proof), `caption` (natural Taglish + affiliate link or first-comment cue), `published=true`, `access_token`.
   - If `FB_LINK_IN_COMMENT=true`, automatically posts the affiliate link to `POST /{post_id}/comments`.
4. **Inspect Logs**
   - Check `logs/fb-posts.log` for every attempt (`status`, `item_id`, `id`, `post_id`, PHT `timestamp`, and any Graph API `error`).
   - Check per-site scrape logs in `logs/shopee.log`, `logs/lazada.log`, and `logs/tiktok.log`.
5. **Schedule on Windows**
   - Once dry-run and `--headed` test pass, `run.bat` is scheduled every 6 hours via Windows Task Scheduler (`PHPriceTracker`).
