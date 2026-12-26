'use strict';
// Plain Node tests for the parts that don't need Electron: settings store, overlay server, web helpers, chat parser, bot.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { Store, DEFAULTS } = require('../src/main/store');
const { createOverlayServer } = require('../src/main/server');
const net = require('../src/main/net');
const IRC = require('../src/renderer/irc');
const { Bot, openPack, formatDuration } = require('../src/renderer/bot');
const Kick = require('../src/renderer/kick');
const GA = require('../src/renderer/giveaway');
const EK = require('../src/renderer/emotes');
const EV = require('../src/overlays/events-kit');
const LB = require('../src/overlays/labels-kit');
const PK = require('../src/renderer/points');
const TK = require('../src/renderer/tts');
const { createTtsEngine } = require('../src/main/tts');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

function get(port, p) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: p }, (res) => {
      let body = ''; res.on('data', d => (body += d)); res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body }));
    }).on('error', reject);
  });
}

test('store saves, merges defaults and survives a broken file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa-'));
  const f = path.join(dir, 'settings.json');
  const s = new Store(f);
  assert.strictEqual(s.get('chatOverlay.size'), DEFAULTS.chatOverlay.size);
  s.set('discord.webhook', 'x'); s.set('new.deep.key', 5); s.saveNow();
  const s2 = new Store(f);
  assert.strictEqual(s2.get('discord.webhook'), 'x');
  assert.strictEqual(s2.get('new.deep.key'), 5);
  assert.strictEqual(s2.get('alerts.follow.enabled'), true);
  fs.writeFileSync(f, '{ broken');
  const s3 = new Store(f);
  assert.strictEqual(s3.get('discord.webhook'), '');
  assert.ok(fs.readdirSync(dir).some(n => n.includes('.broken-')));
});

test('overlay server serves pages, config, media and live events', async () => {
  const media = fs.mkdtempSync(path.join(os.tmpdir(), 'sa-m-'));
  fs.writeFileSync(path.join(media, 'ding.mp3'), 'ID3');
  const ov = createOverlayServer({ overlayDir: path.join(__dirname, '..', 'src', 'overlays'), mediaDir: media, getConfig: n => (n === 'chat' ? { size: 20 } : undefined) });
  const port = await ov.listen(0).then(() => ov.server.address().port);
  try {
    let r = await get(port, '/overlay/chat'); assert.strictEqual(r.status, 200); assert.match(r.body, /Chat overlay/);
    r = await get(port, '/overlay/alerts'); assert.strictEqual(r.status, 200);
    r = await get(port, '/overlay/packs'); assert.strictEqual(r.status, 200);
    r = await get(port, '/overlay/common.js'); assert.strictEqual(r.status, 200);
    r = await get(port, '/config/chat'); assert.deepStrictEqual(JSON.parse(r.body), { size: 20 });
    r = await get(port, '/config/nope'); assert.strictEqual(r.status, 404);
    r = await get(port, '/media/ding.mp3'); assert.strictEqual(r.status, 200); assert.strictEqual(r.type, 'audio/mpeg');
    r = await get(port, '/media/..%2F..%2Fetc%2Fpasswd'); assert.notStrictEqual(r.status, 200);
    r = await get(port, '/overlay/../main/main.js'); assert.notStrictEqual(r.status, 200);
    // live events
    const got = await new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: '/events/chat' }, (res) => {
        let buf = '';
        res.on('data', d => { buf += d; if (buf.includes('hello')) { res.destroy(); resolve(buf); } });
        setTimeout(() => ov.broadcast('chat', { type: 'msg', text: 'hello' }), 100);
      }).on('error', reject);
    });
    assert.match(got, /data: \{"type":"msg","text":"hello"\}/);
  } finally { await ov.close(); }
});

test('web helpers only allow known hosts and real Discord webhooks', async () => {
  assert.strictEqual(net.validWebhook('https://discord.com/api/webhooks/123456/abcDEF-_x'), true);
  assert.strictEqual(net.validWebhook('https://evil.com/api/webhooks/1/a'), false);
  assert.strictEqual(net.validWebhook('https://discord.com/api/webhooks/1/a?x=1'), false);
  const r = await net.request({ url: 'https://example.com/' });
  assert.strictEqual(r.error, 'Host not allowed');
  const r2 = await net.request({ url: 'http://api.twitch.tv/helix' });
  assert.strictEqual(r2.error, 'Host not allowed');
});

test('version compare handles betas', () => {
  assert.strictEqual(net.newerVersion('0.1.0-beta.2', '0.1.0-beta.1'), true);
  assert.strictEqual(net.newerVersion('v0.1.0', '0.1.0-beta.9'), true);
  assert.strictEqual(net.newerVersion('0.1.0-beta.1', '0.1.0-beta.1'), false);
  assert.strictEqual(net.newerVersion('0.0.9', '0.1.0-beta.1'), false);
  assert.strictEqual(net.newerVersion('1.0.0', '0.9.9'), true);
});

test('chat parser reads tags, badges, emotes and actions', () => {
  const line = '@badge-info=subscriber/8;badges=moderator/1,subscriber/6;color=#FF4500;display-name=Night_Owl;emotes=25:6-10;first-msg=0;id=abc-1;mod=1;subscriber=1;user-id=42 :night_owl!night_owl@night_owl.tmi.twitch.tv PRIVMSG #me :hello Kappa 😀 ok';
  const m = IRC.toChat(IRC.parseLine(line));
  assert.strictEqual(m.name, 'Night_Owl'); assert.strictEqual(m.login, 'night_owl');
  assert.strictEqual(m.isMod, true); assert.strictEqual(m.isSub, true);
  assert.deepStrictEqual(m.pieces.map(p => p.type), ['text', 'emote', 'text']);
  assert.strictEqual(m.pieces[1].text, 'Kappa');
  const act = IRC.toChat(IRC.parseLine(':a!a@a PRIVMSG #me :\u0001ACTION waves\u0001'));
  assert.strictEqual(act.action, true); assert.strictEqual(act.text, 'waves');
  const esc = IRC.parseLine('@msg=hi\\sthere\\:x :tmi PRIVMSG #me :x');
  assert.strictEqual(esc.tags.msg, 'hi there;x');
  // emote positions count code points: emoji before the emote
  const em = IRC.toChat(IRC.parseLine('@emotes=25:2-6 :a!a@a PRIVMSG #me :😀 Kappa'));
  assert.strictEqual(em.pieces.find(p => p.type === 'emote').text, 'Kappa');
});

test('chat parser reads subs, gifts and raids', () => {
  const raid = IRC.toEvent(IRC.parseLine('@msg-id=raid;msg-param-displayName=Friend;msg-param-viewerCount=37;display-name=Friend :tmi.twitch.tv USERNOTICE #me'));
  assert.deepStrictEqual([raid.kind, raid.user, raid.amount], ['raid', 'Friend', 37]);
  const re = IRC.toEvent(IRC.parseLine('@msg-id=resub;msg-param-cumulative-months=9;display-name=Bob :tmi.twitch.tv USERNOTICE #me :love it'));
  assert.deepStrictEqual([re.kind, re.months, re.message], ['resub', 9, 'love it']);
  const gift = IRC.toEvent(IRC.parseLine('@msg-id=submysterygift;msg-param-mass-gift-count=5;display-name=Gen :tmi.twitch.tv USERNOTICE #me'));
  assert.deepStrictEqual([gift.kind, gift.amount], ['gift', 5]);
});

test('bot answers commands with variables, permissions and cooldowns', () => {
  const state = {
    commands: [
      { id: 'a', name: '!socials', aliases: ['!links'], reply: 'Hi {user}, links here ({count})', perm: 'everyone', userCd: 30, globalCd: 5, enabled: true },
      { id: 'b', name: '!so', aliases: [], reply: 'Check out {target}!', perm: 'mods', userCd: 0, globalCd: 0, enabled: true },
      { id: 'c', name: '!off', aliases: [], reply: 'x', perm: 'everyone', userCd: 0, globalCd: 0, enabled: false }
    ],
    builtins: { uptime: true, commandsList: true, cards: true },
    packs: { cards: [{ id: 'k1' }, { id: 'k2' }], collections: { viewer: { k1: 2, k2: 1 } } },
    stream: { live: true, startedAt: new Date(Date.now() - 3725000).toISOString(), game: 'Chess' },
    channel: 'Me'
  };
  const bot = new Bot(() => state);
  const viewer = { login: 'viewer', name: 'Viewer', text: '!socials' };
  const t0 = 1_000_000;
  assert.strictEqual(bot.handle(viewer, t0), 'Hi Viewer, links here (1)');
  assert.strictEqual(bot.handle(viewer, t0 + 1000), null, 'global cooldown');
  assert.strictEqual(bot.handle({ ...viewer, login: 'other', name: 'Other', text: '!LINKS' }, t0 + 6000), 'Hi Other, links here (2)');
  assert.strictEqual(bot.handle(viewer, t0 + 12000), null, 'per-user cooldown');
  assert.strictEqual(bot.handle({ ...viewer, isMod: true, text: '!socials' }, t0 + 12000), 'Hi Viewer, links here (3)', 'mods skip cooldowns');
  assert.strictEqual(bot.handle({ ...viewer, text: '!so @Friend' }, t0), null, 'viewers cannot use mod commands');
  assert.strictEqual(bot.handle({ ...viewer, isMod: true, text: '!so @Friend' }, t0), 'Check out Friend!');
  assert.strictEqual(bot.handle({ ...viewer, text: '!off' }, t0), null);
  assert.strictEqual(bot.handle({ ...viewer, text: 'hello' }, t0), null);
  assert.match(bot.handle({ login: 'z', name: 'Z', text: '!uptime' }), /Me has been live for 1h 2m/);
  assert.match(bot.handle({ login: 'z2', name: 'Z2', text: '!commands' }), /!socials .*!uptime/);
  assert.strictEqual(bot.handle({ login: 'viewer', name: 'Viewer', text: '!cards' }), 'Viewer has 3 cards (2 of 2 different).');
});

test('timers wait for time and chat activity, and only post while live', () => {
  const bot = new Bot(() => ({ commands: [], builtins: {}, stream: {} }));
  const timers = [{ id: 't', enabled: true, message: 'Follow!', minutes: 10, minLines: 3 }];
  const t0 = 5_000_000;
  assert.deepStrictEqual(bot.dueTimers(timers, true, t0), []);
  assert.deepStrictEqual(bot.dueTimers(timers, true, t0 + 11 * 60000), [], 'not enough chat yet');
  for (let i = 0; i < 3; i++) bot.handle({ login: 'a', name: 'A', text: 'hi' }, t0);
  assert.deepStrictEqual(bot.dueTimers(timers, false, t0 + 11 * 60000), [], 'offline');
  assert.deepStrictEqual(bot.dueTimers(timers, true, t0 + 11 * 60000), ['Follow!']);
  assert.deepStrictEqual(bot.dueTimers(timers, true, t0 + 12 * 60000), []);
});

test('card packs follow rarity odds', () => {
  const cards = [{ id: 'c', name: 'C', rarity: 'common' }, { id: 'l', name: 'L', rarity: 'legendary' }];
  let seed = 1; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const counts = { c: 0, l: 0 };
  for (let i = 0; i < 2000; i++) for (const c of openPack(cards, 3, rand)) counts[c.id]++;
  const share = counts.l / (counts.c + counts.l);
  assert.ok(share > 0.04 && share < 0.09, 'legendary share ' + share);
  assert.deepStrictEqual(openPack([], 3), []);
  assert.strictEqual(formatDuration(3725000), '1h 2m');
});

test('Kick messages, emotes and alerts are read correctly', () => {
  const m = Kick.toChat({ id: 'x1', content: 'gg [emote:37226:KEKLEO] nice', type: 'message', sender: { id: 9, username: 'KickFan', slug: 'kickfan', identity: { color: '#FF00AA', badges: [{ type: 'moderator' }, { type: 'subscriber', count: 3 }] } } });
  assert.strictEqual(m.platform, 'kick'); assert.strictEqual(m.name, 'KickFan'); assert.strictEqual(m.login, 'kick:kickfan');
  assert.strictEqual(m.isMod, true); assert.strictEqual(m.isSub, true); assert.strictEqual(m.text, 'gg KEKLEO nice');
  assert.strictEqual(m.pieces[1].url, 'https://files.kick.com/emotes/37226/fullsize');
  assert.deepStrictEqual(Kick.toEvent('App\\Events\\SubscriptionEvent', { username: 'a', months: 1 }).kind, 'sub');
  assert.deepStrictEqual(Kick.toEvent('App\\Events\\SubscriptionEvent', { username: 'a', months: 4 }).kind, 'resub');
  const g = Kick.toEvent('App\\Events\\GiftedSubscriptionsEvent', { gifter_username: 'G', gifted_usernames: ['a', 'b', 'c'] });
  assert.deepStrictEqual([g.kind, g.user, g.amount], ['gift', 'G', 3]);
  const h = Kick.toEvent('App\\Events\\StreamHostEvent', { host_username: 'H', number_viewers: 12 });
  assert.deepStrictEqual([h.kind, h.amount], ['raid', 12]);
  assert.strictEqual(Kick.toEvent('App\\Events\\FollowersUpdated', { followersCount: 5 }), null, 'count-only follow updates are ignored');
  assert.strictEqual(Kick.toEvent('App\\Events\\FollowersUpdated', { followed: true, username: 'F' }).kind, 'follow');
});

test('overlay server sends videos in parts', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa-vid-'));
  fs.writeFileSync(path.join(dir, 'clip.webm'), Buffer.alloc(1000, 7));
  const srv = createOverlayServer({ overlayDir: path.join(__dirname, '..', 'src', 'overlays'), mediaDir: dir, getConfig: () => ({}) });
  const port = await srv.listen(0).then(() => srv.server.address().port);
  const part = await new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port, path: '/media/clip.webm', headers: { Range: 'bytes=100-199' } }, (res) => {
    let n = 0; res.on('data', d => (n += d.length)); res.on('end', () => resolve({ status: res.statusCode, range: res.headers['content-range'], type: res.headers['content-type'], n }));
  }).on('error', reject));
  assert.deepStrictEqual(part, { status: 206, range: 'bytes 100-199/1000', type: 'video/webm', n: 100 });
  const whole = await get(port, '/media/clip.webm');
  assert.strictEqual(whole.status, 200);
  const logo = await get(port, '/overlay/img/kick.png');
  assert.strictEqual(logo.status, 200);
  await srv.close();
});

test('7TV, BTTV and FFZ emotes load and replace words', async () => {
  const answers = {
    'https://7tv.io/v3/users/twitch/123': { emote_set: { emotes: [{ id: 'a1', name: 'catJAM', data: { host: { url: '//cdn.7tv.app/emote/a1', files: [{ name: '1x.webp' }, { name: '2x.webp' }] } } }, { id: 'a2', name: 'Shared', data: { host: { url: '//cdn.7tv.app/emote/a2', files: [{ name: '1x.avif' }] } } }] } },
    'https://7tv.io/v3/emote-sets/global': { emotes: [{ id: 'g1', name: 'EZ', data: { host: { url: '//cdn.7tv.app/emote/g1', files: [{ name: '1x.webp' }] } } }] },
    'https://api.betterttv.net/3/cached/users/twitch/123': { channelEmotes: [{ id: 'b1', code: 'monkaS' }], sharedEmotes: [{ id: 'b2', code: 'Shared' }] },
    'https://api.betterttv.net/3/cached/emotes/global': [{ id: 'b3', code: 'LUL' }],
    'https://api.frankerfacez.com/v1/room/id/123': { sets: { 9: { emoticons: [{ name: 'OMEGALUL', urls: { 1: '//cdn.frankerfacez.com/emote/1/1' } }] } } },
    'https://api.frankerfacez.com/v1/set/global': { default_sets: [3], sets: { 3: { emoticons: [{ name: 'ZrehplaR', urls: { 1: 'https://cdn.frankerfacez.com/emote/2/1' } }] }, 4: { emoticons: [{ name: 'NotDefault', urls: { 1: 'x' } }] } } }
  };
  const get = async (url) => (answers[url] ? { ok: true, data: answers[url] } : { ok: false, status: 404 });
  const { map, counts } = await EK.load('123', get);
  assert.strictEqual(map.get('catJAM').url, 'https://cdn.7tv.app/emote/a1/1x.webp');
  assert.strictEqual(map.get('Shared').source, '7TV', '7TV wins a name clash');
  assert.strictEqual(map.get('monkaS').url, 'https://cdn.betterttv.net/emote/b1/1x');
  assert.strictEqual(map.get('OMEGALUL').url, 'https://cdn.frankerfacez.com/emote/1/1');
  assert(map.has('ZrehplaR') && !map.has('NotDefault'), 'FFZ global uses default sets only');
  assert.deepStrictEqual(counts, { '7TV': 3, BTTV: 2, FFZ: 2 });
  const pieces = EK.apply([{ type: 'text', text: 'lol catJAM  so good ' }, { type: 'emote', id: '25', text: 'Kappa' }, { type: 'text', text: ' monkaS' }], map);
  assert.deepStrictEqual(pieces.map(p => p.type + ':' + p.text), ['text:lol ', 'emote:catJAM', 'text:  so good ', 'emote:Kappa', 'text: ', 'emote:monkaS']);
  assert.strictEqual(EK.apply([{ type: 'text', text: 'catjam' }], map)[0].type, 'text', 'names match exactly');
  const off = await EK.load('123', get, { seventv: false, bttv: true, ffz: false });
  assert(!off.map.has('catJAM') && off.map.has('LUL'), 'services can be turned off');
  const broken = await EK.load('123', async () => { throw new Error('offline'); });
  assert.strictEqual(broken.map.size, 0, 'offline is fine');
});

test('recent events widgets pick and word events', () => {
  const recent = [
    { kind: 'follow', user: 'amy', platform: 'twitch' }, { kind: 'resub', user: 'bob', months: 7, platform: 'twitch' },
    { kind: 'gift', user: 'cat', amount: 5, platform: 'kick' }, { kind: 'bits', user: 'dan', amount: 300, platform: 'twitch' },
    { kind: 'follow', user: 'eve', platform: 'kick' }, { kind: 'redeem', user: 'fay', reward: 'Hydrate', platform: 'twitch' }
  ];
  const w = { kinds: { follow: true, sub: true, gift: false, bits: false, raid: false, redeem: false }, count: 5 };
  assert.deepStrictEqual(EV.pick(recent, w).map(e => e.user), ['amy', 'bob', 'eve'], 'resubs count as subs');
  assert.deepStrictEqual(EV.pick(recent, { ...w, platform: 'kick' }).map(e => e.user), ['eve']);
  assert.deepStrictEqual(EV.pick(recent, { ...w, count: 1 }).map(e => e.user), ['amy']);
  assert.strictEqual(EV.format(recent[1], {}), '<span class="name">bob</span> · 7 months');
  assert.strictEqual(EV.format(recent[2], { formats: { gift: '{user} gifted {amount}!' } }), '<span class="name">cat</span> gifted 5!');
  assert.strictEqual(EV.format({ kind: 'follow', user: '<b>x</b>' }, {}), '<span class="name">&lt;b&gt;x&lt;/b&gt;</span>', 'names are escaped');
  assert.strictEqual(EV.normalize({ newestOnTop: 'false' }).newestOnTop, false);
  assert.strictEqual(EV.normalize({ style: { size: 40 } }).style.color, '#FFFFFF', 'missing settings get defaults');
});

test('labels: latest, top and counts for each period', () => {
  const now = new Date(2026, 11, 19, 20, 0).getTime(); // Saturday evening
  const day = 86400000, d = { log: [], totals: {} };
  const add = (ev, ago) => LB.addEvent(d, { platform: 'twitch', ...ev, time: now - ago });
  add({ kind: 'gift', user: 'oldbig', amount: 50 }, 45 * day);      // older than the 40-day log, all-time only
  add({ kind: 'gift', user: 'lastmonth', amount: 20 }, 25 * day);  // November
  add({ kind: 'gift', user: 'amy', amount: 5 }, 3 * day);          // this month, before this week (Wed)
  add({ kind: 'gift', user: 'bob', amount: 3 }, 2 * 3600000);
  add({ kind: 'gift', user: 'amy', amount: 1, platform: 'kick' }, 3600000);
  add({ kind: 'follow', user: 'f1' }, 6 * day); add({ kind: 'follow', user: 'f2', platform: 'kick' }, 600000);
  add({ kind: 'resub', user: 'loyal', months: 30 }, 10 * day); add({ kind: 'sub', user: 'newbie' }, 60000);
  add({ kind: 'bits', user: 'c1', amount: 100 }, 5000); add({ kind: 'bits', user: 'c1', amount: 250 }, 4000);
  const ctx = { now, streamStart: now - 3 * 3600000 };
  const v = (l) => LB.compute(l, d, ctx).text;
  assert.strictEqual(v({ type: 'latest-follower' }), 'f2');
  assert.strictEqual(v({ type: 'latest-follower', platform: 'twitch' }), 'f1');
  assert.strictEqual(v({ type: 'latest-sub' }), 'newbie');
  assert.strictEqual(v({ type: 'latest-cheer', text: 'Last cheer: {name} ({amount})' }), 'Last cheer: c1 (250)');
  assert.strictEqual(v({ type: 'top-gifter', period: 'stream' }), 'bob (3)');
  assert.strictEqual(v({ type: 'top-gifter', period: 'month' }), 'amy (6)', 'Twitch and Kick add up');
  assert.strictEqual(v({ type: 'top-gifter', period: 'month', platform: 'twitch' }), 'amy (5)');
  assert.strictEqual(v({ type: 'top-gifter', period: 'all' }), 'oldbig (50)', 'all time keeps old events');
  assert.strictEqual(v({ type: 'top-sub', period: 'all' }), 'loyal (30 months)');
  assert.strictEqual(v({ type: 'count-followers', period: 'today' }), '1');
  assert.strictEqual(v({ type: 'count-followers', period: 'week' }), '1', 'week starts Monday');
  assert.strictEqual(v({ type: 'count-followers', period: 'month' }), '2');
  assert.strictEqual(v({ type: 'count-gifted', period: 'all' }), '79');
  assert.strictEqual(v({ type: 'count-bits', period: 'stream' }), '350');
  assert.strictEqual(LB.compute({ type: 'top-raider', period: 'week', emptyText: 'Nobody yet' }, d, ctx).text, 'Nobody yet');
  assert(!d.log.some(e => e.u === 'oldbig'), 'old events leave the log');
});

test('Twitch chat notices a silent drop and reconnects', async () => {
  const sockets = [];
  class FakeWS {
    constructor(url) { this.url = url; this.readyState = 0; this.sent = []; sockets.push(this); setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); }, 5); }
    send(x) {
      this.sent.push(x);
      if (this.dead) return; // a dead connection swallows everything and never says it closed
      const reply = (line) => setTimeout(() => this.onmessage && this.onmessage({ data: line }), 5);
      if (x.startsWith('JOIN')) reply(':teststreamer!teststreamer@teststreamer.tmi.twitch.tv JOIN #teststreamer');
      if (x.startsWith('PING')) reply(':tmi.twitch.tv PONG tmi.twitch.tv :hearth');
    }
    close() { this.readyState = 3; }
  }
  const oldWS = global.WebSocket, oldIRC = global.IRC;
  global.WebSocket = FakeWS; global.IRC = IRC;
  delete require.cache[require.resolve('../src/renderer/twitch.js')];
  const { TwitchClient } = require('../src/renderer/twitch.js');
  const tw = new TwitchClient({ request: async () => ({ ok: false }) });
  tw.tok = { access: 'a', refresh: 'r', expiresAt: Date.now() + 3600000 };
  tw.user = { id: '1', login: 'teststreamer', name: 'TestStreamer' };
  tw.chatPingAfter = 120; tw.chatPongWait = 80; tw.chatCheckEvery = 20;
  tw.connectEventSub = () => {};
  const gaps = [], chats = [];
  tw.on('chatGap', g => gaps.push(g));
  tw.on('chat', c => chats.push(c.text));
  const logs = [];
  tw.on('log', (a, t) => logs.push(a + ': ' + t));
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  try {
    tw.stopped = false; tw.connectChat();
    await sleep(60);
    assert.strictEqual(tw.chatState, 'connected');
    await sleep(300);
    assert.strictEqual(sockets.length, 1, 'a healthy but quiet chat answers pings and stays');
    assert(sockets[0].sent.some(x => x.startsWith('PING')), 'pings Twitch when chat is quiet');
    sockets[0].dead = true; // Wi-Fi drops: no close event, nothing comes back
    await sleep(1600);
    assert(sockets.length >= 2, 'opened a new connection after the silent drop');
    assert.strictEqual(tw.chatState, 'connected', 'back to connected');
    assert.strictEqual(gaps.length, 1, 'tells the app chat was down');
    assert(logs.some(l => /watchdog: no PONG/.test(l)), 'the log says the watchdog fired');
    assert(logs.some(l => /connection dropped: Twitch chat stopped answering/.test(l)), 'the log says why chat dropped');
    assert(logs.some(l => /logged in to chat|state: connected/.test(l)), 'the log shows the reconnect');
    assert(!logs.some(l => /oauth:|access_token|\ba\b.*refresh/.test(l)), 'no login tokens in the log');
    const live = sockets[sockets.length - 1];
    live.onmessage({ data: '@display-name=Amy;id=x1 :amy!amy@amy.tmi.twitch.tv PRIVMSG #teststreamer :hello again' });
    assert.deepStrictEqual(chats, ['hello again'], 'messages flow on the new connection');
    sockets[0].onmessage && sockets[0].onmessage({ data: '@id=x2 :bob!bob@bob PRIVMSG #teststreamer :ghost' });
    assert.deepStrictEqual(chats, ['hello again'], 'the dead connection is ignored');
    tw.reconnectNow('PC woke up');
    await sleep(60);
    assert.strictEqual(tw.chatState, 'connected', 'reconnect after waking up');
  } finally {
    tw.stop(); global.WebSocket = oldWS; global.IRC = oldIRC;
  }
});

test('Kick chat notices a silent drop and reconnects', async () => {
  const sockets = [];
  const make = () => { const ws = { readyState: 1, sent: [], send(x) { this.sent.push(x); if (!this.dead) { const m = JSON.parse(x); if (m.connect) setTimeout(() => this.onmessage({ data: JSON.stringify({ id: m.id, connect: { client: 'c' } }) }), 5); if (m.subscribe) setTimeout(() => this.onmessage({ data: JSON.stringify({ id: m.id, subscribe: {} }) }), 5); } }, close() { this.readyState = 3; clearInterval(this.pinger); } }; sockets.push(ws); setTimeout(() => ws.onopen && ws.onopen(), 5);
    ws.pinger = setInterval(() => { if (!ws.dead && ws.readyState === 1 && ws.onmessage) ws.onmessage({ data: '{}' }); }, 40); // Kick's server pings regularly
    return ws; };
  const k = new Kick.KickClient('', make, async () => ({ connections: [{ provider: 'centrifugo', credentials: { url: 'wss://realtime.example.kick.com/connection/websocket' } }], token: 't' }));
  const states = [];
  k.on('state', s => states.push(s));
  const realWatch = k.watchSocket.bind(k);
  k.watchSocket = (ws) => { realWatch(ws, 150); clearInterval(k.watchT); k.watchT = setInterval(() => { if (k.ws !== ws) return clearInterval(k.watchT); if (Date.now() - k.lastData > 150) { clearInterval(k.watchT); try { ws.close(); } catch {} k.closed(ws); } }, 20); };
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  try {
    k.connect({ chatroomId: 5, channelId: 6 });
    await sleep(150);
    assert.strictEqual(k.state, 'connected', 'first connect: ' + states.join(' > ') + ' ' + k.lastProblem);
    sockets[0].dead = true;
    await sleep(2000);
    assert(sockets.length >= 2, 'opened a new Kick connection');
    assert.strictEqual(k.state, 'connected', 'reconnected: ' + states.join(' > ') + ' | ' + k.lastProblem + ' | sockets ' + sockets.length);
  } finally { k.disconnect(); sockets.forEach(w => clearInterval(w.pinger)); }
});

test('session log files', () => {
  const { createLogger } = require('../src/main/logger');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa-log-'));
  for (let i = 0; i < 32; i++) fs.writeFileSync(path.join(dir, `session-2026-01-${String(i).padStart(2, '0')}-10-00-00.log`), 'old');
  const lg = createLogger(dir);
  lg.write('twitch-chat', 'connecting (#1)');
  lg.writeMany([{ area: 'chat', text: 'twitch · amy: hi\nthere', at: Date.UTC(2026, 11, 20, 1, 2, 3) }, null, { nope: 1 }]);
  lg.flush();
  const text = fs.readFileSync(lg.file, 'utf8');
  assert(/\[twitch-chat\] connecting \(#1\)/.test(text));
  assert(/\[chat\] twitch · amy: hi ⏎ there/.test(text), 'one line per entry');
  assert.strictEqual(text.trim().split('\n').length, 2);
  assert.strictEqual(lg.list().length, 30, 'keeps the newest 30 sessions');
  assert.strictEqual(lg.list()[0].name, path.basename(lg.file));
});

test('Twitch login: one renewal at a time, hiccups are not logouts', async () => {
  delete require.cache[require.resolve('../src/renderer/twitch.js')];
  const oldIRC = global.IRC; global.IRC = IRC;
  const { TwitchClient } = require('../src/renderer/twitch.js');
  const mk = (handler) => {
    let saved = null, tokenCalls = 0;
    const api = {
      getSecret: async () => saved, setSecret: async (_k, v) => { saved = v; },
      request: async (o) => { if (o.url.endsWith('/oauth2/token')) tokenCalls++; return handler(o, () => tokenCalls); }
    };
    const tw = new TwitchClient(api);
    return { tw, api, setSaved: (v) => { saved = v; }, calls: () => tokenCalls };
  };
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  try {
    // two parts of the app notice the expired login at the same moment
    let used = new Set();
    const a = mk(async (o) => {
      if (o.url.endsWith('/oauth2/token')) {
        await sleep(30);
        if (used.has(o.form.refresh_token)) return { ok: false, status: 400, data: { message: 'Invalid refresh token' } };
        used.add(o.form.refresh_token);
        return { ok: true, status: 200, data: { access_token: 'A2', refresh_token: 'R2', expires_in: 14000 } };
      }
      return { ok: false, status: 404 };
    });
    a.tw.tok = { access: 'A1', refresh: 'R1', expiresAt: 0 }; a.tw.clientId = 'c';
    const results = await Promise.all([a.tw.refresh(), a.tw.refresh(), a.tw.refresh()]);
    assert.deepStrictEqual(results, [true, true, true], 'all three callers get the renewed login');
    assert.strictEqual(a.calls(), 1, 'only one renewal was sent to Twitch');
    assert.strictEqual(a.tw.tok.refresh, 'R2');

    // the internet isn't up yet when the app starts: keep the login, don't log out
    const b = mk(async () => ({ ok: false, status: 0, error: 'getaddrinfo ENOTFOUND' }));
    b.setSaved({ access: 'A1', refresh: 'R1', expiresAt: Date.now() + 1000 });
    assert.strictEqual(await b.tw.load('c'), 'offline');

    // Twitch says the login is really gone
    const c = mk(async (o) => o.url.endsWith('/validate') ? { ok: false, status: 401 } : { ok: false, status: 400, data: { message: 'Invalid refresh token' } });
    c.setSaved({ access: 'A1', refresh: 'R1', expiresAt: 0 });
    let expired = 0; c.tw.on('loginExpired', () => expired++);
    assert.strictEqual(await c.tw.load('c'), 'invalid');
    assert.strictEqual(expired, 1);

    // renewal hiccups once, then works
    let n = 0;
    const d = mk(async (o) => {
      if (o.url.endsWith('/validate')) return { ok: false, status: 401 };
      if (o.url.endsWith('/oauth2/token')) return ++n === 1 ? { ok: false, status: 503 } : { ok: true, status: 200, data: { access_token: 'A3', refresh_token: 'R3', expires_in: 14000 } };
      if (o.url.includes('/helix/users')) return { ok: true, status: 200, data: { data: [{ id: '1', login: 'me', display_name: 'Me' }] } };
      return { ok: false, status: 404 };
    });
    d.setSaved({ access: 'A1', refresh: 'R1', expiresAt: 0 });
    assert.strictEqual(await d.tw.load('c'), 'ok');
    assert.strictEqual(d.tw.tok.refresh, 'R3');
  } finally { global.IRC = oldIRC; }
});

test('settings survive locked files and broken saves', () => {
  delete require.cache[require.resolve('../src/main/store')];
  const { Store } = require('../src/main/store');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa-store-'));
  const file = path.join(dir, 'settings.json');
  const st = new Store(file);
  st.set('settings.overlayPort', 18555); st.set('secrets', { twitchToken: { v: 'x' } });
  assert(st.saveNow());
  // antivirus locks the file for a moment
  const realRename = fs.renameSync; let locks = 3;
  fs.renameSync = (a, b) => { if (locks-- > 0) { const e = new Error('locked'); e.code = 'EPERM'; throw e; } return realRename(a, b); };
  st.set('labels', [{ id: 'keep-me' }]);
  try { assert(st.saveNow(), 'saved after the lock went away'); } finally { fs.renameSync = realRename; }
  // locked the whole time: copies over instead
  fs.renameSync = () => { const e = new Error('locked'); e.code = 'EBUSY'; throw e; };
  st.set('eventWidgets', [{ id: 'w1' }]);
  try { assert(st.saveNow(), 'saved by copying'); } finally { fs.renameSync = realRename; }
  const again = new Store(file);
  assert.strictEqual(again.get('settings.overlayPort'), 18555);
  assert.strictEqual(again.get('labels')[0].id, 'keep-me');
  assert.strictEqual(again.get('eventWidgets')[0].id, 'w1');
  // a save that can't happen at all doesn't crash the app
  let errors = 0; again.onError = () => errors++;
  const realOpen = fs.openSync;
  fs.openSync = () => { const e = new Error('disk full'); e.code = 'ENOSPC'; throw e; };
  try { assert.strictEqual(again.saveNow(), false); } finally { fs.openSync = realOpen; clearTimeout(again.timer); }
  assert.strictEqual(errors, 1);
  // the settings file gets wiped (power cut): the backup brings everything back
  fs.copyFileSync(file, file + '.bak');
  fs.writeFileSync(file, '');
  const rescued = new Store(file);
  assert.strictEqual(rescued.get('settings.overlayPort'), 18555, 'loaded from backup');
  assert(/recovered from backup/.test(rescued.loadStatus), rescued.loadStatus);
  assert.deepStrictEqual(rescued.get('secrets'), { twitchToken: { v: 'x' } }, 'login kept');
});

test('Hearth Points: earning on Twitch and Kick, commands and rewards', () => {
  const st = { rewards: [{ id: 'r1', name: 'Card pack', command: '!pack', cost: 100, cooldown: 30, action: 'pack' }], users: {} };
  const active = new Map([
    [PK.keyOf('twitch', 'amy'), { platform: 'twitch', login: 'amy', name: 'Amy' }],
    [PK.keyOf('kick', 'kfan'), { platform: 'kick', login: 'kfan', name: 'KFan' }],
    [PK.keyOf('kick', 'botrix'), { platform: 'kick', login: 'botrix', name: 'BotRix' }]
  ]);
  const viewers = [{ login: 'amy', name: 'Amy' }, { login: 'lurker', name: 'Lurker' }, { login: 'me', name: 'Me' }, { login: 'nightbot', name: 'Nightbot' }];
  const r = PK.tick(st, { viewers, active, broadcaster: 'me' });
  assert.deepStrictEqual(r, { twitch: 2, kick: 1 });
  assert.strictEqual(st.users['twitch:amy'].p, 15, 'watching 10 + chatted 5');
  assert.strictEqual(st.users['twitch:lurker'].p, 10, 'lurkers earn for being in chat');
  assert.strictEqual(st.users['kick:kfan'].p, 10, 'Kick earns by chatting');
  assert(!st.users['twitch:me'] && !st.users['twitch:nightbot'] && !st.users['kick:botrix'], 'no points for the streamer or bots');
  assert.strictEqual(st.users['twitch:lurker'].m, 5, 'watch minutes');
  // no Twitch viewer list (permission missing): chatters still earn
  PK.tick(st, { viewers: null, active: new Map([[PK.keyOf('twitch', 'amy'), { platform: 'twitch', login: 'amy', name: 'Amy' }]]), broadcaster: 'me' });
  assert.strictEqual(st.users['twitch:amy'].p, 30);
  // subs earn more
  st.users['twitch:lurker'].sub = true;
  PK.tick(st, { viewers: [{ login: 'lurker', name: 'Lurker' }], active: new Map(), broadcaster: 'me' });
  assert.strictEqual(st.users['twitch:lurker'].p, 25, '10 x 1.5');
  // event bonuses
  assert.strictEqual(PK.onEvent(st, { kind: 'gift', user: 'KFan', platform: 'kick', amount: 2 }), 500);
  assert.strictEqual(PK.onEvent(st, { kind: 'bits', user: 'Amy', amount: 250 }), 200);
  assert.strictEqual(PK.onEvent(st, { kind: 'follow', user: 'X', test: true }), 0, 'test alerts never pay');
  // commands
  const cd = new Map();
  const say = (login, text, extra = {}) => PK.command(st, { login, name: login, text, platform: 'twitch', ...extra }, cd, 1000000);
  assert.match(say('amy', '!points').reply, /@amy you have 230 Hearth Points \(#2\)/);
  assert.match(say('amy', '!top').reply, /^Top Hearth Points: 1\. KFan \(510\) · 2\. Amy \(230\)/);
  assert.match(say('lurker', '!pack').reply, /costs 100 .* You have 25, so you need 75 more/);
  const ok = say('amy', '!pack');
  assert.strictEqual(ok.action.reward.id, 'r1');
  assert.strictEqual(st.users['twitch:amy'].p, 130);
  assert.match(say('amy', '!pack').reply, /can be used again in 30s/, 'cooldown');
  assert.strictEqual(say('amy', '!addpoints @lurker 500'), null, 'only mods can add points');
  assert.match(say('modguy', '!addpoints @lurker 500', { isMod: true }).reply, /lurker now has 525/i);
  assert.match(PK.command(st, { login: 'kfan', name: 'KFan', text: '!points', platform: 'kick' }, cd).reply, /510/, 'Kick balance is separate');
  assert.strictEqual(PK.keyOf('kick', 'kick:KFan'), 'kick:kfan', 'Kick logins with a kick: tag are the same viewer');
  assert.strictEqual(say('amy', 'hello'), null);
});

test('Text to Speech: cleaning, the command, cooldowns and alerts', () => {
  const T = { ...TK.DEFAULTS, banned: 'badword, very bad', command: { ...TK.DEFAULTS.command } };
  // links, emotes, repeats, length
  let c = TK.clean('hello https://evil.com/x chat www.spam.net go to scam.gg now', T);
  assert.ok(c.ok); assert.strictEqual(c.text, 'hello chat go to now');
  c = TK.clean('KEKW that was LUL so good', T, { emotes: new Map([['KEKW', {}], ['LUL', {}]]) });
  assert.strictEqual(c.text, 'that was so good');
  assert.strictEqual(TK.clean('noooooooooo waaaaay', T).text, 'nooo waaay');
  assert.strictEqual(TK.clean('spam spam spam spam spam spam', T).text, 'spam spam spam');
  const long = TK.clean('word '.repeat(100), { ...T, maxChars: 50, maxRepeat: 3 });
  assert.ok(long.text.length <= 50);
  assert.deepStrictEqual(TK.clean('!!! ??? 🙂', T), { ok: false, reason: 'empty' });
  // blocked words: skip the message, or drop the word; never match inside other words
  assert.deepStrictEqual(TK.clean('you are a BadWord', T), { ok: false, reason: 'banned' });
  assert.deepStrictEqual(TK.clean('that is very bad stuff', T), { ok: false, reason: 'banned' });
  assert.ok(TK.clean('badwordsmith is fine', T).ok);
  assert.strictEqual(TK.clean('you are a badword friend', { ...T, bannedMode: 'bleep' }).text, 'you are a friend');
  // the command
  const cds = new Map();
  const msg = (text, extra = {}) => ({ text, login: 'sam', name: 'Sam', ...extra });
  assert.strictEqual(TK.command(T, msg('hello'), cds), null);
  assert.strictEqual(TK.command(T, msg('!ttsx hi'), cds), null);
  assert.deepStrictEqual(TK.command(T, msg('!tts'), cds), { error: 'empty' });
  const r = TK.command(T, msg('!TTS  hello chat'), cds, 1000);
  assert.strictEqual(r.text, 'hello chat'); assert.strictEqual(r.key, 'twitch:sam');
  cds.set(r.key, 1000);
  assert.strictEqual(TK.command(T, msg('!tts again'), cds, 30000).error, 'cooldown');
  assert.strictEqual(TK.command(T, msg('!tts again'), cds, 30000).wait, 31);
  assert.ok(TK.command(T, msg('!tts again'), cds, 62000).text);
  assert.ok(TK.command(T, msg('!tts mods skip the wait', { isMod: true }), cds, 30000).text);
  const subsOnly = { ...T, command: { ...T.command, who: 'subs' } };
  assert.deepStrictEqual(TK.command(subsOnly, msg('!tts hi'), new Map()), { error: 'perm' });
  assert.ok(TK.command(subsOnly, msg('!tts hi', { isSub: true }), new Map()).text);
  assert.strictEqual(TK.command({ ...T, command: { ...T.command, kick: false } }, msg('!tts hi', { platform: 'kick', login: 'kick:sam' }), new Map()), null);
  assert.strictEqual(TK.command(T, msg('!tts hi', { platform: 'kick', login: 'kick:sam' }), new Map()).key, 'kick:sam');
  assert.strictEqual(TK.command({ ...T, command: { ...T.command, enabled: false } }, msg('!tts hi'), new Map()), null);
  // skip is for mods only
  assert.strictEqual(TK.isSkip(T, msg('!skiptts')), false);
  assert.strictEqual(TK.isSkip(T, msg('!skiptts', { isMod: true })), true);
  assert.strictEqual(TK.isSkip(T, msg('!skip', { isMod: true })), false, 'song request !skip is left alone');
  // Kick emote codes are never read as text
  assert.strictEqual(TK.clean('hi [emote:37226:KEKLEO] chat', T).text, 'hi chat');
  assert.strictEqual(TK.clean('hi [emote:37226:KEKLEO] chat', { ...T, stripEmotes: false }).text, 'hi KEKLEO chat');
  // how it's read
  assert.strictEqual(TK.sayLine(T, 'Sam', 'hi'), 'Sam says: hi');
  assert.strictEqual(TK.sayLine({ ...T, say: '' }, 'Sam', 'hi'), 'hi');
  // alerts
  assert.strictEqual(TK.alertLine(T, { kind: 'resub', message: 'love this stream' }, 'Sam resubscribed!'), 'love this stream');
  assert.strictEqual(TK.alertLine(T, { kind: 'follow' }, 'Sam followed!'), '');
  assert.strictEqual(TK.alertLine({ ...T, alerts: { ...T.alerts, read: 'both', follow: true } }, { kind: 'follow' }, 'Sam followed!'), 'Sam followed!');
  assert.strictEqual(TK.alertLine(T, { kind: 'bits', amount: 50, message: 'Cheer50 hi' }, 'x'), '');
  assert.strictEqual(TK.alertLine(T, { kind: 'bits', amount: 500, message: 'Cheer500 nice play' }, 'x'), 'nice play');
  assert.strictEqual(TK.alertLine(T, { kind: 'resub', message: 'badword lol' }, 'x'), '');
  assert.strictEqual(TK.voiceOr('nope', 'bm_george'), 'bm_george');
  assert.strictEqual(TK.voiceOr('', 'nope'), 'af_heart');
  assert.strictEqual(TK.VOICES.length, 28);
});

test('Text to Speech: overlay server routes and the voice engine', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa-tts-'));
  fs.writeFileSync(path.join(dir, 'tts-a-1.wav'), 'RIFF....');
  const reports = [];
  const ov = createOverlayServer({ overlayDir: path.join(__dirname, '..', 'src', 'overlays'), mediaDir: dir, getConfig: () => undefined, ttsDir: dir, engineFile: path.join(__dirname, '..', 'src', 'tts', 'engine.html'), onReport: r => reports.push(r) });
  const port = await ov.listen(0).then(() => ov.server.address().port);
  try {
    let r = await get(port, '/tts-audio/tts-a-1.wav'); assert.strictEqual(r.status, 200); assert.strictEqual(r.type, 'audio/wav');
    r = await get(port, '/tts-audio/..%2Fsettings.wav'); assert.strictEqual(r.status, 404);
    r = await get(port, '/tts/engine.html'); assert.strictEqual(r.status, 200); assert.match(r.body, /kokoro-js@1\.2\.1/);
    const head = await new Promise(res => http.get({ host: '127.0.0.1', port, path: '/tts/engine.html?coi=1' }, x => { x.resume(); res(x.headers); }));
    assert.strictEqual(head['cross-origin-embedder-policy'], 'credentialless');
    r = await get(port, '/report?ch=alerts&e=tts-start&id=t123'); assert.strictEqual(r.status, 204);
    await get(port, '/report?ch=alerts&e=bad<x>&id=1');
    assert.deepStrictEqual(reports, [{ ch: 'alerts', e: 'tts-start', id: 't123' }]);
  } finally { await ov.close(); }

  // The engine with a pretend hidden window: loads once, makes files in order, falls back to normal mode, and keeps 40 files.
  const loads = [];
  let spoken = 0, failFast = true;
  class FakeWin {
    constructor() { this.destroyed = false; this.state = { state: 'loading', progress: 0 }; const me = this;
      this.webContents = { setWindowOpenHandler() {}, on() {}, async executeJavaScript(js) {
        if (js.includes('status()')) { if (me.state.state === 'loading') me.state = me.coi && failFast ? { state: 'error', error: 'no threads' } : { state: 'ready', progress: 100, threads: 2 }; return me.state; }
        const m = /speak\((".*?"), (".*?"), ([\d.]+)\)/.exec(js); spoken++;
        return { wav: Buffer.from('RIFF' + JSON.parse(m[1])).toString('base64'), seconds: 1.5 };
      } }; }
    async loadURL(u) { loads.push(u); this.coi = u.includes('coi=1'); }
    isDestroyed() { return this.destroyed; } destroy() { this.destroyed = true; }
  }
  const logs = [];
  const eng = createTtsEngine({ BrowserWindow: FakeWin, getBase: () => 'http://127.0.0.1:1', dir, log: (a, t) => logs.push(t) });
  const [a, b] = await Promise.all([eng.speak('first', 'af_heart', 1), eng.speak('second', 'bm_george', 1.2)]);
  assert.deepStrictEqual(loads, ['http://127.0.0.1:1/tts/engine.html?coi=1', 'http://127.0.0.1:1/tts/engine.html']);
  assert.strictEqual(eng.status().state, 'ready');
  assert.strictEqual(fs.readFileSync(path.join(dir, a.file), 'utf8'), 'RIFFfirst');
  assert.strictEqual(fs.readFileSync(path.join(dir, b.file), 'utf8'), 'RIFFsecond');
  for (let i = 0; i < 45; i++) await eng.speak('x' + i, 'af_heart', 1);
  assert.ok(fs.readdirSync(dir).filter(f => f.endsWith('.wav')).length <= 40);
  assert.strictEqual(loads.length, 2, 'loads the voices only once');
  assert.ok(eng.unload()); assert.strictEqual(eng.status().state, 'off');
  failFast = false;
  await eng.speak('back again', 'af_heart', 1);
  assert.strictEqual(loads.length, 3);
  const off = createTtsEngine({ BrowserWindow: FakeWin, getBase: () => null, dir, log() {} });
  await assert.rejects(off.speak('hi'), /overlay server/);
  eng.clearFiles(); assert.strictEqual(fs.readdirSync(dir).filter(f => f.endsWith('.wav')).length, 0);
});

test('OBS overlays get a check-in and connections are logged', async () => {
  const seen = [];
  const ov = createOverlayServer({ overlayDir: path.join(__dirname, '..', 'src', 'overlays'), mediaDir: os.tmpdir(), getConfig: () => undefined, beatMs: 150, onClients: (ch, change, n) => seen.push(`${ch} ${change} ${n}`) });
  const port = await ov.listen(0).then(() => ov.server.address().port);
  try {
    const got = await new Promise((resolve) => {
      const req = http.get({ host: '127.0.0.1', port, path: '/events/chat' }, (res) => {
        let buf = '';
        res.on('data', d => { buf += d; if (buf.includes('event: ping')) { req.destroy(); resolve(buf); } });
      });
    });
    assert.match(got, /retry: 2000/);
    assert.match(got, /event: ping\ndata: 1/);
    await new Promise(r => setTimeout(r, 100));
    const prev = await new Promise((resolve) => { const req = http.get({ host: '127.0.0.1', port, path: '/events/chat?preview=1' }, () => setTimeout(() => { req.destroy(); resolve(); }, 50)); });
    await new Promise(r => setTimeout(r, 100));
    assert.deepStrictEqual(seen, ['chat connected 1', 'chat disconnected 0'], 'previews inside the app are not logged');
  } finally { await ov.close(); }
});

test('chat and event handler failures go in the session log, at most every 10 seconds', () => {
  const { TwitchClient } = require('../src/renderer/twitch');
  const tw = new TwitchClient({});
  const logs = [];
  tw.on('log', (a, t) => logs.push(a + ' ' + t));
  tw.on('chat', () => { throw new Error('boom'); });
  let after = 0; tw.on('chat', () => { after++; });
  const err = console.error; console.error = () => {};
  try { tw.emit('chat', {}); tw.emit('chat', {}); } finally { console.error = err; }
  assert.strictEqual(after, 2, 'the next handler still runs');
  assert.strictEqual(logs.length, 1);
  assert.match(logs[0], /^error handling chat failed: boom/);
});

test('giveaway entries, rules and winner picks', () => {
  const g = { keyword: '!enter', who: 'everyone', open: true, round: 1, removeWinners: true, entries: [], winners: [] };
  const m = (login, text, extra = {}) => ({ kind: 'chat', login, name: login, text, platform: 'twitch', ...extra });
  assert(GA.handle(g, m('amy', '!enter')));
  assert(GA.handle(g, m('bob', 'gl everyone !ENTER please')), 'word anywhere, any case');
  assert(!GA.handle(g, m('amy', '!enter')), 'one entry each');
  assert(GA.handle(g, m('amy', '!enter', { platform: 'kick' })), 'same name on Kick is a different person');
  assert(!GA.handle(g, m('cat', '!entering')), 'whole word only');
  assert(!GA.handle(g, m('dan', 'enter')), 'needs the exact word');
  assert(!GA.handle(g, m('me', '!enter', { isBroadcaster: true })), 'streamer cannot enter');
  assert(!GA.handle(g, m('bot', '!enter', { self: true })));
  g.who = 'subs';
  assert(!GA.handle(g, m('eve', '!enter')), 'subs only');
  assert(GA.handle(g, m('fay', '!enter', { isSub: true })));
  g.open = false;
  assert(!GA.handle(g, m('gus', '!enter')), 'closed');
  assert.strictEqual(g.entries.length, 4);
  g.keyword = 'pizza'; g.open = true; g.who = 'everyone';
  assert(GA.handle(g, m('hal', 'I want PIZZA!')), 'plain word with punctuation');
  const seen = new Set();
  for (let i = 0; i < 5; i++) { const w = GA.pick(g); assert(w && !seen.has(w.key), 'no repeat winners'); seen.add(w.key); }
  assert.strictEqual(GA.pick(g), null, 'everyone has won');
  g.removeWinners = false;
  assert(GA.pick(g), 'repeat winners allowed when turned off');
  g.round = 2; g.removeWinners = true;
  assert.strictEqual(GA.pool(g).length, 5, 'new round, everyone back in');
});

(async () => {
  for (const [name, fn] of tests.filter(([n]) => !process.env.ONLY || n.includes(process.env.ONLY))) {
    try { await fn(); passed++; console.log('  ok  ' + name); }
    catch (e) { console.log('  FAIL ' + name + '\n       ' + (e.stack || e).split('\n').slice(0, 12).join('\n       ')); process.exitCode = 1; }
  }
  console.log(`\n${passed}/${tests.length} passed`);
})();
