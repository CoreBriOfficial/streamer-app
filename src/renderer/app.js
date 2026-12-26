'use strict';
/* global api, TwitchClient, BotKit, IRC */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fill = (tpl, vars) => String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? vars[k] : m));
const uid = () => Math.random().toString(36).slice(2, 9);

const THEMES = {
  hearth: { label: 'Hearth', bg: '#13100E', side: '#100C0A', panel: '#1B1512', panel2: '#231B17', text: '#F5EDE6', soft: '#B5A79B', accent: '#FF7A3D', border: '#2D231E', border2: '#3A2E27', field: '#100C0A' },
  midnight: { label: 'Midnight', bg: '#0E0F13', side: '#14161C', panel: '#171920', panel2: '#1D1F28', text: '#ECEDEF', soft: '#A0A4AE', accent: '#3DD9C1', border: '#262934', border2: '#2F3240', field: '#0E0F13' },
  daylight: { label: 'Daylight', bg: '#F4F5F7', side: '#FFFFFF', panel: '#FFFFFF', panel2: '#F0F1F4', text: '#16181D', soft: '#5B6070', accent: '#2563EB', border: '#E2E4EA', border2: '#D4D7DF', field: '#FFFFFF' },
  grape: { label: 'Grape', bg: '#120E19', side: '#181221', panel: '#1D1628', panel2: '#251C33', text: '#EEE9F5', soft: '#A99FBA', accent: '#C79BFF', border: '#2E2440', border2: '#3A2E50', field: '#120E19' }
};

const PF_ICON = {
  twitch: '<img class="pf" src="img/twitch.png" alt="Twitch" title="Twitch">',
  kick: '<img class="pf" src="img/kick.png" alt="Kick" title="Kick">'
};
function brandHtml(name) {
  const words = String(name || 'Hearth Live').split(' ');
  const last = words.length > 1 ? ' <span class="brand-accent">' + esc(words.pop()) + '</span>' : '';
  return `<div class="brand"><img class="brand-logo" src="logo.svg" alt=""><div class="brand-text"><div class="brand-row"><span class="brand-name">${esc(words.join(' '))}${last}</span> <span class="tag beta">BETA</span></div><div class="brand-by">Created by CoreBri</div></div></div>`;
}
function hexToRgb(h) { const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(h || ''); return m ? [1, 2, 3].map(i => parseInt(m[i], 16)) : [0, 0, 0]; }
function luminance(h) { return hexToRgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0); }
function contrast(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
function mix(h1, h2, t) { const a = hexToRgb(h1), b = hexToRgb(h2); return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join(''); }

const BADGE = { broadcaster: ['HOST', '#E5484D'], moderator: ['MOD', '#3DD9C1'], vip: ['VIP', '#FF8FA3'], subscriber: ['SUB', '#C79BFF'], founder: ['SUB', '#C79BFF'] };

// A WebSocket look-alike whose real connection runs in the hidden kick.com window.
class BridgeSocket {
  constructor(url, slug) {
    this.readyState = 0; this.id = null; this.closed = false;
    if (!BridgeSocket.wired) {
      BridgeSocket.wired = true; BridgeSocket.map = new Map(); BridgeSocket.early = new Map();
      api.onKickEvent((ev) => {
        const s = BridgeSocket.map.get(ev.id);
        if (!s) { const list = BridgeSocket.early.get(ev.id) || []; list.push(ev); BridgeSocket.early.set(ev.id, list); return; }
        s.handle(ev);
      });
    }
    api.kickOpen(slug, url).then((r) => {
      if (!r || r.error) { this.readyState = 3; this.onclose && this.onclose({ code: 0, reason: (r && r.error) || 'Could not reach Kick' }); return; }
      this.id = r.id; BridgeSocket.map.set(r.id, this);
      for (const ev of BridgeSocket.early.get(r.id) || []) this.handle(ev);
      BridgeSocket.early.delete(r.id);
      if (this.closed) api.kickClose(r.id);
    });
  }
  handle(ev) {
    if (ev.t === 'open') { this.readyState = 1; this.onopen && this.onopen(); }
    else if (ev.t === 'msg') { this.onmessage && this.onmessage({ data: ev.d }); }
    else if (ev.t === 'close') { this.readyState = 3; BridgeSocket.map.delete(this.id); this.onclose && this.onclose({ code: ev.code, reason: ev.reason }); }
  }
  send(s) { if (this.id && this.readyState === 1) api.kickSend(this.id, s); }
  close() { this.closed = true; if (this.id) api.kickClose(this.id); }
}

const App = {
  cfg: null, S: null, tw: null, bot: null, page: 'dashboard',
  chat: [], events: [], queue: [], session: { followers: 0, subs: 0, bits: 0, redeems: 0, since: Date.now() },
  overlay: {}, update: null, pages: {}, actions: {}, timers: [], loginCancelled: false,
  emotes: new Map(), emoteCounts: null,
  pointsActive: new Map(), pointsCooldowns: new Map(), pointsLast: Date.now(), pointsNoScope: false,
  ttsQueue: [], ttsCooldowns: new Map(), ttsNowId: null, ttsEngine: { state: 'off', progress: 0, error: '' }, outChain: null, ttsLastUse: 0,

  // ---------- storage ----------
  async save(key, value) {
    const parts = key.split('.');
    let o = this.S;
    for (let i = 0; i < parts.length - 1; i++) { if (o[parts[i]] == null || typeof o[parts[i]] !== 'object') o[parts[i]] = {}; o = o[parts[i]]; }
    o[parts[parts.length - 1]] = value;
    await api.set(key, value);
  },
  get(key) { return key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), this.S); },

  toast(msg, err) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'toast' + (err ? ' err' : '');
    clearTimeout(this.toastT); this.toastT = setTimeout(() => t.classList.add('hidden'), err ? 7000 : 3500);
  },

  applyTheme() {
    const ap = this.S.appearance || {};
    const base = { ...(THEMES[ap.theme] || THEMES.hearth), ...(ap.custom || {}) };
    const r = document.documentElement.style;
    r.setProperty('--bg', base.bg); r.setProperty('--side', base.side); r.setProperty('--panel', base.panel);
    r.setProperty('--panel2', base.panel2); r.setProperty('--text', base.text); r.setProperty('--text2', mix(base.text, base.bg, 0.1));
    r.setProperty('--soft', base.soft); r.setProperty('--accent', base.accent); r.setProperty('--border', base.border);
    r.setProperty('--border2', base.border2); r.setProperty('--field', base.field || base.bg);
    r.setProperty('--accent-soft', mix(base.panel, base.accent, 0.12)); r.setProperty('--accent-line', mix(base.panel, base.accent, 0.35));
    r.setProperty('--accent-light', luminance(base.bg) > 0.5 ? mix(base.accent, '#000000', 0.25) : mix(base.accent, '#ffffff', 0.35));
    r.setProperty('--accent-text', contrast(base.accent, '#0B0B0B') > contrast(base.accent, '#FFFFFF') ? mix(base.accent, '#000000', 0.84) : '#FFFFFF');
    const light = luminance(base.bg) > 0.5;
    r.setProperty('--gold', light ? '#A86A00' : '#F5B544');
    r.setProperty('--gold-soft', mix(base.panel, '#F5B544', light ? 0.14 : 0.07)); r.setProperty('--gold-line', mix(base.panel, '#F5B544', 0.3));
    r.setProperty('--red-soft', mix(base.panel, '#E5484D', 0.12)); r.setProperty('--red-line', mix(base.panel, '#E5484D', 0.4));
    r.setProperty('--red-text', light ? '#B42318' : '#FF9A9E');
  },

  // ---------- start ----------
  async boot() {
    this.cfg = await api.config();
    this.S = await api.get();
    this.applyTheme();
    this.overlay = await api.overlayInfo();
    this.tw = new TwitchClient(api);
    this.bot = new BotKit.Bot(() => ({
      commands: this.S.commands, builtins: this.S.builtins, packs: this.S.packs,
      stream: this.tw.stream, channel: this.tw.user ? this.tw.user.name : ''
    }));
    this.bindGlobal();
    const clientId = this.clientId();
    if (!clientId) return this.renderSetup();
    this.tw.on('log', (a, t) => this.log(a, t));
    this.startLogWatch();
    await this.tryLogin(clientId);
  },

  // Checks the saved Twitch login. If Twitch can't be reached (internet still starting, Twitch hiccup),
  // keep the login and try again instead of showing the login screen.
  async tryLogin(clientId) {
    let r = 'offline';
    try { r = await this.tw.load(clientId); } catch (e) { console.warn(e); this.log('error', 'login check failed: ' + e.message); }
    clearTimeout(this.loginRetry);
    if (r === 'ok') return this.startSession();
    if (r === 'offline') return this.renderOffline(clientId);
    this.renderLogin(r === 'invalid' ? 'Your Twitch login ran out. Log in again to keep going.' : undefined);
  },
  renderOffline(clientId) {
    this.offlineTries = (this.offlineTries || 0) + 1;
    const wait = Math.min(60, 5 * this.offlineTries);
    $('#root').innerHTML = `<div class="center"><div class="card onboard">
      ${brandHtml(this.cfg.appName)}
      <h1>Can't reach Twitch right now</h1>
      <div class="sub">Your login is still saved. This usually means the internet is still connecting or Twitch is having a moment. Trying again in <b id="offlineWait">${wait}</b> seconds.</div>
      <div class="btns"><button class="btn primary" data-act="retryLogin">Try again now</button><button class="btn" data-act="login">Log in again instead</button></div>
    </div></div>`;
    let left = wait;
    this.loginRetry = setInterval(() => {
      left--; const el = document.getElementById('offlineWait'); if (el) el.textContent = String(Math.max(0, left));
      if (left <= 0) { clearInterval(this.loginRetry); this.tryLogin(clientId); }
    }, 1000);
    window.addEventListener('online', () => { clearInterval(this.loginRetry); this.tryLogin(clientId); }, { once: true });
  },

  clientId() { return String((this.S.twitch && this.S.twitch.clientId) || this.cfg.twitchClientId || '').trim(); },

  renderSetup() {
    $('#root').innerHTML = `<div class="center"><div class="card onboard">
      ${brandHtml(this.cfg.appName)}
      <h1>One-time setup</h1>
      <div class="sub">The app needs a Twitch Client ID to talk to Twitch. It takes about two minutes and is free.</div>
      <ol class="ol">
        <li>Open the <a href="#" data-act="open" data-url="https://dev.twitch.tv/console/apps/create">Twitch Developer Console</a> and log in.</li>
        <li>Name: anything, like <code>${esc(this.cfg.appName)} Beta</code>.</li>
        <li>OAuth Redirect URL: <code>http://localhost</code></li>
        <li>Category: <b>Application Integration</b>.</li>
        <li>Client Type: <b>Public</b>. Then click Create.</li>
        <li>Click <b>Manage</b> on the new app and copy the <b>Client ID</b>.</li>
      </ol>
      <label class="f">Client ID<input class="i" id="cid" placeholder="Paste the Client ID here" autocomplete="off"></label>
      <div class="btns"><button class="btn primary" data-act="saveClientId">Continue</button></div>
    </div></div>`;
  },

  renderLogin(errMsg) {
    $('#root').innerHTML = `<div class="center"><div class="card onboard">
      ${brandHtml(this.cfg.appName)}
      <h1>Log in with Twitch</h1>
      <div class="sub">You'll get a short code, then approve the app on Twitch. Chat, alerts, commands and channel points all use this login.</div>
      ${errMsg ? `<div class="bad small">${esc(errMsg)}</div>` : ''}
      <div id="loginBox"><div class="btns"><button class="btn primary" data-act="login">Log in with Twitch</button>
      <button class="btn" data-act="changeClientId">Change Client ID</button></div></div>
    </div></div>`;
  },

  async doLogin() {
    const box = $('#loginBox');
    this.loginCancelled = false;
    let dev;
    try { dev = await this.tw.startLogin(); } catch (e) { return this.renderLogin(e.message); }
    box.innerHTML = `<div class="muted">Your code</div><div class="code-big">${esc(dev.user_code)}</div>
      <div class="sub">Click below, check the code matches, then press <b>Authorize</b>. This page continues by itself.</div>
      <div class="btns"><button class="btn primary" data-act="open" data-url="${esc(dev.verification_uri)}">Open Twitch</button>
      <button class="btn" data-act="cancelLogin">Cancel</button></div>
      <div class="muted">Waiting for you to approve…</div>`;
    api.open(dev.verification_uri);
    try {
      await this.tw.pollLogin(dev, () => this.loginCancelled);
      this.startSession();
    } catch (e) {
      if (e.message !== 'cancelled') this.renderLogin(e.message); else this.renderLogin();
    }
  },

  // ---------- Session log (Settings › Logs) ----------
  logBuf: [],
  log(area, text) {
    if (!api.logLines) return;
    this.logBuf.push({ area, text: String(text).slice(0, 2000), at: Date.now() });
    if (!this.logTimer) this.logTimer = setTimeout(() => { this.logTimer = null; const b = this.logBuf; this.logBuf = []; try { api.logLines(b); } catch {} }, 1000);
  },
  startLogWatch() {
    if (this.logWatching || !api.logLines) return;
    this.logWatching = true;
    window.addEventListener('online', () => this.log('network', 'internet connection is back'));
    window.addEventListener('offline', () => this.log('network', 'internet connection lost'));
    document.addEventListener('visibilitychange', () => this.log('app', document.hidden ? 'window hidden' : 'window shown'));
    window.addEventListener('error', (e) => this.log('error', `${e.message} at ${(e.filename || '').split('/').pop()}:${e.lineno}`));
    window.addEventListener('unhandledrejection', (e) => this.log('error', 'unhandled: ' + ((e.reason && (e.reason.stack || e.reason.message)) || e.reason)));
    // If the app's page gets stuck, the 1-second tick arrives late. Log any freeze longer than 3 seconds.
    let last = Date.now();
    setInterval(() => { const now = Date.now(), late = now - last - 1000; last = now; if (late > 3000) this.log('app', `app was frozen or asleep for ${Math.round(late / 1000)}s`); }, 1000);
    // Once a minute: a short health line, so a log shows exactly when things went quiet.
    this.msgsThisMinute = 0;
    setInterval(async () => {
      const tw = this.tw, k = this.kick;
      if (api.overlayInfo) { try { this.overlayViewers = (await api.overlayInfo()).viewers || {}; } catch {} }
      const ago = tw && tw.chatLastData ? Math.round((Date.now() - tw.chatLastData) / 1000) + 's ago' : 'never';
      const mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) + ' MB' : '?';
      const box = document.getElementById('dashChat') || document.getElementById('liveChat');
      const shown = this.chatShownAt ? Math.round((Date.now() - this.chatShownAt) / 1000) + 's ago' : 'never';
      const appChat = box ? `app chat on ${this.page}: last shown ${shown}${box.dataset.pinned === '0' ? `, scrolled up (${box.dataset.unseen || 0} new)` : ''}` : `app chat not open (page ${this.page})`;
      const obs = Object.entries((this.overlayViewers) || {}).filter(([, n]) => n).map(([c, n]) => `${c} ${n}`).join(', ') || 'none';
      this.log('health', `${appChat} · OBS sources: ${obs} · twitch chat ${tw ? tw.chatState : '-'} (last data ${ago}, socket ${tw && tw.chatWs ? tw.chatWs.readyState : 'none'}) · twitch events ${tw ? tw.esState : '-'} · kick ${k ? k.state : '-'} · ${this.msgsThisMinute} chat messages this minute · ${navigator.onLine ? 'online' : 'OFFLINE'} · ${document.hidden ? 'hidden' : 'visible'} · memory ${mem}`);
      this.msgsThisMinute = 0;
    }, 60000);
  },

  startSession() {
    const tw = this.tw;
    clearInterval(this.loginRetry); this.offlineTries = 0;
    this.startLogWatch();
    this.log('app', `logged in as ${tw.user ? tw.user.login : '?'} · Kick ${this.S.kick && this.S.kick.slug ? 'set to ' + this.S.kick.slug : 'not set'} · chat log ${this.S.settings.logChat === false ? 'off' : 'on'}`);
    tw.on('loginExpired', () => { this.warning = 'Your Twitch login ran out. Go to Settings, click Log out, then log in again.'; this.call('onWarning'); this.toast(this.warning, true); });
    tw.on('chat', (m) => this.onChat(m));
    tw.on('event', (e) => this.onEvent(e));
    tw.on('clear', (c) => api.emit('chat', { type: 'clear', ...c }));
    tw.on('stream', (st, was) => { if (st.live !== was) this.renderShell(true); this.noteStreamStart(st); this.call('onStream'); });
    tw.on('chatState', () => this.renderStatus());
    // If chat was down for a while, say so in chat, so nobody thinks they saw everything.
    tw.on('chatGap', ({ from, to }) => {
      const mins = Math.round((to - from) / 60000);
      this.log('twitch-chat', `chat was down ${Math.round((to - from) / 1000)}s (${new Date(from).toLocaleTimeString()} – ${new Date(to).toLocaleTimeString()})`);
      if (to - from < 20000) return;
      const t = (x) => new Date(x).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      this.systemLine(`Twitch chat was disconnected ${mins >= 1 ? 'for ' + mins + ' min ' : ''}(${t(from)} – ${t(to)}) and is back. Messages from that time aren't shown here.`);
    });
    tw.on('esState', () => this.renderStatus());
    tw.on('warning', (w) => { this.warning = w; this.call('onWarning'); });
    tw.on('online', () => { this.log('stream', 'stream went live'); this.onOnline(); });
    tw.on('offline', () => { this.log('stream', 'stream went offline'); this.onOffline(); });
    tw.start();
    this.kick = new KickKit.KickClient(
      this.cfg.kickPusherKey,
      api.kickOpen ? (url) => new BridgeSocket(url, (this.S.kick || {}).slug) : undefined,
      api.kickNegotiate ? (t) => api.kickNegotiate(t.slug, t.chatroomId, t.channelId) : undefined,
      api.kickToken ? () => api.kickToken() : undefined);
    this.kick.on('chat', (m) => this.onChat(m));
    this.kick.on('event', (e) => this.onEvent(e));
    this.kick.on('clear', (c) => api.emit('chat', { type: 'clear', ...c }));
    this.kick.on('state', () => { this.renderStatus(); this.call('onKick'); });
    this.kick.on('warning', (w) => { this.log('kick-chat', 'warning: ' + w); this.toast(w, true); });
    this.kick.on('log', (a, t) => this.log(a, t));
    if (this.S.kick && this.S.kick.chatroomId) this.kick.connect(this.S.kick);
    tw.refreshStream().catch(() => {});
    this.loadEmotes();
    this.timers.push(setInterval(() => this.pointsTick(), 30000));
    this.ttsStart();
    this.timers.push(setInterval(() => this.loadEmotes(), 15 * 60000));
    this.timers.push(setInterval(() => tw.refreshStream().catch(() => {}), 60000));
    this.timers.push(setInterval(() => this.runTimers(), 30000));
    this.renderShell();
    this.go(this.page);
    api.checkUpdate().then(u => { if (u && u.available) { this.update = u; this.renderShell(true); this.call('onUpdate'); } }).catch(() => {});
    if (this.overlay.error) this.toast(this.overlay.error, true);
  },

  // ---------- layout ----------
  PRO_NAV: [['pro-points', 'Hearth Points'], ['pro-tts', 'Text to Speech (TTS)'], ['pro-widgets', 'Widgets'], ['pro-chat', 'Chat overlay'], ['pro-appearance', 'Appearance']],
  isPro() { return !!(this.cfg && this.cfg.betaUnlocksPro) || !!(this.S && this.S.license && this.S.license.active); },
  NAV: [['dashboard', 'Dashboard'], ['live', 'Live'], ['commands', 'Commands'], ['chatoverlay', 'Chat overlay'], ['points', 'Channel points'], ['giveaways', 'Giveaways'], ['widgets', 'Widgets'], ['discord', 'Discord'], ['schedule', 'Schedule'], ['settings', 'Settings']],

  renderShell(keepMain) {
    const u = this.tw.user || {};
    const nav = `<nav class="side" aria-label="Main">
      ${brandHtml(this.cfg.appName)}
      ${this.NAV.map(([k, l]) => `<a href="#" data-page="${k}" class="${this.page === k ? 'on' : ''}">${l}${k === 'live' && this.tw.stream.live ? ' <span class="tag live">LIVE</span>' : ''}</a>`).join('')}
      <div class="pro-nav"><div class="pro-head"><span>PRO</span><span class="pro-free">${this.isPro() && this.cfg.betaUnlocksPro ? 'Free for testers' : this.isPro() ? '' : 'Locked'}</span></div>
      ${this.PRO_NAV.map(([k, l]) => `<a href="#" data-page="${k}" class="${this.page === k ? 'on' : ''}">${l}</a>`).join('')}</div>
      <div class="side-foot">
        ${this.update ? `<a href="#" class="update-chip" data-page="settings"><span class="dot"></span>Update available</a>` : ''}
        <div class="me">${u.image ? `<img src="${esc(u.image)}" alt="">` : ''}<div><div>${esc(u.name || '')}</div><div class="muted" id="connStatus"></div></div></div>
      </div></nav>`;
    if (keepMain && $('main')) { $('nav.side').outerHTML = nav; }
    else $('#root').innerHTML = `<div id="app">${nav}<main id="main"></main></div>`;
    this.renderStatus();
  },

  renderStatus() {
    const el = $('#connStatus');
    if (!el) return;
    const c = this.tw.chatState, e = this.tw.esState;
    el.innerHTML = c === 'connected' && e === 'connected' ? '<span class="ok">● Connected</span>'
      : c === 'error' ? '<span class="bad">● Login expired</span>' : '<span class="warn">● Connecting…</span>';
    this.call('onStatus');
  },

  go(page) {
    if (!this.pages[page]) page = 'dashboard';
    const prev = this.pages[this.page];
    if (prev && prev.unmount) prev.unmount();
    this.page = page;
    $$('nav.side a[data-page]').forEach(a => a.classList.toggle('on', a.dataset.page === page));
    const main = $('#main');
    main.innerHTML = this.pages[page].render();
    main.scrollTop = 0;
    if (this.pages[page].mount) this.pages[page].mount(main);
  },

  // Make chat panels reach the bottom of the window, whatever its size.
  fitChat() {
    const main = $('#main');
    if (!main) return;
    const mr = main.getBoundingClientRect();
    const padBottom = parseFloat(getComputedStyle(main).paddingBottom) || 24;
    for (const card of $$('.chatcard', main)) {
      const box = $('.chatbox', card);
      const atBottom = !box || box.scrollHeight - box.scrollTop - box.clientHeight < 60;
      const top = card.getBoundingClientRect().top - mr.top + main.scrollTop;
      card.style.height = Math.max(420, Math.floor(main.clientHeight - top - padBottom)) + 'px';
      if (box && atBottom) box.scrollTop = box.scrollHeight;
    }
  },

  rerender() { const main = $('#main'); const y = main.scrollTop; this.go(this.page); main.scrollTop = y; },

  call(hook, ...a) { const p = this.pages[this.page]; if (p && p[hook]) { try { p[hook](...a); } catch (e) { console.error(e); } } },

  bindGlobal() {
    let rt;
    // Internet back or PC woke up: reconnect now instead of waiting for the old connections to time out.
    window.addEventListener('online', () => this.reconnectAll('Internet connection came back'));
    if (api.onResume) api.onResume(() => this.reconnectAll('PC woke up'));
    if (api.onOverlayReady) api.onOverlayReady(async () => { this.overlay = await api.overlayInfo(); this.log('overlay', 'OBS overlays are running'); if (this.tw && this.tw.user) this.rerender(); });
    window.addEventListener('resize', () => { cancelAnimationFrame(rt); rt = requestAnimationFrame(() => { this.fitChat(); this.call('onResize'); }); });
    document.addEventListener('click', (e) => {
      const nav = e.target.closest('[data-page]');
      if (nav) { e.preventDefault(); return this.go(nav.dataset.page); }
      const el = e.target.closest('[data-act]');
      if (!el) return;
      if (el.tagName === 'A') e.preventDefault();
      const fn = this.actions[el.dataset.act];
      if (fn) Promise.resolve(fn.call(this, el, e)).catch(err => this.toast(err.message || String(err), true));
    });
    // data-bind="path" saves form fields straight to settings
    const onField = (e) => {
      const el = e.target.closest('[data-bind]');
      if (!el) return;
      let v = el.type === 'checkbox' ? el.checked : el.value;
      if (el.type === 'number' || el.type === 'range' || el.dataset.num !== undefined) v = Number(v);
      this.save(el.dataset.bind, v).then(() => this.call('onBind', el.dataset.bind, v, e.type));
    };
    document.addEventListener('change', onField);
    document.addEventListener('input', (e) => { if (e.target.matches('[data-bind][data-live]')) onField(e); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('[data-enter]')) { e.preventDefault(); const fn = this.actions[e.target.dataset.enter]; if (fn) fn.call(this, e.target, e); }
    });
  },

  // ---------- chat & events ----------
  overlayAllows(m) {
    const o = this.S.chatOverlay;
    if (o.hideCommands && m.text.startsWith('!')) return false;
    const hidden = String(o.hiddenUsers || '').toLowerCase().split(/[,\s]+/).filter(Boolean);
    if (hidden.includes(m.login.toLowerCase()) || hidden.includes(String(m.name).toLowerCase())) return false;
    if (o.hideBots && m.isBot) return false;
    return true;
  },

  async loadEmotes() {
    const u = this.tw && this.tw.user;
    if (!u || !u.id) return;
    try {
      const { map, counts } = await EmoteKit.load(u.id, (url) => api.request({ url, headers: { Accept: 'application/json' } }), this.S.emotes || {});
      this.emotes = map; this.emoteCounts = counts;
      this.call('onEmotes');
    } catch (e) { console.warn('emotes', e); }
  },
  withEmotes(m) {
    m.pieces = EmoteKit.apply(m.pieces || [{ type: 'text', text: m.text }], this.emotes);
    return m;
  },

  // Each step runs on its own, so a problem in one (say, giveaways) can never stop chat from showing.
  step(name, fn) {
    try { return fn(); } catch (e) {
      console.error(e);
      const now = Date.now(); this.stepFailedAt = this.stepFailedAt || {};
      if (now - (this.stepFailedAt[name] || 0) > 10000) { this.stepFailedAt[name] = now; this.log('error', `${name} failed: ${(e && e.message) || e} · ${String((e && e.stack) || '').split('\n').slice(1, 3).map(s => s.trim()).join(' · ')}`); }
    }
  },
  onChat(m) {
    this.step('chat emotes', () => this.withEmotes(m));
    this.msgsThisMinute = (this.msgsThisMinute || 0) + 1;
    this.logChatLine(m);
    this.chat.push(m); if (this.chat.length > 300) this.chat.shift();
    this.step('chat stats', () => { const st = this.S.stats.chatters; st[m.login] = (st[m.login] || 0) + 1; });
    if (m.bits) this.step('bits alert', () => this.onEvent({ kind: 'bits', user: m.name, login: m.login, amount: m.bits, message: m.text, fromChat: true }));
    this.step('chat in the app', () => this.call('onChat', m));
    this.step('chat overlay', () => { if (this.overlayAllows(m)) { const p = api.emit('chat', { type: 'msg', msg: m }); if (p && p.catch) p.catch(e => this.step('chat overlay', () => { throw e; })); } });
    this.step('giveaway', () => { const entry = GiveawayKit.handle(this.S.giveaway, m); if (entry) { this.save('giveaway', this.S.giveaway); this.call('onEntry', entry); } });
    this.step('Hearth Points', () => this.pointsOnChat(m));
    this.step('Text to Speech', () => this.ttsOnChat(m));
    if (m.platform === 'kick') return; // replying on Kick isn't supported yet
    this.step('chat bot', () => { const reply = this.bot.handle(m); if (reply) this.sayAsBot(reply); });
  },

  logChatLine(m, who) {
    if (this.S.settings.logChat === false) return;
    this.log('chat', `${m.platform === 'kick' ? 'kick' : 'twitch'} · ${m.name || m.login}${who ? ' (' + who + ')' : ''}: ${m.text}`);
  },
  sayAsBot(text) {
    if (!this.tw.say(text)) { this.log('twitch-chat', 'a bot reply could not be sent: chat not connected'); return; }
    const u = this.tw.user;
    const m = { kind: 'chat', id: 'self-' + uid(), login: u.login, name: u.name, color: '', badges: { broadcaster: '1' }, text, pieces: EmoteKit.apply([{ type: 'text', text }], this.emotes), isBot: true, self: true, isBroadcaster: true, isMod: true, time: Date.now() };
    this.logChatLine(m, 'bot');
    this.chat.push(m);
    if (this.overlayAllows(m)) api.emit('chat', { type: 'msg', msg: m });
    this.call('onChat', m);
  },

  sendChat(text) {
    text = String(text || '').trim();
    if (!text) return;
    if (!this.tw.say(text)) { this.log('twitch-chat', 'your message could not be sent: chat not connected'); return this.toast('Chat is not connected yet.', true); }
    const u = this.tw.user;
    const m = { kind: 'chat', id: 'self-' + uid(), login: u.login, name: u.name, color: '', badges: { broadcaster: '1' }, text, pieces: EmoteKit.apply([{ type: 'text', text }], this.emotes), self: true, isBroadcaster: true, isMod: true, time: Date.now() };
    this.logChatLine(m, 'you');
    this.chat.push(m);
    if (this.overlayAllows(m)) api.emit('chat', { type: 'msg', msg: m });
    this.call('onChat', m);
    this.ttsOnChat(m);
    const reply = this.bot.handle(m);
    if (reply) setTimeout(() => this.sayAsBot(reply), 400);
  },

  onEvent(ev) {
    ev.time = Date.now(); ev.id = uid();
    this.log('event', `${ev.platform === 'kick' ? 'kick' : 'twitch'} · ${ev.kind} · ${ev.user || ''}${ev.amount ? ' · ' + ev.amount : ''}${ev.months ? ' · ' + ev.months + ' months' : ''}${ev.reward ? ' · ' + ev.reward : ''}`);
    this.events.unshift(ev); if (this.events.length > 200) this.events.pop();
    if (ev.kind === 'follow') this.session.followers++;
    if (ev.kind === 'sub' || ev.kind === 'resub') this.session.subs++;
    if (ev.kind === 'gift') this.session.subs += ev.amount || 1;
    if (ev.kind === 'bits') this.session.bits += ev.amount || 0;
    if (ev.kind === 'redeem') { this.session.redeems++; this.handleRedeem(ev); }
    else this.fireAlert(ev);
    this.recordRecent(ev);
    this.pointsOnEvent(ev);
    this.call('onEvent', ev);
  },

  systemLine(text, icon = '⚠') {
    const m = { kind: 'event', id: 'sys' + Date.now(), text: (icon ? icon + ' ' : '') + text, time: Date.now() };
    this.chat.push(m); if (this.chat.length > 300) this.chat.shift();
    this.call('onSystem', m);
  },
  reconnectAll(reason) {
    this.log('app', 'reconnecting everything: ' + reason);
    if (this.tw) this.tw.reconnectNow(reason);
    if (this.kick && this.kick.reconnectNow) this.kick.reconnectNow();
  },

  // ---------- Hearth Points ----------
  pointsOn() { const P = this.S.points; return this.isPro() && P && P.enabled !== false; },
  pointsSaved() {
    this.save('points.users', this.S.points.users);
    const top = PointsKit.board(this.S.points, 30).map(u => ({ n: u.n, p: u.p, pl: u.pl }));
    api.emit('labels', { type: 'points', top });
    this.call('onPoints');
  },
  pointsOnChat(m) {
    if (!this.pointsOn() || m.self || m.kind === 'event' || !m.login) return;
    const P = this.S.points, plat = m.platform === 'kick' ? 'kick' : 'twitch';
    if (PointsKit.ignored(P, m.login) || (this.tw.user && m.login === this.tw.user.login && plat === 'twitch')) {
      if (!m.text || !m.text.startsWith('!')) return;
    } else {
      this.pointsActive.set(PointsKit.keyOf(plat, m.login), { platform: plat, login: m.login, name: m.name });
      const u = P.users && P.users[PointsKit.keyOf(plat, m.login)];
      if (u) { u.sub = !!m.isSub; u.n = m.name || u.n; }
    }
    const r = PointsKit.command(P, m, this.pointsCooldowns);
    if (!r) return;
    this.pointsSaved();
    if (r.reply) {
      if (plat === 'twitch') this.sayAsBot(r.reply);
      else { this.log('points', 'kick reply (not posted, Kick replies come later): ' + r.reply); this.systemLine('Kick · ' + r.reply, '✦'); }
    }
    if (r.action) this.runPointsReward(r.action);
  },
  runPointsReward(a) {
    const r = a.reward;
    this.log('points', `${a.platform} · ${a.user} redeemed ${r.name} (${r.cost})`);
    if (r.action === 'pack') this.openPackFor(a.user, a.platform === 'kick' ? 'kick:' + String(a.login).replace(/^kick:/, '') : a.login);
    else {
      const src = this.alertSource(a.platform);
      this.emitAlert({ kind: 'redeem', platform: a.platform, text: fill(r.text || '{user} redeemed {reward}', { user: a.user, reward: r.name, input: a.input }), sub: a.input || '', duration: 5, volume: 0.8, sound: r.sound || '', image: '', video: '', style: src.style || this.S.alerts.style });
    }
    this.recordRecent({ kind: 'redeem', user: a.user, reward: r.name, platform: a.platform, time: Date.now() });
  },
  pointsOnEvent(ev) {
    if (!this.pointsOn()) return;
    if (PointsKit.onEvent(this.S.points, ev)) this.pointsSaved();
  },
  async pointsTick() {
    if (!this.pointsOn() || !this.tw.user) return;
    const P = this.S.points, every = Math.max(1, Number(P.every) || 5) * 60000;
    if (Date.now() - this.pointsLast < every) return;
    this.pointsLast = Date.now();
    const active = this.pointsActive; this.pointsActive = new Map();
    if (P.onlyLive !== false && !this.tw.stream.live) return;
    let viewers = null;
    if (this.tw.hasScope('moderator:read:chatters')) {
      try { viewers = await this.tw.getChatters(); this.pointsNoScope = false; }
      catch (e) { if (e.status === 401 || e.status === 403) this.pointsNoScope = true; this.log('points', 'could not get the Twitch viewer list: ' + e.message); }
    } else this.pointsNoScope = true;
    const r = PointsKit.tick(P, { viewers, active, broadcaster: this.tw.user.login });
    this.log('points', `paid ${r.twitch} Twitch viewer${r.twitch === 1 ? '' : 's'}${viewers ? '' : ' (chatters only, no viewer list)'} and ${r.kick} Kick chatter${r.kick === 1 ? '' : 's'}`);
    this.pointsSaved();
  },

  // "This stream" labels count from when the stream went live.
  noteStreamStart(st) {
    const t = st && st.live && st.startedAt ? Date.parse(st.startedAt) : 0;
    const d = this.S.labelData || (this.S.labelData = { log: [], totals: {}, streamStart: 0 });
    if (!t || d.streamStart === t) return;
    d.streamStart = t; this.save('labelData.streamStart', t);
    api.emit('labels', { type: 'stream', streamStart: t });
  },

  // Keeps the last 100 events for the Recent events widgets, across restarts.
  recordRecent(ev) {
    if (!['follow', 'sub', 'resub', 'gift', 'bits', 'raid', 'redeem'].includes(ev.kind)) return;
    const r = { kind: ev.kind, user: ev.user, amount: ev.amount, months: ev.months, reward: ev.reward, platform: ev.platform || 'twitch', time: ev.time };
    this.save('recentEvents', [r, ...(this.S.recentEvents || [])].slice(0, 100));
    api.emit('events', { type: 'event', ev: r });
    const d = this.S.labelData || (this.S.labelData = { log: [], totals: {}, streamStart: 0 });
    LabelsKit.addEvent(d, r);
    this.save('labelData', d);
    api.emit('labels', { type: 'event', ev: r });
    this.call('onLabels');
  },

  // Kick alerts use their own settings when "Use different alerts for Kick" is on, otherwise the Twitch ones.
  alertSource(platform) {
    const A = this.S.alerts, K = A.kick || {};
    return platform === 'kick' && K.separate ? K : A;
  },
  fireAlert(ev, force) {
    const src = this.alertSource(ev.platform);
    const a = src[ev.kind] || this.S.alerts[ev.kind];
    if (!a || (!a.enabled && !force)) return;
    if (!force && this.S.settings.onlyAlertWhenLive && !this.tw.stream.live) return;
    const video = a.mediaType === 'video';
    const payload = {
      kind: ev.kind, platform: ev.platform || 'twitch',
      text: fill(a.message, { user: ev.user, amount: ev.amount, months: ev.months, reward: ev.reward, input: ev.input }),
      sub: ev.input || ev.message || '', duration: a.duration, volume: a.volume,
      sound: video ? '' : a.sound, image: video ? '' : (a.image || ''), video: video ? (a.video || '') : '',
      style: src.style || this.S.alerts.style
    };
    if (!this.ttsOn()) return api.emit('alerts', payload);
    // With TTS on, alerts go out in order with spoken messages, and can be read out loud themselves.
    const T = TtsKit.settings(this.S.tts);
    const line = T.paused ? '' : TtsKit.alertLine(T, ev, payload.text, { emotes: T.stripEmotes ? this.emotes : null });
    this.ttsOut(async () => {
      if (line) {
        const r = await this.ttsMake(line, TtsKit.voiceOr(T.alerts.voice, T.voice), 15000);
        if (r && r.file) payload.tts = { id: 'a' + uid(), file: r.file, seconds: r.seconds, volume: T.volume };
      }
      api.emit('alerts', payload);
    });
  },

  // Alerts wait their turn behind spoken messages when TTS is on.
  emitAlert(payload) { if (this.ttsOn()) this.ttsOut(() => api.emit('alerts', payload)); else api.emit('alerts', payload); },

  // ---------- Text to Speech (Pro) ----------
  // TTS works once the streamer has downloaded the voices on the TTS page (never downloads on its own).
  ttsOn() { const T = this.S.tts || {}; return this.isPro() && T.enabled !== false && !!T.downloaded; },
  ttsStart() {
    if (!api.ttsStatus) return;
    api.onOverlayReport((r) => this.ttsReport(r));
    // Get the voices ready shortly after start, so the first message isn't slow.
    setTimeout(() => { if (this.ttsOn() && (this.S.tts || {}).downloaded) this.ttsLoad(); }, 15000);
    this.timers.push(setInterval(() => this.ttsSweep(), 30000));
  },
  async ttsLoad() {
    if (!api.ttsLoad || this.ttsLoading) return this.ttsEngine;
    this.ttsLoading = true;
    const poll = setInterval(async () => { this.ttsEngine = await api.ttsStatus(); this.call('onTtsEngine'); }, 700);
    try {
      this.ttsEngine = await api.ttsLoad();
      if (this.ttsEngine.state === 'ready') this.ttsLastUse = Date.now();
      if (this.ttsEngine.state === 'ready' && !(this.S.tts || {}).downloaded) await this.save('tts.downloaded', true);
      this.log('tts', 'voices ' + this.ttsEngine.state + (this.ttsEngine.error ? ': ' + this.ttsEngine.error : ''));
    } finally { clearInterval(poll); this.ttsLoading = false; this.call('onTtsEngine'); }
    return this.ttsEngine;
  },
  // Runs alerts and spoken messages one after another, so nothing jumps the line.
  ttsOut(fn) {
    const run = () => Promise.resolve().then(fn).catch((e) => this.log('error', 'tts: ' + ((e && e.message) || e)));
    this.outChain = (this.outChain || Promise.resolve()).then(run);
    return this.outChain;
  },
  async ttsMake(text, voice, ms) {
    const T = TtsKit.settings(this.S.tts);
    this.ttsLastUse = Date.now();
    if (this.ttsEngine.state !== 'ready' && !this.ttsLoading) this.ttsLoad();
    const job = api.ttsSpeak(text, voice, T.speed);
    const r = await Promise.race([job, new Promise(res => setTimeout(() => res({ error: 'The voice took too long.' }), ms))]);
    if (r && r.error) {
      this.log('tts', 'could not read a message: ' + r.error);
      if (!this.ttsWarned) { this.ttsWarned = true; this.toast('Text to Speech: ' + r.error, true); setTimeout(() => { this.ttsWarned = false; }, 60000); }
      return null;
    }
    this.ttsEngine = { state: 'ready', progress: 100, error: '' };
    return r;
  },
  // Adds a viewer's message to the TTS queue. source: command, points, test.
  ttsSay({ user, message, platform, source, voice }) {
    if (!this.ttsOn()) return false;
    const item = { id: 't' + uid(), user: user || '', message, platform: platform === 'kick' ? 'kick' : 'twitch', source, voice, state: 'waiting', at: Date.now() };
    this.ttsQueue.push(item);
    if (this.ttsQueue.length > 60) this.ttsQueue.splice(0, this.ttsQueue.length - 60);
    this.log('tts', `${item.platform} · ${source} · ${user}: ${message}`);
    this.ttsPump();
    return true;
  },
  ttsPump() {
    const T = TtsKit.settings(this.S.tts);
    if (!T.paused) {
      for (const item of this.ttsQueue.filter(i => i.state === 'waiting')) {
        item.state = 'queued';
        this.ttsOut(async () => {
          if (item.state !== 'queued') return; // skipped or cleared meanwhile
          item.state = 'making'; this.call('onTts');
          const S2 = TtsKit.settings(this.S.tts);
          const r = await this.ttsMake(TtsKit.sayLine(S2, item.user, item.message), TtsKit.voiceOr(item.voice, S2.voice), 30000);
          if (item.state !== 'making') return;
          if (!r) { this.ttsQueue = this.ttsQueue.filter(i => i !== item); this.call('onTts'); return; }
          item.state = 'sent'; item.sentAt = Date.now(); item.seconds = r.seconds;
          api.emit('alerts', { kind: 'tts', platform: item.platform, user: item.user, message: item.message, showText: S2.showText !== false, style: this.alertSource(item.platform).style || this.S.alerts.style, tts: { id: item.id, file: r.file, seconds: r.seconds, volume: S2.volume } });
          this.call('onTts');
        });
      }
    }
    this.call('onTts');
  },
  ttsReport(r) {
    if (!r || r.ch !== 'alerts') return;
    if (r.e === 'tts-start') { this.ttsNowId = r.id; const it = this.ttsQueue.find(i => i.id === r.id); if (it) it.state = 'playing'; }
    if (r.e === 'tts-end') { if (this.ttsNowId === r.id) this.ttsNowId = null; this.ttsQueue = this.ttsQueue.filter(i => i.id !== r.id); }
    this.call('onTts');
  },
  ttsSweep() {
    // Messages sent while OBS was closed never report back; drop them after a while.
    const now = Date.now(), before = this.ttsQueue.length;
    this.ttsQueue = this.ttsQueue.filter(i => !(i.state === 'sent' || i.state === 'playing') || now - i.sentAt < ((i.seconds || 10) + 180) * 1000);
    if (this.ttsQueue.length !== before) this.call('onTts');
    // Free the memory the voices use after 15 quiet minutes while offline. They come back for the next message.
    if (this.ttsEngine.state === 'ready' && !this.tw.stream.live && now - this.ttsLastUse > 15 * 60000 && api.ttsUnload) {
      api.ttsUnload().then(ok => { if (ok) { this.ttsEngine = { state: 'off', progress: 0, error: '' }; this.call('onTtsEngine'); } });
    }
  },
  ttsSkip() { api.emit('alerts', { type: 'tts-skip' }); this.log('tts', 'skipped the message being read'); },
  ttsRemove(id) { const it = this.ttsQueue.find(i => i.id === id); if (it) it.state = 'removed'; this.ttsQueue = this.ttsQueue.filter(i => i.id !== id); this.call('onTts'); },
  ttsClear() {
    for (const i of this.ttsQueue) i.state = 'removed';
    this.ttsQueue = [];
    api.emit('alerts', { type: 'tts-clear' });
    this.log('tts', 'cleared the TTS queue');
    this.call('onTts');
  },
  ttsReply(m, text) {
    if (!text) return;
    // One reply per viewer every 30 seconds, so spamming the command can't make the bot spam chat.
    const k = (m.platform || 'twitch') + ':' + m.login, now = Date.now();
    this.ttsReplied = this.ttsReplied || new Map();
    if (!m.self && now - (this.ttsReplied.get(k) || 0) < 30000) return;
    this.ttsReplied.set(k, now);
    if (m.platform === 'kick') this.systemLine('Kick · ' + text, '🔊');
    else if (!m.self) this.sayAsBot(text);
    else this.toast(text, true);
  },
  ttsOnChat(m) {
    if (!this.ttsOn() || m.kind === 'event' || m.isBot) return;
    const T = TtsKit.settings(this.S.tts);
    if (TtsKit.isSkip(T, m)) return this.ttsSkip();
    // Emotes are left out so the voice doesn't read their names.
    const text = T.stripEmotes && m.pieces ? m.pieces.map(p => (p.type === 'text' ? p.text : ' ')).join('') : m.text;
    const r = TtsKit.command(T, { ...m, text }, this.ttsCooldowns);
    if (!r) return;
    const name = T.command.name || '!tts';
    if (r.error === 'perm') return;
    if (r.error === 'empty') return this.ttsReply(m, `@${m.name} type your message after ${name}, like: ${name} hello chat`);
    if (r.error === 'cooldown') return this.ttsReply(m, `@${m.name} you can use ${name} again in ${r.wait}s.`);
    const c = TtsKit.clean(r.text, T, { emotes: T.stripEmotes ? this.emotes : null });
    if (!c.ok) return this.ttsReply(m, c.reason === 'banned' ? `@${m.name} that message can't be read out loud.` : '');
    const plat = m.platform === 'kick' ? 'kick' : 'twitch';
    if (r.cost && this.pointsOn() && !(m.isBroadcaster || m.isMod || m.self)) {
      const P = this.S.points, u = (P.users || {})[PointsKit.keyOf(plat, m.login)];
      const have = Math.floor((u && u.p) || 0);
      if (have < r.cost) return this.ttsReply(m, `@${m.name} ${name} costs ${PointsKit.fmt(r.cost)} ${P.name || 'Hearth Points'}. You have ${PointsKit.fmt(have)}.`);
      u.p -= r.cost;
      this.pointsSaved();
    }
    this.ttsCooldowns.set(r.key, Date.now());
    this.ttsSay({ user: m.name, message: c.text, platform: plat, source: 'command', voice: T.command.voice });
  },
  // Channel point rewards set to "Read the message out loud". Returns false when it can't be read, so it waits in the queue for a refund.
  ttsRedeem(ev) {
    if (!this.ttsOn()) return false;
    const T = TtsKit.settings(this.S.tts);
    const c = TtsKit.clean(ev.input, T, { emotes: T.stripEmotes ? this.emotes : null });
    if (!c.ok) { this.log('tts', `redeem from ${ev.user} not read (${c.reason})`); return false; }
    return this.ttsSay({ user: ev.user, message: c.text, platform: 'twitch', source: 'points', voice: T.points.voice });
  },

  async handleRedeem(ev) {
    const link = this.S.rewardLinks[ev.rewardId] || { action: 'alert', auto: false };
    let handled = false;
    if (link.action === 'pack') { this.openPackFor(ev.user, ev.login); handled = true; }
    else if (link.action === 'alert') { this.fireAlert(ev); handled = true; }
    else if (link.action === 'tts') handled = this.ttsRedeem(ev);
    else if (link.action === 'sound') {
      const a = this.S.alerts.redeem;
      if (link.sound) this.emitAlert({ kind: 'sound', soundOnly: true, sound: link.sound, volume: a.volume });
      handled = true;
    } else if (link.action === 'highlight') {
      api.emit('chat', { type: 'highlight', user: ev.user, text: ev.input || ev.reward });
      handled = true;
    }
    if (handled && link.auto) {
      try { await this.tw.setRedemption(ev.rewardId, ev.redemptionId, 'FULFILLED'); ev.done = true; return; }
      catch { /* not our reward, leave it on Twitch's queue */ }
    }
    if (!ev.done && ev.status !== 'fulfilled') { this.queue.unshift(ev); this.call('onQueue'); }
  },

  openPackFor(user, login, test) {
    const p = this.S.packs;
    const cards = BotKit.openPack(p.cards, Math.max(1, Math.min(5, Number(p.cardsPerPack) || 3)));
    if (!cards.length) return this.toast('Add some cards in Widgets first.', true);
    if (!test && login) {
      const col = p.collections[login] || (p.collections[login] = {});
      for (const c of cards) col[c.id] = (col[c.id] || 0) + 1;
      this.save('packs.collections', p.collections);
    }
    api.emit('packs', { user, cards });
  },

  async resolveRedeem(ev, status) {
    try {
      await this.tw.setRedemption(ev.rewardId, ev.redemptionId, status);
    } catch (e) {
      this.toast(e.status === 403 ? 'This reward was made on Twitch, so only Twitch can mark it done. It was removed from this list.' : e.message, e.status !== 403);
    }
    this.queue = this.queue.filter(q => q.id !== ev.id);
    this.call('onQueue');
  },

  runTimers() {
    const msgs = this.bot.dueTimers(this.S.timers, this.tw.stream.live);
    msgs.forEach((m, i) => setTimeout(() => this.sayAsBot(m), i * 1500));
  },

  // ---------- Discord ----------
  goLivePayload(ended) {
    const d = this.S.discord, st = this.tw.stream, u = this.tw.user;
    const link = 'https://twitch.tv/' + u.login;
    const vars = { channel: u.name, title: st.title, game: st.game, link };
    let ping = '', mentions = { parse: [] };
    if (!ended) {
      if (d.ping === '@everyone' || d.ping === '@here') { ping = d.ping; mentions = { parse: ['everyone'] }; }
      else if (d.ping === 'role' && /^\d+$/.test(d.roleId || '')) { ping = `<@&${d.roleId}>`; mentions = { parse: [], roles: [d.roleId] }; }
    }
    const content = ended ? `${u.name} was live: ${st.title || ''}` : [ping, fill(d.message, vars)].filter(Boolean).join(' ');
    const embed = {
      title: (st.title || `${u.name} is live`).slice(0, 250), url: link,
      description: ended ? 'Stream ended. Catch the next one!' : `Playing **${st.game || 'Just Chatting'}**`,
      color: parseInt(String(d.embedColor || '#3DD9C1').slice(1), 16) || 0x3DD9C1,
      footer: { text: 'twitch.tv/' + u.login }
    };
    if (!ended && d.showPreview && st.thumb) embed.image = { url: st.thumb + '?t=' + Date.now() };
    return { content: content.slice(0, 1900), embeds: [embed], allowed_mentions: mentions };
  },

  async postGoLive() {
    const d = this.S.discord;
    if (!d.webhook) throw new Error('Add your Discord webhook link on the Discord page first.');
    await this.tw.refreshStream().catch(() => {});
    const r = await api.discordPost({ webhook: d.webhook, payload: this.goLivePayload(false) });
    if (!r.ok) throw new Error('Discord said no: ' + ((r.data && r.data.message) || r.error || r.status));
    if (r.data && r.data.id) await this.save('discord.lastPostId', r.data.id);
    return r;
  },

  onOnline() {
    this.renderShell(true);
    const d = this.S.discord;
    if (d.goLiveEnabled && d.webhook) {
      setTimeout(() => this.postGoLive().then(() => this.toast('Going-live post sent to Discord.')).catch(e => this.toast(e.message, true)), Math.max(0, Number(d.delayMin) || 0) * 60000);
    }
    this.call('onStream');
  },

  async onOffline() {
    this.renderShell(true);
    const d = this.S.discord;
    if (d.editOnEnd && d.webhook && d.lastPostId) {
      await api.discordPost({ webhook: d.webhook, payload: this.goLivePayload(true), editId: d.lastPostId }).catch(() => {});
    }
    this.call('onStream');
  },

  // ---------- helpers used by pages ----------
  chatLine(m) {
    if (m.kind === 'event') return `<div class="chatline event">${esc(m.text)}</div>`;
    const color = m.color || '#7FB7FF';
    const badges = Object.keys(m.badges || {}).map(b => BADGE[b] ? `<span class="bdg" style="background:${BADGE[b][1]}">${BADGE[b][0]}</span>` : '').join('');
    const body = (m.pieces || [{ type: 'text', text: m.text }]).map(p => p.type === 'emote'
      ? `<img class="e" alt="${esc(p.text)}" title="${esc(p.text)}" src="${esc(p.url || `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(p.id)}/default/dark/1.0`)}">`
      : esc(p.text)).join('');
    // Platform icons show once Kick is connected, so you can tell the two chats apart.
    const plat = this.S.kick && this.S.kick.slug ? (PF_ICON[m.platform] || PF_ICON.twitch) : '';
    return `<div class="chatline${m.self ? ' self' : ''}" data-id="${esc(m.id)}">${plat}${badges}<span class="n" style="color:${esc(color)}">${esc(m.name)}</span>${m.action ? ' ' : ': '}<span${m.action ? ` style="color:${esc(color)}"` : ''}>${body}</span></div>`;
  },

  eventText(ev) {
    return (this.S.kick && this.S.kick.slug ? (PF_ICON[ev.platform] || PF_ICON.twitch) : '') + this.eventTextBase(ev);
  },
  eventTextBase(ev) {
    switch (ev.kind) {
      case 'follow': return `<b>${esc(ev.user)}</b> followed`;
      case 'sub': return `<b>${esc(ev.user)}</b> subscribed`;
      case 'resub': return `<b>${esc(ev.user)}</b> resubscribed for ${ev.months} months`;
      case 'gift': return `<b>${esc(ev.user)}</b> gifted ${ev.amount} sub${ev.amount > 1 ? 's' : ''}${ev.recipient ? ' to ' + esc(ev.recipient) : ''}`;
      case 'raid': return `<b>${esc(ev.user)}</b> raided with ${ev.amount} viewers`;
      case 'bits': return `<b>${esc(ev.user)}</b> cheered ${ev.amount} bits`;
      case 'redeem': return `<b>${esc(ev.user)}</b> redeemed ${esc(ev.reward)}${ev.input ? ` <span class="warn">“${esc(ev.input)}”</span>` : ''}`;
      default: return esc(ev.kind);
    }
  },

  overlayUrl(name) { return this.overlay.base ? `${this.overlay.base}/overlay/${name}` : ''; },

  uptime() {
    const s = this.tw.stream;
    return s.live && s.startedAt ? BotKit.formatDuration(Date.now() - new Date(s.startedAt).getTime()) : 'Offline';
  }
};

// ---------- shared actions ----------
Object.assign(App.actions, {
  open(el) { api.open(el.dataset.url); },
  async copy(el) { await api.copy(el.dataset.text); this.toast('Copied. Paste it into an OBS Browser Source.'); },
  async saveClientId() {
    const v = $('#cid').value.trim();
    if (!/^[a-z0-9]{20,40}$/i.test(v)) return this.toast('That does not look like a Twitch Client ID.', true);
    await this.save('twitch.clientId', v);
    this.tw.clientId = v;
    this.renderLogin();
  },
  async changeClientId() { this.renderSetup(); $('#cid').value = this.clientId(); },
  login() { this.doLogin(); },
  cancelLogin() { this.loginCancelled = true; },
  async logout() {
    await this.tw.logout();
    this.timers.forEach(clearInterval); this.timers = [];
    location.reload();
  },
  sendChat(el) {
    const input = el.tagName === 'INPUT' ? el : $('#' + el.dataset.input);
    this.sendChat(input.value); input.value = ''; input.focus();
  },
  replay(el) { const ev = this.events.find(e => e.id === el.dataset.id); if (ev) this.fireAlert(ev, true); },
  redeemDone(el) { const ev = this.queue.find(e => e.id === el.dataset.id); if (ev) this.resolveRedeem(ev, 'FULFILLED'); },
  redeemRefund(el) { const ev = this.queue.find(e => e.id === el.dataset.id); if (ev) this.resolveRedeem(ev, 'CANCELED'); },
  async redeemAll(el) { for (const ev of [...this.queue]) await this.resolveRedeem(ev, el.dataset.status); },
  async checkUpdate() {
    const u = await api.checkUpdate();
    if (u && u.available) { this.update = u; this.renderShell(true); this.rerender(); }
    else this.toast(u && u.reason ? u.reason : 'You have the latest version.');
  },
  downloadUpdate() { if (this.update) api.open(this.update.url); },
  dismissUpdate() { this.updateDismissed = true; this.rerender(); }
});

window.addEventListener('DOMContentLoaded', () => App.boot().catch(e => { console.error(e); document.body.insertAdjacentHTML('beforeend', `<pre style="color:#FF9A9E;padding:20px">${esc(e.stack || e)}</pre>`); }));
