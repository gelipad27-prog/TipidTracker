'use strict';

require('dotenv').config();

const { execFileSync } = require('child_process');
const path = require('path');

const ROOT_DIR = __dirname;
const REMOTE_NAME = (process.env.GIT_REMOTE_NAME || 'origin').trim();
const DEFAULT_BRANCH = (process.env.GIT_BRANCH || 'main').trim();

function getPhCommitTimestamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = map.hour === '24' ? '00' : map.hour;
  return `${map.year}-${map.month}-${map.day} ${hour}:${map.minute} PHT`;
}

function runGit(args, options = {}) {
  return execFileSync('git', args, {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    stdio: options.silent ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
}

function main() {
  try {
    runGit(['rev-parse', '--is-inside-work-tree'], { silent: true });
  } catch (_) {
    console.log('[push] Not a git repository yet. Run git init and connect your GitHub remote first.');
    return;
  }

  console.log('[push] Staging public/data/prices.json and public/proofs/...');
  runGit(['add', '-A', 'public/data/prices.json', 'public/proofs']);

  // Check if anything is staged
  let hasStagedChanges = false;
  try {
    runGit(['diff', '--cached', '--quiet'], { silent: true });
  } catch (_) {
    hasStagedChanges = true;
  }

  if (!hasStagedChanges) {
    console.log('[push] No price or proof changes to commit.');
    return;
  }

  const timestamp = getPhCommitTimestamp();
  const commitMsg = `chore(prices): update ${timestamp}`;
  console.log(`[push] Committing: "${commitMsg}"`);
  runGit(['commit', '-m', commitMsg]);

  // Check if remote is configured
  let hasRemote = false;
  try {
    const remotes = runGit(['remote'], { silent: true })
      .split(/\r?\n/)
      .map((r) => r.trim())
      .filter(Boolean);
    hasRemote = remotes.includes(REMOTE_NAME);
  } catch (_) {
    hasRemote = false;
  }

  if (!hasRemote) {
    console.log(`[push] Commit saved locally, but remote "${REMOTE_NAME}" is not configured yet.`);
    console.log(`[push] Add it with: git remote add ${REMOTE_NAME} <YOUR_GITHUB_REPO_URL>`);
    return;
  }

  let branch = DEFAULT_BRANCH;
  try {
    const current = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], { silent: true }).trim();
    if (current && current !== 'HEAD') branch = current;
  } catch (_) {
    // use DEFAULT_BRANCH
  }

  console.log(`[push] Pushing to ${REMOTE_NAME}/${branch}...`);
  runGit(['push', '-u', REMOTE_NAME, branch]);

  // Also sync public/ to gh-pages branch for branch-based GitHub Pages deploys
  try {
    try {
      runGit(['branch', '-D', 'gh-pages'], { silent: true });
    } catch (_) {
      // ignore if gh-pages does not exist locally
    }
    runGit(['subtree', 'split', '--prefix', 'public', '-b', 'gh-pages'], { silent: true });
    runGit(['push', '-f', REMOTE_NAME, 'gh-pages'], { silent: true });
    console.log(`[push] Synced public/ -> ${REMOTE_NAME}/gh-pages`);
  } catch (err) {
    console.log(`[push] Optional gh-pages sync skipped: ${err.message}`);
  }

  console.log('[push] Done!');
}

try {
  main();
} catch (err) {
  console.error(`[push] Error: ${err.message}`);
  process.exit(1);
}
