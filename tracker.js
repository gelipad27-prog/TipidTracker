'use strict';

require('dotenv').config();

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { execFile } = require('child_process');
const { chromium } = require('playwright');
const {
  evaluatePriceDrop,
  getSaleEventInfo,
  postPhotoToFacebookPage,
} = require('./.agents/skills/fb-price-drop-poster/scripts/post-price-drop');

const ROOT_DIR = __dirname;
const WATCHLIST_PATH = path.join(ROOT_DIR, 'watchlist.json');
const DATA_DIR = path.join(ROOT_DIR, 'public', 'data');
const PRICES_PATH = path.join(DATA_DIR, 'prices.json');
const PROOFS_DIR = path.join(ROOT_DIR, 'public', 'proofs');
const LOGS_DIR = path.join(ROOT_DIR, 'logs');

const MIN_DELAY_MS = Math.max(0, Number(process.env.MIN_DELAY_MS) || 15000);
const MAX_DELAY_MS = Math.max(MIN_DELAY_MS, Number(process.env.MAX_DELAY_MS) || 45000);
const ALERT_COOLDOWN_HOURS = Number(process.env.ALERT_COOLDOWN_HOURS) || 12;
const SALE_DAY_COOLDOWN_HOURS = Number(process.env.SALE_DAY_COOLDOWN_HOURS) || 2;
const MAX_FB_POSTS_PER_RUN = Math.max(1, Number(process.env.MAX_FB_POSTS_PER_RUN) || 5);
const WINDOWS_DESKTOP_ALERT = String(process.env.WINDOWS_DESKTOP_ALERT || 'true').toLowerCase() === 'true';
const BROWSER_DATA_DIR = path.resolve(ROOT_DIR, process.env.BROWSER_DATA_DIR || './browser-data');
const SALE_ALERTS_LOG = path.join(LOGS_DIR, 'sale-alerts.log');

const PLATFORM_META = {
  shopee: { label: 'Shopee PH', color: '#ee4d2d', hashtag: '#ShopeePH' },
  lazada: { label: 'Lazada PH', color: '#0f146d', hashtag: '#LazadaPH' },
  tiktok: { label: 'TikTok Shop PH', color: '#fe2c55', hashtag: '#TikTokShopPH' },
};

const PLATFORM_SELECTORS = {
  shopee: [
    '.IZPeQz',
    '.G27FPf',
    '[data-testid="pdp-price"]',
    '.pqTWkA',
    '.pmmxKx',
    '.flex.items-center .IZPeQz',
    'div[class*="price"] span',
  ],
  lazada: [
    '.pdp-v2-product-price-content-salePrice-amount',
    '.pdp-v2-product-price-content-salePrice',
    '.pdp-price_type_normal',
    '.pdp-price_size_xl',
    '.pdp-product-price .pdp-price',
    '.pdp-price',
    '[data-spm="price"]',
    '.origin-block .pdp-price',
  ],
  tiktok: [
    '[data-e2e="pdp-price"]',
    '[data-testid="pdp-price"]',
    '[class*="price-w1xVRw"]',
    '[class*="pdp-price"]',
    '[class*="Price"] span',
    'span[class*="price"]',
  ],
};

function parseCliArgs(argv) {
  const args = {
    headed: process.env.HEADED === 'true',
    item: null,
    platform: null,
    limit: null,
    noDelay: false,
    dryRun: false,
    withVideo: false,
    saleMode: false,
    scheduled: false,
    force: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--headed') args.headed = true;
    else if (arg === '--headless') args.headed = false;
    else if (arg === '--no-delay') args.noDelay = true;
    else if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--with-video') args.withVideo = true;
    else if (arg === '--sale-mode') args.saleMode = true;
    else if (arg === '--scheduled') args.scheduled = true;
    else if (arg === '--force') args.force = true;
    else if (arg === '--item' && argv[i + 1]) args.item = argv[++i];
    else if (arg === '--platform' && argv[i + 1]) args.platform = argv[++i].toLowerCase();
    else if (arg === '--limit' && argv[i + 1]) args.limit = Math.max(1, parseInt(argv[++i], 10) || 1);
  }
  return args;
}

function sendWindowsDesktopAlert(title, message) {
  if (!WINDOWS_DESKTOP_ALERT || process.platform !== 'win32') return;
  const safeTitle = String(title || 'TipidTracker Sale Alert').replace(/'/g, "''").slice(0, 80);
  const safeMsg = String(message || '').replace(/'/g, "''").slice(0, 200);
  const psScript = `Add-Type -AssemblyName System.Windows.Forms; $n = New-Object System.Windows.Forms.NotifyIcon; $n.Icon = [System.Drawing.SystemIcons]::Information; $n.Visible = $true; $n.ShowBalloonTip(7000, '${safeTitle}', '${safeMsg}', [System.Windows.Forms.ToolTipIcon]::Info); Start-Sleep -Seconds 8; $n.Dispose()`;
  try {
    const child = execFile('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psScript], {
      windowsHide: true,
    });
    child.unref();
  } catch (_) {
    // Non-fatal: desktop notification is best-effort
  }
}

function logRealSaleAlert(item, record, dropInfo, saleInfo) {
  const entry = {
    timestamp: getPhTimestampIso(),
    sale_event: saleInfo.label || 'Normal Day',
    item_id: item.id,
    name: item.name,
    platform: item.platform,
    current_price: record.current_price,
    previous_price: record.previous_price,
    all_time_low: record.all_time_low,
    avg_30d: dropInfo.avg30d || null,
    pct_below_avg: dropInfo.pctBelowAvg || 0,
    is_flash_drop: Boolean(dropInfo.isFlashDrop),
    hit_target: Boolean(dropInfo.hitTarget),
  };
  try {
    fs.appendFileSync(SALE_ALERTS_LOG, JSON.stringify(entry) + '\n', 'utf8');
  } catch (_) {
    // ignore
  }
  const badge = saleInfo.isSaleDay ? `[${saleInfo.label}]` : '[REAL SALE]';
  sendWindowsDesktopAlert(
    `TipidTracker ${badge}`,
    `${item.name} -> ${formatPhp(record.current_price)} (${item.platform.toUpperCase()})`
  );
}

function ensureDirectories() {
  for (const dir of [DATA_DIR, PROOFS_DIR, LOGS_DIR, BROWSER_DATA_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function getPhTimestampIso(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = map.hour === '24' ? '00' : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}:${map.second}+08:00`;
}

function formatPhReadable(date = new Date()) {
  return (
    new Intl.DateTimeFormat('en-PH', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date) + ' PHT'
  );
}

function formatPhp(amount) {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return 'N/A';
  return (
    '₱' +
    amount.toLocaleString('en-PH', {
      minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    })
  );
}

function logEvent(platform, level, message) {
  const ts = getPhTimestampIso();
  const site = (platform || 'general').toLowerCase();
  const line = `[${ts}] [${level.toUpperCase()}] [${site}] ${message}`;
  console.log(line);

  try {
    fs.appendFileSync(path.join(LOGS_DIR, 'tracker.log'), line + '\n', 'utf8');
    if (['shopee', 'lazada', 'tiktok'].includes(site)) {
      fs.appendFileSync(path.join(LOGS_DIR, `${site}.log`), line + '\n', 'utf8');
    }
  } catch (err) {
    console.error(`[LOG ERROR] Failed to write log file: ${err.message}`);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelayMs() {
  return Math.floor(Math.random() * (MAX_DELAY_MS - MIN_DELAY_MS + 1)) + MIN_DELAY_MS;
}

function promptUser(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve((answer || '').trim());
    });
  });
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    logEvent('general', 'warn', `Failed to read ${path.basename(filePath)}: ${err.message}`);
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  const payload = JSON.stringify(data, null, 2) + '\n';
  fs.writeFileSync(tmpPath, payload, 'utf8');

  try {
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    // Windows fallback if destination is transiently locked
    fs.copyFileSync(tmpPath, filePath);
    try {
      fs.unlinkSync(tmpPath);
    } catch (_) {
      // ignore cleanup error
    }
  }
}

function parsePhpPrice(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const cleaned = rawText.replace(/\s+/g, ' ').trim();

  // Match all currency-like numbers (handles ranges like "₱499 - ₱899" by taking the lowest valid price)
  const currencyMatches = [...cleaned.matchAll(/(?:₱|PHP|Php|P)\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.([0-9]{1,2}))?/g)];
  const candidates = [];

  for (const m of currencyMatches) {
    const whole = m[1].replace(/,/g, '');
    const frac = m[2] ? `.${m[2]}` : '';
    const num = Number(`${whole}${frac}`);
    if (Number.isFinite(num) && num >= 1 && num <= 5000000) {
      candidates.push(num);
    }
  }

  if (candidates.length > 0) {
    return Math.min(...candidates);
  }

  // Fallback for pure numeric selector values (e.g. from JSON-LD or price-only span)
  const numMatches = [...cleaned.matchAll(/([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.([0-9]{1,2}))?/g)];
  for (const m of numMatches) {
    const whole = m[1].replace(/,/g, '');
    const frac = m[2] ? `.${m[2]}` : '';
    const num = Number(`${whole}${frac}`);
    if (Number.isFinite(num) && num >= 1 && num <= 5000000) {
      candidates.push(num);
    }
  }

  return candidates.length > 0 ? Math.min(...candidates) : null;
}

async function detectGateOrBlock(page, platform) {
  const url = page.url().toLowerCase();
  const title = (await page.title().catch(() => '')).toLowerCase();

  const bodySnippet = await page
    .evaluate(() => {
      const text = document.body ? document.body.innerText : '';
      return text.slice(0, 2500);
    })
    .catch(() => '');
  const lowerBody = bodySnippet.toLowerCase();

  // Check CAPTCHA / anti-bot challenge pages (never bypass — report and skip gracefully)
  const captchaUrlPatterns = ['captcha', 'verify', 'punish', 'sec.lazada', 'challenge', 'baxia', 'verifycenter'];
  const captchaTextPatterns = [
    'slide to verify',
    'drag the slider',
    'verify you are human',
    'security verification',
    'please complete the security check',
    'unusual traffic',
    'captcha',
    'verify to continue',
    'robot check',
  ];

  if (captchaUrlPatterns.some((p) => url.includes(p)) || captchaTextPatterns.some((p) => lowerBody.includes(p))) {
    return { blocked: true, type: 'skipped_captcha', reason: `CAPTCHA/verification wall detected (${url})` };
  }

  // Check Login wall pages
  const loginUrlPatterns = ['/buyer/login', '/user/login', 'member.lazada', '/account/login', 'passport'];
  const loginTextPatterns = [
    'log in to shopee',
    'sign in to continue',
    'login with qr',
    'please log in to view',
  ];

  if (
    loginUrlPatterns.some((p) => url.includes(p)) ||
    (title.includes('login') && !url.includes('/product')) ||
    loginTextPatterns.some((p) => lowerBody.includes(p))
  ) {
    return { blocked: true, type: 'skipped_login', reason: `Login wall detected (${url})` };
  }

  // Check obvious 404 / unavailable page
  if (
    lowerBody.includes('product not found') ||
    lowerBody.includes('this product does not exist') ||
    lowerBody.includes('sorry! this page is not available')
  ) {
    return { blocked: true, type: 'error', reason: `Product unavailable or removed (${platform})` };
  }

  return { blocked: false };
}

async function extractPriceFromPage(page, item) {
  const platform = (item.platform || '').toLowerCase();
  const selectors = [];
  if (item.selector_hint && item.selector_hint.trim()) {
    selectors.push(item.selector_hint.trim());
  }
  if (PLATFORM_SELECTORS[platform]) {
    selectors.push(...PLATFORM_SELECTORS[platform]);
  }

  // 1. Try explicit & platform selectors
  for (const selector of selectors) {
    try {
      const locator = page.locator(selector);
      const count = Math.min(await locator.count(), 5);
      for (let i = 0; i < count; i++) {
        const el = locator.nth(i);
        const visible = await el.isVisible().catch(() => false);
        if (!visible) continue;

        const isStruck = await el
          .evaluate((node) => {
            const style = window.getComputedStyle(node);
            const tag = node.tagName.toLowerCase();
            return (
              tag === 'del' ||
              tag === 's' ||
              style.textDecorationLine.includes('line-through') ||
              !!node.closest('del, s')
            );
          })
          .catch(() => false);

        if (isStruck) continue;

        const text = (await el.innerText().catch(() => '')).trim();
        const price = parsePhpPrice(text);
        if (price !== null) {
          const box = await el.boundingBox().catch(() => null);
          return { price, rawText: text, selector, box };
        }
      }
    } catch (_) {
      // Try next selector
    }
  }

  // 2. Fallback: scan prominent visible ₱ price elements in upper page
  const domFallback = await page
    .evaluate(() => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
      const candidates = [];
      let node;
      while ((node = walker.nextNode())) {
        if (node.children.length > 3) continue;
        const text = (node.innerText || '').trim();
        if (!text || text.length > 40 || !text.includes('₱')) continue;

        const style = window.getComputedStyle(node);
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          style.textDecorationLine.includes('line-through') ||
          node.closest('del, s')
        ) {
          continue;
        }

        const rect = node.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0 || rect.top < 0 || rect.top > 900) continue;

        const fontSize = parseFloat(style.fontSize) || 12;
        candidates.push({
          text,
          fontSize,
          box: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        });
      }

      candidates.sort((a, b) => b.fontSize - a.fontSize || a.box.y - b.box.y);
      return candidates[0] || null;
    })
    .catch(() => null);

  if (domFallback) {
    const price = parsePhpPrice(domFallback.text);
    if (price !== null) {
      return {
        price,
        rawText: domFallback.text,
        selector: 'dom-peso-fallback',
        box: domFallback.box,
      };
    }
  }

  // 3. Fallback: JSON-LD or meta tags
  const metaFallback = await page
    .evaluate(() => {
      const scripts = [...document.querySelectorAll('script[type="application/ld+json"]')];
      for (const s of scripts) {
        try {
          const parsed = JSON.parse(s.textContent || '{}');
          const nodes = Array.isArray(parsed) ? parsed : [parsed];
          for (const n of nodes) {
            const offers = n && n.offers ? (Array.isArray(n.offers) ? n.offers[0] : n.offers) : null;
            const rawPrice = offers && (offers.price ?? offers.lowPrice);
            if (rawPrice !== undefined && rawPrice !== null && String(rawPrice).trim() !== '') {
              return { text: String(rawPrice), source: 'json-ld' };
            }
          }
        } catch (_) {
          // ignore invalid json-ld
        }
      }

      const meta =
        document.querySelector('meta[property="product:price:amount"]') ||
        document.querySelector('meta[property="og:price:amount"]');
      if (meta && meta.content) {
        return { text: meta.content, source: 'meta-price' };
      }
      return null;
    })
    .catch(() => null);

  if (metaFallback) {
    const price = parsePhpPrice(metaFallback.text);
    if (price !== null) {
      return {
        price,
        rawText: metaFallback.text,
        selector: metaFallback.source,
        box: null,
      };
    }
  }

  return null;
}

async function captureCroppedProof(page, itemId, priceBox) {
  const viewport = page.viewportSize() || { width: 1280, height: 860 };
  const targetPath = path.join(PROOFS_DIR, `${itemId}.png`);
  const tmpPath = path.join(PROOFS_DIR, `${itemId}.tmp.png`);

  let clip;
  if (priceBox && priceBox.width > 0 && priceBox.height > 0) {
    // Capture a clean product + price proof region around the detected price element
    const desiredWidth = Math.min(viewport.width, 960);
    const desiredHeight = Math.min(viewport.height, 560);
    const centerX = priceBox.x + priceBox.width / 2;
    const centerY = priceBox.y + priceBox.height / 2;

    const x = Math.max(0, Math.min(viewport.width - desiredWidth, Math.round(centerX - desiredWidth * 0.62)));
    const y = Math.max(0, Math.min(viewport.height - desiredHeight, Math.round(centerY - desiredHeight * 0.45)));

    clip = {
      x,
      y,
      width: Math.max(200, Math.min(desiredWidth, viewport.width - x)),
      height: Math.max(200, Math.min(desiredHeight, viewport.height - y)),
    };
  } else {
    // Top-fold cropped fallback
    clip = {
      x: 0,
      y: 0,
      width: Math.min(1280, viewport.width),
      height: Math.min(720, viewport.height),
    };
  }

  await page.screenshot({ path: tmpPath, clip, type: 'png' });

  try {
    fs.renameSync(tmpPath, targetPath);
  } catch (_) {
    fs.copyFileSync(tmpPath, targetPath);
    try {
      fs.unlinkSync(tmpPath);
    } catch (__) {
      // ignore
    }
  }

  return `proofs/${itemId}.png`;
}

function shouldPostFacebookAlert(record, dropInfo, isSaleMode) {
  if (!dropInfo || !dropInfo.isDrop) return false;
  const currentPrice = record.current_price;

  if (!record.last_alerted_at) return true;

  // Always post immediately if price dropped even lower than the last posted price
  if (typeof record.last_alerted_price === 'number' && currentPrice < record.last_alerted_price) {
    return true;
  }

  const lastAlertMs = Date.parse(record.last_alerted_at);
  if (!Number.isFinite(lastAlertMs)) return true;

  // Shorter cooldown during Sweldo / 1.1 / 2.2 Sale Days (default 2h vs 12h normal)
  const cooldownHours = isSaleMode ? SALE_DAY_COOLDOWN_HOURS : ALERT_COOLDOWN_HOURS;
  const cooldownMs = cooldownHours * 60 * 60 * 1000;
  return Date.now() - lastAlertMs >= cooldownMs;
}

async function postToFacebookPage(item, record, proofFilePath, options = {}) {
  const res = await postPhotoToFacebookPage(item, record, proofFilePath, { dryRun: Boolean(options.dryRun) });
  if (!res.ok) {
    logEvent(item.platform, 'error', `Facebook Page post failed for ${item.id}: ${res.error}`);
    return false;
  }
  if (res.dryRun) {
    logEvent(item.platform, 'info', `[DRY-RUN] Simulated Facebook Page photo post for ${item.id} (${formatPhp(record.current_price)}).`);
    return false;
  }
  logEvent(
    item.platform,
    'info',
    `Facebook Page photo posted for ${item.id} (${formatPhp(record.current_price)}) — id=${res.id} post_id=${res.post_id}`
  );
  if (options.withVideo) {
    logEvent(
      item.platform,
      'info',
      `[--with-video] Opt-in deal-video-maker hook ready for ${item.id} (see .agents/skills/deal-video-maker/SKILL.md).`
    );
  }
  return true;
}

async function processItem(page, item, existingRecord, runOpts) {
  const isHeaded = Boolean(runOpts && runOpts.headed);
  const platform = (item.platform || 'unknown').toLowerCase();
  const checkedAt = getPhTimestampIso();

  const record = {
    id: item.id,
    group_id: item.group_id || null,
    name: item.name,
    platform,
    url: item.url,
    affiliate_url: item.affiliate_url || item.url,
    compare_links: item.compare_links || null,
    target_price: Number(item.target_price),
    currency: 'PHP',
    current_price: existingRecord ? existingRecord.current_price : null,
    previous_price: existingRecord ? existingRecord.previous_price : null,
    all_time_low: existingRecord ? existingRecord.all_time_low : null,
    all_time_high: existingRecord ? existingRecord.all_time_high : null,
    is_all_time_low: existingRecord ? Boolean(existingRecord.is_all_time_low) : false,
    proof_image: existingRecord ? existingRecord.proof_image : null,
    status: existingRecord ? existingRecord.status : 'pending',
    last_error: null,
    last_checked: checkedAt,
    last_ok_at: existingRecord ? existingRecord.last_ok_at : null,
    last_alerted_at: existingRecord ? existingRecord.last_alerted_at : null,
    last_alerted_price: existingRecord ? existingRecord.last_alerted_price : null,
    history: Array.isArray(existingRecord && existingRecord.history) ? [...existingRecord.history] : [],
  };

  logEvent(platform, 'info', `Checking [${item.id}] ${item.name} -> ${item.url}`);

  try {
    await page.goto(item.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    await sleep(3000);

    let gate = await detectGateOrBlock(page, platform);

    // In --headed mode, give the user a chance to manually log in or complete verification
    if (gate.blocked && isHeaded && (gate.type === 'skipped_login' || gate.type === 'skipped_captcha')) {
      logEvent(platform, 'warn', `${gate.reason}`);
      console.log('\n================================================================');
      console.log(`⚠️  Action needed in browser for [${item.id}] (${platform.toUpperCase()}):`);
      console.log(`    ${gate.reason}`);
      console.log('    Please log in or complete verification in the open Chromium window.');
      console.log('================================================================');
      const answer = await promptUser("Press ENTER once the product page is visible (or type 'skip' + ENTER): ");
      if (answer.toLowerCase() !== 'skip') {
        if (!page.url().includes(new URL(item.url).pathname.slice(0, 15))) {
          await page.goto(item.url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
        }
        await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
        await sleep(3000);
        gate = await detectGateOrBlock(page, platform);
      }
    }

    if (gate.blocked) {
      record.status = gate.type;
      record.last_error = gate.reason;
      logEvent(platform, 'warn', `Gracefully skipped [${item.id}]: ${gate.reason}`);
      return record;
    }

    const extracted = await extractPriceFromPage(page, item);
    if (!extracted) {
      record.status = 'error';
      record.last_error = 'Could not locate price element on page (consider adding selector_hint)';
      logEvent(platform, 'error', `Price not found for [${item.id}]. Page title: "${await page.title().catch(() => '')}"`);
      return record;
    }

    const proofRelPath = await captureCroppedProof(page, item.id, extracted.box);
    const proofAbsPath = path.join(ROOT_DIR, 'public', proofRelPath);

    const newPrice = extracted.price;
    const prevPrice = record.current_price;

    if (typeof prevPrice === 'number' && prevPrice !== newPrice) {
      record.previous_price = prevPrice;
    }

    record.current_price = newPrice;
    record.all_time_low =
      typeof record.all_time_low === 'number' ? Math.min(record.all_time_low, newPrice) : newPrice;
    record.all_time_high =
      typeof record.all_time_high === 'number' ? Math.max(record.all_time_high, newPrice) : newPrice;
    record.is_all_time_low = newPrice <= record.all_time_low;
    record.proof_image = proofRelPath;
    record.status = 'ok';
    record.last_error = null;
    record.last_ok_at = checkedAt;

    record.history.push({ timestamp: checkedAt, price: newPrice });
    if (record.history.length > 365) {
      record.history = record.history.slice(-365);
    }

    logEvent(
      platform,
      'info',
      `OK [${item.id}] price=${formatPhp(newPrice)} target=${formatPhp(record.target_price)} atl=${formatPhp(
        record.all_time_low
      )} selector="${extracted.selector}" proof=${proofRelPath}`
    );

    const dropInfo = evaluatePriceDrop(record);
    if (dropInfo.isDrop) {
      logRealSaleAlert(item, record, dropInfo, runOpts.saleInfo);
    }

    if (shouldPostFacebookAlert(record, dropInfo, runOpts.isSaleMode)) {
      if (runOpts.fbPostsSentThisRun >= MAX_FB_POSTS_PER_RUN) {
        logEvent(
          platform,
          'warn',
          `Safe rate-limit cap reached (${MAX_FB_POSTS_PER_RUN} FB posts/run) — deferring ${item.id} to next cycle so Natz N Gelz stays safe from Meta spam filters.`
        );
      } else {
        if (runOpts.fbPostsSentThisRun > 0 && !runOpts.dryRun) {
          // Polite 15s spacing between consecutive FB posts during Sale bursts
          await sleep(15000);
        }
        const posted = await postToFacebookPage(item, record, proofAbsPath, runOpts);
        if (posted) {
          record.last_alerted_at = checkedAt;
          record.last_alerted_price = newPrice;
          runOpts.fbPostsSentThisRun++;
        }
      }
    }

    return record;
  } catch (err) {
    record.status = 'error';
    record.last_error = err.message.slice(0, 240);
    logEvent(platform, 'error', `Error checking [${item.id}]: ${err.message}`);
    return record;
  }
}

async function main() {
  ensureDirectories();
  const args = parseCliArgs(process.argv.slice(2));

  if (!fs.existsSync(WATCHLIST_PATH)) {
    logEvent('general', 'error', 'watchlist.json not found.');
    process.exit(1);
  }

  const watchlist = readJsonSafe(WATCHLIST_PATH, []);
  if (!Array.isArray(watchlist) || watchlist.length === 0) {
    logEvent('general', 'warn', 'watchlist.json is empty.');
    return;
  }

  let targets = watchlist.filter((item) => item && item.enabled !== false);
  if (args.item) targets = targets.filter((item) => item.id === args.item);
  if (args.platform) targets = targets.filter((item) => (item.platform || '').toLowerCase() === args.platform);

  // Skip placeholder sample URLs gracefully
  const validTargets = [];
  for (const item of targets) {
    if (!item.url || item.url.includes('REPLACE_')) {
      logEvent(item.platform, 'warn', `Skipping placeholder item [${item.id}] — replace URL in watchlist.json first.`);
    } else {
      validTargets.push(item);
    }
  }

  if (args.limit) {
    targets = validTargets.slice(0, args.limit);
  } else {
    targets = validTargets;
  }

  if (targets.length === 0) {
    logEvent('general', 'warn', 'No valid enabled items to track. Update watchlist.json with real product URLs.');
    return;
  }

  const existingData = readJsonSafe(PRICES_PATH, { updated_at: null, timezone: 'Asia/Manila', items: [] });
  const saleInfo = getSaleEventInfo();
  const isSaleMode = Boolean(args.saleMode || saleInfo.isSaleDay);

  // Smart adaptive scheduler cadence:
  // Task Scheduler runs every 2 hours; on Sale Days (1.1, 2.2, Sweldo) it runs every 2h,
  // while on Normal Days it politely skips until 5.5h have passed since the last run.
  if (args.scheduled && !isSaleMode && !args.force && existingData.updated_at) {
    const hoursSinceLast = (Date.now() - Date.parse(existingData.updated_at)) / (60 * 60 * 1000);
    if (Number.isFinite(hoursSinceLast) && hoursSinceLast < 5.5) {
      logEvent(
        'general',
        'info',
        `Normal day cadence: last run was ${hoursSinceLast.toFixed(1)}h ago (<5.5h). Skipping until next 6h window (auto-switches to 2h turbo on Sweldo & double-digit sales).`
      );
      return;
    }
  }

  const runOpts = {
    ...args,
    saleInfo,
    isSaleMode,
    fbPostsSentThisRun: 0,
  };

  const recordMap = new Map();
  for (const rec of existingData.items || []) {
    if (rec && rec.id) recordMap.set(rec.id, rec);
  }

  logEvent(
    'general',
    'info',
    `Starting TipidTracker (${args.headed ? 'HEADED' : 'HEADLESS'}${isSaleMode ? ` | SALE TURBO: ${saleInfo.label || 'Manual'}` : ''}) for ${targets.length} item(s). Profile: ${BROWSER_DATA_DIR}`
  );

  let context;
  try {
    context = await chromium.launchPersistentContext(BROWSER_DATA_DIR, {
      headless: !args.headed,
      viewport: { width: 1280, height: 860 },
      locale: 'en-PH',
      timezoneId: 'Asia/Manila',
      ignoreHTTPSErrors: true,
    });

    const page = context.pages()[0] || (await context.newPage());

    for (let idx = 0; idx < targets.length; idx++) {
      const item = targets[idx];

      if (idx > 0 && !args.noDelay) {
        const delay = randomDelayMs();
        logEvent(item.platform, 'info', `Waiting ${(delay / 1000).toFixed(1)}s before next check...`);
        await sleep(delay);
      }

      const updatedRecord = await processItem(page, item, recordMap.get(item.id), runOpts);
      recordMap.set(item.id, updatedRecord);

      // Atomic write after every item so progress is never lost
      const orderedItems = [];
      const seen = new Set();
      for (const w of watchlist) {
        if (recordMap.has(w.id)) {
          orderedItems.push(recordMap.get(w.id));
          seen.add(w.id);
        }
      }
      for (const [id, rec] of recordMap.entries()) {
        if (!seen.has(id)) orderedItems.push(rec);
      }

      writeJsonAtomic(PRICES_PATH, {
        updated_at: getPhTimestampIso(),
        timezone: 'Asia/Manila',
        items: orderedItems,
      });
    }

    if (args.headed) {
      console.log('\n✅ Headed run complete. Persistent browser session saved in ./browser-data.');
    }
  } finally {
    if (context) {
      await context.close().catch(() => {});
    }
  }

  logEvent('general', 'info', 'Tracker run finished.');
}

main().catch((err) => {
  logEvent('general', 'error', `Fatal error: ${err.stack || err.message}`);
  process.exit(1);
});
