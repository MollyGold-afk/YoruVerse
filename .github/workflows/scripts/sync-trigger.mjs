#!/usr/bin/env node
/**
 * Auto-Sync trigger — opens /pages/sync-runner.html in headless Chromium,
 * signs in as the bot account, runs SeriesSync.syncAll(), waits until the
 * page reports completion, then exits.
 *
 * Required env: SITE_URL, SYNC_BOT_EMAIL, SYNC_BOT_PASS
 */
import { chromium } from 'playwright';

const SITE_URL = process.env.SITE_URL;
const EMAIL    = process.env.SYNC_BOT_EMAIL;
const PASS     = process.env.SYNC_BOT_PASS;

if (!SITE_URL || !EMAIL || !PASS) {
  console.error('Missing env: SITE_URL, SYNC_BOT_EMAIL, SYNC_BOT_PASS');
  process.exit(1);
}

const base = SITE_URL.replace(/\/+$/, '');
const url  =
  `${base}/pages/sync-runner.html` +
  `?e=${encodeURIComponent(EMAIL)}` +
  `&p=${encodeURIComponent(PASS)}` +
  `&run=1`;

console.log('[auto-sync] opening', `${base}/pages/sync-runner.html?run=1 (creds redacted)`);

const browser = await chromium.launch();
const ctx     = await browser.newContext({
  userAgent: 'Mozilla/5.0 (compatible; AutoSyncBot/1.0)'
});
const page    = await ctx.newPage();

page.on('console', msg => {
  // Surface the in-page log/status for the Actions run log.
  if (['warning', 'error', 'log', 'info'].includes(msg.type())) {
    console.log(`[page:${msg.type()}]`, msg.text());
  }
});
page.on('pageerror', e => console.error('[page:error]', e.message));

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });

// Wait up to 12 min for the runner to finish (large catalogues take time).
await page.waitForFunction(() => window.__SYNC_DONE__ === true, null, {
  timeout: 12 * 60 * 1000
});

const result = await page.evaluate(() => ({
  state: document.getElementById('state')?.textContent,
  stats: (window.SeriesSync && SeriesSync.getStats) ? SeriesSync.getStats() : null,
  results: window.__SYNC_RESULT__ || null
}));

console.log('[auto-sync] state:', result.state);
console.log('[auto-sync] stats:', JSON.stringify(result.stats, null, 2));

await browser.close();

// Non-zero exit if the runner reported a failure, so GitHub marks it red.
if (result.state && /failed/i.test(result.state)) {
  console.error('[auto-sync] runner reported failure');
  process.exit(2);
}
