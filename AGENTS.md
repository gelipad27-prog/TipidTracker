# TipidTracker Workspace Rules (`AGENTS.md`)

These rules apply to the entire TipidTracker workspace (Shopee PH, Lazada PH, and TikTok Shop PH price tracker + screenshot proof + Facebook Page auto-poster).

## Non-Negotiable Rules

1. **Facebook Page ONLY — No Telegram**
   - Facebook Page (`Natz N Gelz`) is the **only** alert and publishing channel.
   - Never add, reintroduce, or reference Telegram bots, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, or `sendPhoto` logic anywhere in code, `.env`, `.env.example`, workflows, or skills.
   - Publish verified price drops using the official Meta Graph API `POST https://graph.facebook.com/{FB_GRAPH_VERSION}/{FB_PAGE_ID}/photos` endpoint (default `v22.0`).

2. **Never Commit Secrets, Sessions, or Rendered Videos to GitHub**
   - `.env`, `FB_PAGE_ACCESS_TOKEN`, `browser-data/`, `logs/`, and rendered video outputs (`rendered-videos/`, `videos/`, `*.mp4`, `*.mov`, `*.webm`) MUST remain listed in `.gitignore`.
   - Never hardcode `FB_PAGE_ACCESS_TOKEN` or any API credential in source files, scripts, commits, or logs.
   - Always verify `git status` before pushing so only safe public files (`public/data/prices.json`, `public/proofs/*.png`, frontend code, configs, and skills) are committed.

3. **Respect Platform Boundaries & Graceful Failure**
   - Never attempt to bypass CAPTCHAs, anti-bot challenges, or login walls.
   - On CAPTCHA, login prompts, or site errors during headless runs, log the event to per-site logs (`logs/shopee.log`, `logs/lazada.log`, `logs/tiktok.log`) and gracefully skip the item without overwriting valid price history.
   - Keep polite randomized delays (`15–45s`) between checks and start with a focused watchlist (1–3 items per platform).

4. **Human-First Taglish Copy**
   - All Facebook Page deal captions must follow `.agents/skills/humanizer/SKILL.md`: natural, conversational Pinoy Taglish, verified numbers, clear affiliate link placement, and no spammy botspeak.

5. **Photo Workflow Is Default; Video Is Strictly Opt-In**
   - The default `fb-price-drop-poster` photo + cropped screenshot proof workflow must stay fast, reliable, and unbroken.
   - Video generation (`.agents/skills/deal-video-maker/SKILL.md`) must ONLY run when explicitly triggered with `--with-video`.

## Curated Skill Stack (Keep Minimal)

Do not dump extra generic skills into `.agents/skills/`. This workspace intentionally maintains only:
- **Helper skills (3):** `browser-automation`, `frontend-design`, `humanizer`
- **Core workflow skill (1):** `fb-price-drop-poster`
- **Future opt-in extension (1):** `deal-video-maker`
