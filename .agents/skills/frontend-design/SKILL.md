---
name: frontend-design
description: >-
  Guides mobile-first static UI design for the TipidTracker GitHub Pages frontend
  (public/index.html), including Chart.js price history charts, target price lines,
  platform filter tabs, All-Time Low badges, and proof lightbox previews. Use when
  updating public/index.html or improving the GitHub Pages storefront experience.
---

# Frontend Design (TipidTracker GitHub Pages)

Use this skill when designing, updating, or polishing `public/index.html` and static assets deployed via `.github/workflows/pages.yml`.

## Design Principles

1. **Zero-Build Static Simplicity**
   - Keep `public/` 100% static so GitHub Actions deploys it directly without a bundler step.
   - Read live data from `data/prices.json` (cache-busted with `?t=`) and proof images from `proofs/{id}.png`.

2. **Mobile-First PH Shopper UX**
   - Most Facebook Page visitors click through on mobile phones — ensure cards stack cleanly to 1 column below `520px`, with large tap targets for platform filter tabs (**All**, **Shopee PH**, **Lazada PH**, **TikTok Shop PH**) and the **Check Deal** affiliate button.
   - Display Philippine Peso (`₱`) formatting (`en-PH`) and Philippine Time (`Asia/Manila`, `PHT`) timestamps everywhere.

3. **Trust & Visual Hierarchy**
   - Highlight **Current Price** prominently, paired with **Target Price** and **All-Time Low** right beside it.
   - Surface clear status badges: `🎯 Target Hit` (green) and `🏆 All-Time Low` (amber).
   - Provide an inline **Chart.js** price history graph with a dashed horizontal **Target Price** line.
   - Clicking any cropped screenshot proof must open a clean full-screen **Proof Lightbox** modal (Esc and backdrop-click dismissible).

4. **Affiliate Disclosure & Link Hygiene**
   - Link **Check Deal** buttons to `affiliate_url || url` with `target="_blank" rel="noopener noreferrer sponsored"`.
