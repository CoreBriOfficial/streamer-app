// Kick chat and alerts (beta). Reads the same live connection kick.com's own website uses
// (Centrifugo since October 2026). It is not an official Kick API, so it may need fixes when Kick changes things.
// Reading needs no login. Sending messages on Kick is not supported yet.
(function (root) {
  'use strict';
  const BADGES = { broadcaster: 'broadcaster', moderator: 'moderator', vip: 'vip', subscriber: 'subscriber', founder: 'subscriber', og: 'og' };

  // "hi [emote:37226:KEKLEO] lol" -> text and emote pieces
  function parseContent(text) {
    const pieces = [];
    const re = /\[emote:(\d+):([^\]]*)\]/g;
    let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) pieces.push({ type: 'text', text: text.slice(last, m.index) });
      pieces.push({ type: 'emote', id: m[1], text: m[2], url: `https://files.kick.com/emotes/${m[1]}/fullsize` });
      last = re.lastIndex;
    }
    if (last < text.length) pieces.push({ type: 'text', text: text.slice(last) });
    return pieces;
  }

  function toChat(d) {
    const s = d.sender || {};
    const ident = s.identity || {};
    const badges = {};
    for (const b of ident.badges || []) if (BADGES[b.type]) badges[BADGES[b.type]] = '1';
    const pieces = parseContent(String(d.content || ''));
    const name = s.username || 'someone';
    return {
      kind: 'chat', platform: 'kick', id: 'kick-' + d.id,
      login: 'kick:' + String(s.slug || name).toLowerCase(), name,
      color: ident.color || '', badges, pieces,
      text: pieces.map(p => p.text).join(''),
      bits: 0, rewardId: '', userId: String(s.id || ''),
      isBroadcaster: 'broadcaster' in badges, isMod: 'moderator' in badges || 'broadcaster' in badges,
      isVip: 'vip' in badges, isSub: 'subscriber' in badges, time: Date.now()
    };
  }

  // Pusher event name -> alert. Returns null for events we don't use.
  function toEvent(name, d) {
    const n = String(name).split('\\').pop();
    if (n === 'SubscriptionEvent') return { kind: (d.months || 1) > 1 ? 'resub' : 'sub', platform: 'kick', user: d.username || 'Someone', months: d.months || 1 };
    if (n === 'GiftedSubscriptionsEvent') return { kind: 'gift', platform: 'kick', user: d.gifter_username || 'Someone', amount: (d.gifted_usernames || []).length || 1 };
    if (n === 'StreamHostEvent') return { kind: 'raid', platform: 'kick', user: d.host_username || 'Someone', amount: d.number_viewers || 0 };
    if (n === 'FollowersUpdated' && d.followed && d.username) return { kind: 'follow', platform: 'kick', user: d.username };
    return null;
  }

  const pusherUrl = (key, cluster) => `wss://ws-${cluster || 'us2'}.pusher.com/app/${key}?protocol=7&client=js&version=8.4.0&flash=false`;

  // Kick moved its chat from Pusher to Centrifugo in October 2026. The app asks Kick which one to use,
  // the same way kick.com does, and speaks whichever Kick offers.
  class KickClient {
    // makeSocket(url): a WebSocket-like object (the app's runs inside a hidden kick.com window)
    // negotiate(target): asks Kick for a connection plan; refreshToken(): a fresh guest token
    constructor(pusherKey, makeSocket, negotiate, refreshToken) {
      this.key = pusherKey || '';
      this.makeSocket = makeSocket || ((url) => new WebSocket(url));
      this.negotiate = negotiate || null;
      this.refreshToken = refreshToken || null;
      this.handlers = {};
      this.ws = null; this.state = 'off'; this.retry = 0; this.target = null; this.ping = null; this.refreshT = null;
      this.lastProblem = ''; this.provider = '';
    }
    on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); }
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
    setState(s, detail) { if (s !== this.state || detail) this.emit('log', 'kick-chat', `state: ${s}${detail ? ' (' + detail + ')' : ''}`); this.state = s; this.detail = detail || ''; this.emit('state', s, detail); }

    connect(target) {
      this.disconnect();
      if (!target || !target.chatroomId) return;
      this.target = target;
      this.open();
    }
    // Kick's servers talk at least every 25 seconds (Centrifugo) or 2 minutes (Pusher). Long silence means a dead connection.
    watchSocket(ws, quietMs) {
      clearInterval(this.watchT);
      this.lastData = Date.now();
      this.watchT = setInterval(() => {
        if (this.ws !== ws) return clearInterval(this.watchT);
        if (Date.now() - this.lastData > quietMs) {
          this.lastProblem = 'Kick chat went quiet, reconnecting';
          this.emit('log', 'kick-chat', `watchdog: nothing from Kick for ${Math.round((Date.now() - this.lastData) / 1000)}s`);
          clearInterval(this.watchT);
          try { ws.close(); } catch {}
          this.closed(ws);
        }
      }, 5000);
    }
    reconnectNow() {
      const t = this.target;
      if (!t) return;
      const w = this.ws; this.ws = null;
      clearInterval(this.ping); clearInterval(this.watchT); clearTimeout(this.refreshT); clearTimeout(this.retryT);
      try { w && w.close(); } catch {}
      this.retry = 0; this.open();
    }
    disconnect() {
      this.target = null;
      clearInterval(this.watchT);
      clearInterval(this.ping); clearTimeout(this.refreshT); clearTimeout(this.retryT);
      if (this.ws) { const w = this.ws; this.ws = null; try { w.close(); } catch {} }
      this.setState('off');
    }
    retryLater() {
      this.setState('reconnecting', this.lastProblem);
      clearTimeout(this.retryT);
      const t = this.target;
      this.retryT = setTimeout(() => { if (this.target === t) this.open(); }, Math.min(60000, 1000 * Math.pow(2, this.retry++)));
    }

    async open() {
      const target = this.target;
      if (!target) return;
      this.setState('connecting');
      let plan = this.key ? { provider: 'pusher', url: pusherUrl(this.key, 'us2') } : null;
      if (this.negotiate) {
        try {
          const n = await this.negotiate(target);
          if (this.target !== target) return;
          const conns = (n && n.connections) || [];
          const cf = conns.find(c => c && c.provider === 'centrifugo' && c.credentials && c.credentials.url);
          const pu = conns.find(c => c && c.provider === 'pusher' && c.credentials);
          if (cf) plan = { provider: 'centrifugo', url: cf.credentials.url, token: n.token || '', ttl: Number(n.ttl) || 0 };
          else if (pu) plan = { provider: 'pusher', url: pusherUrl(pu.credentials.app_key || pu.credentials.key, pu.credentials.cluster) };
          else plan = null;
          if (!plan) this.lastProblem = 'Kick did not offer a chat connection. Steps: ' + ((n && n.steps) || []).join(', ') + (n && n.error ? ' · ' + n.error : '');
        } catch (e) {
          if (this.target !== target) return;
          this.lastProblem = 'Could not ask Kick for a chat connection: ' + (e && e.message || e);
          plan = null;
        }
      }
      if (!plan) return this.retryLater();
      this.provider = plan.provider;
      if (plan.provider === 'centrifugo') this.openCentrifugo(plan); else this.openPusher(plan);
    }

    // ---- shared event handling (same Kick event names on both systems) ----
    dispatch(name, data) {
      name = String(name || '');
      if (typeof data === 'string') { try { data = JSON.parse(data); } catch { /* keep */ } }
      if (!data || typeof data !== 'object') return;
      if (!name && data.content !== undefined && data.sender) name = 'ChatMessageEvent';
      if (/ChatMessage(Sent)?Event$/.test(name)) { if (data.type !== 'reply_hidden') this.emit('chat', toChat(data)); return; }
      if (/MessageDeletedEvent$/.test(name) && data.message) { this.emit('clear', { id: 'kick-' + data.message.id }); return; }
      if (/ChatroomClearEvent$/.test(name)) { this.emit('clear', {}); return; }
      const ev = toEvent(name, data);
      if (ev) this.emit('event', ev);
    }
    channels() {
      const t = this.target, out = [`chatrooms.${t.chatroomId}.v2`];
      if (t.channelId) out.push(`channel.${t.channelId}`, `channel_${t.channelId}`);
      out.push(`chatroom_${t.chatroomId}`);
      return out;
    }
    closed(ws, ev) {
      if (this.ws !== ws) return;
      this.ws = null;
      clearInterval(this.ping); clearInterval(this.watchT); clearTimeout(this.refreshT);
      if (!this.target) return this.setState('off');
      if (ev && (ev.code || ev.reason) && !/server said|server error|disconnected/.test(this.lastProblem)) {
        this.lastProblem = 'Connection closed' + (ev.code ? ' (code ' + ev.code + ')' : '') + (ev.reason ? ': ' + ev.reason : '');
      }
      this.retryLater();
    }

    // ---- Centrifugo (what Kick uses now) ----
    openCentrifugo(plan) {
      const ws = this.makeSocket(plan.url);
      this.ws = ws;
      let nextId = 1, chatSubId = 0;
      const send = (o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
      ws.onopen = () => send({ id: nextId++, connect: { token: plan.token, name: 'js' } });
      this.watchSocket(ws, 75000);
      ws.onmessage = (e) => {
        if (this.ws === ws) this.lastData = Date.now();
        for (const line of String(e.data).split('\n')) {
          if (!line.trim()) continue;
          let m; try { m = JSON.parse(line); } catch { continue; }
          if (m && typeof m === 'object' && Object.keys(m).length === 0) { send({}); continue; } // server ping
          if (m.error) {
            this.lastProblem = 'Kick chat server error: ' + (m.error.message || '') + (m.error.code ? ' (code ' + m.error.code + ')' : '');
            if (m.id === chatSubId) this.emit('warning', this.lastProblem);
            continue;
          }
          if (m.connect) {
            this.retry = 0;
            for (const ch of this.channels()) { const id = nextId++; if (ch.startsWith('chatrooms.')) chatSubId = id; send({ id, subscribe: { channel: ch } }); }
            const ttl = Number(m.connect.ttl) || plan.ttl;
            if (m.connect.expires && ttl && this.refreshToken) {
              clearTimeout(this.refreshT);
              const again = async () => {
                try { const t = await this.refreshToken(); if (t && t.token && this.ws === ws) { send({ id: nextId++, refresh: { token: t.token } }); this.refreshT = setTimeout(again, Math.max(30, (Number(t.ttl) || ttl) * 0.75) * 1000); } }
                catch { /* the server will drop us and we reconnect with a new token */ }
              };
              this.refreshT = setTimeout(again, Math.max(30, ttl * 0.75) * 1000);
            }
            continue;
          }
          if (m.id && m.id === chatSubId && m.subscribe !== undefined) { this.lastProblem = ''; this.setState('connected'); continue; }
          if (m.disconnect) { this.emit('log', 'kick-chat', 'Kick sent disconnect: ' + JSON.stringify(m.disconnect)); this.lastProblem = 'Kick disconnected the chat: ' + (m.disconnect.reason || '') + (m.disconnect.code ? ' (code ' + m.disconnect.code + ')' : ''); continue; }
          const push = m.push || (m.result && m.result.channel ? m.result : null);
          if (push && push.pub) {
            const d = push.pub.data;
            if (d && typeof d === 'object' && (d.event || d.name)) this.dispatch(d.event || d.name, d.data !== undefined ? d.data : d);
            else this.dispatch('', d);
          }
        }
      };
      ws.onclose = (ev) => this.closed(ws, ev);
      ws.onerror = () => {};
    }

    // ---- Pusher (old system; used only if Kick offers it) ----
    openPusher(plan) {
      const ws = this.makeSocket(plan.url);
      this.ws = ws;
      const send = (event, data) => ws.readyState === 1 && ws.send(JSON.stringify({ event, data }));
      this.watchSocket(ws, 150000);
      ws.onmessage = (e) => {
        if (this.ws === ws) this.lastData = Date.now();
        let m; try { m = JSON.parse(e.data); } catch { return; }
        let data = m.data;
        if (typeof data === 'string') { try { data = JSON.parse(data); } catch { /* keep string */ } }
        switch (m.event) {
          case 'pusher:connection_established':
            this.retry = 0;
            for (const ch of this.channels()) send('pusher:subscribe', { auth: '', channel: ch });
            clearInterval(this.ping);
            this.ping = setInterval(() => send('pusher:ping', {}), 60000);
            return;
          case 'pusher_internal:subscription_succeeded':
            if (String(m.channel).startsWith('chatrooms.')) { this.lastProblem = ''; this.setState('connected'); }
            return;
          case 'pusher:subscription_error': return;
          case 'pusher:ping': send('pusher:pong', {}); return;
          case 'pusher:pong': return;
          case 'pusher:error':
            this.lastProblem = 'Kick chat server said: ' + ((data && data.message) || 'error') + (data && data.code ? ' (code ' + data.code + ')' : '');
            return;
        }
        this.dispatch(m.event, data);
      };
      ws.onclose = (ev) => this.closed(ws, ev);
      ws.onerror = () => {};
    }
  }

  const api = { KickClient, parseContent, toChat, toEvent, pusherUrl, KICK_GREEN: '#53FC18' };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KickKit = api;
})(this);
