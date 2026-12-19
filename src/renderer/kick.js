// Kick chat and alerts (beta). Reads the same live connection kick.com's own website uses.
// It is not an official Kick API, so it may need fixes when Kick changes things.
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

  class KickClient {
    constructor(pusherKey) {
      this.key = pusherKey || '32cbd69e4b950bf97679';
      this.handlers = {};
      this.ws = null; this.state = 'off'; this.retry = 0; this.target = null; this.ping = null;
    }
    on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); }
    emit(ev, ...a) { for (const f of this.handlers[ev] || []) { try { f(...a); } catch (e) { console.error(e); } } }
    setState(s, detail) { this.state = s; this.detail = detail || ''; this.emit('state', s, detail); }

    connect(target) {
      this.disconnect();
      if (!target || !target.chatroomId) return;
      this.target = target;
      this.open();
    }
    disconnect() {
      this.target = null;
      clearInterval(this.ping);
      if (this.ws) { const w = this.ws; this.ws = null; try { w.close(); } catch {} }
      this.setState('off');
    }
    open() {
      if (!this.target) return;
      this.setState('connecting');
      const ws = new WebSocket(`wss://ws-us2.pusher.com/app/${this.key}?protocol=7&client=js&version=8.4.0&flash=false`);
      this.ws = ws;
      const send = (event, data) => ws.readyState === 1 && ws.send(JSON.stringify({ event, data }));
      ws.onmessage = (e) => {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        let data = m.data;
        if (typeof data === 'string') { try { data = JSON.parse(data); } catch { /* keep string */ } }
        switch (m.event) {
          case 'pusher:connection_established':
            this.retry = 0;
            send('pusher:subscribe', { auth: '', channel: `chatrooms.${this.target.chatroomId}.v2` });
            if (this.target.channelId) send('pusher:subscribe', { auth: '', channel: `channel.${this.target.channelId}` });
            clearInterval(this.ping);
            this.ping = setInterval(() => send('pusher:ping', {}), 60000);
            return;
          case 'pusher_internal:subscription_succeeded':
            if (String(m.channel).startsWith('chatrooms.')) this.setState('connected');
            return;
          case 'pusher:ping': send('pusher:pong', {}); return;
          case 'pusher:pong': return;
          case 'pusher:error': this.emit('warning', 'Kick: ' + ((data && data.message) || 'connection error')); return;
        }
        const name = String(m.event || '');
        if (/ChatMessageEvent$/.test(name) && data && data.type !== 'reply_hidden') { this.emit('chat', toChat(data)); return; }
        if (/MessageDeletedEvent$/.test(name) && data && data.message) { this.emit('clear', { id: 'kick-' + data.message.id }); return; }
        if (/ChatroomClearEvent$/.test(name)) { this.emit('clear', {}); return; }
        const ev = data && typeof data === 'object' ? toEvent(name, data) : null;
        if (ev) this.emit('event', ev);
      };
      ws.onclose = () => {
        if (this.ws !== ws) return;
        clearInterval(this.ping);
        if (!this.target) return this.setState('off');
        this.setState('reconnecting');
        setTimeout(() => { if (this.ws === ws) this.open(); }, Math.min(30000, 1000 * Math.pow(2, this.retry++)));
      };
      ws.onerror = () => {};
    }
  }

  const api = { KickClient, parseContent, toChat, toEvent, KICK_GREEN: '#53FC18' };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KickKit = api;
})(this);
