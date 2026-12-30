'use strict';

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..', '..', '..', '..');
require('dotenv').config({ path: path.join(ROOT_DIR, '.env') });

const LOGS_DIR = path.join(ROOT_DIR, 'logs');
const FB_POSTS_LOG = path.join(LOGS_DIR, 'fb-posts.log');
const PRICES_PATH = path.join(ROOT_DIR, 'public', 'data', 'prices.json');

const PLATFORM_META = {
  shopee: { label: 'Shopee PH', emoji: '🟠', hashtag: '#ShopeePH' },
  lazada: { label: 'Lazada PH', emoji: '🔵', hashtag: '#LazadaPH' },
  tiktok: { label: 'TikTok Shop PH', emoji: '⚫', hashtag: '#TikTokShopPH' },
};

function getPhIso(date = new Date()) {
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

function appendFbPostLog(entry) {
  fs.mkdirSync(LOGS_DIR, { recursive: true });
  const record = {
    timestamp: getPhIso(),
    ...entry,
  };
  fs.appendFileSync(FB_POSTS_LOG, JSON.stringify(record) + '\n', 'utf8');
  return record;
}

function getPhDateParts(date = new Date()) {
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
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: map.hour === '24' ? 0 : Number(map.hour),
    iso: `${map.year}-${map.month}-${map.day}T${map.hour === '24' ? '00' : map.hour}:${map.minute}:${map.second}+08:00`,
  };
}

/**
 * Detects PH Mega Sales (1.1, 2.2 .. 12.12 + eve) and Sweldo / Payday Sales (14-16, 29-31).
 */
function getSaleEventInfo(date = new Date()) {
  const { month, day } = getPhDateParts(date);

  // Double-digit sales (1.1, 2.2, ..., 12.12) + eve teaser (e.g. Dec 31 -> 1.1 Sale)
  if (month === day) {
    return { isSaleDay: true, type: 'double_digit', label: `${month}.${day} Mega Sale` };
  }
  if (month === 12 && day === 31) {
    return { isSaleDay: true, type: 'double_digit_eve', label: '1.1 Sale Eve' };
  }
  if (day === month - 1 && month >= 2) {
    return { isSaleDay: true, type: 'double_digit_eve', label: `${month}.${month} Sale Eve` };
  }
  if (day === month + 1 && month <= 12) {
    return { isSaleDay: true, type: 'double_digit_ext', label: `${month}.${month} Sale Extended` };
  }

  // PH Payday / Sweldo Sale windows (14-16 and 29-31)
  if ((day >= 14 && day <= 16) || day >= 29) {
    return { isSaleDay: true, type: 'sweldo', label: 'Sweldo / Payday Sale' };
  }

  return { isSaleDay: false, type: 'normal', label: null };
}

/**
 * Evaluates whether a newly scraped price qualifies as a REAL verified price drop
 * (checks target_price, previous_price, all_time_low, and 30-day historical average to avoid fake sales).
 */
function evaluatePriceDrop(record, options = {}) {
  const current = Number(record.current_price);
  const target = Number(record.target_price);
  const prev = typeof record.previous_price === 'number' ? record.previous_price : null;
  const atl = typeof record.all_time_low === 'number' ? record.all_time_low : null;
  const flashDropPctThreshold = Number(options.flashDropPercent ?? process.env.FLASH_DROP_PERCENT) || 10;

  if (!Number.isFinite(current)) {
    return { isDrop: false, reason: 'No valid current price' };
  }

  // Compute 30-day historical average from history[] to verify if sale is genuine
  const history = Array.isArray(record.history) ? record.history : [];
  const cutoffMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const recentPrices = history
    .filter((h) => h && typeof h.price === 'number' && Date.parse(h.timestamp) >= cutoffMs)
    .map((h) => h.price);
  const avg30d =
    recentPrices.length >= 2
      ? Number((recentPrices.reduce((s, p) => s + p, 0) / recentPrices.length).toFixed(2))
      : null;
  const pctBelowAvg = avg30d && avg30d > 0 ? Number((((avg30d - current) / avg30d) * 100).toFixed(1)) : 0;

  const hitTarget = Number.isFinite(target) && current <= target;
  const beatPrevious = prev !== null && current < prev;
  const pctDropVsPrev = prev && prev > 0 ? Number((((prev - current) / prev) * 100).toFixed(1)) : 0;
  const isFlashDrop = beatPrevious && pctDropVsPrev >= flashDropPctThreshold;
  const hitAllTimeLow = atl !== null && current <= atl;
  const isRealSaleVsAvg = avg30d !== null && pctBelowAvg >= flashDropPctThreshold;

  if (hitTarget || isFlashDrop || (beatPrevious && hitAllTimeLow) || isRealSaleVsAvg) {
    return {
      isDrop: true,
      hitTarget,
      beatPrevious,
      isFlashDrop,
      hitAllTimeLow,
      isRealSaleVsAvg,
      avg30d,
      pctBelowAvg,
      pctDropVsPrev,
      savedVsPrev: beatPrevious ? prev - current : 0,
      savedVsTarget: hitTarget ? target - current : 0,
    };
  }

  return {
    isDrop: false,
    hitTarget,
    beatPrevious,
    isFlashDrop,
    hitAllTimeLow,
    avg30d,
    pctBelowAvg,
    reason: `Current ${formatPhp(current)} is above target ${formatPhp(target)}`,
  };
}

function buildCompareLinksBlock(item, record, siteUrl) {
  const activePlatform = (item.platform || '').toLowerCase();
  const compare = item.compare_links || record.compare_links || null;
  const lines = [];

  if (compare && (compare.shopee || compare.lazada || compare.tiktok)) {
    // Look up sibling tracked prices if they share a group_id in prices.json
    const siblingPrices = {};
    const groupId = item.group_id || record.group_id;
    if (groupId && fs.existsSync(PRICES_PATH)) {
      try {
        const pricesData = JSON.parse(fs.readFileSync(PRICES_PATH, 'utf8'));
        for (const p of pricesData.items || []) {
          if (p.group_id === groupId && typeof p.current_price === 'number') {
            siblingPrices[p.platform] = p.current_price;
          }
        }
      } catch (_) {
        // ignore read errors
      }
    }
    if (typeof record.current_price === 'number') {
      siblingPrices[activePlatform] = record.current_price;
    }

    lines.push('🛒 Compare presyo sa 3 apps (pili ka kung saan pinakamura):');
    for (const key of ['shopee', 'lazada', 'tiktok']) {
      const link = compare[key] || (key === activePlatform ? item.affiliate_url || item.url : null);
      if (!link) continue;
      const pm = PLATFORM_META[key];
      const livePrice = siblingPrices[key];
      const tag =
        key === activePlatform && typeof livePrice === 'number'
          ? ` (${formatPhp(livePrice)} ✅ Verified)`
          : typeof livePrice === 'number'
          ? ` (${formatPhp(livePrice)})`
          : '';
      lines.push(`${pm.emoji} ${pm.label}${tag}: ${link}`);
    }
  } else {
    const dealUrl = item.affiliate_url || item.url;
    lines.push(`🛒 Check Deal dito: ${dealUrl}`);
  }

  if (siteUrl) {
    lines.push(`📊 Price history & proofs: ${siteUrl}`);
  }
  return lines;
}

/**
 * Builds a natural, human-sounding Taglish caption per .agents/skills/humanizer/SKILL.md
 */
function buildTaglishCaption(item, record, options = {}) {
  const meta = PLATFORM_META[(item.platform || '').toLowerCase()] || {
    label: item.platform || 'PH Shop',
    emoji: '🛒',
    hashtag: '#TipidTracker',
  };
  const siteUrl = (options.siteUrl ?? process.env.SITE_URL ?? '').trim();
  const linkInComment =
    typeof options.linkInComment === 'boolean'
      ? options.linkInComment
      : String(process.env.FB_LINK_IN_COMMENT || 'false').toLowerCase() === 'true';

  const currentStr = formatPhp(record.current_price);
  const prev = typeof record.previous_price === 'number' ? record.previous_price : null;
  const atl = typeof record.all_time_low === 'number' ? record.all_time_low : record.current_price;
  const isAtl = Boolean(record.is_all_time_low) || record.current_price <= atl;
  const saleInfo = options.saleInfo || getSaleEventInfo();
  const dropInfo = options.dropInfo || evaluatePriceDrop(record);

  let hook;
  if (saleInfo.isSaleDay && isAtl) {
    hook = `${saleInfo.label} legit check — bagong All-Time Low sa ${meta.label} ngayon! 🔥`;
  } else if (saleInfo.isSaleDay && prev && prev > record.current_price) {
    hook = `${saleInfo.label} alert — totoong bumaba presyo nito sa ${meta.label} ngayon! 📉`;
  } else if (isAtl && prev && prev > record.current_price) {
    hook = `Heads up mga ka-tipid — bagong All-Time Low sa ${meta.label} ngayon! 📉`;
  } else if (isAtl) {
    hook = `Sulit check sa ${meta.label} — All-Time Low na presyo ngayon. 👀`;
  } else if (prev && prev > record.current_price) {
    hook = `Bumaba ang presyo sa ${meta.label} kumpara sa huling check natin.`;
  } else {
    hook = `Pasok na sa target budget natin sa ${meta.label} ngayon! 🎯`;
  }

  const lines = [
    hook,
    '',
    `${item.name}`,
    `• Presyo ngayon (${meta.label}): ${currentStr}`,
  ];

  if (prev && prev > record.current_price) {
    const diff = prev - record.current_price;
    const pct = dropInfo.pctDropVsPrev ? ` (-${dropInfo.pctDropVsPrev}%)` : '';
    lines.push(`• Dati: ${formatPhp(prev)} — tipid ka ng ${formatPhp(diff)}${pct}`);
  }
  if (dropInfo.avg30d && dropInfo.pctBelowAvg >= 5) {
    lines.push(`• 30-day average: ${formatPhp(dropInfo.avg30d)} (mas mababa ng ${dropInfo.pctBelowAvg}% — legit sale!)`);
  }
  if (typeof item.target_price === 'number' && Number.isFinite(item.target_price)) {
    lines.push(`• Target price: ${formatPhp(item.target_price)} | Historical low: ${formatPhp(atl)}`);
  }

  lines.push('');
  lines.push(`Verified sa screenshot proof kaninang ${formatPhReadable()} — check agad bago magbago ulit ang presyo.`);
  lines.push('');

  if (linkInComment) {
    lines.push('👇 Compare links (Shopee / Lazada / TikTok Shop) nasa first comment!');
  } else {
    lines.push(...buildCompareLinksBlock(item, record, siteUrl));
  }

  lines.push('');
  lines.push(`${meta.hashtag} #TipidTracker #BudolFinds`);

  return lines.join('\n');
}

async function postPhotoToFacebookPage(item, record, proofFilePath, options = {}) {
  const dryRun = Boolean(options.dryRun);
  const pageId = (process.env.FB_PAGE_ID || '').trim();
  const accessToken = (process.env.FB_PAGE_ACCESS_TOKEN || '').trim();
  const graphVersion = (process.env.FB_GRAPH_VERSION || 'v22.0').trim();
  const linkInComment =
    typeof options.linkInComment === 'boolean'
      ? options.linkInComment
      : String(process.env.FB_LINK_IN_COMMENT || 'false').toLowerCase() === 'true';

  const caption = buildTaglishCaption(item, record, { linkInComment });
  const endpoint = `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(pageId || '<FB_PAGE_ID>')}/photos`;

  if (dryRun) {
    const logEntry = appendFbPostLog({
      mode: 'dry-run',
      status: 'simulated',
      item_id: item.id,
      platform: item.platform,
      current_price: record.current_price,
      target_price: item.target_price,
      endpoint,
      proof_file: proofFilePath,
      link_in_comment: linkInComment,
      id: null,
      post_id: null,
      error: null,
    });
    return { ok: true, dryRun: true, endpoint, caption, logEntry };
  }

  if (!pageId || !accessToken) {
    const errMsg = 'Missing FB_PAGE_ID or FB_PAGE_ACCESS_TOKEN in .env';
    appendFbPostLog({
      mode: 'live',
      status: 'skipped_config',
      item_id: item.id,
      platform: item.platform,
      id: null,
      post_id: null,
      error: errMsg,
    });
    return { ok: false, error: errMsg };
  }

  if (!proofFilePath || !fs.existsSync(proofFilePath)) {
    const errMsg = `Screenshot proof not found at ${proofFilePath}`;
    appendFbPostLog({
      mode: 'live',
      status: 'error',
      item_id: item.id,
      platform: item.platform,
      id: null,
      post_id: null,
      error: errMsg,
    });
    return { ok: false, error: errMsg };
  }

  try {
    const form = new FormData();
    form.append('caption', caption);
    form.append('published', 'true');
    form.append('access_token', accessToken);

    const imgBuffer = fs.readFileSync(proofFilePath);
    form.append('source', new Blob([imgBuffer], { type: 'image/png' }), `${item.id}.png`);

    const resp = await fetch(endpoint, { method: 'POST', body: form });
    const body = await resp.json().catch(() => ({}));

    if (!resp.ok || body.error) {
      const errMsg = (body.error && body.error.message) || `HTTP ${resp.status}`;
      appendFbPostLog({
        mode: 'live',
        status: 'error',
        item_id: item.id,
        platform: item.platform,
        current_price: record.current_price,
        id: null,
        post_id: null,
        error: errMsg,
      });
      return { ok: false, error: errMsg };
    }

    const photoId = body.id || null;
    const postId = body.post_id || body.id || null;

    let commentId = null;
    let commentError = null;
    if (linkInComment && postId) {
      const siteUrl = (process.env.SITE_URL || '').trim();
      const commentMsg = buildCompareLinksBlock(item, record, siteUrl).join('\n');

      const cResp = await fetch(
        `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(postId)}/comments`,
        {
          method: 'POST',
          body: new URLSearchParams({ message: commentMsg, access_token: accessToken }),
        }
      );
      const cBody = await cResp.json().catch(() => ({}));
      if (cResp.ok && !cBody.error) {
        commentId = cBody.id || null;
      } else {
        commentError = (cBody.error && cBody.error.message) || `HTTP ${cResp.status}`;
      }
    }

    appendFbPostLog({
      mode: 'live',
      status: 'posted',
      item_id: item.id,
      platform: item.platform,
      current_price: record.current_price,
      target_price: item.target_price,
      id: photoId,
      post_id: postId,
      comment_id: commentId,
      error: commentError,
    });

    return { ok: true, id: photoId, post_id: postId, comment_id: commentId, caption };
  } catch (err) {
    appendFbPostLog({
      mode: 'live',
      status: 'error',
      item_id: item.id,
      platform: item.platform,
      id: null,
      post_id: null,
      error: err.message,
    });
    return { ok: false, error: err.message };
  }
}

async function runCli() {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes('--dry-run');
  const itemIdx = argv.indexOf('--item');
  const itemId = itemIdx !== -1 ? argv[itemIdx + 1] : null;

  let item;
  let record;
  let proofPath;

  if (itemId && fs.existsSync(PRICES_PATH)) {
    const prices = JSON.parse(fs.readFileSync(PRICES_PATH, 'utf8'));
    record = (prices.items || []).find((i) => i.id === itemId);
    if (!record) {
      console.error(`Item "${itemId}" not found in public/data/prices.json`);
      process.exit(1);
    }
    item = record;
    proofPath = record.proof_image ? path.join(ROOT_DIR, 'public', record.proof_image) : '';
  } else if (dryRun) {
    // Sample verified drop preview (e.g., POCO X8) for safe dry-run
    item = {
      id: 'shopee-poco-x8-demo',
      name: 'POCO X8 5G (8GB+256GB) Official Global Version',
      platform: 'shopee',
      url: 'https://shopee.ph/poco-x8-official-demo',
      affiliate_url: 'https://s.shopee.ph/poco-x8-demo',
      target_price: 13999,
    };
    record = {
      ...item,
      current_price: 12990,
      previous_price: 14990,
      all_time_low: 12990,
      is_all_time_low: true,
    };
    proofPath = path.join(ROOT_DIR, 'public', 'proofs', `${item.id}.png`);
  } else {
    console.error('Usage: node post-price-drop.js --dry-run  OR  node post-price-drop.js --item <id>');
    process.exit(1);
  }

  const drop = evaluatePriceDrop(record);
  if (!drop.isDrop) {
    console.log(`[fb-price-drop-poster] No verified drop for ${item.id}: ${drop.reason}`);
    return;
  }

  const result = await postPhotoToFacebookPage(item, record, proofPath, { dryRun });
  if (result.ok && result.dryRun) {
    console.log('\n[DRY-RUN] Verified Price Drop — Facebook Page Photo Payload Preview');
    console.log(`Endpoint : POST ${result.endpoint}`);
    console.log(`Proof PNG: ${proofPath}`);
    console.log('--- Caption Preview ---');
    console.log(result.caption);
    console.log('-----------------------');
    console.log(`Logged dry-run entry to: ${FB_POSTS_LOG}`);
  } else if (result.ok) {
    console.log(`[POSTED] id=${result.id} post_id=${result.post_id}`);
  } else {
    console.error(`[ERROR] ${result.error}`);
    process.exit(1);
  }
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  buildTaglishCaption,
  evaluatePriceDrop,
  getSaleEventInfo,
  postPhotoToFacebookPage,
  appendFbPostLog,
};
