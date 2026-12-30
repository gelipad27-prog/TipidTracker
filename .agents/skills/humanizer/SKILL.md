---
name: humanizer
description: >-
  Guides natural, conversational Taglish Facebook Page captions for verified PH
  price drops so posts feel trustworthy and helpful instead of robotic or spammy.
  Use when writing, editing, or reviewing Facebook Page post captions in tracker.js
  or .agents/skills/fb-price-drop-poster/scripts/.
---

# Humanizer (Natural Taglish Deal Captions)

Use this skill whenever generating or editing captions posted to the **Natz N Gelz** Facebook Page (`TipidTracker`).

## Voice & Tone Rules

1. **Sound Like a Helpful Ka-Budol Friend, Not a Bot**
   - Write natural Pinoy Taglish: short, clear sentences with real numbers.
   - Avoid spammy all-caps walls (`!!! HURRY BUY NOW LIMITED TIME ONLY !!!`), fake urgency, or excessive emoji clutter (keep to 2–5 purposeful emojis per post).

2. **Lead With the Real Savings**
   - Open with a grounded hook referencing the actual drop (e.g., *"Bumaba presyo ng..."*, *"All-Time Low ngayon sa Shopee PH:"*, *"Sulit check — mas mababa na sa target price:"*).
   - Always include only **verified** figures from `prices.json`:
     - Current price (`₱`)
     - Comparison vs. previous price or All-Time Low (`₱`)
     - Timestamp in Philippine Time (`PHT`) so readers know when the screenshot proof was taken.

3. **Clean Structure & 3-App Compare Links**
   - Keep paragraphs breathable (1–2 lines per block) for mobile Facebook readers.
   - Include 3-platform comparison links (**Shopee PH**, **Lazada PH**, **TikTok Shop PH**) via `compare_links` when available so readers can compare prices and buy on their preferred app.
   - Respect `FB_LINK_IN_COMMENT`:
     - When `false`: include the 3-app compare block cleanly at the bottom.
     - When `true`: end with `👇 Compare links (Shopee / Lazada / TikTok Shop) nasa first comment!` and post all 3 links in the first comment.
   - Limit hashtags to 2–3 relevant tags (e.g., `#ShopeePH #TipidTracker #BudolFinds`).

4. **Honesty Check**
   - Never invent discounts, vouchers, or stock counts not verified on the page.
   - Remind readers subtly when helpful that e-commerce prices can change anytime (*"Bago magbago ulit ang presyo — verified kaninang [time] PHT"*).
