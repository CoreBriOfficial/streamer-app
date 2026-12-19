'use strict';
// Runs the hidden-kick.com-window script in a test browser with fake Kick responses.
const fs = require('fs');
const path = require('path');
const { chromium } = require(process.env.PW || 'playwright');
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8');
const script = src.match(/const KICK_BRIDGE_JS = `([\s\S]*?)`;/)[1].replace(/\\\\/g, '\\');

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.setContent('<pre>{}</pre>');
  await p.evaluate(() => {
    window.__calls = [];
    window.fetch = async (url, init) => {
      const body = JSON.parse(init.body); window.__calls.push([url, body]);
      const j = url.endsWith('/auth/connection') ? { data: { token: 'jwt-abc', ttl: 2700 } }
        : url.endsWith('/realtime/connection') && body.capabilities ? { data: { connections: [{ provider: 'centrifugo', credentials: { url: 'wss://realtime.us-west-2.platform.kick.com/connection/websocket' } }], mode: 'websocket' } }
        : { data: {} };
      return { status: 200, ok: true, json: async () => j };
    };
    window.WebSocket = class { constructor(u) { this.u = u; this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen(); this.onmessage({ data: '{"push":1}' }); }, 10); } send(s) { window.__sent = s; } close() { this.onclose({ code: 1000, reason: 'bye' }); } };
  });
  const fails = [];
  const ok = (c, m) => { if (!c) fails.push(m); };
  ok(await p.evaluate(script) === true, 'script installs');
  const neg = await p.evaluate(() => window.__kneg(555, 777));
  ok(neg.token === 'jwt-abc' && neg.connections && neg.connections[0].provider === 'centrifugo', 'negotiate: ' + JSON.stringify(neg));
  const calls = await p.evaluate(() => window.__calls);
  ok(calls[0][1].client_id && calls[1][1].client.id === calls[0][1].client_id && calls[1][1].client.type === 'web', 'same client id, type web');
  ok(JSON.stringify(calls[1][1].capabilities.accepted_providers) === '[{"provider":"centrifugo"},{"provider":"pusher"}]', 'providers offered under capabilities');
  ok(calls[1][0] === 'https://web.kick.com/api/v1/realtime/connection', 'asks the main connection endpoint first');
  await p.evaluate(() => window.__kopen(1, 'wss://realtime.us-west-2.platform.kick.com/connection/websocket'));
  await p.waitForTimeout(50);
  await p.evaluate(() => window.__ksend(1, '{"connect":{}}'));
  await p.evaluate(() => window.__kclose(1));
  const q = await p.evaluate(() => window.__kq.splice(0));
  ok(q.map(x => x.t).join(',') === 'open,msg,close' && q[1].d === '{"push":1}', 'relay: ' + JSON.stringify(q));
  ok(await p.evaluate(() => window.__sent) === '{"connect":{}}', 'send relayed');
  await b.close();
  if (fails.length) { console.log('BRIDGE FAIL\n' + fails.join('\n')); process.exitCode = 1; } else console.log('Bridge test passed');
})();
