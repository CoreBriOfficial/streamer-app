'use strict';
// Loads the app window in a test browser with a fake Twitch, clicks through every page,
// and drives the real overlay server. Run: node test/ui.js  (needs Playwright installed)
const path = require('path');
const fs = require('fs');
const { chromium } = require(process.env.PW || 'playwright');
const { DEFAULTS } = require('../src/main/store');
const { createOverlayServer } = require('../src/main/server');

const OUT = process.env.SHOTS || path.join(__dirname, 'shots');
fs.mkdirSync(OUT, { recursive: true });
fs.copyFileSync(path.join(__dirname, 'fixtures', 'test_alert.webm'), path.join(OUT, 'test_alert.webm'));
fs.copyFileSync(path.join(__dirname, '..', 'build', 'icon.png'), path.join(OUT, 'test_pic.png'));
// A short silent WAV stands in for a spoken TTS message (the real voices can't run on this test machine).
{ const n = 24000 * 1.5, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(24000, 24); b.writeUInt32LE(48000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); fs.writeFileSync(path.join(OUT, 'tts-test.wav'), b); }
let reportTo = null;

(async () => {
  const state = structuredClone(DEFAULTS);
  state.twitch.clientId = 'abcdefghijklmnopqrstuvwxyz1234';
  state.rewardLinks = { r1: { action: 'pack', auto: true } };
  state.kick = { slug: 'testkick', name: 'TestKick', chatroomId: 555, channelId: 777 };
  const ov = createOverlayServer({
    overlayDir: path.join(__dirname, '..', 'src', 'overlays'), mediaDir: OUT, ttsDir: OUT,
    onReport: (r) => { if (reportTo) reportTo.evaluate((x) => window.__ttsReport && window.__ttsReport(x), r).catch(() => {}); },
    getConfig: (n) => n === 'labels' ? { labels: state.labels, log: (state.labelData || {}).log, totals: (state.labelData || {}).totals, streamStart: (state.labelData || {}).streamStart || 0, appStart: 0 } : n === 'events' ? { widgets: state.eventWidgets, recent: state.recentEvents } : n === 'chat' ? { ...state.chatOverlay, kickOn: !!(state.kick && state.kick.slug) } : n === 'alerts' ? { ...state.alerts, masterVolume: 0.8 } : n === 'packs' ? { cards: state.packs.cards, cardsPerPack: 3, accent: '#3DD9C1' } : undefined
  });
  await ov.listen(process.env.SHOWCASE ? 17800 : 0);
  const port = ov.server.address().port;

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  // Emote pictures come from CDNs this test machine can't reach, so stand-in pictures are served for them.
  const fakeEmote = fs.readFileSync(path.join(__dirname, 'fixtures', 'emote.png'));
  for (const host of ['https://static-cdn.jtvnw.net/**', 'https://files.kick.com/**', 'https://cdn.7tv.app/**', 'https://cdn.betterttv.net/**', 'https://cdn.frankerfacez.com/**'])
    await ctx.route(host, r => r.fulfill({ status: 200, contentType: 'image/png', body: fakeEmote }));
  const errors = [];
  await ctx.exposeBinding('__emit', (_s, ch, d) => ov.broadcast(ch, d));
  // keep the overlay server's settings in step with the app window's, like the real app does
  await ctx.exposeBinding('__nodeSet', (_s, k, v) => { const p = k.split('.'); let o = state; for (let i = 0; i < p.length - 1; i++) { if (o[p[i]] == null) o[p[i]] = {}; o = o[p[i]]; } o[p[p.length - 1]] = v; });
  await ctx.addInitScript(({ state, port, show }) => {
    if (location.protocol !== 'file:') return;
    const S = state; window.__sent = []; window.__discord = [];
    const getK = (k) => !k ? S : k.split('.').reduce((o, x) => o == null ? undefined : o[x], S);
    const setK = (k, v) => { const p = k.split('.'); let o = S; for (let i = 0; i < p.length - 1; i++) { if (o[p[i]] == null) o[p[i]] = {}; o = o[p[i]]; } o[p[p.length - 1]] = v; };
    const user = { id: '111', login: 'teststreamer', display_name: 'TestStreamer', profile_image_url: '', broadcaster_type: 'affiliate' };
    const rewards = [
      { id: 'r1', title: 'Open a Card Pack', cost: 1000, prompt: 'Pull a holo!', background_color: '#C79BFF', is_enabled: true, is_paused: false, is_user_input_required: false, global_cooldown_setting: { is_enabled: true, global_cooldown_seconds: 120 }, max_per_stream_setting: { is_enabled: false, max_per_stream: 0 }, max_per_user_per_stream_setting: { is_enabled: true, max_per_user_per_stream: 5 } },
      { id: 'r2', title: 'Hydrate!', cost: 300, prompt: '', background_color: '#7FB7FF', is_enabled: true, is_paused: false, is_user_input_required: false, global_cooldown_setting: { is_enabled: false, global_cooldown_seconds: 0 }, max_per_stream_setting: { is_enabled: false, max_per_stream: 0 }, max_per_user_per_stream_setting: { is_enabled: false, max_per_user_per_stream: 0 } }
    ];
    const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
    window.__tts = { state: 'off', progress: 0, error: '' };
    window.api = {
      get: async (k) => structuredClone(getK(k)), set: async (k, v) => { setK(k, structuredClone(v)); window.__nodeSet(k, v); return true; },
      getSecret: async () => ({ access: 'tok', refresh: 'ref', expiresAt: Date.now() + 3600e3 }), setSecret: async () => true,
      config: async () => ({ appName: 'Hearth Live', version: show ? show.version : '0.1.0-beta.1', twitchClientId: '', updateRepo: 'me/app', betaUnlocksPro: true }),
      request: async ({ url, method = 'GET', body }) => {
        const u = new URL(url); const p = u.pathname;
        if (u.hostname === '7tv.io' && p.startsWith('/v3/users/twitch/')) return ok({ emote_set: { emotes: [{ id: 'e1', name: 'catJAM', data: { host: { url: '//cdn.7tv.app/emote/e1', files: [{ name: '1x.webp' }] } } }] } });
        if (u.hostname === 'api.betterttv.net' && p.includes('/users/twitch/')) return ok({ channelEmotes: [{ id: 'b1', code: 'monkaS' }], sharedEmotes: [] });
        if (u.hostname === '7tv.io' || u.hostname === 'api.betterttv.net' || u.hostname === 'api.frankerfacez.com') return { ok: false, status: 404 };
        if (p.endsWith('/chat/chatters')) return ok({ data: [{ user_login: 'lurkerlou', user_name: 'LurkerLou' }, { user_login: 'nightowl', user_name: 'nightowl' }, { user_login: 'pixelpal', user_name: 'pixelpal' }, { user_login: 'teststreamer', user_name: 'TestStreamer' }, { user_login: 'nightbot', user_name: 'Nightbot' }], pagination: {} });
        if (p.endsWith('/validate')) return ok({ login: 'teststreamer' });
        if (p === '/helix/users') return ok({ data: [user] });
        if (p === '/helix/streams') return ok({ data: [{ started_at: new Date(Date.now() - 5400e3).toISOString(), viewer_count: 42, title: 'Card pack night!', game_name: 'Just Chatting', thumbnail_url: 'https://x/{width}x{height}.jpg' }] });
        if (p === '/helix/channels') return method === 'GET' ? ok({ data: [{ title: 'Card pack night!', game_name: 'Just Chatting', game_id: '509658', tags: ['English', 'Chill'] }] }) : ok(null, 204);
        if (p === '/helix/chat/settings') return ok({ data: [{ slow_mode: method === 'PATCH' ? !!(body && body.slow_mode) : false, emote_mode: false, follower_mode: false, subscriber_mode: false }] });
        if (p === '/helix/channel_points/custom_rewards') {
          if (method === 'GET') return ok({ data: u.searchParams.get('only_manageable_rewards') === 'true' ? [rewards[0]] : rewards });
          if (method === 'POST') { const r = { ...rewards[1], ...body, id: 'r' + (rewards.length + 1) }; rewards.push(r); return ok({ data: [r] }); }
          if (method === 'PATCH') { const r = rewards.find(x => x.id === u.searchParams.get('id')); Object.assign(r, body); return ok({ data: [r] }); }
          return ok(null, 204);
        }
        if (p.startsWith('/helix/channel_points/custom_rewards/redemptions')) return ok({ data: [] });
        if (p === '/helix/eventsub/subscriptions') return ok({ data: [{}] }, 202);
        if (p === '/helix/search/categories') return ok({ data: [{ id: '509658', name: 'Just Chatting' }, { id: '743', name: 'Chess' }] });
        if (p === '/helix/clips') return ok({ data: [{ id: 'c', edit_url: 'https://clips.twitch.tv/x/edit' }] });
        if (p === '/helix/streams/markers') return ok({ data: [{}] });
        return { ok: false, status: 404, data: { message: 'not faked: ' + p } };
      },
      discordPost: async (o) => { window.__discord.push(o); return { ok: true, status: 200, data: { id: 'm1' } }; },
      discordValid: async (u) => /^https:\/\/discord\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(u),
      emit: async (ch, d) => window.__emit(ch, d),
      overlayInfo: async () => ({ port, base: 'http://127.0.0.1:' + port, viewers: { chat: 1, alerts: 1, packs: 1 } }),
      overlayRestart: async () => ({ port }), copy: async () => true, open: async () => true,
      checkUpdate: async () => show ? { available: false } : ({ available: true, version: '0.1.0-beta.2', notes: '- Faster chat\n- New alert style', url: 'https://github.com/me/app/releases' }),
      kickLookup: async (n) => ({ slug: n.toLowerCase(), name: n, chatroomId: 555, channelId: 777 }),
      kickNegotiate: async () => ({ steps: ['token 200', 'channels/555/chat/connection 200'], token: 'guest-jwt', ttl: 2700, connections: [{ provider: 'centrifugo', credentials: { url: 'wss://realtime.us-west-2.platform.kick.com/connection/websocket' } }] }),
      kickToken: async () => ({ token: 'guest-jwt-2', ttl: 2700 }),
      logLines: (lines) => { (window.__logs = window.__logs || []).push(...lines); },
      logInfo: async () => ({ file: 'session-2026-12-20-20-51-00.log', dir: 'C:/logs', sessions: [{ name: 'session-2026-12-20-20-51-00.log', size: 48213 }, { name: 'session-2026-12-19-18-02-11.log', size: 1250000 }] }),
      logOpen: async () => {},
      logSave: async (name) => { window.__savedLog = name || 'current'; return { saved: 'C:/Users/me/Desktop/HearthLive-log.log' }; },
      ttsStatus: async () => window.__tts, ttsUnload: async () => true,
      ttsLoad: async () => { for (const p of [12, 47, 83]) { window.__tts = { state: 'loading', progress: p, error: '' }; await new Promise(r => setTimeout(r, 150)); } window.__tts = { state: 'ready', progress: 100, error: '' }; return window.__tts; },
      ttsSpeak: async (text, voice, speed) => { (window.__spoken = window.__spoken || []).push({ text, voice, speed }); await new Promise(r => setTimeout(r, 120)); return { file: 'tts-test.wav', seconds: 1.5 }; },
      onOverlayReport: (fn) => { window.__ttsReport = fn; },
      pickMedia: async (kind) => kind === 'video' ? { name: 'test_alert.webm' } : kind === 'image' ? { name: 'test_pic.png' } : null, savePng: async () => true, exportData: async () => true, importData: async () => false
    };
    // Fake Twitch sockets
    class FakeWS {
      constructor(url) { this.url = url; this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); if (url.includes('eventsub')) this.welcome();  }, 30); }
      kickSend(sub, id) {
        // Centrifugo push: pub.data carries Kick's event name and a JSON-encoded payload
        const push = (event, data) => this.recv(JSON.stringify({ push: { channel: 'chatrooms.555.v2', pub: { data: { event, data: JSON.stringify(data) } } } }));
        this.recv(JSON.stringify({ id, subscribe: {} }));
        if (!sub.channel.startsWith('chatrooms.')) return;
        setTimeout(() => this.recv('{}'), 200);
        setTimeout(() => push('App\\Events\\ChatMessageEvent', { id: 'k1', content: 'hello from kick [emote:37226:KEKLEO]', type: 'message', sender: { id: 1, username: 'KickFan', slug: 'kickfan', identity: { color: '#53FC18', badges: [{ type: 'subscriber' }] } } }), 250);
        setTimeout(() => push('App\\Events\\ChatMessageEvent', { id: 'k2', content: '!socials', type: 'message', sender: { id: 2, username: 'KickViewer', slug: 'kickviewer', identity: { color: '', badges: [] } } }), 350);
        setTimeout(() => push('App\\Events\\GiftedSubscriptionsEvent', { gifter_username: 'KickGifter', gifted_usernames: ['a', 'b'] }), 450);
      }
      recv(s) { this.onmessage && this.onmessage({ data: s }); }
      send(s) {
        if (s.startsWith('JOIN')) setTimeout(() => {
          this.recv(':tmi.twitch.tv 001 teststreamer :Welcome\r\n:teststreamer!teststreamer@teststreamer.tmi.twitch.tv JOIN #teststreamer');
          const lines = [
            '@badges=subscriber/6;color=#F5B544;display-name=nightowl;emotes=25:15-19;id=m1;subscriber=1 :nightowl!nightowl@x PRIVMSG #teststreamer :what a play :) Kappa',
            '@badges=vip/1;color=#FF8FA3;display-name=pixelpal;id=m2 :pixelpal!pixelpal@x PRIVMSG #teststreamer :new overlay looks so good',
            '@badges=;color=;display-name=newbie42;id=m3;first-msg=1 :newbie42!newbie42@x PRIVMSG #teststreamer :!socials',
            '@msg-id=raid;msg-param-displayName=StreamFriend;msg-param-viewerCount=25;display-name=StreamFriend :tmi.twitch.tv USERNOTICE #teststreamer',
            '@msg-id=resub;msg-param-cumulative-months=7;display-name=nightowl :tmi.twitch.tv USERNOTICE #teststreamer :love this channel',
            '@badges=;bits=100;display-name=viewer_one;id=m4 :viewer_one!viewer_one@x PRIVMSG #teststreamer :cheer100 GG'
          ];
          lines.forEach((l, i) => setTimeout(() => this.recv(l), 150 + i * 120));
        }, 20);
        if (s.startsWith('PRIVMSG')) window.__sent.push(s);
        if (this.url.includes('realtime')) {
          if (s === '{}') { window.__kpong = (window.__kpong || 0) + 1; return; }
          try {
            const m = JSON.parse(s);
            if (m.connect) { window.__ktok = m.connect.token; this.recv(JSON.stringify({ id: m.id, connect: { client: 'c1', version: '6', expires: true, ttl: 2700, ping: 25, pong: true } })); }
            if (m.subscribe) this.kickSend(m.subscribe, m.id);
          } catch {}
        }
      }
      welcome() {
        const msg = (type, payload) => this.recv(JSON.stringify({ metadata: { message_type: type }, payload }));
        msg('session_welcome', { session: { id: 's1', keepalive_timeout_seconds: 600 } });
        setTimeout(() => msg('notification', { subscription: { type: 'channel.follow' }, event: { user_name: 'newbie42' } }), 400);
        setTimeout(() => msg('notification', { subscription: { type: 'channel.channel_points_custom_reward_redemption.add' }, event: { id: 'red1', user_name: 'cardfan', user_login: 'cardfan', user_input: '', status: 'unfulfilled', reward: { id: 'r1', title: 'Open a Card Pack', cost: 1000 } } }), 700);
        setTimeout(() => msg('notification', { subscription: { type: 'channel.channel_points_custom_reward_redemption.add' }, event: { id: 'red2', user_name: 'pixelpal', user_login: 'pixelpal', user_input: 'play Hades next', status: 'unfulfilled', reward: { id: 'r9', title: 'Pick my next game', cost: 500 } } }), 900);
      }
      close() { this.readyState = 3; }
    }
    window.WebSocket = FakeWS;
  }, { state, port, show: process.env.SHOWCASE ? { version: require('../package.json').version } : null });

  const page = await ctx.newPage();
  reportTo = page;
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|static-cdn|net::ERR|test failure/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e.stack || e)));
  page.on('dialog', d => d.accept());

  // overlay tabs (as OBS would load them)
  const ovPages = {};
  for (const k of ['chat', 'alerts', 'packs']) {
    const p = await ctx.newPage(); await p.setViewportSize({ width: 1280, height: 720 });
    p.on('pageerror', e => errors.push('[' + k + ' overlay] ' + e));
    await p.goto(`http://127.0.0.1:${port}/overlay/${k}?wd=3`); ovPages[k] = p;
  }

  await page.bringToFront();
  await page.goto('file://' + path.join(__dirname, '..', 'src', 'renderer', 'index.html'));
  await page.waitForSelector('text=Signed in with Twitch as TestStreamer', { timeout: 8000 });
  await page.waitForTimeout(1800);

  const check = (cond, msg) => { if (!cond) { errors.push('CHECK FAILED: ' + msg); } };
  check(await page.locator('#dashChat .chatline').count() >= 5, 'chat lines on dashboard');
  check(await page.locator('#dashChat img.e[src*="jtvnw"]').count() === 1, 'twitch emote image rendered');
  const sent = await page.evaluate(() => window.__sent);
  check(sent.some(s => s.includes('Follow me everywhere')), 'bot answered !socials: ' + JSON.stringify(sent));
  if (!process.env.SHOWCASE) check(await page.locator('text=Version 0.1.0-beta.2 is ready').count() === 1, 'update banner');
  await page.screenshot({ path: path.join(OUT, '1-dashboard.png') });

  // Kick chat and alerts
  check(await page.locator('#dashChat .chatline:has-text("hello from kick")').count() === 1, 'kick chat shows');
  check(await page.locator('#dashChat .chatline:has-text("hello from kick") img.pf[alt="Kick"]').count() === 1, 'kick icon');
  check(await page.locator('#dashChat .chatline:has-text("new overlay looks so good") img.pf[alt="Twitch"]').count() === 1, 'twitch icon');
  check(await page.locator('#dashChat img.e[src*="files.kick.com"]').count() === 1, 'kick emote');
  check(await page.locator('#dashChat .chatline.event:has-text("KickGifter gifted 2 subs")').count() === 1, 'kick gift alert in feed');
  check((await page.evaluate(() => window.__sent)).filter(x => x.includes('Follow me everywhere')).length === 1, 'bot did not answer the Kick !socials on Twitch');
  check(await page.locator('#dashPills:has-text("Kick: connected")').count() === 1, 'kick status pill');
  check(await page.evaluate(() => window.__ktok) === 'guest-jwt', 'centrifugo connect used the guest token');
  check(await page.evaluate(() => window.__kpong) >= 1, 'answered centrifugo ping');

  // chat panel follows the window height
  const h1 = await page.locator('#dashChat').evaluate(e => e.closest('.chatcard').getBoundingClientRect().bottom);
  check(Math.abs(h1 - 900) < 40, 'chat reaches bottom at 900px tall: ' + h1);
  await page.setViewportSize({ width: 1360, height: 1150 }); await page.waitForTimeout(250);
  const h2 = await page.locator('#dashChat').evaluate(e => e.closest('.chatcard').getBoundingClientRect().bottom);
  check(Math.abs(h2 - 1150) < 40, 'chat grows with the window: ' + h2);
  await page.setViewportSize({ width: 1360, height: 900 }); await page.waitForTimeout(250);

  // send a chat message that triggers a command
  await page.fill('#dashChatIn', '!lurk');
  await page.press('#dashChatIn', 'Enter');
  await page.waitForTimeout(700);
  check((await page.evaluate(() => window.__sent)).some(s => s.includes('is lurking')), 'bot answered own !lurk');

  const pages = ['live', 'commands', 'chatoverlay', 'points', 'widgets', 'discord', 'schedule', 'settings'];
  for (const [i, pg] of pages.entries()) {
    await page.click(`nav.side a[data-page="${pg}"]`);
    await page.waitForTimeout(pg === 'points' ? 700 : 350);
    await page.screenshot({ path: path.join(OUT, `${i + 2}-${pg}.png`), fullPage: true });
  }

  // Live page: queue has the unlinked redemption; mark it done
  await page.click('nav.side a[data-page="live"]'); await page.waitForTimeout(300);
  check(await page.locator('#liveQueue .item').count() === 1, 'one redemption waiting (pack one was auto-done)');
  await page.click('#liveQueue button:has-text("Done")'); await page.waitForTimeout(200);
  check(await page.locator('#liveQueue .item').count() === 0, 'queue cleared');
  await page.click('[data-act="chatMode"][data-k="slow_mode"]'); await page.waitForTimeout(200);
  await page.fill('#liveTitle', 'New title'); await page.click('[data-act="updateInfo"]'); await page.waitForTimeout(300);
  check(await page.locator('#toast:has-text("Stream info updated")').count() === 1, 'stream info updated toast');

  // Commands: create and save
  await page.click('nav.side a[data-page="commands"]'); await page.waitForTimeout(200);
  await page.click('[data-act="cmdNew"]'); await page.fill('#cName', 'hype'); await page.fill('#cReply', 'HYPE {user}!'); await page.click('[data-act="cmdSave"]');
  await page.waitForTimeout(200);
  check(await page.locator('table.t td:has-text("!hype")').count() === 1, 'new command saved');
  await page.click('[data-act="cmdTab"][data-t="timers"]'); await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(OUT, '10-timers.png') });

  // Channel points: create a reward
  await page.click('nav.side a[data-page="points"]'); await page.waitForTimeout(500);
  await page.click('[data-act="rwNew"]'); await page.fill('#rTitle', 'Airhorn'); await page.selectOption('#rAction', 'alert'); await page.click('[data-act="rwSave"]');
  await page.waitForTimeout(600);
  check(await page.locator('table.t td:has-text("Airhorn")').count() === 1, 'reward created');

  // Widgets: preview panel shows the overlay and test buttons play into it
  await page.click('nav.side a[data-page="widgets"]'); await page.waitForTimeout(300);
  check(await page.locator('#ovpStage iframe').count() === 1, 'widget preview frame');
  await page.click('[data-act="wPreviewTest"][data-t="follow"]'); await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(OUT, '16-widgets-preview-alert.png') });
  check(await page.frameLocator('#ovpStage iframe').locator('.box').count() === 1, 'alert shows in preview');
  check(await page.locator('[data-act="wPreview"][data-k="packs"]').count() === 0, 'pack opener is no longer on the free Widgets page');
  await page.evaluate(() => { document.getElementById('main').scrollTop = 0; });
  await page.screenshot({ path: path.join(OUT, '23-widgets-free.png') });
  await page.click('[data-act="wPreview"][data-k="chat"]'); await page.waitForTimeout(400);
  await page.click('[data-act="wPreviewTest"][data-t="chat"]'); await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, '18-widgets-preview-chat.png') });
  // Alerts: video with sound, picture + sound, and separate Kick alerts
  await page.click('[data-act="wPreview"][data-k="alerts"]'); await page.waitForTimeout(400);
  await page.click('[data-act="alertMediaType"][data-p="alerts.follow"][data-t="video"]'); await page.waitForTimeout(150);
  await page.click('[data-act="alertMedia"][data-p="alerts.follow"][data-what="video"]'); await page.waitForTimeout(150);
  await page.click('[data-act="alertMedia"][data-p="alerts.sub"][data-what="image"]'); await page.waitForTimeout(150);
  check(await page.evaluate(() => App.S.alerts.follow.mediaType === 'video' && App.S.alerts.follow.video === 'test_alert.webm' && App.S.alerts.sub.image === 'test_pic.png'), 'alert media saved');
  await page.click('[data-act="alertTest"][data-k="follow"]');
  await page.frameLocator('#ovpStage iframe').locator('.box video.media').waitFor({ timeout: 4000 });
  await page.evaluate(() => document.getElementById('ovp').scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(1200);
  check(await page.frameLocator('#ovpStage iframe').locator('.box video.media').evaluate(v => !v.paused || v.ended), 'video alert plays');
  await page.screenshot({ path: path.join(OUT, '27-video-alert.png') });
  await page.evaluate(() => { const el = document.querySelector('.alert-row'); el.scrollIntoView({ block: 'start' }); document.getElementById('main').scrollTop -= 90; });
  await page.screenshot({ path: path.join(OUT, '28-alerts-editor.png') });
  await page.click('[data-act="alertTab"][data-t="kick"]'); await page.waitForTimeout(150);
  await page.check('[data-bind="alerts.kick.separate"]'); await page.waitForTimeout(300);
  check(await page.locator('[data-act="alertTest"][data-platform="kick"]').count() === 5, 'kick alert editor');
  await page.click('[data-act="alertMedia"][data-p="alerts.kick.sub"][data-what="image"]'); await page.waitForTimeout(150);
  await page.waitForTimeout(6500);
  await page.click('[data-act="alertTest"][data-k="sub"][data-platform="kick"]');
  await page.frameLocator('#ovpStage iframe').locator('.box img.media').waitFor({ timeout: 6000 });
  await page.waitForTimeout(700);
  await page.evaluate(() => { const el = document.querySelector('.alert-row'); el.scrollIntoView({ block: 'start' }); document.getElementById('main').scrollTop -= 160; });
  await page.screenshot({ path: path.join(OUT, '29-kick-alerts.png') });
  await page.click('[data-act="linkPlat"][data-k="alerts"][data-v="kick"]'); await page.waitForTimeout(150);
  check(await page.locator('[data-act="copy"][data-text$="/overlay/alerts?platform=kick"]').count() === 1, 'kick-only alerts link');
  await page.evaluate(() => { document.getElementById('main').scrollTop = 0; });
  await page.screenshot({ path: path.join(OUT, '30-obs-links.png') });
  // Recent events widgets
  await page.click('[data-act="widgetTab"][data-t="events"]'); await page.waitForTimeout(300);
  check(await page.locator('[data-act="evSel"]').count() === 2, 'two starter recent-events widgets');
  await page.evaluate(() => {
    for (const ev of [{ kind: 'follow', user: 'nightowl' }, { kind: 'sub', user: 'pixelpal' }, { kind: 'gift', user: 'KickGifter', amount: 5, platform: 'kick' }, { kind: 'bits', user: 'viewer_one', amount: 500 }, { kind: 'follow', user: 'KickFan', platform: 'kick' }, { kind: 'raid', user: 'StreamFriend', amount: 42 }]) App.onEvent(ev);
  });
  await page.waitForTimeout(300);
  check(await page.evaluate(() => App.S.recentEvents.length) >= 6 && await page.evaluate(() => App.S.recentEvents[0].user) === 'StreamFriend', 'recent events saved, newest first');
  await page.click('[data-act="evSel"][data-i="1"]'); await page.waitForTimeout(1500);
  check(await page.frameLocator('#evFrame').locator('.track .item').count() >= 6, 'ticker shows recent events');
  await page.evaluate(() => { document.getElementById('main').scrollTop = 0; });
  await page.screenshot({ path: path.join(OUT, '31-events-ticker.png') });
  await page.click('[data-act="evAdd"][data-k="list"]'); await page.waitForTimeout(1200);
  check(await page.frameLocator('#evFrame').locator('.list .item:has-text("KickFan")').count() === 1 && await page.frameLocator('#evFrame').locator('.list .item:has-text("StreamFriend")').count() === 0, 'follower list shows follows only');
  await page.screenshot({ path: path.join(OUT, '32-events-list.png') });
  await page.click('[data-act="evSel"][data-i="0"]'); await page.waitForTimeout(800);
  await page.click('[data-act="evTest"][data-k="follow"]'); await page.waitForTimeout(700);
  check(await page.frameLocator('#evFrame').locator('.slot .item:not(.leaving) .name:text("TestStreamer")').count() === 1, 'latest follower updates live');
  await page.screenshot({ path: path.join(OUT, '33-events-latest.png') });
  await page.evaluate(() => { document.getElementById('main').scrollTop = 520; });
  await page.screenshot({ path: path.join(OUT, '34-events-options.png') });
  // Labels
  await page.click('[data-act="widgetTab"][data-t="labels"]'); await page.waitForTimeout(300);
  check(await page.locator('[data-act="lbSel"]').count() === 3, 'three starter labels');
  check(await page.locator('tr[data-act="lbSel"]:has-text("Latest follower") td:has-text("KickFan")').count() === 1, 'latest follower label value');
  await page.click('[data-act="lbAdd"]'); await page.waitForTimeout(300);
  await page.selectOption('[data-bind="labels.3.type"]', 'top-cheerer'); await page.waitForTimeout(300);
  await page.selectOption('[data-bind="labels.3.period"]', 'week'); await page.waitForTimeout(300);
  await page.fill('[data-bind="labels.3.text"]', 'Top cheer this week: {name} ({amount} bits)'); await page.press('[data-bind="labels.3.text"]', 'Tab'); await page.waitForTimeout(300);
  await page.fill('[data-bind="labels.3.style.size"]', '48').catch(() => {});
  await page.evaluate(() => { const el = document.querySelector('[data-bind="labels.3.style.outline"]'); el.value = 3; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(800);
  check(await page.frameLocator('#lbFrame').locator('#l:text("Top cheer this week: viewer_one (600 bits)")').count() === 1, 'top cheerer label in OBS preview');
  await page.evaluate(() => { document.getElementById("main").scrollTop = 0; });
  await page.screenshot({ path: path.join(OUT, "35-labels.png") });
  await page.evaluate(() => { document.getElementById('main').scrollTop = 460; });
  await page.screenshot({ path: path.join(OUT, '36-labels-options.png') });
  await page.click('[data-act="lbAdd"]'); await page.waitForTimeout(300);
  await page.selectOption('[data-bind="labels.4.type"]', 'top-points'); await page.waitForTimeout(800);
  check(/^1\. \S+ \([\d,]+\)$/.test(await page.frameLocator('#lbFrame').locator('#l').innerText()), 'Hearth Points leaderboard label');
  await page.click('[data-act="widgetTab"][data-t="alerts"]'); await page.waitForTimeout(300);
  await page.click('[data-act="wPreview"][data-k="alerts"]'); await page.waitForTimeout(300);
  await page.click('[data-act="alertTest"][data-k="raid"]');
  // Pro section
  check(await page.locator('.pro-nav:has-text("Free for testers") a[data-page="pro-widgets"]').count() === 1, 'pro menu section');
  await page.click('nav.side a[data-page="pro-widgets"]'); await page.waitForTimeout(400);
  check(await page.locator('h1:has-text("Pro widgets")').count() === 1 && await page.locator('text=Pro is free for all testers').count() === 1, 'pro widgets page');
  await page.click('[data-act="wPreviewTest"][data-t="pack"]'); await page.waitForTimeout(3600);
  check(await page.frameLocator('#ovpStage iframe').locator('.card.flip').count() >= 1, 'pack shows in pro preview');
  await page.evaluate(() => { document.getElementById('main').scrollTop = 0; });
  await page.screenshot({ path: path.join(OUT, '20-pro-widgets.png') });
  await page.screenshot({ path: path.join(OUT, '20b-pro-widgets-full.png'), fullPage: true });
  await page.click('nav.side a[data-page="pro-chat"]'); await page.waitForTimeout(400);
  await page.click('[data-act="chatStyle"][data-s="glass"]'); await page.waitForTimeout(300);
  await page.fill('#proCss', '.m { border-left: 4px solid hotpink; }'); await page.click('[data-act="proCssSave"]'); await page.waitForTimeout(300);
  await page.click('[data-act="testChat"]'); await page.waitForTimeout(600);
  await page.reload ? null : null;
  check(await ovPages.chat.evaluate(() => document.body.className.includes('style-glass') && document.getElementById('customCss').textContent.includes('hotpink')), 'glass + custom css reach the OBS overlay');
  check(await page.evaluate(() => App.S.chatOverlay.style === 'glass' && App.S.chatOverlay.customCss.includes('hotpink')), 'glass style + custom css saved');
  await page.screenshot({ path: path.join(OUT, '21-pro-chat.png') });
  await page.click('nav.side a[data-page="pro-appearance"]'); await page.waitForTimeout(3800);
  await page.screenshot({ path: path.join(OUT, '22-pro-appearance.png') });

  await page.click('nav.side a[data-page="chatoverlay"]'); await page.waitForTimeout(300);
  await page.click('[data-act="testChat"]');
  // 7TV / BTTV emotes
  await page.click('nav.side a[data-page="dashboard"]'); await page.waitForTimeout(200);
  await page.evaluate(() => App.onChat({ kind: 'chat', id: 'emo1', login: 'nightowl', name: 'nightowl', color: '#F5B544', badges: { subscriber: '1' }, text: 'catJAM this song monkaS', platform: 'twitch', time: Date.now() }));
  await page.waitForTimeout(150);
  check(await page.locator('.chatline img.e[src*="cdn.7tv.app/emote/e1"]').count() >= 1, '7TV emote shows in chat');
  check(await page.locator('.chatline img.e[src*="cdn.betterttv.net/emote/b1"]').count() >= 1, 'BTTV emote shows in chat');
  // Scrolling up pauses chat and shows a "new messages" button; clicking it jumps back down
  await page.evaluate(() => { for (let i = 0; i < 40; i++) App.onChat({ kind: 'chat', id: 'f' + i, login: 'filler', name: 'filler', color: '#aaa', badges: {}, text: 'line ' + i, platform: 'twitch', time: Date.now() }); });
  await page.evaluate(() => { const b = document.getElementById('dashChat'); b.scrollTop = 0; b.dispatchEvent(new Event('scroll')); });
  await page.evaluate(() => { for (let i = 0; i < 3; i++) App.onChat({ kind: 'chat', id: 'n' + i, login: 'later', name: 'later', color: '#aaa', badges: {}, text: 'new ' + i, platform: 'twitch', time: Date.now() }); });
  check(await page.locator('#dashChat .chat-jump:visible:has-text("3 new messages")').count() === 1, 'new messages button shows when scrolled up');
  await page.click('#dashChat .chat-jump'); await page.waitForTimeout(100);
  check(await page.evaluate(() => { const b = document.getElementById('dashChat'); return b.scrollHeight - b.scrollTop - b.clientHeight < 5; }), 'jumps back to the newest message');
  await page.evaluate(() => App.tw.emit('chatGap', { from: Date.now() - 12 * 60000, to: Date.now() }));
  check(await page.locator('#dashChat .chatline.event:has-text("was disconnected for 12 min")').count() === 1, 'chat says when it was disconnected');
  await page.screenshot({ path: path.join(OUT, '37-chat-gap-notice.png') });

  // Session log
  await page.waitForTimeout(1300);
  const logs = await page.evaluate(() => (window.__logs || []).map(l => `[${l.area}] ${l.text}`));
  check(logs.some(l => /^\[app\] logged in as teststreamer/.test(l)), 'log: session start');
  check(logs.some(l => /^\[chat\] twitch · nightowl: catJAM this song monkaS/.test(l)), 'log: chat messages');
  check(logs.some(l => /^\[chat\] kick · KickFan: hello from kick/.test(l)), 'log: kick chat messages');
  check(logs.some(l => /^\[event\] twitch · follow/.test(l)), 'log: events');
  check(logs.some(l => /^\[twitch-chat\] chat was down 720s/.test(l)), 'log: chat gap');
  await page.click('nav.side a[data-page="settings"]'); await page.waitForTimeout(400);
  check(await page.locator('#logsCard [data-act="logSave"]').count() === 3, 'logs card with save buttons');
  await page.click('#logsCard button.primary[data-act="logSave"]'); await page.waitForTimeout(200);
  check(await page.evaluate(() => window.__savedLog) === 'current', 'save this session log');
  await page.evaluate(() => document.getElementById('logsCard').scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: path.join(OUT, '38-logs.png') });
  await page.click('nav.side a[data-page="dashboard"]'); await page.waitForTimeout(200);

  // Hearth Points
  await page.evaluate(() => {
    const mk = (login, text, platform = 'twitch', extra = {}) => App.onChat({ kind: 'chat', id: 'p' + login + platform + Math.random(), login, name: login, color: '#9ad', badges: {}, text, pieces: [{ type: 'text', text }], platform, time: Date.now(), ...extra });
    mk('nightowl', 'gg that was sick', 'twitch', { isSub: true }); mk('KickFan', 'hello from kick again', 'kick'); mk('kickregular', 'lol', 'kick');
    App.pointsLast = 0; return App.pointsTick();
  });
  await page.waitForTimeout(300);
  const pts = await page.evaluate(() => App.S.points.users);
  check(pts['twitch:lurkerlou'] && pts['twitch:lurkerlou'].p === 10, 'Twitch lurker earned from the viewer list');
  check(pts['twitch:nightowl'] && pts['twitch:nightowl'].p > 15, 'Twitch chatter earned more (sub bonus too)');
  check(pts['kick:kickfan'] && pts['kick:kickfan'].m === 5 && !pts['kick:kick:kickfan'], 'Kick chatter earned (one record per viewer)');
  check(!pts['twitch:teststreamer'] && !pts['twitch:nightbot'], 'streamer and bots earn nothing');
  await page.evaluate(() => { for (let i = 0; i < 6; i++) { App.pointsLast = 0; App.pointsActive.set('kick:kickfan', { platform: 'kick', login: 'kickfan', name: 'KickFan' }); App.pointsTick(); } });
  await page.waitForTimeout(400);
  await page.evaluate(() => App.onChat({ kind: 'chat', id: 'pts-cmd', login: 'nightowl', name: 'nightowl', color: '#9ad', badges: {}, text: '!points', pieces: [{ type: 'text', text: '!points' }], platform: 'twitch', time: Date.now() }));
  await page.waitForTimeout(200);
  check(await page.evaluate(() => App.chat.some(m => m.self && /@nightowl you have \d+ Hearth Points \(#\d\)/.test(m.text))), 'bot answers !points in Twitch chat');
  await page.evaluate(() => { App.S.points.users['kick:kickfan'].p = 900; App.onChat({ kind: 'chat', id: 'pts-pack', login: 'kickfan', name: 'KickFan', color: '#9ad', badges: {}, text: '!pack', pieces: [{ type: 'text', text: '!pack' }], platform: 'kick', time: Date.now() }); });
  await page.waitForTimeout(200);
  check(await page.evaluate(() => App.S.points.users['kick:kickfan'].p === 400 && !!App.S.packs.collections['kick:kickfan']), 'Kick viewer bought a card pack with points');
  check(await page.evaluate(() => App.chat.some(m => m.kind === 'event' && /Kick · @KickFan redeemed Open a card pack/.test(m.text))), 'Kick reply shows in the app chat');
  await page.click('nav.side a[data-page="pro-points"]'); await page.waitForTimeout(400);
  check(await page.locator('#ptsList tr:has-text("KickFan")').count() === 1, 'viewers list');
  await page.screenshot({ path: path.join(OUT, '40-hearth-points.png') });
  await page.evaluate(() => { document.getElementById('main').scrollTop = 99999; });
  await page.screenshot({ path: path.join(OUT, '41-hearth-points-viewers.png') });
  await page.fill('#ptsSearch', 'lurk'); await page.waitForTimeout(150);
  check(await page.locator('#ptsList tbody tr').count() === 1, 'search viewers');
  await page.fill('#ptsSearch', ''); 
  await page.click('nav.side a[data-page="dashboard"]'); await page.waitForTimeout(200);

  // Chat inside the app keeps showing new messages after hundreds of them (long streams).
  {
    await page.click('nav.side a[data-page="dashboard"]'); await page.waitForTimeout(300);
    for (let i = 0; i < 400; i++) {
      await page.evaluate((i) => App.onChat({ kind: 'chat', id: 'long' + i, login: 'u' + (i % 37), name: 'User' + (i % 37), color: '#9ad', badges: {}, text: (i % 5 ? 'message ' : 'a much longer message that wraps onto a few lines in the chat box so the heights differ ') + i, pieces: [{ type: 'text', text: 'message ' + i }], platform: i % 3 ? 'twitch' : 'kick', time: Date.now() }), i);
      if (i % 50 === 0) await page.waitForTimeout(30);
    }
    await page.waitForTimeout(300);
    const st = await page.evaluate(() => { const b = document.getElementById('dashChat'); const last = b.querySelector('.chat-jump').previousElementSibling; const br = b.getBoundingClientRect(), lr = last.getBoundingClientRect(); return { pinned: b.dataset.pinned, lastText: last.textContent, visible: lr.bottom <= br.bottom + 2 && lr.top >= br.top - 2, lines: b.children.length }; });
    check(st.pinned === '1' && st.visible && /message 399/.test(st.lastText) && st.lines <= 152, 'in-app chat still follows after 400 messages: ' + JSON.stringify(st));
  }

  // A broken step (here: giveaways) can't stop chat from showing, and the problem goes in the session log.
  {
    await page.evaluate(() => { window.__realHandle = GiveawayKit.handle; GiveawayKit.handle = () => { throw new Error('test failure'); }; });
    for (const t of ['still shows one', 'still shows two']) await page.evaluate((t) => App.tw.emit('chat', { kind: 'chat', id: t, login: 'pixelpal', name: 'pixelpal', badges: {}, text: t, pieces: [{ type: 'text', text: t }], platform: 'twitch', time: Date.now() }), t);
    await page.waitForTimeout(1300);
    check(await page.locator('#dashChat >> text=still shows two').count() === 1, 'chat shows in the app even when a later step fails');
    check(await ovPages.chat.locator('text=still shows two').count() === 1, 'chat reaches OBS even when a later step fails');
    check(await page.evaluate(() => window.__logs.filter(l => l.area === 'error' && /giveaway failed: test failure/.test(l.text)).length === 1), 'the failure is logged once, not every message');
    await page.evaluate(() => { GiveawayKit.handle = window.__realHandle; });
  }

  // The OBS chat overlay recovers by itself when its link to the app dies without closing.
  {
    const healed = await ctx.newPage();
    await healed.goto(`http://127.0.0.1:${port}/overlay/chat?wd=3`); await healed.waitForTimeout(600);
    const chatLine = (id, text) => page.evaluate(([id, text]) => App.onChat({ kind: 'chat', id, login: 'pixelpal', name: 'pixelpal', badges: {}, text, pieces: [{ type: 'text', text }], platform: 'twitch', time: Date.now() }), [id, text]);
    await chatLine('h1', 'before the link died');
    await healed.waitForTimeout(300);
    check(await healed.locator('text=before the link died').count() === 1, 'chat overlay shows chat');
    ov.stall(); // the app forgets the OBS connection, but it stays open: nothing arrives anymore
    await chatLine('h2', 'lost while the link was dead');
    await healed.waitForTimeout(5500);
    await chatLine('h3', 'back after reconnecting');
    await healed.waitForTimeout(400);
    check(await healed.locator('text=back after reconnecting').count() === 1, 'chat overlay reconnects by itself after a dead link');
    await healed.close();
    await page.waitForTimeout(4000);
    check(await ovPages.chat.locator('text=back after reconnecting').count() === 1, 'the main chat overlay also came back on its own');
    for (const k of ['alerts', 'packs', 'chat']) await ovPages[k].waitForTimeout(0); // they were stalled too; they reconnect on their own within 40s
    await page.waitForTimeout(300);
    await page.bringToFront();
  }

  // Text to Speech (Pro)
  await page.click('nav.side a[data-page="pro-tts"]'); await page.waitForTimeout(300);
  check(await page.locator('h1:has-text("Text to Speech (TTS)")').count() === 1, 'TTS page in the Pro menu');
  check(await page.locator('[data-act="ttsDownload"]').count() === 1, 'voices download only when asked');
  await page.evaluate(() => App.onChat({ kind: 'chat', id: 'tts0', login: 'nightowl', name: 'nightowl', badges: {}, text: '!tts too early', pieces: [{ type: 'text', text: '!tts too early' }], platform: 'twitch', time: Date.now() }));
  check(await page.evaluate(() => !window.__spoken && App.ttsQueue.length === 0), 'nothing is read before the voices are downloaded');
  await page.screenshot({ path: path.join(OUT, '42-tts-start.png'), fullPage: true });
  await page.click('[data-act="ttsDownload"]'); await page.waitForTimeout(320);
  check(await page.locator('#ttsEngine .meter').count() === 1, 'download progress shows');
  await page.screenshot({ path: path.join(OUT, '43-tts-downloading.png') });
  await page.waitForSelector('#ttsEngine .ok', { timeout: 5000 });
  check(await page.evaluate(() => App.S.tts.downloaded === true), 'remembers the voices are downloaded');
  await ovPages.alerts.reload(); await ovPages.alerts.waitForTimeout(500); // start with an empty alert line in OBS
  // chat command, with emotes and links left out
  const say = (login, text, extra = {}) => page.evaluate(([login, text, extra]) => App.onChat({ kind: 'chat', id: 'tts' + Math.random(), login, name: login, color: '#9ad', badges: {}, text, pieces: [{ type: 'text', text }], platform: 'twitch', time: Date.now(), ...extra }), [login, text, extra]);
  await say('nightowl', '!tts hello chat catJAM check https://spam.link now');
  await page.waitForTimeout(250);
  check(await page.evaluate(() => window.__spoken.some(s => s.text === 'nightowl says: hello chat check now' && s.voice === 'af_heart')), 'command is read with the main voice, without emotes or links');
  check(await page.locator('#ttsQueue .item').count() >= 1, 'queue shows the message');
  await ovPages.alerts.waitForSelector('.box.tts', { timeout: 4000 });
  await ovPages.alerts.screenshot({ path: path.join(OUT, '44-overlay-tts.png') });
  await page.waitForFunction(() => App.ttsQueue.length === 0, null, { timeout: 8000 }).catch(() => {});
  check(await page.evaluate(() => App.ttsQueue.length === 0), 'OBS reports when the message is done and the queue empties');
  await say('nightowl', '!tts again please');
  await page.waitForTimeout(150);
  check(await page.evaluate(() => App.chat.some(m => m.self && /@nightowl you can use !tts again in \d+s/.test(m.text))), 'per-viewer cooldown with a reply');
  await say('nightowl', '!tts spam'); await say('nightowl', '!tts spam'); await page.waitForTimeout(150);
  check(await page.evaluate(() => App.chat.filter(m => m.self && /@nightowl you can use !tts again/.test(m.text)).length === 1), 'spamming the command gets one reply, not many');
  await page.evaluate(() => { App.S.tts.banned = 'meanword'; });
  await say('pixelpal', '!tts you are a meanword');
  await page.waitForTimeout(150);
  check(await page.evaluate(() => App.chat.some(m => m.self && /@pixelpal that message can't be read out loud/.test(m.text))), 'blocked words are not read');
  await page.evaluate(() => { App.S.tts.command.cost = 5000; });
  await say('viewer_one', '!tts pay up');
  await page.waitForTimeout(150);
  check(await page.evaluate(() => App.chat.some(m => m.self && /@viewer_one !tts costs 5,000 Hearth Points/.test(m.text))), 'Hearth Points cost is checked');
  await say('mod_mia', '!tts mods talk free', { isMod: true });
  await page.waitForTimeout(250);
  check(await page.evaluate(() => window.__spoken.some(s => /mods talk free/.test(s.text))), 'mods never pay for TTS');
  await page.evaluate(() => { App.S.tts.command.cost = 0; });
  // Kick works too
  await page.evaluate(() => App.onChat({ kind: 'chat', id: 'ttsk', login: 'kick:kickfan', name: 'KickFan', badges: {}, text: '!tts hi from kick', pieces: [{ type: 'text', text: '!tts hi from kick' }], platform: 'kick', time: Date.now() }));
  await page.waitForTimeout(250);
  check(await page.evaluate(() => window.__spoken.some(s => s.text === 'KickFan says: hi from kick')), 'Kick viewers can use the command');
  // pause, then resume
  await page.click('[data-act="ttsPause"]'); await page.waitForTimeout(150);
  await say('lurkerlou', '!tts waiting my turn');
  await page.waitForTimeout(200);
  check(await page.evaluate(() => App.ttsQueue.some(i => i.state === 'waiting') && !window.__spoken.some(s => /waiting my turn/.test(s.text))), 'paused messages wait');
  await page.screenshot({ path: path.join(OUT, '45-tts-paused.png') });
  await page.click('[data-act="ttsPause"]'); await page.waitForTimeout(400);
  check(await page.evaluate(() => window.__spoken.some(s => /waiting my turn/.test(s.text))), 'resume reads waiting messages');
  // alerts read out loud
  await page.evaluate(() => App.onEvent({ kind: 'resub', user: 'nightowl', months: 9, message: 'nine months of cozy streams' }));
  await page.waitForTimeout(300);
  check(await page.evaluate(() => window.__spoken.some(s => s.text === 'nine months of cozy streams')), 'resub message is read out loud');
  await page.evaluate(() => App.onEvent({ kind: 'follow', user: 'someone' }));
  await page.waitForTimeout(200);
  check(await page.evaluate(() => !window.__spoken.some(s => /someone/.test(s.text))), 'follows are not read unless turned on');
  // channel points reward linked to TTS
  await page.evaluate(() => { App.S.rewardLinks.r2 = { action: 'tts', auto: true }; App.onEvent({ kind: 'redeem', user: 'pixelpal', login: 'pixelpal', reward: 'Hydrate!', rewardId: 'r2', redemptionId: 'x1', input: 'drink water streamer' }); });
  await page.waitForTimeout(300);
  check(await page.evaluate(() => window.__spoken.some(s => s.text === 'pixelpal says: drink water streamer')), 'channel point redeem is read out loud');
  await page.evaluate(() => App.onEvent({ kind: 'redeem', user: 'pixelpal', login: 'pixelpal', reward: 'Hydrate!', rewardId: 'r2', redemptionId: 'x2', input: 'meanword' }));
  await page.waitForTimeout(200);
  check(await page.evaluate(() => App.queue.some(q => q.redemptionId === 'x2')), 'blocked redeems wait in the queue for a refund');
  // skip and clear reach the overlay
  await say('mod_mia', '!skiptts', { isMod: true });
  await say('pixelpal', '!skiptts');
  await page.waitForTimeout(1300);
  check(await page.evaluate(() => window.__logs.filter(l => /skipped the message/.test(l.text)).length === 1), 'only mods can !skip');
  await page.evaluate(() => { App.S.commands.push({ id: 'cx', name: '!tts', aliases: [], reply: 'old tts command', perm: 'everyone', userCd: 0, globalCd: 0, enabled: true }); App.rerender(); });
  check(await page.locator('.warn:has-text("also a custom command")').count() === 1, 'warns when !tts is also a custom command');
  await page.evaluate(() => { App.S.commands = App.S.commands.filter(c => c.id !== 'cx'); App.rerender(); });
  await page.evaluate(() => { document.getElementById('main').scrollTop = 0; });
  await page.screenshot({ path: path.join(OUT, '46-tts-page.png'), fullPage: true });
  // test box
  await page.click('[data-act="ttsTest"][data-where="here"]'); await page.waitForTimeout(250);
  check(await page.evaluate(() => window.__spoken.some(s => /Thanks for hanging out/.test(s.text))), 'test box makes speech');
  // TTS shows up in Channel points and the alerts editor
  await page.click('nav.side a[data-page="points"]'); await page.waitForTimeout(400);
  await page.click('tr[data-id="r2"]'); await page.waitForTimeout(200);
  check(await page.locator('#rAction option[value="tts"]').count() === 1 && await page.locator('#rTtsRow:not(.hidden)').count() === 1, 'Channel points can read messages out loud');
  await page.screenshot({ path: path.join(OUT, '47-points-tts.png') });
  await page.click('nav.side a[data-page="widgets"]'); await page.waitForTimeout(300);
  check(await page.locator('.tts-chk input[data-bind="tts.alerts.resub"]:checked').count() >= 1, 'alerts editor has Read out loud');
  await page.screenshot({ path: path.join(OUT, '48-alerts-tts.png') });
  await page.evaluate(() => { App.S.rewardLinks.r2 = { action: 'alert', auto: false }; App.S.tts.banned = ''; });
  await page.click('nav.side a[data-page="dashboard"]'); await page.waitForTimeout(200);

  // Giveaways
  await page.click('nav.side a[data-page="giveaways"]'); await page.waitForTimeout(200);
  await page.fill('[data-bind="giveaway.keyword"]', '!hearth'); await page.press('[data-bind="giveaway.keyword"]', 'Tab'); await page.waitForTimeout(200);
  await page.click('[data-act="gaOpen"]'); await page.waitForTimeout(200);
  await page.evaluate(() => {
    const mk = (login, text, platform = 'twitch', extra = {}) => App.onChat({ kind: 'chat', id: 'g' + login + platform, login, name: login, color: '#7FB7FF', badges: {}, text, pieces: [{ type: 'text', text }], platform, time: Date.now(), ...extra });
    mk('nightowl', '!hearth'); mk('KickFan', 'gimme !hearth', 'kick'); mk('pixelpal', '!HEARTH'); mk('viewer_one', 'hi'); mk('cardfan', '!hearth lets go');
    mk('nightowl', '!hearth'); mk('KickViewer', '!hearth', 'kick'); mk('streamfriend', '!hearth'); mk('TestStreamer', '!hearth', 'twitch', { isBroadcaster: true });
  });
  await page.waitForTimeout(200);
  check(await page.locator('#gaList .ga-entry').count() === 6, 'six giveaway entries (one each, no streamer)');
  check(await page.locator('#gaList img.pf[alt="Kick"]').count() === 2, 'kick entries show the kick logo');
  await page.screenshot({ path: path.join(OUT, '24-giveaway-entries.png') });
  await page.click('[data-act="gaPick"]'); await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(OUT, '25-giveaway-rolling.png') });
  await page.waitForSelector('.ga-stage .ga-label:text("WINNER")', { timeout: 6000 });
  const winner = await page.evaluate(() => App.pages.giveaways.shown);
  await page.evaluate((w) => App.onChat({ kind: 'chat', id: 'after', login: w.login, name: w.name, color: '#C79BFF', badges: {}, text: 'NO WAY I won!! thank you', pieces: [{ type: 'text', text: 'NO WAY I won!! thank you' }], platform: w.platform, time: Date.now() + 5 }), winner);
  await page.waitForTimeout(200);
  check(await page.locator('#gaSaid .chatline').count() === 1, 'winner messages show under the winner');
  await page.screenshot({ path: path.join(OUT, '26-giveaway-winner.png') });
  await page.click('nav.side a[data-page="dashboard"]'); await page.waitForTimeout(200);
  await page.evaluate(() => App.openPackFor('TestStreamer', 'teststreamer', true));
  await page.waitForTimeout(900);
  await ovPages.alerts.screenshot({ path: path.join(OUT, '11-overlay-alerts.png') });
  await page.waitForTimeout(6500);
  await ovPages.packs.screenshot({ path: path.join(OUT, '12-overlay-packs.png') });
  await ovPages.chat.screenshot({ path: path.join(OUT, '13-overlay-chat.png') });
  check(await ovPages.chat.locator('.m').count() >= 4, 'chat overlay received messages: ' + await ovPages.chat.locator('.m').count());
  check(await ovPages.packs.waitForSelector('.card.flip', { timeout: 20000 }).then(() => true, () => false), 'pack cards flipped');

  // Discord: test post and schedule post
  await page.click('nav.side a[data-page="discord"]'); await page.waitForTimeout(200);
  await page.fill('input[data-bind="discord.webhook"]', 'https://discord.com/api/webhooks/123/abc_DEF');
  await page.locator('input[data-bind="discord.webhook"]').dispatchEvent('change');
  await page.click('[data-act="dcPostNow"]'); await page.waitForTimeout(300);
  await page.click('nav.side a[data-page="schedule"]'); await page.waitForTimeout(300);
  await page.click('[data-act="schPost"]'); await page.waitForTimeout(300);
  const dc = await page.evaluate(() => window.__discord);
  check(dc.length === 2 && dc[0].payload.embeds[0].title === "Card pack night!" && dc[1].png && dc[1].png.length > 1000, 'discord posts: ' + JSON.stringify(dc.map(d => d.payload.content)));

  // Settings: Kick disconnect and connect again by name
  await page.click('nav.side a[data-page="settings"]'); await page.waitForTimeout(200);
  await page.click('[data-act="kickDisconnect"]'); await page.waitForTimeout(200);
  await page.fill('#kickName', 'AnotherKick'); await page.click('[data-act="kickConnect"]'); await page.waitForTimeout(600);
  check(await page.locator('#kickBox:has-text("AnotherKick")').count() === 1, 'kick reconnect by name');
  await page.screenshot({ path: path.join(OUT, '19-settings-kick.png') });

  // Pro › Appearance: theme switch
  await page.click('nav.side a[data-page="pro-appearance"]'); await page.waitForTimeout(200);
  await page.click('[data-act="theme"][data-t="grape"]'); await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT, '14-settings-grape.png'), fullPage: true });
  await page.click('[data-act="theme"][data-t="daylight"]'); await page.waitForTimeout(200);
  await page.click('nav.side a[data-page="dashboard"]'); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, '15-dashboard-daylight.png') });

  // Can't reach Twitch at startup: keep the login and retry, don't show the login screen
  await page.evaluate(() => App.renderOffline(App.clientId()));
  await page.waitForTimeout(300);
  check(await page.locator('h1:text("Can\'t reach Twitch right now")').count() === 1, 'offline screen instead of login');
  check(await page.locator('[data-act="retryLogin"]').count() === 1 && await page.locator('#offlineWait').count() === 1, 'retry button and countdown');
  await page.screenshot({ path: path.join(OUT, '39-cant-reach-twitch.png') });
  await page.click('[data-act="retryLogin"]'); await page.waitForTimeout(800);
  check(await page.locator('nav.side').count() === 1, 'retry logs straight back in');
  await browser.close(); await ov.close();
  if (errors.length) { console.log('PROBLEMS:\n' + errors.join('\n')); process.exitCode = 1; }
  else console.log('UI test passed. Screenshots in ' + OUT);
})().catch(e => { console.error(e); process.exit(1); });
