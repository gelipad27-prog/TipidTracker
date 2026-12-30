'use strict';

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..', '..', '..', '..');
require('dotenv').config({ path: path.join(ROOT_DIR, '.env') });

const LOGS_DIR = path.join(ROOT_DIR, 'logs');
const FB_POSTS_LOG = path.join(LOGS_DIR, 'fb-posts.log');
const PRICES_PATH = path.join(ROOT_DIR, 'public', 'data', 'prices.json');

const PLATFORM_META = {
  shopee: { label: 'Shopee PH', hashtag: '#ShopeePH' },
  lazada: { label: 'Lazada PH', hashtag: '#LazadaPH' },
  tiktok: { label: 'TikTok Shop PH', hashtag: '#TikTokShopPH' },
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

/**
 * Evaluates whether a newly scraped price qualifies as a verified price drop.
 */
function evaluatePriceDrop(record) {
  const current = Number(record.current_price);
  const target = Number(record.target_price);
  const prev = typeof record.previous_price === 'number' ? record.previous_price : null;
  const atl = typeof record.all_time_low === 'number' ? record.all_time_low : null;

  if (!Number.isFinite(current)) {
    return { isDrop: false, reason: 'No valid current price' };
  }

  const hitTarget = Number.isFinite(target) && current <= target;
  const beatPrevious = prev !== null && current < prev;
  const hitAllTimeLow = atl !== null && current <= atl;

  if (hitTarget || (beatPrevious && hitAllTimeLow)) {
    return {
      isDrop: true,
      hitTarget,
      beatPrevious,
      hitAllTimeLow,
      savedVsPrev: beatPrevious ? prev - current : 0,
      savedVsTarget: hitTarget ? target - current : 0,
    };
  }

  return {
    isDrop: false,
    hitTarget,
    beatPrevious,
    hitAllTimeLow,
    reason: `Current ${formatPhp(current)} is above target ${formatPhp(target)}`,
  };
}

/**
 * Builds a natural, human-sounding Taglish caption per .agents/skills/humanizer/SKILL.md
 */
function buildTaglishCaption(item, record, options = {}) {
  const meta = PLATFORM_META[(item.platform || '').toLowerCase()] || {
    label: item.platform || 'PH Shop',
    hashtag: '#TipidTracker',
  };
  const dealUrl = item.affiliate_url || item.url;
  const siteUrl = (options.siteUrl ?? process.env.SITE_URL ?? '').trim();
  const linkInComment =
    typeof options.linkInComment === 'boolean'
      ? options.linkInComment
      : String(process.env.FB_LINK_IN_COMMENT || 'false').toLowerCase() === 'true';

  const currentStr = formatPhp(record.current_price);
  const prev = typeof record.previous_price === 'number' ? record.previous_price : null;
  const atl = typeof record.all_time_low === 'number' ? record.all_time_low : record.current_price;
  const isAtl = Boolean(record.is_all_time_low) || record.current_price <= atl;

  let hook;
  if (isAtl && prev && prev > record.current_price) {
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
    `• Presyo ngayon: ${currentStr}`,
  ];

  if (prev && prev > record.current_price) {
    const diff = prev - record.current_price;
    lines.push(`• Dati: ${formatPhp(prev)} (tipid ka ng ${formatPhp(diff)})`);
  }
  if (typeof item.target_price === 'number' && Number.isFinite(item.target_price)) {
    lines.push(`• Target price: ${formatPhp(item.target_price)} | Historical low: ${formatPhp(atl)}`);
  }

  lines.push('');
  lines.push(`Verified sa screenshot proof kaninang ${formatPhReadable()} — check agad bago magbago ulit ang presyo.`);
  lines.push('');

  if (linkInComment) {
    lines.push('👇 Check Deal link nasa first comment!');
  } else {
    lines.push(`🛒 Check Deal dito: ${dealUrl}`);
    if (siteUrl) {
      lines.push(`📊 Price history & proofs: ${siteUrl}`);
    }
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
      const dealUrl = item.affiliate_url || item.url;
      const siteUrl = (process.env.SITE_URL || '').trim();
      const commentMsg =
        `🛒 Check Deal dito:\n${dealUrl}` +
        (siteUrl ? `\n\n📊 Price history & proofs:\n${siteUrl}` : '');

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
  postPhotoToFacebookPage,
  appendFbPostLog,
};
