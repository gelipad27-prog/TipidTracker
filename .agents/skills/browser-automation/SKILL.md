---
name: browser-automation
description: >-
  Guides Playwright persistent-profile browsing, Philippine Peso price extraction,
  cropped PNG screenshot proof capture, and graceful CAPTCHA/login handling for
  Shopee PH, Lazada PH, and TikTok Shop PH. Use when modifying tracker.js,
  debugging CSS price selectors, or capturing screenshot proofs.
---

# Browser Automation (Playwright PH E-Commerce)

Use this skill when building or maintaining Playwright price checks and screenshot proof captures for **Shopee PH**, **Lazada PH**, and **TikTok Shop PH**.

## Core Standards

1. **Persistent Profile & PH Locale**
   - Launch Chromium via `chromium.launchPersistentContext('./browser-data', ...)` with `locale: 'en-PH'`, `timezoneId: 'Asia/Manila'`, and viewport `1280x860`.
   - Never commit `./browser-data/` to Git.

2. **Polite Timing & Scope**
   - Keep watchlist small and reliable (1–3 active products per platform during initial rollout).
   - Wait a randomized `15–45s` delay (`MIN_DELAY_MS`–`MAX_DELAY_MS`) between consecutive product checks.

3. **Selector Strategy & Price Parsing**
   - Check `item.selector_hint` first when present, then platform-specific selectors, then above-the-fold `₱` DOM fallback, then JSON-LD/meta tags.
   - Always ignore struck-through original prices (`<del>`, `<s>`, `text-decoration: line-through`).
   - For price ranges (e.g., `₱499 - ₱899`), record the lowest valid PHP amount.

4. **Cropped Screenshot Proofs**
   - Save proofs atomically to `public/proofs/{id}.png` (write `.tmp.png`, then rename).
   - Crop around the detected price element (`~960x560`, clamped to viewport) so the product name, visual context, and live `₱` price are clearly readable on mobile Facebook feeds.

5. **Graceful Handling of Gates & Errors**
   - Never bypass CAPTCHAs or login walls.
   - In `--headed` mode, pause and allow the user to sign in or verify manually.
   - In headless/scheduled runs, log to `logs/{platform}.log`, set status (`skipped_login`, `skipped_captcha`, `error`), preserve previous valid price history, and continue to the next item.
