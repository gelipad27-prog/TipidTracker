'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { evaluatePriceDrop, postPhotoToFacebookPage } = require('./post-price-drop');

const ROOT_DIR = path.resolve(__dirname, '..', '..', '..', '..');
require('dotenv').config({ path: path.join(ROOT_DIR, '.env') });

function maskSecret(val) {
  if (!val) return '(missing)';
  if (val.length <= 12) return '***';
  return `${val.slice(0, 6)}...${val.slice(-4)} (len=${val.length})`;
}

function checkNoTelegram() {
  const filesToScan = [
    path.join(ROOT_DIR, 'tracker.js'),
    path.join(ROOT_DIR, 'push.js'),
    path.join(ROOT_DIR, 'package.json'),
    path.join(ROOT_DIR, '.env.example'),
    path.join(ROOT_DIR, '.env'),
    path.join(ROOT_DIR, 'run.bat'),
  ];
  const offenders = [];
  for (const file of filesToScan) {
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    if (/TELEGRAM_BOT_TOKEN|TELEGRAM_CHAT_ID|api\.telegram\.org|sendPhoto/i.test(text)) {
      offenders.push(path.relative(ROOT_DIR, file));
    }
  }
  return offenders;
}

function checkGitIgnore(target) {
  try {
    execFileSync('git', ['check-ignore', '-q', target], { cwd: ROOT_DIR, stdio: 'ignore' });
    return true;
  } catch (_) {
    return false;
  }
}

async function verifyFacebookTokenReadOnly(pageId, token, graphVersion) {
  if (!pageId || !token) return { ok: false, reason: 'FB_PAGE_ID or FB_PAGE_ACCESS_TOKEN missing' };
  try {
    const url = `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(pageId)}?fields=id,name&access_token=${encodeURIComponent(token)}`;
    const resp = await fetch(url);
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data.error) {
      return { ok: false, reason: (data.error && data.error.message) || `HTTP ${resp.status}` };
    }
    return { ok: true, id: data.id, name: data.name };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}

async function main() {
  const args = process.argv.slice(2);
  const withVideo = args.includes('--with-video');
  const skipNetwork = args.includes('--offline');

  console.log('==============================================================');
  console.log('  TipidTracker — fb-price-drop-poster DRY-RUN VERIFICATION');
  console.log('==============================================================\n');

  let failures = 0;

  // 1. Facebook-only rule (no Telegram)
  const telegramOffenders = checkNoTelegram();
  if (telegramOffenders.length === 0) {
    console.log('[PASS] 1. Channel Rule: Facebook Page ONLY (0 Telegram references found)');
  } else {
    console.log(`[FAIL] 1. Telegram references found in: ${telegramOffenders.join(', ')}`);
    failures++;
  }

  // 2. .gitignore checks (.env, browser-data/, rendered-videos/, *.mp4)
  const ignoredChecks = ['.env', 'browser-data', 'logs', 'rendered-videos/demo.mp4'];
  const unignored = ignoredChecks.filter((p) => !checkGitIgnore(p));
  if (unignored.length === 0) {
    console.log('[PASS] 2. Git Safety: .env, browser-data/, logs/, and rendered videos (*.mp4) are git-ignored');
  } else {
    console.log(`[FAIL] 2. Not ignored by .gitignore: ${unignored.join(', ')}`);
    failures++;
  }

  // 3. .env Facebook Page credentials + read-only identity check (NO post published)
  const pageId = (process.env.FB_PAGE_ID || '').trim();
  const token = (process.env.FB_PAGE_ACCESS_TOKEN || '').trim();
  const graphVersion = (process.env.FB_GRAPH_VERSION || 'v22.0').trim();
  console.log(`       FB_PAGE_ID=${pageId || '(missing)'} | FB_GRAPH_VERSION=${graphVersion}`);
  console.log(`       FB_PAGE_ACCESS_TOKEN=${maskSecret(token)}`);

  if (!pageId || !token) {
    console.log('[FAIL] 3. Missing FB_PAGE_ID or FB_PAGE_ACCESS_TOKEN in .env');
    failures++;
  } else if (skipNetwork) {
    console.log('[PASS] 3. Facebook credentials loaded from .env (offline mode — network check skipped)');
  } else {
    const fbCheck = await verifyFacebookTokenReadOnly(pageId, token, graphVersion);
    if (fbCheck.ok) {
      console.log(`[PASS] 3. Meta Graph API (${graphVersion}) verified read-only -> Page "${fbCheck.name}" (${fbCheck.id})`);
    } else {
      console.log(`[FAIL] 3. Meta Graph API read-only check failed: ${fbCheck.reason}`);
      failures++;
    }
  }

  // 4. Watchlist check (1–3 items per platform)
  const watchlistPath = path.join(ROOT_DIR, 'watchlist.json');
  const watchlist = JSON.parse(fs.readFileSync(watchlistPath, 'utf8'));
  const counts = { shopee: 0, lazada: 0, tiktok: 0 };
  for (const item of watchlist) {
    if (item.enabled !== false && counts[item.platform] !== undefined) {
      counts[item.platform]++;
    }
  }
  const withinBudget = Object.values(counts).every((c) => c >= 1 && c <= 3);
  if (withinBudget) {
    console.log(
      `[PASS] 4. Watchlist focused (1–3 per platform): Shopee=${counts.shopee}, Lazada=${counts.lazada}, TikTok=${counts.tiktok}`
    );
  } else {
    console.log(
      `[WARN] 4. Watchlist counts outside 1–3 per platform: Shopee=${counts.shopee}, Lazada=${counts.lazada}, TikTok=${counts.tiktok}`
    );
  }

  // 5. Skill stack check (3 helper + fb-price-drop-poster + deal-video-maker)
  const skillsDir = path.join(ROOT_DIR, '.agents', 'skills');
  const expectedSkills = [
    'browser-automation',
    'frontend-design',
    'humanizer',
    'fb-price-drop-poster',
    'deal-video-maker',
  ];
  const installedSkills = fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir).sort() : [];
  const missingSkills = expectedSkills.filter((s) => !fs.existsSync(path.join(skillsDir, s, 'SKILL.md')));
  if (missingSkills.length === 0 && installedSkills.length === expectedSkills.length) {
    console.log(`[PASS] 5. Curated Skill Stack (${installedSkills.length}/5): ${installedSkills.join(', ')}`);
  } else {
    console.log(`[FAIL] 5. Skill stack mismatch. Found: [${installedSkills.join(', ')}] Missing: [${missingSkills.join(', ')}]`);
    failures++;
  }

  // 6. Opt-in video guard check
  if (!withVideo) {
    console.log('[PASS] 6. Default Photo Workflow active (--with-video flag is OFF; deal-video-maker untouched)');
  } else {
    console.log('[INFO] 6. --with-video flag detected: skeleton deal-video-maker hook would run after photo proof.');
  }

  // 7. Simulated verified price drop + Taglish caption + Graph API /photos payload preview
  const sampleItem = {
    id: 'shopee-poco-x8-dryrun',
    group_id: 'poco-x8-5g',
    name: 'POCO X8 5G (8GB+256GB) Official Global Version',
    platform: 'shopee',
    url: 'https://shopee.ph/poco-x8-5g-official',
    affiliate_url: 'https://s.shopee.ph/tipidtracker-pocox8',
    compare_links: {
      shopee: 'https://s.shopee.ph/tipidtracker-pocox8',
      lazada: 'https://s.lazada.com.ph/s.tipidtracker-pocox8',
      tiktok: 'https://vt.tiktok.com/tipidtracker-pocox8/',
    },
    target_price: 13999,
  };
  const nowMs = Date.now();
  const sampleRecord = {
    ...sampleItem,
    current_price: 12990,
    previous_price: 14990,
    all_time_low: 12990,
    is_all_time_low: true,
    history: [
      { timestamp: new Date(nowMs - 14 * 86400000).toISOString(), price: 15290 },
      { timestamp: new Date(nowMs - 7 * 86400000).toISOString(), price: 14990 },
      { timestamp: new Date(nowMs).toISOString(), price: 12990 },
    ],
  };
  const dropEval = evaluatePriceDrop(sampleRecord);
  const dryResult = await postPhotoToFacebookPage(
    sampleItem,
    sampleRecord,
    path.join(ROOT_DIR, 'public', 'proofs', `${sampleItem.id}.png`),
    { dryRun: true }
  );

  if (dropEval.isDrop && dryResult.ok) {
    console.log('[PASS] 7. Simulated Price-Drop Evaluation & Dry-Run Log OK (no live FB post sent)\n');
    console.log(`Endpoint : POST ${dryResult.endpoint}`);
    console.log('--- Sample Humanized Taglish Caption ---');
    console.log(dryResult.caption);
    console.log('----------------------------------------\n');
  } else {
    console.log('[FAIL] 7. Dry-run simulation failed');
    failures++;
  }

  if (failures > 0) {
    console.error(`DRY-RUN COMPLETED WITH ${failures} FAILURE(S).`);
    process.exit(1);
  }
  console.log('✅ ALL DRY-RUN CHECKS PASSED! Safe to test live or run via Windows Task Scheduler.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
