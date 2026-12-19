'use strict';
// Web requests made for the app window. Only known hosts are allowed.
const ALLOWED = new Set(['id.twitch.tv', 'api.twitch.tv', 'discord.com', 'discordapp.com', 'api.github.com', '7tv.io', 'api.betterttv.net', 'api.frankerfacez.com']);
const WEBHOOK_RE = /^https:\/\/(?:canary\.|ptb\.)?(?:discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/;

async function request({ url, method = 'GET', headers = {}, body, form }) {
  let u;
  try { u = new URL(url); } catch { return { ok: false, status: 0, error: 'Bad URL' }; }
  if (u.protocol !== 'https:' || !ALLOWED.has(u.hostname)) return { ok: false, status: 0, error: 'Host not allowed' };
  const init = { method, headers: { ...headers } };
  if (form) {
    init.body = new URLSearchParams(form).toString();
    init.headers['Content-Type'] = 'application/x-www-form-urlencoded';
  } else if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    init.headers['Content-Type'] = init.headers['Content-Type'] || 'application/json';
  }
  try {
    const res = await fetch(u, init);
    const text = await res.text();
    let data = text;
    try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    return { ok: false, status: 0, error: String(e && e.message || e) };
  }
}

function validWebhook(url) { return WEBHOOK_RE.test(String(url || '').trim()); }

// Posts to a Discord webhook. `pngBase64` attaches an image (used for the schedule).
async function discordPost(webhook, payload, pngBase64, fileName = 'schedule.png', editMessageId) {
  if (!validWebhook(webhook)) return { ok: false, status: 0, error: 'That does not look like a Discord webhook link.' };
  const base = webhook.trim();
  const url = editMessageId ? `${base}/messages/${encodeURIComponent(editMessageId)}` : `${base}?wait=true`;
  const method = editMessageId ? 'PATCH' : 'POST';
  try {
    let res;
    if (pngBase64) {
      const fd = new FormData();
      fd.append('payload_json', JSON.stringify(payload));
      fd.append('files[0]', new Blob([Buffer.from(pngBase64, 'base64')], { type: 'image/png' }), fileName);
      res = await fetch(url, { method, body: fd });
    } else {
      res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    }
    const text = await res.text();
    let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    return { ok: false, status: 0, error: String(e && e.message || e) };
  }
}

function newerVersion(a, b) {
  // true if a is newer than b. Handles 1.2.3 and 1.2.3-beta.4
  const parse = v => {
    const [main, pre] = String(v).replace(/^v/, '').split('-');
    const nums = main.split('.').map(n => parseInt(n, 10) || 0);
    const preNum = pre ? parseInt((pre.match(/(\d+)$/) || [0, 0])[1], 10) : Infinity;
    return [...nums, preNum];
  };
  const x = parse(a), y = parse(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i] ?? 0, q = y[i] ?? 0;
    if (p !== q) return p > q;
  }
  return false;
}

async function checkForUpdate(repo, current) {
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return { available: false, reason: 'No update source set' };
  const r = await request({ url: `https://api.github.com/repos/${repo}/releases?per_page=5`, headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'hearth-live' } });
  if (!r.ok || !Array.isArray(r.data)) return { available: false, reason: 'Could not reach the update server' };
  const rel = r.data.find(x => !x.draft);
  if (!rel) return { available: false };
  const asset = (rel.assets || []).find(a => /\.exe$/i.test(a.name));
  return {
    available: newerVersion(rel.tag_name, current),
    version: String(rel.tag_name).replace(/^v/, ''),
    notes: rel.body || '',
    url: asset ? asset.browser_download_url : rel.html_url,
    page: rel.html_url
  };
}

module.exports = { request, discordPost, validWebhook, checkForUpdate, newerVersion, ALLOWED };
