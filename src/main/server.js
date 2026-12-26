'use strict';
// Local overlay server for OBS browser sources. Binds to 127.0.0.1 only.
// Overlays get live events through Server-Sent Events, so no extra packages are needed.
const http = require('http');
const fs = require('fs');
const path = require('path');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4', '.webm': 'video/webm'
};
const OVERLAYS = { chat: 'chat.html', alerts: 'alerts.html', packs: 'packs.html', events: 'events.html', labels: 'labels.html' };

function createOverlayServer({ overlayDir, mediaDir, getConfig, log = () => {}, ttsDir = '', engineFile = '', onReport = () => {}, onClients = () => {}, beatMs = 15000 }) {
  const clients = new Map(); // channel -> Set(res)  (OBS sources)
  const previews = new Map(); // channel -> Set(res)  (previews inside the app)

  function send(res, status, type, body, extra = {}) {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
    res.end(body);
  }

  function serveFile(res, file, req, headers = {}) {
    fs.readFile(file, (err, buf) => {
      if (err) return send(res, 404, 'text/plain', 'Not found');
      const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
      // Videos and sounds ask for byte ranges so they can start playing right away.
      const m = req && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (m && (m[1] || m[2])) {
        let start = m[1] ? Number(m[1]) : Math.max(0, buf.length - Number(m[2]));
        let end = m[1] && m[2] ? Math.min(Number(m[2]), buf.length - 1) : buf.length - 1;
        if (start >= buf.length || start > end) return send(res, 416, 'text/plain', 'Bad range', { 'Content-Range': `bytes */${buf.length}` });
        return send(res, 206, type, buf.subarray(start, end + 1), { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${buf.length}` });
      }
      send(res, 200, type, buf, { 'Accept-Ranges': 'bytes', ...headers });
    });
  }

  const server = http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, 'http://127.0.0.1'); } catch { return send(res, 400, 'text/plain', 'Bad request'); }
    const p = url.pathname;
    if (req.method !== 'GET') return send(res, 405, 'text/plain', 'Method not allowed');

    if (p === '/' ) return send(res, 200, 'text/plain', 'Hearth Live overlay server is running.');

    const ov = p.match(/^\/overlay\/([a-z]+)\/?$/);
    if (ov && OVERLAYS[ov[1]]) return serveFile(res, path.join(overlayDir, OVERLAYS[ov[1]]));
    if (p === '/overlay/common.js') return serveFile(res, path.join(overlayDir, 'common.js'));
    if (p === '/overlay/labels-kit.js') return serveFile(res, path.join(overlayDir, 'labels-kit.js'));
    if (p === '/overlay/events-kit.js') return serveFile(res, path.join(overlayDir, 'events-kit.js'));
    const img = p.match(/^\/overlay\/img\/(twitch|kick)\.png$/);
    if (img) return serveFile(res, path.join(overlayDir, 'img', img[1] + '.png'));

    const cfg = p.match(/^\/config\/([a-z]+)$/);
    if (cfg) {
      const data = getConfig(cfg[1]);
      if (data === undefined) return send(res, 404, 'application/json', '{}');
      return send(res, 200, 'application/json', JSON.stringify(data));
    }

    const media = p.match(/^\/media\/([^/]+)$/);
    if (media) {
      const name = path.basename(decodeURIComponent(media[1]));
      if (!/^[\w.-]+$/.test(name)) return send(res, 400, 'text/plain', 'Bad name');
      return serveFile(res, path.join(mediaDir, name), req);
    }

    // Text to Speech: the hidden voice engine page, the spoken messages, and the overlay telling the app a message started or ended.
    if (p === '/tts/engine.html' && engineFile) {
      const iso = url.searchParams.get('coi') === '1' ? { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless' } : {};
      return serveFile(res, engineFile, null, iso);
    }
    const tts = p.match(/^\/tts-audio\/([\w-]+\.wav)$/);
    if (tts && ttsDir) return serveFile(res, path.join(ttsDir, tts[1]), req);
    if (p === '/report') {
      const ch = url.searchParams.get('ch') || '', e = url.searchParams.get('e') || '', id = url.searchParams.get('id') || '';
      if (/^[a-z]{1,20}$/.test(ch) && /^[a-z-]{1,20}$/.test(e) && /^[\w-]{0,60}$/.test(id)) { try { onReport({ ch, e, id }); } catch {} }
      res.writeHead(204, { 'Cache-Control': 'no-store' }); return res.end();
    }

    const ev = p.match(/^\/events\/([a-z]+)$/);
    if (ev) {
      const ch = ev[1];
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 2000\n\n');
      const isPreview = url.searchParams.get('preview') === '1', pool = isPreview ? previews : clients;
      if (!pool.has(ch)) pool.set(ch, new Set());
      pool.get(ch).add(res);
      if (!isPreview) { try { onClients(ch, 'connected', pool.get(ch).size); } catch {} }
      let gone = false;
      const drop = () => {
        if (gone) return; gone = true;
        pool.get(ch).delete(res);
        if (!isPreview) { try { onClients(ch, 'disconnected', pool.get(ch).size); } catch {} }
      };
      req.on('close', drop); res.on('error', drop);
      return;
    }
    send(res, 404, 'text/plain', 'Not found');
  });

  // A check-in for every overlay, so a link that died without closing is noticed (see OV.listen).
  const beat = setInterval(() => {
    for (const pool of [clients, previews]) for (const set of pool.values()) for (const res of set) { try { res.write('event: ping\ndata: 1\n\n'); } catch {} }
  }, beatMs);
  server.on('close', () => clearInterval(beat));

  function broadcast(channel, data) {
    const msg = 'data: ' + JSON.stringify(data) + '\n\n';
    for (const res of previews.get(channel) || []) res.write(msg);
    const set = clients.get(channel);
    if (!set) return 0;
    for (const res of set) res.write(msg);
    return set.size;
  }

  function listen(port) {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => { log('Overlay server on ' + port); resolve(port); });
    });
  }

  function viewers() {
    const out = {};
    for (const [k, v] of clients) out[k] = v.size;
    return out;
  }

  // Tests only: forget the OBS connections without closing them, like a link that silently died.
  function stall() { for (const set of clients.values()) set.clear(); }

  return { server, listen, broadcast, viewers, stall, close: () => new Promise(r => { for (const pool of [clients, previews]) for (const set of pool.values()) for (const res of set) { try { res.end(); } catch {} } server.close(r); }) };
}

module.exports = { createOverlayServer };
