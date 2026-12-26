// Twitch login, API calls, chat (IRC over WebSocket) and EventSub (follows, redemptions, going live).
(function (root) {
  'use strict';
  const SCOPES = [
    'chat:read', 'chat:edit',
    'channel:manage:redemptions', 'channel:read:redemptions',
    'moderator:read:followers', 'channel:manage:broadcast',
    'clips:edit', 'moderator:manage:chat_settings',
    'bits:read', 'channel:read:subscriptions',
    'moderator:read:chatters' // Hearth Points: who is in chat
  ];

  class Emitter {
    constructor() { this.handlers = {}; }
    on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); return () => this.off(ev, fn); }
    off(ev, fn) { this.handlers[ev] = (this.handlers[ev] || []).filter(f => f !== fn); }
    emit(ev, ...a) {
      for (const f of this.handlers[ev] || []) {
        try { f(...a); } catch (e) {
          console.error(e);
          // Problems while handling chat or events go in the session log too (at most one every 10 seconds per kind).
          if (ev !== 'log') {
            const now = Date.now(); this.failedAt = this.failedAt || {};
            if (now - (this.failedAt[ev] || 0) > 10000) { this.failedAt[ev] = now; try { this.emit('log', 'error', `handling ${ev} failed: ${(e && e.message) || e} · ${String((e && e.stack) || '').split('\n').slice(1, 3).map(s => s.trim()).join(' · ')}`); } catch {} }
          }
        }
      }
    }
    // Troubleshooting log: never includes login tokens.
    log(area, text) { this.emit('log', area, text); }
  }

  class TwitchClient extends Emitter {
    constructor(api) {
      super();
      this.api = api;
      this.clientId = '';
      this.tok = null; // { access, refresh, expiresAt }
      this.user = null; // { id, login, name, image }
      this.stream = { live: false, startedAt: null, title: '', game: '', gameId: '', viewers: 0 };
      this.chatWs = null; this.esWs = null;
      this.chatState = 'off'; this.esState = 'off';
      this.chatRetry = 0; this.esRetry = 0;
      this.stopped = true;
    }

    // Returns 'ok', 'none' (never logged in), 'invalid' (Twitch says log in again) or 'offline' (couldn't reach Twitch).
    // Only 'invalid' means the login is really gone. 'offline' keeps it and tries again.
    async load(clientId) {
      this.clientId = clientId;
      this.tok = await this.api.getSecret('twitchToken');
      if (!this.tok || !clientId) { this.log('login', this.tok ? 'no Client ID set' : 'no saved Twitch login'); return 'none'; }
      const v = await this.validate();
      if (v !== 'ok') { this.log('login', `saved Twitch login check: ${v}`); return v; }
      try { await this.loadUser(); } catch (e) { this.log('login', 'could not load your Twitch profile: ' + e.message); return e.status === 401 ? 'invalid' : 'offline'; }
      if (!this.user) return 'offline';
      this.log('login', `saved Twitch login works (${this.user.login}), good for ${Math.round((this.tok.expiresAt - Date.now()) / 60000)} more min`);
      return 'ok';
    }

    // ---- Device code login ----
    async startLogin() {
      const r = await this.api.request({ url: 'https://id.twitch.tv/oauth2/device', method: 'POST', form: { client_id: this.clientId, scopes: SCOPES.join(' ') } });
      if (!r.ok) throw new Error(r.data && r.data.message ? r.data.message : 'Twitch did not accept the Client ID. Check it in Settings.');
      return r.data; // device_code, user_code, verification_uri, interval, expires_in
    }

    async pollLogin(device, isCancelled) {
      const until = Date.now() + (device.expires_in || 1800) * 1000;
      let wait = Math.max(5, device.interval || 5) * 1000;
      while (Date.now() < until) {
        await new Promise(r => setTimeout(r, wait));
        if (isCancelled && isCancelled()) throw new Error('cancelled');
        const r = await this.api.request({
          url: 'https://id.twitch.tv/oauth2/token', method: 'POST',
          form: { client_id: this.clientId, scopes: SCOPES.join(' '), device_code: device.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }
        });
        if (r.ok && r.data && r.data.access_token) {
          await this.saveToken(r.data);
          this.scopes = r.data.scope || r.data.scopes || null;
          await this.loadUser();
          return this.user;
        }
        const msg = r.data && r.data.message;
        if (msg === 'authorization_pending') continue;
        if (msg === 'slow_down') { wait += 5000; continue; }
        throw new Error(msg === 'expired_token' ? 'The code expired. Try again.' : (msg || 'Login failed.'));
      }
      throw new Error('The code expired. Try again.');
    }

    async saveToken(d) {
      this.tok = { access: d.access_token, refresh: d.refresh_token, expiresAt: Date.now() + (d.expires_in || 3600) * 1000 };
      await this.api.setSecret('twitchToken', this.tok);
    }

    // Renews the login. Only one renewal runs at a time: Twitch replaces the refresh token each time,
    // so two at once would make the second fail and look like a logout.
    refresh() {
      if (this.refreshing) return this.refreshing;
      this.refreshing = this.doRefresh().finally(() => { this.refreshing = null; });
      return this.refreshing;
    }
    async doRefresh() {
      if (!this.tok || !this.tok.refresh) { this.refreshProblem = 'invalid'; return false; }
      const used = this.tok.refresh;
      for (let attempt = 1; attempt <= 3; attempt++) {
        const r = await this.api.request({ url: 'https://id.twitch.tv/oauth2/token', method: 'POST', form: { client_id: this.clientId, grant_type: 'refresh_token', refresh_token: used } });
        if (r.ok && r.data && r.data.access_token) {
          await this.saveToken(r.data);
          this.refreshProblem = null;
          this.log('login', `Twitch login renewed, good for ${Math.round((r.data.expires_in || 0) / 60)} min`);
          return true;
        }
        if (r.status === 400 || r.status === 401) {
          // A newer login may already be saved (renewed elsewhere a moment ago). Use it if so.
          const saved = await this.api.getSecret('twitchToken').catch(() => null);
          if (saved && saved.refresh && saved.refresh !== used) { this.tok = saved; this.refreshProblem = null; this.log('login', 'using the login that was just renewed'); return true; }
          this.refreshProblem = 'invalid';
          this.log('login', `Twitch says the saved login is no longer valid (status ${r.status}${r.data && r.data.message ? ': ' + r.data.message : ''})`);
          this.emit('loginExpired');
          return false;
        }
        this.log('login', `renewing Twitch login: no good answer (status ${r.status || 'no answer'}), try ${attempt} of 3`);
        if (attempt < 3) await new Promise(res => setTimeout(res, 1500 * attempt));
      }
      this.refreshProblem = 'offline';
      return false;
    }

    async validate() {
      const r = await this.api.request({ url: 'https://id.twitch.tv/oauth2/validate', headers: { Authorization: 'OAuth ' + this.tok.access } });
      if (r.ok) { this.scopes = (r.data && r.data.scopes) || null; return 'ok'; }
      if (r.status === 401) return (await this.refresh()) ? 'ok' : (this.refreshProblem === 'invalid' ? 'invalid' : 'offline');
      this.log('login', `checking Twitch login: no good answer (status ${r.status || 'no answer'})`);
      return 'offline';
    }

    async logout() {
      this.stop();
      if (this.tok) await this.api.request({ url: 'https://id.twitch.tv/oauth2/revoke', method: 'POST', form: { client_id: this.clientId, token: this.tok.access } });
      this.tok = null; this.user = null;
      await this.api.setSecret('twitchToken', null);
    }

    // ---- Helix API ----
    async helix(method, path, { query, body } = {}, retried = false) {
      const qs = query ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== '')).toString() : '';
      const r = await this.api.request({
        url: 'https://api.twitch.tv/helix/' + path + qs, method,
        headers: { Authorization: 'Bearer ' + (this.tok && this.tok.access), 'Client-Id': this.clientId },
        body
      });
      if (r.status === 401 && !retried && await this.refresh()) return this.helix(method, path, { query, body }, true);
      if (!r.ok) {
        const msg = (r.data && (r.data.message || r.data.error)) || r.error || ('Twitch error ' + r.status);
        const err = new Error(msg); err.status = r.status; throw err;
      }
      return r.data;
    }

    // Hearth Points: everyone connected to chat right now. Needs the moderator:read:chatters permission.
    hasScope(s) { return !this.scopes || this.scopes.includes(s); }
    async getChatters(maxPages = 20) {
      const out = [];
      let after;
      for (let i = 0; i < maxPages; i++) {
        const d = await this.helix('GET', 'chat/chatters', { query: { broadcaster_id: this.user.id, moderator_id: this.user.id, first: 1000, after } });
        for (const c of d.data || []) out.push({ login: c.user_login, name: c.user_name });
        after = d.pagination && d.pagination.cursor;
        if (!after) break;
      }
      return out;
    }

    async loadUser() {
      const d = await this.helix('GET', 'users');
      const u = d.data && d.data[0];
      if (!u) return null;
      this.user = { id: u.id, login: u.login, name: u.display_name, image: u.profile_image_url, type: u.broadcaster_type };
      return this.user;
    }

    async refreshStream() {
      if (!this.user) return this.stream;
      const [s, c] = await Promise.all([
        this.helix('GET', 'streams', { query: { user_id: this.user.id } }).catch(() => ({ data: [] })),
        this.helix('GET', 'channels', { query: { broadcaster_id: this.user.id } }).catch(() => ({ data: [] }))
      ]);
      const live = s.data && s.data[0];
      const ch = c.data && c.data[0];
      const was = this.stream.live;
      this.stream = {
        live: !!live,
        startedAt: live ? live.started_at : null,
        viewers: live ? live.viewer_count : 0,
        title: (ch && ch.title) || (live && live.title) || '',
        game: (ch && ch.game_name) || (live && live.game_name) || '',
        gameId: (ch && ch.game_id) || '',
        tags: (ch && ch.tags) || [],
        thumb: live ? live.thumbnail_url.replace('{width}', '640').replace('{height}', '360') : ''
      };
      this.emit('stream', this.stream, was);
      return this.stream;
    }

    updateChannel(fields) { return this.helix('PATCH', 'channels', { query: { broadcaster_id: this.user.id }, body: fields }); }
    searchCategories(q) { return this.helix('GET', 'search/categories', { query: { query: q, first: 8 } }).then(d => d.data || []); }
    createClip() { return this.helix('POST', 'clips', { query: { broadcaster_id: this.user.id } }); }
    createMarker(description) { return this.helix('POST', 'streams/markers', { body: { user_id: this.user.id, description: description || '' } }); }
    chatSettings(fields) { return this.helix('PATCH', 'chat/settings', { query: { broadcaster_id: this.user.id, moderator_id: this.user.id }, body: fields }); }
    getChatSettings() { return this.helix('GET', 'chat/settings', { query: { broadcaster_id: this.user.id, moderator_id: this.user.id } }).then(d => d.data && d.data[0]); }

    // Rewards the app created (Twitch only lets an app change those).
    listRewards(onlyManageable = true) { return this.helix('GET', 'channel_points/custom_rewards', { query: { broadcaster_id: this.user.id, only_manageable_rewards: onlyManageable ? 'true' : 'false' } }).then(d => d.data || []); }
    createReward(body) { return this.helix('POST', 'channel_points/custom_rewards', { query: { broadcaster_id: this.user.id }, body }).then(d => d.data && d.data[0]); }
    updateReward(id, body) { return this.helix('PATCH', 'channel_points/custom_rewards', { query: { broadcaster_id: this.user.id, id }, body }).then(d => d.data && d.data[0]); }
    deleteReward(id) { return this.helix('DELETE', 'channel_points/custom_rewards', { query: { broadcaster_id: this.user.id, id } }); }
    listRedemptions(rewardId) { return this.helix('GET', 'channel_points/custom_rewards/redemptions', { query: { broadcaster_id: this.user.id, reward_id: rewardId, status: 'UNFULFILLED', first: 50 } }).then(d => d.data || []); }
    setRedemption(rewardId, id, status) { return this.helix('PATCH', 'channel_points/custom_rewards/redemptions', { query: { broadcaster_id: this.user.id, reward_id: rewardId, id }, body: { status } }); }

    // ---- Chat over IRC WebSocket ----
    start() {
      this.stopped = false;
      this.connectChat();
      this.connectEventSub();
    }
    stop() {
      this.stopped = true;
      clearInterval(this.chatPing);
      try { this.chatWs && this.chatWs.close(); } catch {}
      try { this.esWs && this.esWs.close(); } catch {}
      this.chatWs = null; this.esWs = null;
      clearTimeout(this.esWatch);
    }

    setChatState(s, detail) { if (s !== this.chatState || detail) this.log('twitch-chat', `state: ${s}${detail ? ' (' + detail + ')' : ''}`); this.chatState = s; this.emit('chatState', s, detail); }
    setEsState(s, detail) { if (s !== this.esState || detail) this.log('twitch-events', `state: ${s}${detail ? ' (' + detail + ')' : ''}`); this.esState = s; this.emit('esState', s, detail); }

    // Forces a fresh chat and events connection, e.g. after the PC wakes from sleep or the internet comes back.
    reconnectNow(reason) {
      if (this.stopped || !this.user) return;
      this.log('twitch-chat', 'reconnecting everything: ' + (reason || 'asked to'));
      this.chatRetry = 0; this.esRetry = 0;
      if (this.chatWs) this.chatLost(this.chatWs, reason || 'reconnect', 0);
      else this.connectChat();
      const es = this.esWs;
      if (es) { this.esWs = null; clearTimeout(this.esWatch); try { es.onclose = null; es.close(); } catch {} }
      this.connectEventSub();
    }

    // Called once per dead connection: forget it and try again after `wait` ms.
    chatLost(ws, reason, wait) {
      if (this.chatWs !== ws) return;
      this.chatWs = null;
      clearInterval(this.chatPing);
      this.log('twitch-chat', `connection dropped: ${reason || 'unknown'} · last data from Twitch ${this.chatLastData ? Math.round((Date.now() - this.chatLastData) / 1000) + 's ago' : 'never'} · socket state ${ws.readyState}`);
      try { ws.onclose = null; ws.close(); } catch {}
      if (this.stopped) return this.setChatState('off');
      if (this.chatLiveSince) { this.chatDownSince = this.chatDownSince || this.chatLastData || Date.now(); this.chatLiveSince = 0; }
      this.setChatState('reconnecting', reason);
      if (wait == null) wait = Math.min(30000, 1000 * Math.pow(2, this.chatRetry++));
      clearTimeout(this.chatRetryTimer);
      this.chatRetryTimer = setTimeout(() => this.connectChat(), wait);
    }

    async connectChat(refreshed) {
      if (this.stopped || !this.user) return;
      // A login that is about to run out would be turned away, so renew it before connecting.
      if (!refreshed && this.tok && this.tok.expiresAt && this.tok.expiresAt - Date.now() < 5 * 60000) {
        this.log('login', `Twitch login ends in ${Math.round((this.tok.expiresAt - Date.now()) / 1000)}s, renewing before connecting chat`);
        await this.refresh().catch(() => false);
        return this.connectChat(true);
      }
      if (this.chatWs) return;
      this.setChatState('connecting');
      const ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
      this.chatWs = ws;
      this.chatConnN = (this.chatConnN || 0) + 1;
      const connN = this.chatConnN, opened = Date.now();
      this.log('twitch-chat', `connecting (#${connN}, try ${this.chatRetry + 1})`);
      // Watchdog: a connection can die silently (Wi-Fi drop, sleep, router), leaving chat frozen with no error.
      // If Twitch has been quiet for a minute, ping it; no answer within 15 seconds means reconnect.
      const PING_AFTER = this.chatPingAfter || 60000, PONG_WAIT = this.chatPongWait || 15000;
      let waitingSince = 0;
      this.chatLastData = Date.now();
      clearInterval(this.chatPing);
      this.chatPing = setInterval(() => {
        if (this.chatWs !== ws) return clearInterval(this.chatPing);
        if (ws.readyState === 0 && Date.now() - this.chatLastData > PING_AFTER) { this.log('twitch-chat', `watchdog: still not open after ${Math.round((Date.now() - opened) / 1000)}s`); return this.chatLost(ws, 'Twitch chat did not answer'); }
        if (ws.readyState !== 1) return;
        if (waitingSince && Date.now() - waitingSince > PONG_WAIT) { this.log('twitch-chat', `watchdog: no PONG ${Math.round((Date.now() - waitingSince) / 1000)}s after our PING`); return this.chatLost(ws, 'Twitch chat stopped answering'); }
        if (!waitingSince && Date.now() - this.chatLastData > PING_AFTER) {
          waitingSince = Date.now();
          this.log('twitch-chat', `quiet for ${Math.round((Date.now() - this.chatLastData) / 1000)}s, sending PING`);
          try { ws.send('PING :hearth'); } catch { this.chatLost(ws, 'Twitch chat connection broke'); }
        }
      }, this.chatCheckEvery || 5000);
      ws.onopen = () => {
        this.log('twitch-chat', `socket open (#${connN}) after ${Date.now() - opened}ms, logging in`);
        ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
        ws.send('PASS oauth:' + this.tok.access);
        ws.send('NICK ' + this.user.login);
        ws.send('JOIN #' + this.user.login);
      };
      ws.onmessage = (ev) => {
        if (this.chatWs !== ws) return;
        this.chatLastData = Date.now();
        waitingSince = 0;
        for (const line of String(ev.data).split('\r\n')) {
          if (!line) continue;
          const p = IRC.parseLine(line);
          if (p.command === 'PING') { ws.send('PONG :' + p.trailing); this.log('twitch-chat', 'PING from Twitch, answered'); continue; }
          if (p.command === 'PONG') { this.log('twitch-chat', 'PONG from Twitch'); continue; }
          if (p.command === '001') { this.chatRetry = 0; this.log('twitch-chat', `logged in to chat (#${connN}) after ${Date.now() - opened}ms`); }
          if (p.command === 'JOIN' && this.user && p.prefix.split('!')[0] === this.user.login) {
            this.setChatState('connected');
            this.chatLiveSince = Date.now();
            if (this.chatDownSince) { this.emit('chatGap', { from: this.chatDownSince, to: Date.now() }); this.chatDownSince = 0; }
          }
          if (p.command === 'NOTICE') this.log('twitch-chat', `${p.command}: ${p.tags['msg-id'] || ''} ${p.trailing || ''}`.trim());
          if (p.command === 'RECONNECT') { this.log('twitch-chat', 'Twitch sent RECONNECT (server maintenance)'); this.chatLost(ws, 'Twitch asked to reconnect', 500); return; }
          if (p.command === 'NOTICE' && /authentication failed|improperly formatted auth/i.test(p.trailing)) {
            this.chatLost(ws, 'Renewing your Twitch login', 60000);
            this.refresh().then(ok => {
              clearTimeout(this.chatRetryTimer);
              if (ok) this.connectChat(true);
              else if (this.refreshProblem === 'invalid') this.setChatState('error', 'Twitch login expired. Log in again.');
              else this.chatRetryTimer = setTimeout(() => this.connectChat(), 15000); // couldn't reach Twitch: keep trying
            });
            return;
          }
          try {
          const chat = IRC.toChat(p);
          if (chat) { this.emit('chat', chat); continue; }
          const ev2 = IRC.toEvent(p);
          if (ev2) { this.emit('event', ev2); continue; }
          if (p.command === 'CLEARMSG') this.emit('clear', { id: p.tags['target-msg-id'] });
          if (p.command === 'CLEARCHAT') this.emit('clear', { login: p.trailing || null });
          } catch (e) { console.error('chat line failed', e, line); this.log('error', 'a chat message could not be shown: ' + (e && e.message) + ' · ' + line.slice(0, 300)); } // one bad message must never stop the rest
        }
      };
      ws.onclose = (ev) => this.chatLost(ws, `closed by ${ev && ev.wasClean ? 'Twitch' : 'the network'} (code ${ev ? ev.code : '?'}${ev && ev.reason ? ', ' + ev.reason : ''})`);
      ws.onerror = () => this.log('twitch-chat', `socket error (#${connN})`);
    }

    say(text) {
      text = String(text || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 480);
      if (!text || !this.chatWs || this.chatWs.readyState !== 1) return false;
      this.chatWs.send(`PRIVMSG #${this.user.login} :${text}`);
      return true;
    }

    // ---- EventSub WebSocket ----
    connectEventSub(url) {
      if (this.stopped || !this.user) return;
      this.setEsState('connecting');
      const ws = new WebSocket(url || 'wss://eventsub.wss.twitch.tv/ws');
      const isReconnect = !!url;
      const old = this.esWs;
      this.esWs = ws;
      let keepalive = 30;
      // Twitch sends something at least every `keepalive` seconds. Silence means the connection died quietly.
      const watch = () => { clearTimeout(this.esWatch); this.esWatch = setTimeout(() => { this.log('twitch-events', `watchdog: nothing for ${keepalive + 10}s`); this.esLost(ws); }, (keepalive + 10) * 1000); };
      watch();
      ws.onmessage = async (ev) => {
        watch();
        let m; try { m = JSON.parse(ev.data); } catch { return; }
        const type = m.metadata && m.metadata.message_type;
        if (type !== 'session_keepalive' && type !== 'notification') this.log('twitch-events', type + (m.payload && m.payload.session ? ` (keepalive ${m.payload.session.keepalive_timeout_seconds}s)` : ''));
        if (type === 'notification') this.log('twitch-events', 'event: ' + ((m.metadata && m.metadata.subscription_type) || '?'));
        if (type === 'session_welcome') {
          keepalive = m.payload.session.keepalive_timeout_seconds || 30;
          this.esRetry = 0;
          if (isReconnect && old) { try { old.onclose = null; old.close(); } catch {} }
          if (!isReconnect) await this.subscribeAll(m.payload.session.id);
          this.setEsState('connected');
        } else if (type === 'session_reconnect') {
          this.connectEventSub(m.payload.session.reconnect_url);
        } else if (type === 'notification') {
          this.handleNotification(m.payload.subscription.type, m.payload.event);
        } else if (type === 'revocation') {
          this.emit('warning', 'Twitch stopped sending ' + m.payload.subscription.type + ' events (' + m.payload.subscription.status + ').');
        }
      };
      ws.onclose = (ev) => { this.log('twitch-events', `closed (code ${ev ? ev.code : '?'}${ev && ev.reason ? ', ' + ev.reason : ''})`); this.esLost(ws); };
      ws.onerror = () => this.log('twitch-events', 'socket error');
    }

    esLost(ws) {
      if (this.esWs !== ws) return;
      this.log('twitch-events', 'connection dropped, reconnecting');
      this.esWs = null;
      clearTimeout(this.esWatch);
      try { ws.onclose = null; ws.close(); } catch {}
      if (this.stopped) return this.setEsState('off');
      this.setEsState('reconnecting');
      const wait = Math.min(30000, 1000 * Math.pow(2, this.esRetry++));
      clearTimeout(this.esRetryTimer);
      this.esRetryTimer = setTimeout(() => this.connectEventSub(), wait);
    }

    async subscribeAll(sessionId) {
      const id = this.user.id;
      const subs = [
        ['channel.follow', '2', { broadcaster_user_id: id, moderator_user_id: id }],
        ['channel.channel_points_custom_reward_redemption.add', '1', { broadcaster_user_id: id }],
        ['stream.online', '1', { broadcaster_user_id: id }],
        ['stream.offline', '1', { broadcaster_user_id: id }],
        ['channel.update', '2', { broadcaster_user_id: id }]
      ];
      const failed = [];
      for (const [type, version, condition] of subs) {
        try {
          await this.helix('POST', 'eventsub/subscriptions', { body: { type, version, condition, transport: { method: 'websocket', session_id: sessionId } } });
        } catch (e) {
          // Channel points need Affiliate or Partner; others should work for everyone.
          failed.push(type + ': ' + e.message);
        }
      }
      this.log('twitch-events', `subscribed to ${subs.length - failed.length} of ${subs.length} event types`);
      if (failed.length) { this.log('twitch-events', 'not available: ' + failed.join('; ')); this.emit('warning', 'Some live events are not available: ' + failed.join('; ')); }
    }

    handleNotification(type, e) {
      if (type === 'channel.follow') this.emit('event', { kind: 'follow', user: e.user_name });
      else if (type === 'channel.channel_points_custom_reward_redemption.add') {
        this.emit('event', { kind: 'redeem', user: e.user_name, login: e.user_login, reward: e.reward.title, rewardId: e.reward.id, redemptionId: e.id, input: e.user_input || '', cost: e.reward.cost, status: e.status });
      } else if (type === 'stream.online') { this.refreshStream().then(() => this.emit('online')); }
      else if (type === 'stream.offline') { this.refreshStream().then(() => this.emit('offline')); }
      else if (type === 'channel.update') { this.stream.title = e.title; this.stream.game = e.category_name; this.stream.gameId = e.category_id; this.emit('stream', this.stream, this.stream.live); }
    }
  }

  root.TwitchClient = TwitchClient;
  root.TWITCH_SCOPES = SCOPES;
})(this);
