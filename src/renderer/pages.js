'use strict';
/* global App, api, esc, fill, uid, $, $$, THEMES, contrast, BotKit, GiveawayKit, PF_ICON, EmoteKit, EventsKit, LabelsKit, PointsKit, TtsKit */

const chk = (bind, on, label) => `<label class="chk"><input type="checkbox" data-bind="${bind}" ${on ? 'checked' : ''}>${label}</label>`;
const inp = (bind, val, label, extra = '') => `<label class="f">${label}<input class="i" data-bind="${bind}" value="${esc(val)}" ${extra}></label>`;
const sel = (bind, val, label, opts) => `<label class="f">${label}<select class="i" data-bind="${bind}">${opts.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
const copyBtn = (url, label = 'Copy OBS link') => url ? `<button class="btn fill sm" data-act="copy" data-text="${esc(url)}">${label}</button>` : `<span class="bad small">Overlay server off</span>`;
const SWATCHES = ['#3DD9C1', '#C79BFF', '#7FB7FF', '#F5B544', '#FF8FA3', '#E5484D'];

function eventFeed(list, limit, actions = true) {
  if (!list.length) return `<div class="empty">Nothing yet. Follows, subs, raids, bits and redemptions show up here.</div>`;
  return list.slice(0, limit).map(ev => `<div class="item"><span class="dot" style="background:${{ follow: '#7FB7FF', raid: '#E5484D', bits: '#F5B544', redeem: '#3DD9C1' }[ev.kind] || '#C79BFF'}"></span>
    <div class="grow"><div class="small">${App.eventText(ev)}</div><div class="muted">${new Date(ev.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</div></div>
    ${actions && ev.kind !== 'redeem' ? `<button class="btn sm" data-act="replay" data-id="${ev.id}">Replay</button>` : ''}</div>`).join('');
}

function queueList() {
  if (!App.queue.length) return `<div class="empty">No redemptions waiting.</div>`;
  return App.queue.map(ev => `<div class="item"><div class="grow"><div class="small">${App.eventText(ev)}</div></div>
    <button class="btn sm ok-soft" data-act="redeemDone" data-id="${ev.id}">Done</button><button class="btn sm bad-soft" data-act="redeemRefund" data-id="${ev.id}">Refund</button></div>`).join('');
}

function chatPanel(id, height) {
  return `<section class="card chatcard" style="min-height:420px;height:${height}px;flex:1 1 320px" aria-label="Chat">
    <div class="card-head"><h2>Chat</h2><span class="muted">${App.kick && App.kick.target ? 'Twitch + <span style="color:#53FC18">Kick</span>' : 'Twitch'}</span></div>
    <div class="chatbox" id="${id}">${App.chat.slice(-80).map(m => App.chatLine(m)).join('')}</div>
    <div class="sendrow"><input class="i" id="${id}In" placeholder="Send a message" data-enter="sendChat" aria-label="Message">
    <button class="btn primary" data-act="sendChat" data-input="${id}In">Send</button></div></section>`;
}
// Chat boxes follow new messages until you scroll up. Then a "new messages" button shows, and clicking it jumps back down.
function wireChat(box) {
  if (box.dataset.wired) return box.querySelector('.chat-jump');
  box.dataset.wired = '1'; box.dataset.pinned = '1';
  const jump = document.createElement('button');
  jump.className = 'chat-jump'; jump.hidden = true; jump.type = 'button';
  jump.addEventListener('click', () => scrollChat(box.id));
  box.appendChild(jump);
  box.addEventListener('scroll', () => {
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    box.dataset.pinned = near ? '1' : '0';
    if (near) { jump.hidden = true; box.dataset.unseen = '0'; }
  }, { passive: true });
  // Emotes load after the line is added and can make it taller; stay at the bottom when that happens.
  box.addEventListener('load', () => { if (box.dataset.pinned === '1') box.scrollTop = box.scrollHeight; }, true);
  return jump;
}
function appendChat(id, html) {
  const box = document.getElementById(id);
  if (!box) return;
  const jump = wireChat(box);
  jump.insertAdjacentHTML('beforebegin', html);
  App.chatShownAt = Date.now();
  while (box.children.length > 151 && box.firstElementChild !== jump) box.firstElementChild.remove();
  if (box.dataset.pinned === '1') box.scrollTop = box.scrollHeight;
  else {
    const n = (Number(box.dataset.unseen) || 0) + 1;
    box.dataset.unseen = String(n);
    jump.textContent = `↓ ${n} new message${n === 1 ? '' : 's'}`;
    jump.hidden = false;
  }
}
function scrollChat(id) {
  const b = document.getElementById(id);
  if (!b) return;
  const jump = wireChat(b);
  b.dataset.pinned = '1'; b.dataset.unseen = '0'; jump.hidden = true;
  b.scrollTop = b.scrollHeight;
}

function updateBanner() {
  const u = App.update;
  if (!u || App.updateDismissed) return '';
  return `<section class="banner" aria-label="Update available"><div style="flex:1 1 260px"><b>Version ${esc(u.version)} is ready</b>
    <div class="muted">${App.tw.stream.live ? 'You are live. Update after your stream.' : "You're offline, so it's safe to update now."}</div></div>
    <div class="btns"><button class="btn" data-act="dismissUpdate">Later</button><button class="btn primary" data-act="downloadUpdate">Download update</button></div></section>`;
}

// ====================== DASHBOARD ======================
App.pages.dashboard = {
  render() {
    const tw = App.tw, st = tw.stream, d = App.S.discord;
    return `${updateBanner()}
    <div class="head"><div><h1>Dashboard</h1><div class="sub">Signed in with Twitch as ${esc(tw.user.name)}</div></div>
      <div class="btns" id="dashPills">${this.pills()}</div></div>
    <div class="row">
      ${chatPanel('dashChat', 560)}
      <div class="col grow2">
        <div class="row">
          <section class="card grow1"><div class="card-head"><h2>Channel points</h2><a href="#" data-page="points">Manage →</a></div>
            <div class="item"><div class="grow">Waiting for you</div><b id="dashQueue">${App.queue.length}</b></div>
            <div class="item"><div class="grow">Redeemed this session</div><b id="dashRedeems">${App.session.redeems}</b></div></section>
          <section class="card grow1"><div class="card-head"><h2>Widgets for OBS</h2><a href="#" data-page="widgets">Widgets →</a></div>
            <div class="item"><div class="grow">Chat overlay</div>${copyBtn(App.overlayUrl('chat'))}</div>
            <div class="item"><div class="grow">Alerts</div>${copyBtn(App.overlayUrl('alerts'))}</div>
            <div class="item"><div class="grow">Card Pack Opener</div>${copyBtn(App.overlayUrl('packs'))}</div></section>
        </div>
        <div class="row">
          <section class="card grow1"><div class="card-head"><h2>Discord</h2><span class="small ${d.webhook ? 'ok' : 'warn'}">● ${d.webhook ? 'Webhook linked' : 'Not linked'}</span></div>
            <div class="muted">Going-live post: ${d.goLiveEnabled ? 'On' : 'Off'}</div>
            <div class="btns"><a href="#" class="btn" data-page="discord">Edit message</a></div></section>
          <section class="card grow1"><div class="card-head"><h2>This week</h2><a href="#" data-page="schedule">Schedule →</a></div>
            <div class="g4" style="grid-template-columns:repeat(7,minmax(0,1fr));gap:5px">${App.S.schedule.days.map(x => `<div class="item" style="flex-direction:column;gap:2px;padding:8px 2px;text-align:center"><span class="muted">${x.day}</span><b class="small ${x.on ? 'ok' : 'muted'}">${x.on ? esc(x.time.replace(':00', '')) : 'Off'}</b></div>`).join('')}</div></section>
        </div>
        <section class="card"><div class="card-head"><h2>Recent events</h2><a href="#" data-page="live">Live tab →</a></div><div id="dashEvents" class="col" style="gap:8px">${eventFeed(App.events, 5)}</div></section>
        <section class="card gold"><div class="card-head"><b class="warn">Pro is free for all testers</b><a href="#" data-page="pro-widgets" class="small" style="color:var(--gold)">See Pro features →</a></div><div class="muted">Pro widgets like the Card Pack Opener, Pro chat overlay styles and app themes are unlocked during the beta.</div></section>
      </div>
    </div>`;
  },
  pills() {
    const tw = App.tw;
    return `<span class="pill ${tw.chatState === 'connected' ? 'ok' : ''}">Chat: ${tw.chatState}</span>
      <span class="pill ${tw.esState === 'connected' ? 'ok' : ''}">Events: ${tw.esState}</span>
      ${App.kick && App.kick.target ? `<span class="pill ${App.kick.state === 'connected' ? 'ok' : ''}">Kick: ${App.kick.state}</span>` : ''}
      <span class="pill ${tw.stream.live ? 'bad' : ''}">${tw.stream.live ? '● Live · ' + App.uptime() : 'Offline'}</span>`;
  },
  mount() { App.fitChat(); scrollChat('dashChat'); },
  onChat(m) { appendChat('dashChat', App.chatLine(m)); },
  onSystem(m) { appendChat('dashChat', App.chatLine(m)); },
  onEvent(ev) {
    appendChat('dashChat', `<div class="chatline event">${App.eventText(ev)}</div>`);
    const el = $('#dashEvents'); if (el) el.innerHTML = eventFeed(App.events, 5);
    this.onQueue();
  },
  onQueue() { const q = $('#dashQueue'); if (q) q.textContent = App.queue.length; const r = $('#dashRedeems'); if (r) r.textContent = App.session.redeems; },
  onStatus() { const p = $('#dashPills'); if (p) p.innerHTML = this.pills(); },
  onKick() { this.onStatus(); },
  onStream() { this.onStatus(); },
  onUpdate() { App.rerender(); }
};

// ====================== LIVE ======================
App.pages.live = {
  filter: 'all', chatModes: null,
  render() {
    const st = App.tw.stream;
    const tags = (st.tags || []).join(', ');
    return `<div class="head"><div class="btns"><h1>Live</h1><span class="pill ${st.live ? 'bad' : ''}" id="liveAir">${st.live ? '● On air · ' + App.uptime() : 'Offline'}</span></div>
      <div class="btns"><button class="btn fill" data-act="clip">Create clip</button><button class="btn fill" data-act="marker">Place marker</button></div></div>
    <div class="g5" id="liveStats">${this.stats()}</div>
    <div class="row">
      <div class="col grow1" style="flex:1 1 280px">
        <section class="card"><h2>Stream info</h2>
          <label class="f">Title<input class="i" id="liveTitle" value="${esc(st.title)}" maxlength="140"></label>
          <label class="f">Category<input class="i" id="liveGame" value="${esc(st.game)}" list="gameList" autocomplete="off"><datalist id="gameList"></datalist></label>
          <label class="f">Tags (comma separated)<input class="i" id="liveTags" value="${esc(tags)}"></label>
          <button class="btn primary" data-act="updateInfo">Update stream info</button>
          ${App.S.discord.lastPostId ? '<div class="small ok">● Going-live post sent to Discord</div>' : ''}</section>
        <section class="card"><h2>Chat modes</h2><div class="g2" id="chatModes">${this.modes()}</div>
          <div class="muted">Changes apply on Twitch right away.</div></section>
      </div>
      ${chatPanel('liveChat', 620)}
      <section class="card" style="flex:1.1 1 300px" aria-label="Recent events">
        <h2>Recent events</h2>
        <div class="chips" id="liveFilters">${['all', 'follow', 'sub', 'raid', 'bits', 'redeem'].map(f => `<button class="chip ${this.filter === f ? 'on' : ''}" data-act="liveFilter" data-f="${f}">${{ all: 'All', follow: 'Follows', sub: 'Subs', raid: 'Raids', bits: 'Bits', redeem: 'Points' }[f]}</button>`).join('')}</div>
        <div class="col" style="gap:8px" id="liveEvents">${this.feed()}</div>
        <div class="card-head" style="margin-top:6px"><h2>Waiting for you <span class="muted" id="liveQn">· ${App.queue.length}</span></h2>
          <div class="btns"><button class="btn sm ok-soft" data-act="redeemAll" data-status="FULFILLED">All done</button><button class="btn sm bad-soft" data-act="redeemAll" data-status="CANCELED">Refund all</button></div></div>
        <div class="col" style="gap:8px" id="liveQueue">${queueList()}</div>
      </section>
    </div>`;
  },
  stats() {
    const st = App.tw.stream, s = App.session;
    return [['Viewers', st.live ? st.viewers : '—'], ['Uptime', App.uptime()], ['New followers', s.followers], ['New subs', s.subs], ['Bits', s.bits]]
      .map(([l, v]) => `<div class="stat"><span class="muted">${l}</span><b>${esc(v)}</b></div>`).join('');
  },
  modes() {
    const m = this.chatModes || {};
    const b = (key, label) => `<button class="btn ${m[key] ? 'primary' : ''}" data-act="chatMode" data-k="${key}">${label}</button>`;
    return b('slow_mode', 'Slow mode') + b('emote_mode', 'Emote only') + b('follower_mode', 'Followers only') + b('subscriber_mode', 'Subs only');
  },
  feed() { const list = this.filter === 'all' ? App.events : App.events.filter(e => e.kind === this.filter || (this.filter === 'sub' && ['resub', 'gift'].includes(e.kind))); return eventFeed(list, 40); },
  mount() {
    App.fitChat();
    scrollChat('liveChat');
    App.tw.getChatSettings().then(s => { this.chatModes = s || {}; const el = $('#chatModes'); if (el) el.innerHTML = this.modes(); }).catch(() => {});
    let t;
    $('#liveGame').addEventListener('input', (e) => {
      clearTimeout(t);
      const q = e.target.value.trim();
      if (q.length < 2) return;
      t = setTimeout(async () => {
        const list = await App.tw.searchCategories(q).catch(() => []);
        this.cats = list;
        $('#gameList').innerHTML = list.map(c => `<option value="${esc(c.name)}"></option>`).join('');
      }, 300);
    });
    this.tick = setInterval(() => this.onStream(), 30000);
  },
  unmount() { clearInterval(this.tick); },
  onChat(m) { appendChat('liveChat', App.chatLine(m)); },
  onSystem(m) { appendChat('liveChat', App.chatLine(m)); },
  onEvent() { const el = $('#liveEvents'); if (el) el.innerHTML = this.feed(); const s = $('#liveStats'); if (s) s.innerHTML = this.stats(); this.onQueue(); },
  onQueue() { const q = $('#liveQueue'); if (q) q.innerHTML = queueList(); const n = $('#liveQn'); if (n) n.textContent = '· ' + App.queue.length; },
  onStream() {
    const s = $('#liveStats'); if (s) s.innerHTML = this.stats();
    const a = $('#liveAir'); if (a) { a.textContent = App.tw.stream.live ? '● On air · ' + App.uptime() : 'Offline'; a.className = 'pill ' + (App.tw.stream.live ? 'bad' : ''); }
  }
};

Object.assign(App.actions, {
  liveFilter(el) { App.pages.live.filter = el.dataset.f; $$('#liveFilters .chip').forEach(c => c.classList.toggle('on', c === el)); $('#liveEvents').innerHTML = App.pages.live.feed(); },
  async updateInfo() {
    const title = $('#liveTitle').value.trim();
    const gameName = $('#liveGame').value.trim();
    const tags = $('#liveTags').value.split(',').map(s => s.trim().replace(/\s+/g, '')).filter(Boolean).slice(0, 10);
    const body = { title, tags };
    if (gameName && gameName !== App.tw.stream.game) {
      const list = (App.pages.live.cats || []).concat(await App.tw.searchCategories(gameName).catch(() => []));
      const hit = list.find(c => c.name.toLowerCase() === gameName.toLowerCase());
      if (!hit) return App.toast('Pick a category from the list so Twitch knows which one you mean.', true);
      body.game_id = hit.id;
    }
    await App.tw.updateChannel(body);
    await App.tw.refreshStream();
    App.toast('Stream info updated on Twitch.');
  },
  async clip() {
    const d = await App.tw.createClip();
    const c = d.data && d.data[0];
    App.toast(c ? 'Clip created. Opening the editor…' : 'Clip created.');
    if (c && c.edit_url) api.open(c.edit_url);
  },
  async marker() { await App.tw.createMarker('Marker from ' + App.cfg.appName); App.toast('Marker placed. Find it in your VOD.'); },
  async chatMode(el) {
    const k = el.dataset.k;
    const m = App.pages.live.chatModes || {};
    const body = { [k]: !m[k] };
    if (k === 'slow_mode' && !m[k]) body.slow_mode_wait_time = 30;
    const d = await App.tw.chatSettings(body);
    App.pages.live.chatModes = (d.data && d.data[0]) || { ...m, ...body };
    $('#chatModes').innerHTML = App.pages.live.modes();
  }
});

// ====================== COMMANDS ======================
App.pages.commands = {
  tab: 'commands', selId: null,
  render() {
    const S = App.S;
    const cmds = S.commands;
    if (!this.selId && cmds[0]) this.selId = cmds[0].id;
    const c = cmds.find(x => x.id === this.selId);
    const tabs = `<div class="chips">${[['commands', 'Commands'], ['timers', 'Timers'], ['builtin', 'Built-in']].map(([k, l]) => `<button class="chip ${this.tab === k ? 'on' : ''}" data-act="cmdTab" data-t="${k}">${l}</button>`).join('')}</div>`;
    const head = `<div class="head"><div><h1>Commands</h1><div class="sub">Your own chat bot. It answers while the app is open.</div></div>
      ${this.tab === 'commands' ? '<button class="btn primary" data-act="cmdNew">+ New command</button>' : this.tab === 'timers' ? '<button class="btn primary" data-act="timerNew">+ New timer</button>' : ''}</div>
      <div class="banner" style="background:var(--panel);border-color:var(--border)"><span class="muted">Replies come from</span><span class="pill ok">Your account (${esc(App.tw.user.name)})</span><span class="muted">A separate bot account is coming in a later beta.</span></div>`;
    if (this.tab === 'timers') return head + tabs + this.timersHtml();
    if (this.tab === 'builtin') return head + tabs + `<section class="card" style="max-width:640px"><h2>Built-in commands</h2>
      ${chk('builtins.uptime', S.builtins.uptime, '<b>!uptime</b> — how long you have been live')}
      ${chk('builtins.commandsList', S.builtins.commandsList, '<b>!commands</b> — lists commands everyone can use')}
      ${chk('builtins.cards', S.builtins.cards, '<b>!cards</b> — shows a viewer\'s card collection')}</section>`;
    const rows = cmds.map(x => `<tr class="${x.id === this.selId ? 'sel' : ''}" data-act="cmdSel" data-id="${x.id}"><td><b>${esc(x.name)}</b></td><td class="muted">${esc(x.reply)}</td><td>${{ everyone: 'Everyone', subs: 'Subs', vips: 'VIPs', mods: 'Mods', me: 'Only me' }[x.perm]}</td><td>${x.userCd}s / ${x.globalCd}s</td><td>${x.enabled ? '<span class="ok">● On</span>' : '<span class="muted">○ Off</span>'}</td></tr>`).join('');
    return head + tabs + `<div class="row">
      <div class="col grow2"><div style="overflow-x:auto"><table class="t"><thead><tr><th style="width:16%">Command</th><th style="width:44%">Reply</th><th style="width:14%">Who</th><th style="width:14%">Cooldown</th><th style="width:12%">Status</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="muted">No commands yet.</td></tr>'}</tbody></table></div></div>
      ${c ? `<section class="card grow1" aria-label="Edit command"><h2>Edit ${esc(c.name)}</h2>
        <label class="f">Command<input class="i" id="cName" value="${esc(c.name)}"></label>
        <label class="f">Also answers to (comma separated)<input class="i" id="cAliases" value="${esc((c.aliases || []).join(', '))}"></label>
        <label class="f">Reply<textarea class="i" id="cReply" maxlength="480">${esc(c.reply)}</textarea></label>
        <div class="chips">${['{user}', '{target}', '{uptime}', '{game}', '{title}', '{count}', '{args}'].map(v => `<button class="var" data-act="insVar" data-v="${v}" data-to="cReply">${v}</button>`).join('')}</div>
        <label class="f">Who can use it<select class="i" id="cPerm">${[['everyone', 'Everyone'], ['subs', 'Subscribers'], ['vips', 'VIPs'], ['mods', 'Mods'], ['me', 'Only me']].map(([v, t]) => `<option value="${v}" ${c.perm === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <div class="g2"><label class="f">Per-viewer cooldown (s)<input class="i" type="number" min="0" id="cUcd" value="${c.userCd}"></label><label class="f">Channel cooldown (s)<input class="i" type="number" min="0" id="cGcd" value="${c.globalCd}"></label></div>
        <label class="chk"><input type="checkbox" id="cOn" ${c.enabled ? 'checked' : ''}>Turned on</label>
        <div class="btns"><button class="btn primary" data-act="cmdSave">Save</button><button class="btn fill" data-act="cmdTest">Test in chat</button><button class="btn danger" data-act="cmdDel">Delete</button></div>
        <div class="muted">Mods and you skip cooldowns.</div></section>` : ''}
    </div>`;
  },
  timersHtml() {
    const list = App.S.timers;
    return `<div class="col">${list.map((t, i) => `<section class="card" style="max-width:820px"><div class="g4" style="grid-template-columns:2fr 1fr 1fr auto;align-items:end">
      <label class="f">Name<input class="i" data-bind="timers.${i}.name" value="${esc(t.name)}"></label>
      <label class="f">Every (minutes)<input class="i" type="number" min="5" data-bind="timers.${i}.minutes" value="${t.minutes}"></label>
      <label class="f">After this many chat lines<input class="i" type="number" min="0" data-bind="timers.${i}.minLines" value="${t.minLines}"></label>
      <button class="btn danger" data-act="timerDel" data-i="${i}">Delete</button></div>
      <label class="f">Message<input class="i" data-bind="timers.${i}.message" value="${esc(t.message)}" maxlength="480"></label>
      ${chk(`timers.${i}.enabled`, t.enabled, 'Turned on (only posts while you are live)')}</section>`).join('') || '<div class="empty">No timers yet.</div>'}</div>`;
  }
};

Object.assign(App.actions, {
  cmdTab(el) { App.pages.commands.tab = el.dataset.t; App.rerender(); },
  cmdSel(el) { App.pages.commands.selId = el.dataset.id; App.rerender(); },
  async cmdNew() {
    const c = { id: uid(), name: '!new', aliases: [], reply: 'Edit this reply', perm: 'everyone', userCd: 30, globalCd: 10, enabled: true };
    await App.save('commands', [...App.S.commands, c]);
    App.pages.commands.selId = c.id; App.rerender();
    $('#cName').select();
  },
  async cmdSave() {
    let name = $('#cName').value.trim().toLowerCase().replace(/\s+/g, '');
    if (!name) return App.toast('Give the command a name.', true);
    if (!name.startsWith('!')) name = '!' + name;
    const clash = App.S.commands.find(x => x.id !== App.pages.commands.selId && (x.name === name || (x.aliases || []).includes(name)));
    if (clash) return App.toast(`${name} is already used by ${clash.name}.`, true);
    const list = App.S.commands.map(x => x.id !== App.pages.commands.selId ? x : {
      ...x, name,
      aliases: $('#cAliases').value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean).map(s => s.startsWith('!') ? s : '!' + s),
      reply: $('#cReply').value.trim(), perm: $('#cPerm').value,
      userCd: Math.max(0, Number($('#cUcd').value) || 0), globalCd: Math.max(0, Number($('#cGcd').value) || 0), enabled: $('#cOn').checked
    });
    await App.save('commands', list); App.rerender(); App.toast('Command saved.');
  },
  cmdTest() { const c = App.S.commands.find(x => x.id === App.pages.commands.selId); if (c) App.sendChat(c.name); },
  async cmdDel() {
    const c = App.S.commands.find(x => x.id === App.pages.commands.selId);
    if (!c || !confirm(`Delete ${c.name}?`)) return;
    await App.save('commands', App.S.commands.filter(x => x.id !== c.id));
    App.pages.commands.selId = null; App.rerender();
  },
  insVar(el) { const t = document.getElementById(el.dataset.to); const p = t.selectionStart ?? t.value.length; t.value = t.value.slice(0, p) + el.dataset.v + t.value.slice(t.selectionEnd ?? p); t.focus(); t.dispatchEvent(new Event('input', { bubbles: true })); t.dispatchEvent(new Event('change', { bubbles: true })); },
  async timerNew() { await App.save('timers', [...App.S.timers, { id: uid(), name: 'New timer', message: '', minutes: 15, minLines: 10, enabled: false }]); App.rerender(); },
  async timerDel(el) { await App.save('timers', App.S.timers.filter((_, i) => i !== Number(el.dataset.i))); App.rerender(); }
});

// ====================== CHAT OVERLAY ======================
App.pages.chatoverlay = {
  render() {
    const o = App.S.chatOverlay, url = App.overlayUrl('chat');
    return `<div class="head"><div><h1>Chat overlay</h1><div class="sub">Style how chat looks on stream. Changes show in OBS right away.</div></div>
      <div class="btns"><button class="btn fill" data-act="testChat">Send test message</button>${copyBtn(url)}</div></div>
    <div class="chips"><span class="muted" style="align-self:center">Start from a style</span>${['bubbles', 'clean', 'minimal'].map(s => `<button class="chip ${o.style === s ? 'on' : ''}" data-act="chatStyle" data-s="${s}">${s[0].toUpperCase() + s.slice(1)}</button>`).join('')}
      <a href="#" class="chip" data-page="pro-chat" style="border-color:var(--gold-line);color:var(--gold)">More styles &amp; custom CSS · PRO</a></div>
    <div class="row">
      <section class="col grow2"><iframe class="preview-frame" id="chatFrame" title="Chat overlay preview" src="${url ? esc(url) + '?preview=1' : 'about:blank'}"></iframe>
        <div class="muted">In OBS: add a Browser Source, paste the link, and set it to about 500 × 700. Tip: tick "Shutdown source when not visible" off.</div></section>
      <section class="card grow1" aria-label="Overlay settings">
        <h2>Text</h2><div class="g2">${sel('chatOverlay.font', o.font, 'Font', [['Inter', 'Inter'], ['Segoe UI', 'Segoe UI'], ['Arial', 'Arial'], ['Verdana', 'Verdana'], ['Georgia', 'Georgia'], ['Comic Sans MS', 'Comic Sans']])}
          <label class="f">Size (${o.size}px)<input type="range" min="12" max="36" data-bind="chatOverlay.size" data-live value="${o.size}"></label></div>
        <h2>Message boxes</h2>
        <div class="g3"><label class="f">Background<input type="color" data-bind="chatOverlay.bg" value="${esc(o.bg)}"></label><label class="f">Text<input type="color" data-bind="chatOverlay.textColor" value="${esc(o.textColor)}"></label><span></span></div>
        <label class="f">How solid the background is<input type="range" min="0" max="1" step="0.05" data-bind="chatOverlay.bgOpacity" data-live value="${o.bgOpacity}"></label>
        <label class="f">Roundness<input type="range" min="0" max="24" data-bind="chatOverlay.radius" data-live value="${o.radius}"></label>
        <h2>Show</h2>${chk('chatOverlay.showBadges', o.showBadges, 'Badges')}${chk('chatOverlay.useNameColors', o.useNameColors, 'Twitch name colors')}${chk('chatOverlay.highlightRedeems', o.highlightRedeems, 'Highlight channel point messages')}${chk('chatOverlay.markKick', o.markKick !== false, 'Show Twitch and Kick icons (when Kick is connected)')}
        <h2>Behavior</h2><div class="g2">${sel('chatOverlay.fadeAfter', o.fadeAfter, 'Fade out after', [[0, 'Never'], [10, '10 seconds'], [30, '30 seconds'], [60, '60 seconds'], [120, '2 minutes']])}${sel('chatOverlay.animation', o.animation, 'Animation', [['slide', 'Slide in'], ['fade', 'Fade in'], ['pop', 'Pop'], ['none', 'None']])}</div>
        <h2>Hide</h2>${chk('chatOverlay.hideCommands', o.hideCommands, 'Commands (messages starting with !)')}${chk('chatOverlay.hideBots', o.hideBots, 'Bot replies from this app')}
        ${inp('chatOverlay.hiddenUsers', o.hiddenUsers, 'Hide these users')}
        <h2>Extra emotes</h2><div class="muted" style="margin-bottom:6px">Shows your channel's and the global emotes from these services, in the app and on stream.</div>
        <div id="emoteState">${emoteStateHtml()}</div>
      </section></div>`;
  },
  onBind(key) {
    if (key.startsWith('chatOverlay.')) api.emit('chat', { type: 'config' });
    if (key.startsWith('emotes.')) App.loadEmotes();
  },
  onEmotes() { const el = document.getElementById('emoteState'); if (el) el.innerHTML = emoteStateHtml(); }
};
function emoteStateHtml() {
  const S = App.S.emotes || {}, c = App.emoteCounts;
  const n = (k) => c ? ` <span class="muted">· ${c[k]} emotes</span>` : '';
  return `${chk('emotes.seventv', S.seventv !== false, '7TV' + n('7TV'))}${chk('emotes.bttv', S.bttv !== false, 'BetterTTV' + n('BTTV'))}${chk('emotes.ffz', S.ffz !== false, 'FrankerFaceZ' + n('FFZ'))}
    <div class="btns"><button class="btn sm" data-act="reloadEmotes">Reload emotes</button><span class="muted small">Added a new emote? Reload to get it.</span></div>`;
}
Object.assign(App.actions, {
  async chatStyle(el) {
    const presets = {
      bubbles: { bg: '#0E0F13', bgOpacity: 0.8, radius: 12, textColor: '#ECEDEF' },
      clean: { bg: '#000000', bgOpacity: 0.0, radius: 0, textColor: '#FFFFFF' },
      minimal: { bg: '#000000', bgOpacity: 0.35, radius: 4, textColor: '#FFFFFF' },
      neon: { bg: '#120E19', bgOpacity: 0.85, radius: 16, textColor: '#F2E9FF' },
      glass: { bg: '#FFFFFF', bgOpacity: 0.1, radius: 14, textColor: '#FFFFFF' },
      retro: { bg: '#1B1033', bgOpacity: 0.9, radius: 0, textColor: '#FFF6D6' }
    };
    await App.save('chatOverlay', { ...App.S.chatOverlay, ...presets[el.dataset.s], style: el.dataset.s });
    api.emit('chat', { type: 'config' }); App.rerender();
  },
  testChat() {
    const names = [['nightowl', '#F5B544', { subscriber: '1' }], ['pixelpal', '#FF8FA3', { vip: '1' }], ['viewer_one', '#7FB7FF', { moderator: '1' }], ['newbie42', '#8FE3A1', {}]];
    const [n, color, badges] = names[Math.floor(Math.random() * names.length)];
    const text = ['this is a test message', 'the overlay looks clean', 'GG!', 'hello from chat'][Math.floor(Math.random() * 4)];
    api.emit('chat', { type: 'msg', msg: { id: uid(), login: n, name: n, color, badges, text, pieces: [{ type: 'text', text }], time: Date.now() } });
  }
});

// ====================== CHANNEL POINTS ======================
App.pages.points = {
  tab: 'rewards', rewards: null, manageable: new Set(), err: '', selId: null, creating: false,
  render() {
    const head = `<div class="head"><div><h1>Channel points</h1><div class="sub">Create rewards, link them to widgets, and handle redemptions. Needs Twitch Affiliate or Partner.</div></div>
      <div class="btns"><button class="btn" data-act="rwPauseAll">Pause all app rewards</button><button class="btn primary" data-act="rwNew">+ New reward</button></div></div>
      <div class="chips"><button class="chip ${this.tab === 'rewards' ? 'on' : ''}" data-act="rwTab" data-t="rewards">Rewards</button><button class="chip ${this.tab === 'queue' ? 'on' : ''}" data-act="rwTab" data-t="queue">Queue · ${App.queue.length}</button></div>`;
    if (this.tab === 'queue') return head + `<section class="card" style="max-width:820px"><div class="card-head"><h2>Waiting for you</h2><div class="btns"><button class="btn sm ok-soft" data-act="redeemAll" data-status="FULFILLED">Mark all done</button><button class="btn sm bad-soft" data-act="redeemAll" data-status="CANCELED">Refund all</button></div></div><div class="col" style="gap:8px" id="ptQueue">${queueList()}</div></section>`;
    if (this.err) return head + `<section class="card gold"><b class="warn">Channel points aren't available</b><div class="muted">${esc(this.err)}</div></section>`;
    if (!this.rewards) return head + `<div class="empty">Loading rewards from Twitch…</div>`;
    const links = App.S.rewardLinks;
    const act = (id) => ({ pack: 'Pack Opener', alert: 'Screen alert', sound: 'Sound only', highlight: 'Chat overlay', tts: 'Text to Speech', none: 'Nothing (queue)' }[(links[id] || {}).action || 'alert']);
    const rows = this.rewards.map(r => `<tr class="${r.id === this.selId ? 'sel' : ''}" data-act="rwSel" data-id="${r.id}"><td><span class="dot" style="background:${esc(r.background_color)}"></span> <b>${esc(r.title)}</b>${this.manageable.has(r.id) ? '' : ' <span class="muted">(made on Twitch)</span>'}</td><td>${r.cost}</td><td>${act(r.id)}</td><td>${(links[r.id] || {}).auto ? 'Auto done' : 'To queue'}</td><td>${r.is_paused ? '<span class="warn">❚❚ Paused</span>' : r.is_enabled ? '<span class="ok">● Live</span>' : '<span class="muted">○ Off</span>'}</td></tr>`).join('');
    return head + `<div class="row"><div class="col grow2"><div style="overflow-x:auto"><table class="t"><thead><tr><th style="width:34%">Reward</th><th style="width:10%">Cost</th><th style="width:22%">Linked to</th><th style="width:16%">After redeem</th><th style="width:18%">Status</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="muted">No rewards yet. Click New reward.</td></tr>'}</tbody></table></div>
      <div class="muted">Twitch lets this app change only rewards it created. Rewards made on Twitch can still trigger widgets, but you change them on Twitch.</div></div>
      ${this.editor()}</div>`;
  },
  editor() {
    const r = this.creating ? { id: '', title: '', cost: 500, prompt: '', background_color: '#3DD9C1', is_user_input_required: false, global_cooldown_setting: { is_enabled: false, global_cooldown_seconds: 0 }, max_per_stream_setting: { is_enabled: false, max_per_stream: 0 }, max_per_user_per_stream_setting: { is_enabled: false, max_per_user_per_stream: 0 }, is_paused: false }
      : (this.rewards || []).find(x => x.id === this.selId);
    if (!r) return '<section class="card grow1"><div class="empty">Pick a reward to edit it, or create a new one.</div></section>';
    const own = this.creating || this.manageable.has(r.id);
    const dis = own ? '' : 'disabled';
    const link = App.S.rewardLinks[r.id] || { action: 'alert', auto: false };
    return `<section class="card grow1" aria-label="Edit reward"><h2>${this.creating ? 'New reward' : 'Edit reward'}</h2>
      ${own ? '' : '<div class="muted">Made on Twitch: you can link it to a widget here, but change its name and cost on Twitch.</div>'}
      <label class="f">Name<input class="i" id="rTitle" value="${esc(r.title)}" maxlength="45" ${dis}></label>
      <div class="g2"><label class="f">Cost<input class="i" type="number" min="1" id="rCost" value="${r.cost}" ${dis}></label>
        <label class="f">Color<input type="color" id="rColor" value="${esc(r.background_color || '#3DD9C1')}" ${dis}></label></div>
      <label class="f">Description viewers see<input class="i" id="rPrompt" value="${esc(r.prompt)}" maxlength="200" ${dis}></label>
      <label class="chk"><input type="checkbox" id="rInput" ${r.is_user_input_required ? 'checked' : ''} ${dis}>Viewer types a message</label>
      <div class="card accent" style="padding:12px">
        <label class="f">When redeemed, trigger<select class="i" id="rAction">${[['pack', 'Pack Opener (widget)'], ['alert', 'Screen alert'], ['sound', 'Sound only'], ['highlight', 'Chat overlay highlight'], ...(App.isPro() || link.action === 'tts' ? [['tts', 'Read the message out loud (TTS · Pro)']] : []), ['none', 'Nothing, just queue it']].map(([v, t]) => `<option value="${v}" ${link.action === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <div id="rSoundRow" class="${link.action === 'sound' ? '' : 'hidden'} btns"><span class="small">${link.sound ? esc(link.sound.replace(/^\w+_/, '')) : 'No sound picked'}</span><button class="btn sm fill" data-act="rwSound">Pick sound</button></div>
        <div id="rTtsRow" class="${link.action === 'tts' ? '' : 'hidden'} muted small">Turn on “Viewer types a message” so viewers can type what to read. Voice and filter: <a href="#" data-page="pro-tts">Text to Speech</a>.${(App.S.tts || {}).downloaded ? '' : ' <b class="warn">Download the HD voices there first.</b>'}</div>
        <label class="chk"><input type="radio" name="rAuto" value="1" ${link.auto ? 'checked' : ''}>Mark done automatically</label>
        <label class="chk"><input type="radio" name="rAuto" value="0" ${link.auto ? '' : 'checked'}>Send to my queue to approve</label>
      </div>
      <div class="g3"><label class="f">Cooldown (min)<input class="i" type="number" min="0" id="rCd" value="${r.global_cooldown_setting.is_enabled ? Math.round(r.global_cooldown_setting.global_cooldown_seconds / 60) : 0}" ${dis}></label>
        <label class="f">Max per stream<input class="i" type="number" min="0" id="rMax" value="${r.max_per_stream_setting.is_enabled ? r.max_per_stream_setting.max_per_stream : 0}" ${dis}></label>
        <label class="f">Max per viewer<input class="i" type="number" min="0" id="rMaxU" value="${r.max_per_user_per_stream_setting.is_enabled ? r.max_per_user_per_stream_setting.max_per_user_per_stream : 0}" ${dis}></label></div>
      <div class="muted">0 means no limit.</div>
      <div class="btns"><button class="btn primary" data-act="rwSave">${this.creating ? 'Create on Twitch' : 'Save'}</button>
        ${this.creating ? '' : `<button class="btn fill" data-act="rwTest">Test redeem</button>`}
        ${!this.creating && own ? `<button class="btn" data-act="rwPause">${r.is_paused ? 'Resume' : 'Pause'}</button><button class="btn danger" data-act="rwDel">Delete</button>` : ''}</div>
    </section>`;
  },
  async load() {
    try {
      const [all, mine] = await Promise.all([App.tw.listRewards(false), App.tw.listRewards(true)]);
      this.rewards = all; this.manageable = new Set(mine.map(r => r.id)); this.err = '';
      if (!this.selId && all[0]) this.selId = all[0].id;
    } catch (e) {
      this.err = e.status === 403 ? 'Twitch only gives channel points to Affiliates and Partners. Once you have them, this page works automatically.' : e.message;
    }
    if (App.page === 'points') App.rerender();
  },
  mount(main) {
    if (!this.rewards && !this.err) this.load();
    const a = $('#rAction', main); if (a) a.addEventListener('change', () => { $('#rSoundRow').classList.toggle('hidden', a.value !== 'sound'); $('#rTtsRow').classList.toggle('hidden', a.value !== 'tts'); });
  },
  onQueue() { const q = $('#ptQueue'); if (q) q.innerHTML = queueList(); }
};
Object.assign(App.actions, {
  rwTab(el) { App.pages.points.tab = el.dataset.t; App.rerender(); },
  rwSel(el) { const p = App.pages.points; p.selId = el.dataset.id; p.creating = false; App.rerender(); },
  rwNew() { const p = App.pages.points; p.tab = 'rewards'; p.creating = true; p.selId = null; App.rerender(); $('#rTitle') && $('#rTitle').focus(); },
  async rwSound() {
    const r = await api.pickMedia('sound'); if (!r) return; if (r.error) return App.toast(r.error, true);
    const p = App.pages.points, id = p.selId;
    await App.save('rewardLinks.' + id, { ...(App.S.rewardLinks[id] || {}), action: 'sound', sound: r.name });
    App.rerender();
  },
  async rwSave() {
    const p = App.pages.points;
    const action = $('#rAction').value, auto = ($('input[name=rAuto]:checked') || {}).value === '1';
    const own = p.creating || p.manageable.has(p.selId);
    let id = p.selId;
    if (own) {
      const cd = Math.max(0, Number($('#rCd').value) || 0), mx = Math.max(0, Number($('#rMax').value) || 0), mu = Math.max(0, Number($('#rMaxU').value) || 0);
      const body = {
        title: $('#rTitle').value.trim(), cost: Math.max(1, Number($('#rCost').value) || 1), prompt: $('#rPrompt').value.trim(),
        background_color: $('#rColor').value.toUpperCase(), is_user_input_required: $('#rInput').checked,
        is_global_cooldown_enabled: cd > 0, global_cooldown_seconds: Math.max(cd * 60, 1),
        is_max_per_stream_enabled: mx > 0, max_per_stream: Math.max(mx, 1),
        is_max_per_user_per_stream_enabled: mu > 0, max_per_user_per_stream: Math.max(mu, 1)
      };
      if (!body.title) return App.toast('Give the reward a name.', true);
      const r = p.creating ? await App.tw.createReward({ ...body, is_enabled: true }) : await App.tw.updateReward(id, body);
      id = r.id;
    }
    await App.save('rewardLinks.' + id, { ...(App.S.rewardLinks[id] || {}), action, auto });
    p.creating = false; p.selId = id;
    App.toast('Reward saved.');
    await p.load();
  },
  rwTest() {
    const p = App.pages.points, r = p.rewards.find(x => x.id === p.selId);
    if (r) App.onEvent({ kind: 'redeem', user: App.tw.user.name, login: App.tw.user.login, reward: r.title, rewardId: r.id, redemptionId: 'test-' + uid(), input: r.is_user_input_required ? 'test message' : '', test: true });
  },
  async rwPause() {
    const p = App.pages.points, r = p.rewards.find(x => x.id === p.selId);
    await App.tw.updateReward(r.id, { is_paused: !r.is_paused }); await p.load();
  },
  async rwPauseAll() {
    const p = App.pages.points;
    for (const r of (p.rewards || []).filter(x => p.manageable.has(x.id) && !x.is_paused)) await App.tw.updateReward(r.id, { is_paused: true });
    await p.load(); App.toast('All rewards made by the app are paused.');
  },
  async rwDel() {
    const p = App.pages.points, r = p.rewards.find(x => x.id === p.selId);
    if (!r || !confirm(`Delete "${r.title}" from Twitch? This can't be undone.`)) return;
    await App.tw.deleteReward(r.id); p.selId = null; await p.load();
  }
});

// ====================== WIDGETS ======================
const ALERT_TYPES = [['follow', 'Follow'], ['sub', 'New sub'], ['resub', 'Resub'], ['gift', 'Gift subs'], ['raid', 'Raid'], ['bits', 'Bits'], ['redeem', 'Channel point redeem']];
// Shared live preview of an overlay, scaled from 1920x1080 to fit the page.
const Preview = {
  html(page, kinds) {
    if (!kinds.includes(page.preview)) page.preview = kinds[0];
    const k = page.preview;
    const base = App.overlayUrl(k);
    if (!base) return '';
    const src = `${base}?preview=1${k === 'alerts' && !page.previewSound ? '&mute=1' : ''}`;
    // Alerts and packs fill the whole 1920x1080 screen; chat sits in a column on the left like it would in OBS.
    const frame = k === 'chat' ? 'left:40px;top:300px;width:520px;height:740px' : 'left:0;top:0;width:1920px;height:1080px';
    const tests = { alerts: [['follow', 'Follow'], ['sub', 'Sub'], ['raid', 'Raid'], ['bits', 'Bits'], ['redeem', 'Redeem']], packs: [['pack', 'Open a pack']], chat: [['chat', 'Chat message']] }[k];
    const names = { alerts: 'Alerts', chat: 'Chat overlay', packs: 'Card Pack Opener' };
    return `<section class="card" aria-label="Preview"><div class="card-head"><h2>Preview</h2>
        ${kinds.length > 1 ? `<div class="chips">${kinds.map(v => `<button class="chip ${k === v ? 'on' : ''}" data-act="wPreview" data-k="${v}">${names[v]}</button>`).join('')}</div>` : ''}</div>
      <div class="ovp" id="ovp"><span class="ovp-label">Preview · how it looks on a 1920 × 1080 stream</span>
        <div class="ovp-stage" id="ovpStage"><iframe title="Overlay preview" src="${esc(src)}" style="${frame}"></iframe></div></div>
      <div class="btns"><span class="muted">Test:</span>${tests.map(([t, l]) => `<button class="btn sm fill" data-act="wPreviewTest" data-t="${t}">${l}</button>`).join('')}
        ${k === 'alerts' ? `<label class="chk" style="margin-left:auto"><input type="checkbox" id="wPrevSound" ${page.previewSound ? 'checked' : ''}>Play sounds in preview</label>` : ''}</div>
      <div class="muted">Tests also show in OBS if the overlay is open there.${k === 'alerts' ? " The preview only plays sounds when you turn it on, so they don't double up on stream." : ''}</div></section>`;
  },
  fit() { const box = $('#ovp'), stage = $('#ovpStage'); if (box && stage) stage.style.transform = `scale(${box.clientWidth / 1920})`; },
  mount(page, main) {
    this.fit();
    const box = $('#ovp', main);
    if (box && window.ResizeObserver) { page.ro = new ResizeObserver(() => this.fit()); page.ro.observe(box); }
    const s = $('#wPrevSound', main);
    if (s) s.addEventListener('change', () => { page.previewSound = s.checked; App.rerender(); });
  },
  unmount(page) { if (page.ro) page.ro.disconnect(); }
};

const proBanner = () => `<section class="card gold"><div class="card-head"><b class="warn">Pro is free for all testers</b><span class="tag pro">PRO</span></div>
  <div class="muted">Everything in the Pro section is unlocked during the beta, so you can try it all. At full release, Pro becomes a subscription.</div></section>`;
const proLocked = (what) => `<section class="card gold"><h2 class="warn">${what} is a Pro feature</h2><div class="muted">Unlock Pro to use it.</div><div class="btns"><button class="btn gold" data-page="settings">Get Pro</button></div></section>`;

// ====================== WIDGETS (free) ======================
App.pages.widgets = {
  preview: 'alerts', previewSound: false, alertTab: 'twitch', linkPlat: { alerts: 'both', chat: 'both' }, tab: 'alerts', evSel: 0, lbSel: 0,
  linkFor(k) { const u = App.overlayUrl(k), p = this.linkPlat[k]; return u && p !== 'both' ? `${u}?platform=${p}` : u; },
  render() {
    const A = App.S.alerts, v = App.overlay.viewers || {};
    const platChips = (k) => `<div class="chips tight" role="group" aria-label="Which platform">${[['both', 'Both'], ['twitch', PF_ICON.twitch + 'Twitch'], ['kick', PF_ICON.kick + 'Kick']].map(([pv, l]) => `<button class="chip sm ${this.linkPlat[k] === pv ? 'on' : ''}" data-act="linkPlat" data-k="${k}" data-v="${pv}">${l}</button>`).join('')}</div>`;
    const K = A.kick || {};
    const tabs = `<div class="chips">${[['twitch', PF_ICON.twitch + 'Twitch alerts'], ['kick', PF_ICON.kick + 'Kick alerts']].map(([t, l]) => `<button class="chip ${this.alertTab === t ? 'on' : ''}" data-act="alertTab" data-t="${t}">${l}</button>`).join('')}</div>`;
    let editor;
    if (this.alertTab === 'kick') {
      editor = `${chk('alerts.kick.separate', !!K.separate, '<b>Use different alerts for Kick</b>')}
        ${K.separate ? alertRows('alerts.kick', K, KICK_ALERT_TYPES, 'kick') + lookRow('alerts.kick.style', K.style || {})
          : '<div class="empty">Kick follows, subs, gifts and hosts use your Twitch alerts. Turn this on to give Kick its own messages, pictures, videos, sounds and colors.</div>'}`;
    } else editor = alertRows('alerts', A, ALERT_TYPES, 'twitch') + lookRow('alerts.style', A.style);
    const pageTabs = `<div class="chips page-tabs">${[['alerts', 'Alerts & chat'], ['events', 'Recent events'], ['labels', 'Labels']].map(([t, l]) => `<button class="chip ${this.tab === t ? 'on' : ''}" data-act="widgetTab" data-t="${t}">${l}</button>`).join('')}</div>`;
    if (this.tab === 'labels') return `<div class="head"><div><h1>Widgets</h1><div class="sub">Labels are one line of plain text, like your latest follower or top gifter this week. Each one is its own OBS source you can drag anywhere.</div></div></div>${pageTabs}${labelsTab(this)}`;
    if (this.tab === 'events') return `<div class="head"><div><h1>Widgets</h1><div class="sub">Show who followed, subbed and gifted lately. Each one is its own OBS source.</div></div></div>${pageTabs}${eventsTab(this)}`;
    return `<div class="head"><div><h1>Widgets</h1><div class="sub">Each widget has its own OBS link. Add it in OBS as a Browser Source sized 1920 × 1080.</div></div>
      <button class="btn" data-act="refreshViewers">Check OBS connections</button></div>${pageTabs}
    <section class="card"><h2>Your OBS links</h2>
      ${[['alerts', 'Alerts', 'Follows, subs, raids, bits and redeems'], ['chat', 'Chat overlay', 'Style it on the Chat overlay page']].map(([k, l, d]) => `<div class="item" style="flex-wrap:wrap"><div class="grow"><b>${l}</b><div class="muted">${d} · ${v[k] ? `<span class="ok">open in ${v[k]} OBS source${v[k] > 1 ? 's' : ''}</span>` : 'not open in OBS yet'}</div></div>${platChips(k)}<code class="small muted">${esc(this.linkFor(k))}</code>${copyBtn(this.linkFor(k))}</div>`).join('')}
      <div class="muted">Pick <b>Twitch</b> or <b>Kick</b> to get a link that only shows that platform, so you can put them in separate OBS sources. Looking for the Card Pack Opener? It's under <a href="#" data-page="pro-widgets">Pro › Widgets</a>.</div></section>
    ${Preview.html(this, ['alerts', 'chat'])}
    <section class="card"><div class="card-head"><h2>Alerts</h2><div class="muted">Use {user}, {amount}, {months}, {reward}</div></div>
      ${tabs}${editor}</section>`;
  },
  onLabels() {
    if (this.tab !== 'labels' || (document.activeElement && document.activeElement.matches('input, select, textarea'))) return;
    App.rerender();
  },
  mount(main) { api.overlayInfo().then(i => { App.overlay = i; }); if (this.tab === 'alerts') Preview.mount(this, main); },
  unmount() { if (this.tab === 'alerts') Preview.unmount(this); },
  onResize() { if (this.tab === 'alerts') Preview.fit(); },
  onBind(key, v, type) {
    if (key.startsWith('alerts.')) api.emit('alerts', { type: 'config' });
    if (key.startsWith('labels.')) { api.emit('labels', { type: 'config' }); if (type === 'change' && /\.(type|period|platform|name|text|emptyText|rank)$/.test(key)) App.rerender(); }
    if (key.startsWith('eventWidgets.')) { api.emit('events', { type: 'config' }); if (type === 'change' && /\.(layout|kinds|platform|name)/.test(key)) App.rerender(); }
    if (type === 'change' && /enabled|separate/.test(key)) App.rerender();
  }
};

// ---------- Labels ----------
function lbUrl(l, preview) { const u = App.overlayUrl('labels'); return u ? `${u}?l=${encodeURIComponent(l.id)}${preview ? '&preview=1' : ''}` : ''; }
const lbPeriodName = (p) => (LabelsKit.PERIODS.find(x => x[0] === p) || [p, p])[1];
function lbTitle(l) {
  const T = LabelsKit.TYPES[l.type] || {};
  return l.name || (T.group === 'points' ? `Hearth Points #${l.rank || 1}` : T.name + (T.group !== 'latest' ? ' · ' + lbPeriodName(l.period) : ''));
}
function lbValue(l) {
  const d = App.S.labelData || {};
  const pointsTop = PointsKit.board(App.S.points || {}, 30).map(u => ({ n: u.n, p: u.p, pl: u.pl }));
  return LabelsKit.compute(l, { ...d, pointsTop }, { streamStart: d.streamStart || 0, appStart: App.session.since });
}
function labelsTab(page) {
  const list = (App.S.labels || []).map(LabelsKit.normalize);
  const groups = [['latest', 'Latest'], ['top', 'Top'], ['count', 'Counts'], ['points', 'Hearth Points (Pro)']];
  const typeSel = (p, val) => `<label class="f">Shows<select class="i" data-bind="${p}">${groups.map(([g, gl]) => `<optgroup label="${gl}">${Object.entries(LabelsKit.TYPES).filter(([, t]) => t.group === g).map(([k, t]) => `<option value="${k}" ${k === val ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>`;
  const rows = list.map((l, j) => { const v = lbValue(l); return `<tr class="${j === page.lbSel ? 'sel' : ''}" data-act="lbSel" data-i="${j}"><td><b>${esc(lbTitle(l))}</b></td><td class="${v.empty ? 'muted' : ''}">${esc(v.text)}</td><td>${l.platform === 'both' ? 'Twitch + Kick' : l.platform === 'kick' ? 'Kick' : 'Twitch'}</td><td style="text-align:right">${copyBtn(lbUrl(l))}</td></tr>`; }).join('');
  const head = `<section class="card"><div class="card-head"><h2>Your labels</h2><button class="btn primary sm" data-act="lbAdd">+ New label</button></div>
    ${list.length ? `<div style="overflow-x:auto"><table class="t"><thead><tr><th style="width:36%">Label</th><th style="width:30%">Right now</th><th style="width:14%">From</th><th style="width:20%"></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<div class="empty">No labels yet. Click + New label.</div>'}
    <div class="muted" style="margin-top:8px">In OBS, add each label as a Browser Source (about 800 × 80) and drag it wherever you want. Labels are see-through, so only the text shows.</div></section>`;
  if (!list.length) return head;
  const i = Math.min(page.lbSel, list.length - 1), l = list[i], p = `labels.${i}`, st = l.style, T = LabelsKit.TYPES[l.type] || {};
  const color = (k, lab) => `<label class="f">${lab}<input type="color" data-bind="${p}.style.${k}" value="${esc(st[k])}"></label>`;
  const vars = T.group === 'points' ? '{rank}, {name}, {amount}' : T.group === 'count' ? '{count}' : T.group === 'top' ? '{name}, {amount}' : l.type === 'latest-redeem' ? '{name}, {reward}' : '{name}, {amount}';
  return head + `<section class="card"><div class="card-head"><h2>${esc(lbTitle(l))}</h2><div class="btns"><button class="btn sm" data-act="lbDup" data-i="${i}">Duplicate</button><button class="btn sm danger" data-act="lbDel" data-i="${i}">Delete</button></div></div>
    <div class="ev-stage lb-stage"><iframe id="lbFrame" title="Label preview" src="${esc(lbUrl(l, true))}"></iframe></div>
    <div class="btns" style="margin-top:8px"><span class="muted">Test:</span>${[['follow', 'Follow'], ['sub', 'Sub'], ['gift', 'Gift 5'], ['bits', 'Bits 500'], ['raid', 'Raid']].map(([k, lab]) => `<button class="btn sm fill" data-act="lbTest" data-k="${k}">${lab}</button>`).join('')}<span class="muted small">Tests only show in the preview and OBS. They don't count toward your totals.</span></div>
  </section>
  <div class="row">
    <section class="card grow1"><h2>What it shows</h2>
      ${typeSel(p + '.type', l.type)}
      <div class="g2">${T.group === 'points' ? sel(p + '.rank', String(l.rank || 1), 'Leaderboard spot', Array.from({ length: 10 }, (_, i) => [String(i + 1), '#' + (i + 1)])) : T.group !== 'latest' ? sel(p + '.period', l.period, 'For', LabelsKit.PERIODS) : '<span></span>'}${sel(p + '.platform', l.platform, 'From', [['both', 'Twitch and Kick'], ['twitch', 'Twitch only'], ['kick', 'Kick only']])}</div>
      ${inp(p + '.name', l.name, 'Name in this list (optional)', 'placeholder="' + esc(lbTitle({ ...l, name: '' })) + '"')}
      ${inp(p + '.text', l.text, `Text (use ${vars})`, 'placeholder="' + esc(T.tpl) + '"')}
      <div class="muted" style="margin:-4px 0 8px">Leave empty for the default. Example: <code>Top gifter: {name} ({amount})</code></div>
      <div class="g2">${inp(p + '.emptyText', l.emptyText, "When there's nothing yet")}${sel(p + '.animate', l.animate, 'When it changes', [['fade', 'Fade in'], ['pop', 'Pop'], ['slide', 'Slide up'], ['none', 'No animation']])}</div>
    </section>
    <section class="card grow1"><h2>Look</h2>
      <div class="g2">${sel(p + '.style.font', st.font, 'Font', [['Inter', 'Inter'], ['Segoe UI', 'Segoe UI'], ['Arial', 'Arial'], ['Verdana', 'Verdana'], ['Georgia', 'Georgia'], ['Impact', 'Impact'], ['Trebuchet MS', 'Trebuchet'], ['Courier New', 'Courier'], ['Comic Sans MS', 'Comic Sans']])}<label class="f">Size (${st.size}px)<input type="range" min="12" max="120" data-bind="${p}.style.size" data-live value="${st.size}"></label></div>
      <div class="g4">${color('color', 'Text')}${color('outlineColor', 'Outline')}${color('bg', 'Background')}<span></span></div>
      <div class="g2"><label class="f">Outline (${st.outline}px)<input type="range" min="0" max="8" data-bind="${p}.style.outline" data-live value="${st.outline}"></label><label class="f">Background (${Math.round(st.bgOpacity * 100)}%)<input type="range" min="0" max="1" step="0.05" data-bind="${p}.style.bgOpacity" data-live value="${st.bgOpacity}"></label>
        <label class="f">Letter spacing<input type="range" min="-2" max="10" data-bind="${p}.style.spacing" data-live value="${st.spacing}"></label>${sel(p + '.style.align', st.align, 'Line up', [['left', 'Left'], ['center', 'Center'], ['right', 'Right']])}</div>
      <div class="g2">${chk(p + '.style.bold', st.bold, 'Bold')}${chk(p + '.style.italic', st.italic, 'Italic')}${chk(p + '.style.upper', st.upper, 'ALL CAPS')}${chk(p + '.style.shadow', st.shadow, 'Shadow')}</div>
    </section>
  </div>`;
}

// ---------- Recent events widgets ----------
const EV_KIND_LABELS = [['follow', 'Followers'], ['sub', 'Subs & resubs'], ['gift', 'Gifted subs'], ['bits', 'Bits'], ['raid', 'Raids & hosts'], ['redeem', 'Channel point redeems']];
const EV_PRESETS = {
  follower: { name: 'Latest follower', layout: 'single', label: 'Latest follower', kinds: { follow: true, sub: false, gift: false, bits: false, raid: false, redeem: false }, count: 1, transition: 'slide-up' },
  sub: { name: 'Latest sub', layout: 'single', label: 'Latest sub', kinds: { follow: false, sub: true, gift: false, bits: false, raid: false, redeem: false }, count: 1, transition: 'pop' },
  gifter: { name: 'Latest gifter', layout: 'single', label: 'Latest gifter', kinds: { follow: false, sub: false, gift: true, bits: false, raid: false, redeem: false }, count: 1, transition: 'pop' },
  ticker: { name: 'Recent events ticker', layout: 'ticker', label: 'RECENT', count: 10 },
  list: { name: 'Recent followers list', layout: 'list', label: 'Recent followers', kinds: { follow: true, sub: false, gift: false, bits: false, raid: false, redeem: false }, count: 5, style: { bgOpacity: 0.6, size: 24 } },
  rotate: { name: 'Rotating recent events', layout: 'rotate', label: 'Thank you', count: 8, transition: 'slide-left', every: 4 }
};
const EV_SIZES = { single: '600 × 70', rotate: '700 × 70', ticker: '1920 × 70', list: '450 × 400' };
function evUrl(w, preview) { const u = App.overlayUrl('events'); return u ? `${u}?w=${encodeURIComponent(w.id)}${preview ? '&preview=1' : ''}` : ''; }
function eventsTab(page) {
  const list = App.S.eventWidgets || [];
  const adds = `<div class="chips"><span class="muted" style="align-self:center">Add:</span>${[['follower', 'Latest follower'], ['sub', 'Latest sub'], ['gifter', 'Latest gifter'], ['ticker', 'Scrolling ticker'], ['list', 'List'], ['rotate', 'Rotating']].map(([k, l]) => `<button class="chip" data-act="evAdd" data-k="${k}">+ ${l}</button>`).join('')}</div>`;
  if (!list.length) return `<section class="card">${adds}<div class="empty">No recent events widgets yet. Pick one to add above.</div></section>`;
  const i = Math.min(page.evSel, list.length - 1), w = EventsKit.normalize(list[i]), p = `eventWidgets.${i}`, st = w.style;
  const pick = `<div class="chips">${list.map((x, j) => `<button class="chip ${j === i ? 'on' : ''}" data-act="evSel" data-i="${j}">${esc(x.name || 'Widget')}</button>`).join('')}</div>`;
  const seg = (key, val, opts) => `<div class="seg" role="group">${opts.map(([v, l]) => `<button class="${String(val) === String(v) ? 'on' : ''}" data-act="evSet" data-p="${p}.${key}" data-v="${v}">${l}</button>`).join('')}</div>`;
  const trans = [['fade', 'Fade'], ['slide-left', 'Slide to the left'], ['slide-right', 'Slide to the right'], ['slide-up', 'Slide up'], ['slide-down', 'Slide down'], ['pop', 'Pop'], ['none', 'No animation']];
  const layoutOpts = {
    single: `<div class="muted">Shows only the newest one. When something new happens it animates in.</div>${sel(p + '.transition', w.transition, 'Animation', trans)}`,
    rotate: `<div class="muted">Shows one at a time and moves to the next on a timer.</div><div class="g2">${sel(p + '.transition', w.transition, 'Animation', trans)}<label class="f">Next one every (seconds)<input class="i" type="number" min="2" max="60" data-bind="${p}.every" value="${w.every}"></label></div>`,
    ticker: `<div class="muted">Scrolls across like a news ticker.</div><div class="g2">${sel(p + '.direction', w.direction, 'Direction', [['left', 'Right to left ←'], ['right', 'Left to right →']])}<label class="f">Speed (${w.speed})<input type="range" min="20" max="300" step="5" data-bind="${p}.speed" data-live value="${w.speed}"></label></div>`,
    list: `<div class="muted">A list, one per line. New ones animate in.</div><div class="g2">${sel(p + '.newestOnTop', String(w.newestOnTop), 'Newest', [['true', 'On top'], ['false', 'At the bottom']])}${sel(p + '.transition', w.transition, 'New one animation', trans.filter(t => t[0] !== 'none'))}</div>`
  }[w.layout] || '';
  const fmtKinds = EV_KIND_LABELS.filter(([k]) => w.kinds[k]).flatMap(([k, l]) => k === 'sub' ? [['sub', 'New sub'], ['resub', 'Resub']] : [[k, l]]);
  const color = (k, l) => `<label class="f">${l}<input type="color" data-bind="${p}.style.${k}" value="${esc(st[k])}"></label>`;
  return `<section class="card">${adds}${pick}</section>
  <section class="card"><div class="card-head"><h2>${esc(w.name)}</h2><div class="btns"><button class="btn sm" data-act="evDup" data-i="${i}">Duplicate</button><button class="btn sm danger" data-act="evDel" data-i="${i}">Delete</button></div></div>
    <div class="ev-stage ev-${w.layout}"><iframe id="evFrame" title="Widget preview" src="${esc(evUrl(w, true))}"></iframe></div>
    <div class="item" style="flex-wrap:wrap;margin-top:10px"><div class="grow"><b>OBS link</b><div class="muted">Browser Source, about ${EV_SIZES[w.layout] || '800 × 100'}. Before anything happens, the preview shows sample names.</div></div><code class="small muted">${esc(evUrl(w))}</code>${copyBtn(evUrl(w))}</div>
    <div class="btns" style="margin-top:8px"><span class="muted">Test:</span>${[['follow', 'Follow'], ['sub', 'Sub'], ['gift', 'Gift'], ['bits', 'Bits'], ['raid', 'Raid']].map(([k, l]) => `<button class="btn sm fill" data-act="evTest" data-k="${k}">${l}</button>`).join('')}<button class="btn sm" data-act="evClear" style="margin-left:auto">Clear recent events</button></div>
  </section>
  <div class="row">
    <section class="card grow1"><h2>What to show</h2>
      ${inp(p + '.name', w.name, 'Name')}
      <div class="g2 ev-kinds">${EV_KIND_LABELS.map(([k, l]) => chk(`${p}.kinds.${k}`, w.kinds[k], l)).join('')}</div>
      <div class="g2">${sel(p + '.platform', w.platform, 'From', [['both', 'Twitch and Kick'], ['twitch', 'Twitch only'], ['kick', 'Kick only']])}<label class="f">How many${w.layout === 'single' ? ' (latest only shows 1)' : ''}<input class="i" type="number" min="1" max="30" data-bind="${p}.count" value="${w.count}" ${w.layout === 'single' ? 'disabled' : ''}></label></div>
    </section>
    <section class="card grow1"><h2>Layout &amp; animation</h2>
      ${seg('layout', w.layout, [['single', 'Latest only'], ['list', 'List'], ['rotate', 'Rotating'], ['ticker', 'Scrolling']])}
      ${layoutOpts}
    </section>
  </div>
  <div class="row">
    <section class="card grow1"><h2>Text</h2>
      <div class="g2">${inp(p + '.label', w.label, 'Title in front (optional)', 'placeholder="Latest follower"')}${inp(p + '.emptyText', w.emptyText, 'When there\'s nothing yet')}</div>
      ${w.layout === 'ticker' ? inp(p + '.separator', w.separator, 'Between names', 'maxlength="6"') : ''}
      <div class="muted" style="margin:4px 0">How each one reads. Use {user}, {amount}, {months}, {reward}.</div>
      <div class="g2">${fmtKinds.map(([k, l]) => inp(`${p}.formats.${k}`, w.formats[k], l)).join('')}</div>
    </section>
    <section class="card grow1"><h2>Look</h2>
      <div class="g2">${sel(p + '.style.font', st.font, 'Font', [['Inter', 'Inter'], ['Segoe UI', 'Segoe UI'], ['Arial', 'Arial'], ['Verdana', 'Verdana'], ['Georgia', 'Georgia'], ['Impact', 'Impact'], ['Comic Sans MS', 'Comic Sans']])}<label class="f">Size (${st.size}px)<input type="range" min="12" max="72" data-bind="${p}.style.size" data-live value="${st.size}"></label></div>
      <div class="g4">${color('color', 'Text')}${color('nameColor', 'Names')}${color('labelColor', 'Title')}${color('bg', 'Background')}</div>
      <div class="g2"><label class="f">Background (${Math.round(st.bgOpacity * 100)}%)<input type="range" min="0" max="1" step="0.05" data-bind="${p}.style.bgOpacity" data-live value="${st.bgOpacity}"></label><label class="f">Roundness<input type="range" min="0" max="40" data-bind="${p}.style.radius" data-live value="${st.radius}"></label>
        <label class="f">Padding<input type="range" min="0" max="40" data-bind="${p}.style.padding" data-live value="${st.padding}"></label><label class="f">Spacing<input type="range" min="0" max="80" data-bind="${p}.style.gap" data-live value="${st.gap}"></label></div>
      ${sel(p + '.style.align', st.align, 'Line up', [['left', 'Left'], ['center', 'Center'], ['right', 'Right']])}
      <div class="g2">${chk(p + '.style.logos', st.logos, 'Twitch / Kick logos')}${chk(p + '.style.bold', st.bold, 'Bold names')}${chk(p + '.style.upper', st.upper, 'ALL CAPS')}${chk(p + '.style.shadow', st.shadow, 'Text shadow')}</div>
    </section>
  </div>`;
}

const KICK_ALERT_TYPES = [['follow', 'Follow'], ['sub', 'New sub'], ['resub', 'Resub'], ['gift', 'Gift subs'], ['raid', 'Host']];
const fileLabel = (f, n = 16) => esc(String(f).replace(/^\w+_/, '').slice(0, n));
function alertRows(prefix, A, types, platform) {
  return types.map(([k, l]) => {
    const a = A[k] || {}, p = `${prefix}.${k}`, video = a.mediaType === 'video';
    const file = (what, icon, add) => a[what]
      ? `<span class="file-pill">${icon} ${fileLabel(a[what])}<button data-act="alertMediaClear" data-p="${p}" data-what="${what}" aria-label="Remove">✕</button></span>`
      : `<button class="btn sm" data-act="alertMedia" data-p="${p}" data-what="${what}">+ ${add}</button>`;
    return `<div class="alert-row">
      <div class="ar-top"><label class="chk" style="width:150px"><input type="checkbox" data-bind="${p}.enabled" ${a.enabled ? 'checked' : ''}><b>${l}</b></label>
        <input class="i" style="flex:1 1 220px" data-bind="${p}.message" value="${esc(a.message)}" aria-label="${l} message">
        <label class="f" style="width:70px">Seconds<input class="i" type="number" min="2" max="60" data-bind="${p}.duration" value="${a.duration}"></label>
        <button class="btn sm" data-act="alertTest" data-k="${k}" data-platform="${platform}">Test</button></div>
      <div class="ar-media"><div class="seg" role="group" aria-label="${l} media">
          <button class="${video ? '' : 'on'}" data-act="alertMediaType" data-p="${p}" data-t="image">Picture + sound</button>
          <button class="${video ? 'on' : ''}" data-act="alertMediaType" data-p="${p}" data-t="video">Video with sound</button></div>
        ${video ? file('video', '▶', 'Add video') : file('image', '🖼', 'Add picture') + file('sound', '♪', 'Add sound')}
        <label class="vol" title="Volume">🔊<input type="range" min="0" max="1" step="0.05" data-bind="${p}.volume" value="${a.volume}" aria-label="${l} volume"></label>
        <label class="chk tts-chk" title="${App.isPro() ? 'Reads it out loud with Text to Speech. Settings: Pro › Text to Speech.' : 'Text to Speech is a Pro feature.'}"><input type="checkbox" data-bind="tts.alerts.${k}" ${(App.S.tts && App.S.tts.alerts || {})[k] ? 'checked' : ''} ${App.isPro() ? '' : 'disabled'}>Read out loud <span class="tag pro">PRO</span></label></div>
    </div>`;
  }).join('') + `<div class="muted" style="margin-top:8px">Pictures can be PNG, JPG, WEBP or animated GIF. Videos can be MP4 or WEBM (WEBM can have a see-through background) and play with their own sound.</div>`;
}
function lookRow(prefix, st) {
  return `<h2>Look</h2><div class="g4"><label class="f">Accent<input type="color" data-bind="${prefix}.accent" value="${esc(st.accent || '#3DD9C1')}"></label><label class="f">Box<input type="color" data-bind="${prefix}.bg" value="${esc(st.bg || '#12141A')}"></label><label class="f">Text<input type="color" data-bind="${prefix}.text" value="${esc(st.text || '#ECEDEF')}"></label>${sel(prefix + '.animation', st.animation || 'slide', 'Animation', [['slide', 'Slide up'], ['pop', 'Pop'], ['fade', 'Fade']])}</div>`;
}

// ====================== PRO › HEARTH POINTS ======================
const ptsTime = (m) => { m = Math.round(m || 0); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; };
App.pages['pro-points'] = {
  q: '', plat: 'all', perm: null,
  render() {
    const P = PointsKit.settings(App.S.points || {}), b = P.bonus, pp = 'points';
    const head = `<div class="head"><div><h1>${esc(P.name)} <span class="tag pro">PRO</span></h1><div class="sub">One loyalty currency for Twitch and Kick. Viewers earn by hanging out and chatting, then spend points on rewards you set up.</div></div>
      <label class="chk big">${''}<input type="checkbox" data-bind="points.enabled" ${P.enabled !== false ? 'checked' : ''}><b>${P.enabled !== false ? 'On' : 'Off'}</b></label></div>`;
    if (!App.isPro()) return head + proLocked(P.name);
    const users = Object.values(P.users || {});
    const total = users.reduce((a, u) => a + (u.p || 0), 0);
    const needPerm = !App.tw.hasScope('moderator:read:chatters') || App.pointsNoScope;
    const perm = needPerm ? `<section class="card gold" id="ptsPerm"><div class="card-head"><b class="warn">Let lurkers earn on Twitch too</b></div>
      ${this.perm ? this.perm : `<div class="muted">Give Hearth Live permission to see who's in your Twitch chat. Until then, Twitch viewers earn points by chatting, like Kick.</div>
      <div class="btns"><button class="btn gold" data-act="ptsPermission">Give permission</button></div>`}</section>` : '';
    const num = (k, v, l, extra = '') => `<label class="f">${l}<input class="i" type="number" min="0" data-bind="${pp}.${k}" value="${esc(v)}" ${extra}></label>`;
    const rewards = (P.rewards || []).map((r, i) => {
      const rp = `${pp}.rewards.${i}`;
      return `<div class="alert-row"><div class="reward-grid">
        <label class="chk" title="On or off"><input type="checkbox" data-bind="${rp}.enabled" ${r.enabled !== false ? 'checked' : ''} aria-label="Reward on"></label>
        <label class="f">Reward<input class="i" data-bind="${rp}.name" value="${esc(r.name)}"></label>
        <label class="f">Command<input class="i" data-bind="${rp}.command" value="${esc(r.command)}"></label>
        <label class="f">Cost<input class="i" type="number" min="0" data-bind="${rp}.cost" value="${esc(r.cost)}"></label>
        <label class="f">Cooldown (s)<input class="i" type="number" min="0" data-bind="${rp}.cooldown" value="${esc(r.cooldown || 0)}"></label>
        <button class="icon-x" data-act="ptsRewardDel" data-i="${i}" aria-label="Delete reward">✕</button></div>
        <div class="ar-media"><div class="seg" role="group" aria-label="What it does">
          <button class="${r.action === 'pack' ? 'on' : ''}" data-act="ptsRewardType" data-i="${i}" data-t="pack">Open a card pack</button>
          <button class="${r.action !== 'pack' ? 'on' : ''}" data-act="ptsRewardType" data-i="${i}" data-t="alert">Show an alert</button></div>
          ${r.action === 'pack' ? '<span class="muted small">Uses your Card Pack Opener cards (Pro › Widgets)</span>' : `<input class="i" style="flex:1 1 240px" data-bind="${rp}.text" value="${esc(r.text || '')}" placeholder="{user} redeemed {reward}" aria-label="Alert text">`}
        </div></div>`;
    }).join('');
    return head + proBanner() + perm + `
    <div class="g4 stats">
      <div class="card stat"><div class="muted">Viewers with points</div><b>${users.filter(u => u.p > 0).length.toLocaleString()}</b></div>
      <div class="card stat"><div class="muted">${esc(P.name)} out there</div><b>${PointsKit.fmt(total)}</b></div>
      <div class="card stat"><div class="muted">Twitch / Kick viewers</div><b>${users.filter(u => u.pl !== 'kick').length} / ${users.filter(u => u.pl === 'kick').length}</b></div>
      <div class="card stat"><div class="muted">Top viewer</div><b>${esc((PointsKit.board(P, 1)[0] || {}).n || '—')}</b></div>
    </div>
    <div class="row">
      <section class="card grow1"><h2>How viewers earn</h2>
        <div class="g2">${inp(pp + '.name', P.name, 'Name of your points', 'maxlength="24"')}${sel(pp + '.every', String(P.every), 'Pay out every', [['1', '1 minute'], ['2', '2 minutes'], ['5', '5 minutes'], ['10', '10 minutes'], ['15', '15 minutes']])}</div>
        <div class="earn-row">${PF_ICON.twitch}<div class="grow"><b>Twitch</b><div class="muted">Everyone in your chat earns, even lurkers. Chatting earns a bonus.</div></div></div>
        <div class="g2">${num('watch', P.watch, 'For being in chat')}${num('chatBonus', P.chatBonus, 'Bonus for chatting')}</div>
        <div class="earn-row">${PF_ICON.kick}<div class="grow"><b>Kick</b><div class="muted">Kick doesn't share who's watching, so viewers earn when they chat.</div></div></div>
        <div class="g2">${num('kickActive', P.kickActive, 'For chatting')}<label class="f">Subscribers earn<select class="i" data-bind="${pp}.subMultiplier">${[['1', 'the same'], ['1.25', '1.25×'], ['1.5', '1.5×'], ['2', '2×'], ['3', '3×']].map(([v, l]) => `<option value="${v}" ${String(P.subMultiplier) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
        ${chk(pp + '.onlyLive', P.onlyLive !== false, 'Only while I\'m live')}
        <h3 class="small" style="margin:14px 0 6px">Bonus points</h3>
        <div class="g3">${num('bonus.follow', b.follow, 'Follow')}${num('bonus.sub', b.sub, 'Sub or resub')}${num('bonus.gift', b.gift, 'Each gifted sub')}${num('bonus.bitsPer100', b.bitsPer100, 'Every 100 bits')}${num('bonus.raid', b.raid, 'Raid or host')}</div>
        <label class="f">Never give points to<textarea class="i" rows="2" data-bind="${pp}.ignore">${esc(P.ignore)}</textarea></label>
      </section>
      <section class="card grow1"><div class="card-head"><h2>Rewards</h2><button class="btn sm primary" data-act="ptsRewardAdd">+ Add reward</button></div>
        <div class="muted" style="margin-bottom:8px">Viewers type the command in Twitch or Kick chat to spend their points.</div>
        ${rewards || '<div class="empty">No rewards yet.</div>'}
        <h3 class="small" style="margin:14px 0 6px">Chat commands</h3>
        <div class="cmds"><code>!points</code> balance and rank · <code>!top</code> top 5 · <code>!addpoints @name 100</code> and <code>!removepoints @name 100</code> for mods</div>
        <div class="muted" style="margin-top:6px">Kick viewers' commands and rewards work, but replies can only be posted in Twitch chat for now. You'll see Kick replies in your app chat. Show balances on stream with a Hearth Points label (Widgets › Labels).</div>
      </section>
    </div>
    <section class="card"><div class="card-head"><h2>Viewers</h2>
      <div class="chips tight">${[['all', 'All'], ['twitch', PF_ICON.twitch + 'Twitch'], ['kick', PF_ICON.kick + 'Kick']].map(([v, l]) => `<button class="chip sm ${this.plat === v ? 'on' : ''}" data-act="ptsPlat" data-v="${v}">${l}</button>`).join('')}</div></div>
      <input class="i" id="ptsSearch" placeholder="Find a viewer" value="${esc(this.q)}" autocomplete="off" style="margin-bottom:8px">
      <div id="ptsList">${this.listHtml()}</div></section>`;
  },
  listHtml() {
    const P = App.S.points || {}, q = this.q.trim().toLowerCase();
    const all = Object.entries(P.users || {}).filter(([, u]) => u.p > 0 || q).sort((a, b) => (b[1].p || 0) - (a[1].p || 0));
    const rows = all.map(([k, u], i) => ({ k, u, rank: i + 1 })).filter(x => (this.plat === 'all' || x.u.pl === this.plat) && (!q || String(x.u.n).toLowerCase().includes(q))).slice(0, 50);
    if (!rows.length) return `<div class="empty">${q ? 'No viewer with that name yet.' : 'No points given out yet. They start coming in during your next stream.'}</div>`;
    return `<div style="overflow-x:auto"><table class="t"><thead><tr><th style="width:8%">#</th><th>Viewer</th><th style="width:16%">Points</th><th style="width:14%">Watched</th><th style="width:30%">Adjust</th></tr></thead><tbody>${rows.map(({ k, u, rank }) => `<tr><td class="muted">${rank}</td><td>${PF_ICON[u.pl] || PF_ICON.twitch}<b>${esc(u.n)}</b>${u.sub ? ' <span class="tag gold-tag">SUB</span>' : ''}</td><td><b>${PointsKit.fmt(u.p || 0)}</b></td><td class="muted">${ptsTime(u.m)}</td>
      <td><div class="adj"><input class="i" type="number" min="1" value="100" id="adj-${esc(k).replace(/[^\w-]/g, '_')}" aria-label="Amount"><button class="btn sm fill" data-act="ptsAdjust" data-k="${esc(k)}" data-sign="1">Give</button><button class="btn sm fill" data-act="ptsAdjust" data-k="${esc(k)}" data-sign="-1">Take</button></div></td></tr>`).join('')}</tbody></table></div>`;
  },
  mount() {
    const s = document.getElementById('ptsSearch');
    if (s) s.addEventListener('input', () => { this.q = s.value; const l = document.getElementById('ptsList'); if (l) l.innerHTML = this.listHtml(); });
  },
  onPoints() {
    if (document.activeElement && document.activeElement.matches('input, select, textarea')) { const l = document.getElementById('ptsList'); if (l && !l.contains(document.activeElement)) l.innerHTML = this.listHtml(); return; }
    App.rerender();
  },
  onBind(key, v, type) { if (type === 'change' && /^points\.(enabled|name|rewards)/.test(key)) App.rerender(); }
};
Object.assign(App.actions, {
  ptsPlat(el) { App.pages['pro-points'].plat = el.dataset.v; App.rerender(); },
  async ptsRewardAdd() {
    const list = [...(App.S.points.rewards || []), { id: uid(), name: 'New reward', command: '!reward', cost: 250, cooldown: 30, action: 'alert', text: '{user} redeemed {reward}', enabled: true }];
    await App.save('points.rewards', list); App.rerender();
  },
  async ptsRewardDel(el) { await App.save('points.rewards', App.S.points.rewards.filter((_, j) => j !== Number(el.dataset.i))); App.rerender(); },
  async ptsRewardType(el) { await App.save(`points.rewards.${el.dataset.i}.action`, el.dataset.t); App.rerender(); },
  async ptsAdjust(el) {
    const k = el.dataset.k, u = App.S.points.users[k];
    const box = document.getElementById('adj-' + k.replace(/[^\w-]/g, '_'));
    const amt = Math.abs(parseInt(box && box.value, 10)) || 0;
    if (!u || !amt) return;
    u.p = Math.max(0, (u.p || 0) + amt * Number(el.dataset.sign));
    App.log('points', `${el.dataset.sign === '1' ? 'gave' : 'took'} ${amt} ${el.dataset.sign === '1' ? 'to' : 'from'} ${u.n}`);
    App.pointsSaved();
    App.toast(`${u.n} now has ${PointsKit.fmt(u.p)} ${App.S.points.name || 'points'}.`);
  },
  // Adds the "who's in chat" permission without logging out.
  async ptsPermission() {
    const P = App.pages['pro-points'], tw = App.tw;
    const before = { tok: tw.tok, user: tw.user, scopes: tw.scopes };
    let dev;
    try { dev = await tw.startLogin(); } catch (e) { return App.toast(e.message, true); }
    P.perm = `<div class="muted">Your code</div><div class="code-big">${esc(dev.user_code)}</div><div class="muted">Twitch opened in your browser. Check the code matches and press <b>Authorize</b>. This continues by itself.</div>`;
    App.rerender(); api.open(dev.verification_uri);
    try {
      await tw.pollLogin(dev, () => false);
      if (before.user && tw.user && tw.user.id !== before.user.id) {
        // Approved with another Twitch account: keep using the channel you're logged in with.
        const other = tw.user.login;
        tw.tok = before.tok; tw.user = before.user; tw.scopes = before.scopes;
        await api.setSecret('twitchToken', before.tok);
        P.perm = null; App.rerender();
        return App.toast(`That was the Twitch account "${other}". Log in to Twitch in your browser as ${before.user.login} and try again.`, true);
      }
      P.perm = null; App.pointsNoScope = false;
      App.log('login', 'added the who-is-in-chat permission');
      App.toast('Done! Lurkers on Twitch now earn points too.');
    } catch (e) { P.perm = null; App.toast(e.message, true); }
    App.rerender();
  }
});

// ====================== PRO › WIDGETS ======================
App.pages['pro-widgets'] = {
  preview: 'packs', previewSound: false,
  render() {
    const head = `<div class="head"><div><h1>Pro widgets <span class="tag pro">PRO</span></h1><div class="sub">Premium widgets for your stream. New ones get added here in updates.</div></div></div>`;
    if (!App.isPro()) return head + proLocked('Pro widgets');
    const P = App.S.packs, v = App.overlay.viewers || {};
    const top = Object.entries(P.collections || {}).map(([login, col]) => [login, Object.values(col).reduce((a, n) => a + n, 0), Object.keys(col).length]).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const packReward = Object.entries(App.S.rewardLinks).find(([, l]) => l.action === 'pack');
    return head + proBanner() + `
    <section class="card"><h2>Card Pack Opener</h2>
      <div class="item"><div class="grow"><b>OBS link</b><div class="muted">${v.packs ? `<span class="ok">open in ${v.packs} OBS source${v.packs > 1 ? 's' : ''}</span>` : 'not open in OBS yet'} · Browser Source, 1920 × 1080</div></div><code class="small muted">${esc(App.overlayUrl('packs'))}</code>${copyBtn(App.overlayUrl('packs'))}</div>
      <div class="muted">${packReward ? '<span class="ok">● Linked to a channel point reward.</span>' : 'Not linked yet. On <a href="#" data-page="points">Channel points</a>, set a reward to trigger "Pack Opener".'}</div></section>
    ${Preview.html(this, ['packs'])}
    <div class="row">
      <section class="card grow2"><div class="card-head"><h2>Cards</h2><div class="muted">Odds: common 60%, uncommon 25%, rare 11%, legendary 4%</div></div>
        ${sel('packs.cardsPerPack', P.cardsPerPack, 'Cards per pack', [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']])}
        <div class="col" style="gap:8px">${P.cards.map((c, i) => `<div class="item" style="padding:8px;gap:6px"><input class="i" style="flex:1;min-width:120px" data-bind="packs.cards.${i}.name" value="${esc(c.name)}" aria-label="Card name">
          <select class="i" style="width:118px;padding:0 6px" data-bind="packs.cards.${i}.rarity" aria-label="Rarity">${['common', 'uncommon', 'rare', 'legendary'].map(r => `<option ${c.rarity === r ? 'selected' : ''}>${r}</option>`).join('')}</select>
          <button class="btn sm fill" data-act="cardImg" data-i="${i}" aria-label="Card picture" title="Card picture">${c.image ? 'Picture ✓' : 'Add picture'}</button><button class="btn sm" data-act="cardDel" data-i="${i}" aria-label="Delete card">✕</button></div>`).join('')}</div>
        <div class="btns"><button class="btn" data-act="cardAdd">+ Add card</button></div>
      </section>
      <section class="card grow1"><h2>Top collectors</h2>${top.length ? top.map(([l, n, u], i) => `<div class="item"><b>${i + 1}</b><div class="grow">${esc(l)}</div><span class="muted">${n} cards · ${u} kinds</span></div>`).join('') : '<div class="empty">No packs opened yet.</div>'}
        <div class="muted">Viewers can type <b>!cards</b> to see their collection.</div></section>
    </div>
    <section class="card" style="border-style:dashed"><h2>More Pro widgets coming soon</h2><div class="muted">New Pro widgets will show up on this page as they're released.</div></section>`;
  },
  mount(main) { api.overlayInfo().then(i => { App.overlay = i; }); Preview.mount(this, main); },
  unmount() { Preview.unmount(this); },
  onResize() { Preview.fit(); },
  onBind(key) { if (key.startsWith('packs.cards.') || key === 'packs.cardsPerPack') api.emit('packs', { type: 'config' }); }
};

// ====================== PRO › CHAT OVERLAY ======================
const PRO_STYLES = [
  ['neon', 'Neon', 'Glowing purple frame'],
  ['glass', 'Glass', 'Frosted see-through panels'],
  ['retro', 'Retro', 'Pixel arcade font and hard shadows']
];
App.pages['pro-chat'] = {
  render() {
    const head = `<div class="head"><div><h1>Pro chat overlay <span class="tag pro">PRO</span></h1><div class="sub">Premium styles and full custom CSS for your chat overlay. Basic settings stay on the <a href="#" data-page="chatoverlay">Chat overlay</a> page.</div></div>
      <div class="btns"><button class="btn fill" data-act="testChat">Send test message</button>${copyBtn(App.overlayUrl('chat'))}</div></div>`;
    if (!App.isPro()) return head + proLocked('The Pro chat overlay');
    const o = App.S.chatOverlay, url = App.overlayUrl('chat');
    return head + proBanner() + `
    <div class="row">
      <section class="col grow2"><iframe class="preview-frame" id="chatFrame" title="Chat overlay preview" src="${url ? esc(url) + '?preview=1' : 'about:blank'}"></iframe></section>
      <div class="col grow1">
        <section class="card"><h2>Premium styles</h2>
          ${PRO_STYLES.map(([k, l, d]) => `<button class="item" style="text-align:left;border:0;cursor:pointer;${o.style === k ? 'outline:2px solid var(--accent)' : ''}" data-act="chatStyle" data-s="${k}"><div class="grow"><b>${l}</b><div class="muted">${d}</div></div>${o.style === k ? '<span class="ok small">● In use</span>' : ''}</button>`).join('')}
          <div class="muted">Free styles (Bubbles, Clean, Minimal) are on the Chat overlay page.</div></section>
        <section class="card"><h2>Custom CSS</h2>
          <div class="muted">For full control. Messages are <code>.m</code>, names <code>.n</code>, badges <code>.bdg</code>, emotes <code>img.e</code>.</div>
          <textarea class="i" id="proCss" rows="8" spellcheck="false" style="font-family:Consolas,monospace;font-size:12px" placeholder=".m { border: 2px solid hotpink; }">${esc(o.customCss || '')}</textarea>
          <div class="btns"><button class="btn primary" data-act="proCssSave">Apply</button><button class="btn" data-act="proCssClear">Clear</button></div></section>
      </div>
    </div>`;
  }
};
Object.assign(App.actions, {
  async proCssSave() { await App.save('chatOverlay.customCss', $('#proCss').value.slice(0, 20000)); api.emit('chat', { type: 'config' }); App.toast('Custom CSS applied to your chat overlay.'); },
  async proCssClear() { await App.save('chatOverlay.customCss', ''); api.emit('chat', { type: 'config' }); App.rerender(); }
});

// ====================== PRO › APPEARANCE ======================
App.pages['pro-appearance'] = {
  render() {
    const head = `<div class="head"><div><h1>Appearance <span class="tag pro">PRO</span></h1><div class="sub">Change the colors of the whole app: buttons, background, panels, menu and text.</div></div></div>`;
    if (!App.isPro()) return head + proLocked('Appearance');
    const ap = App.S.appearance || {};
    const t = { ...(THEMES[ap.theme] || THEMES.hearth), ...(ap.custom || {}) };
    const readable = contrast(t.text, t.bg) >= 4.5 && contrast(t.soft, t.panel) >= 3;
    const colorField = (k, l) => `<label class="item" style="gap:10px"><input type="color" data-act-color="${k}" value="${esc(t[k])}">${l}</label>`;
    return head + proBanner() + `<div class="row">
      <section class="card grow1"><h2>Themes</h2>
        <div class="g4">${Object.entries(THEMES).map(([k, th]) => `<button class="theme-tile ${ap.theme === k && !ap.custom ? 'on' : ''}" data-act="theme" data-t="${k}"><div class="sw" style="background:${th.bg}"><span style="width:40%;background:${th.accent}"></span><span style="width:25%;background:${th.border2}"></span></div><span class="small">${th.label}</span></button>`).join('')}</div></section>
      <section class="card grow1"><h2>Custom colors</h2>
        <div class="g2">${colorField('accent', 'Buttons & accent')}${colorField('bg', 'Background')}${colorField('panel', 'Panels')}${colorField('side', 'Side menu')}${colorField('text', 'Text')}${colorField('soft', 'Soft text')}</div>
        ${readable ? '' : '<div class="small warn">Some text may be hard to read with these colors. Try a lighter text color or a darker background.</div>'}
        <div class="btns"><button class="btn" data-act="themeReset">Reset to default</button></div></section></div>`;
  },
  mount(main) {
    $$('[data-act-color]', main).forEach(inp => inp.addEventListener('input', async () => {
      const ap = App.S.appearance || {};
      const custom = { ...(ap.custom || {}), [inp.dataset.actColor]: inp.value };
      if (inp.dataset.actColor === 'panel') custom.panel2 = mix(inp.value, custom.text || (THEMES[ap.theme] || THEMES.hearth).text, 0.06);
      await App.save('appearance', { theme: ap.theme || 'hearth', custom });
      App.applyTheme();
    }));
    $$('[data-act-color]', main).forEach(inp => inp.addEventListener('change', () => App.rerender()));
  }
};

Object.assign(App.actions, {
  async refreshViewers() { App.overlay = await api.overlayInfo(); App.rerender(); },
  wPreview(el) { App.pages[App.page].preview = el.dataset.k; App.rerender(); },
  wPreviewTest(el) {
    const t = el.dataset.t;
    if (t === 'pack') return App.openPackFor(App.tw.user.name, App.tw.user.login, true);
    if (t === 'chat') return App.actions.testChat.call(App);
    App.fireAlert({ kind: t, user: App.tw.user.name, amount: t === 'raid' ? 25 : t === 'bits' ? 100 : 5, months: 6, reward: 'Hydrate!', input: '' }, true);
  },
  async alertMedia(el) {
    const what = el.dataset.what, r = await api.pickMedia(what === 'image' ? 'image' : what);
    if (!r) return; if (r.error) return App.toast(r.error, true);
    await App.save(`${el.dataset.p}.${what}`, r.name); api.emit('alerts', { type: 'config' }); App.rerender();
  },
  async alertMediaClear(el) { await App.save(`${el.dataset.p}.${el.dataset.what}`, ''); App.rerender(); },
  async alertMediaType(el) { await App.save(`${el.dataset.p}.mediaType`, el.dataset.t); App.rerender(); },
  alertTab(el) { App.pages.widgets.alertTab = el.dataset.t; App.rerender(); },
  widgetTab(el) { const P = App.pages.widgets; P.unmount(); P.tab = el.dataset.t; App.rerender(); },
  evSel(el) { App.pages.widgets.evSel = Number(el.dataset.i); App.rerender(); },
  lbSel(el) { App.pages.widgets.lbSel = Number(el.dataset.i); App.rerender(); },
  async lbAdd() {
    const list = [...(App.S.labels || []), { id: uid(), type: 'latest-follower' }];
    await App.save('labels', list); App.pages.widgets.lbSel = list.length - 1; api.emit('labels', { type: 'config' }); App.rerender();
  },
  async lbDup(el) {
    const list = App.S.labels || [], src = list[Number(el.dataset.i)];
    if (!src) return;
    const copy = { ...JSON.parse(JSON.stringify(src)), id: uid(), name: src.name ? src.name + ' copy' : '' };
    await App.save('labels', [...list, copy]); App.pages.widgets.lbSel = list.length; App.rerender();
  },
  async lbDel(el) {
    const list = App.S.labels || [], i = Number(el.dataset.i);
    if (!list[i] || !confirm(`Delete "${lbTitle(LabelsKit.normalize(list[i]))}"? Its OBS link will stop working.`)) return;
    await App.save('labels', list.filter((_, j) => j !== i)); App.pages.widgets.lbSel = Math.max(0, i - 1);
    api.emit('labels', { type: 'config' }); App.rerender();
  },
  lbTest(el) {
    const k = el.dataset.k, u = App.tw.user.name;
    api.emit('labels', { type: 'event', ev: { kind: k, user: u, amount: k === 'bits' ? 500 : k === 'raid' ? 25 : 5, months: 3, platform: 'twitch', time: Date.now(), test: true } });
  },
  async evAdd(el) {
    const base = EV_PRESETS[el.dataset.k] || {};
    const w = { ...JSON.parse(JSON.stringify(base)), id: uid() };
    const list = [...(App.S.eventWidgets || []), w];
    await App.save('eventWidgets', list); App.pages.widgets.evSel = list.length - 1; App.rerender();
  },
  async evDup(el) {
    const list = App.S.eventWidgets || [], src = list[Number(el.dataset.i)];
    if (!src) return;
    const copy = { ...JSON.parse(JSON.stringify(src)), id: uid(), name: (src.name || 'Widget') + ' copy' };
    await App.save('eventWidgets', [...list, copy]); App.pages.widgets.evSel = list.length; App.rerender();
  },
  async evDel(el) {
    const list = App.S.eventWidgets || [], i = Number(el.dataset.i);
    if (!list[i] || !confirm(`Delete "${list[i].name}"? Its OBS link will stop working.`)) return;
    await App.save('eventWidgets', list.filter((_, j) => j !== i)); App.pages.widgets.evSel = Math.max(0, i - 1);
    api.emit('events', { type: 'config' }); App.rerender();
  },
  async evSet(el) { const v = el.dataset.v; await App.save(el.dataset.p, v === 'true' ? true : v === 'false' ? false : v); api.emit('events', { type: 'config' }); App.rerender(); },
  evTest(el) {
    const k = el.dataset.k, u = App.tw.user.name;
    api.emit('events', { type: 'event', ev: { kind: k, user: u, amount: k === 'bits' ? 100 : k === 'raid' ? 25 : 5, months: 6, platform: 'twitch', time: Date.now(), test: true } });
  },
  async evClear() { if (!confirm('Clear the recent events list? Your widgets will show the "nothing yet" text until something new happens.')) return; await App.save('recentEvents', []); api.emit('events', { type: 'config' }); App.toast('Recent events cleared.'); },
  linkPlat(el) { App.pages.widgets.linkPlat[el.dataset.k] = el.dataset.v; App.rerender(); },
  async alertSound(el) { const r = await api.pickMedia('sound'); if (!r) return; if (r.error) return App.toast(r.error, true); await App.save(`alerts.${el.dataset.k}.sound`, r.name); App.rerender(); },
  async alertSoundClear(el) { await App.save(`alerts.${el.dataset.k}.sound`, ''); App.rerender(); },
  alertTest(el) {
    const u = App.tw.user.name;
    App.fireAlert({ kind: el.dataset.k, platform: el.dataset.platform || 'twitch', user: u, amount: el.dataset.k === 'raid' ? 25 : el.dataset.k === 'bits' ? 100 : 5, months: 6, reward: 'Hydrate!', input: '' }, true);
  },
  async cardAdd() { await App.save('packs.cards', [...App.S.packs.cards, { id: uid(), name: 'New card', rarity: 'common', image: '' }]); App.rerender(); },
  async cardDel(el) { await App.save('packs.cards', App.S.packs.cards.filter((_, i) => i !== Number(el.dataset.i))); App.rerender(); },
  async cardImg(el) { const r = await api.pickMedia('image'); if (!r) return; if (r.error) return App.toast(r.error, true); await App.save(`packs.cards.${el.dataset.i}.image`, r.name); api.emit('packs', { type: 'config' }); App.rerender(); },
  packTest() { App.openPackFor(App.tw.user.name, App.tw.user.login, true); }
});

// ====================== DISCORD ======================
App.pages.discord = {
  render() {
    const d = App.S.discord;
    return `<div class="head"><div><h1>Discord</h1><div class="sub">Posts go out through a Discord webhook. No bot to set up.</div></div></div>
    <section class="card"><div class="row" style="align-items:flex-end">
      <label class="f" style="flex:1 1 360px">Webhook link<input class="i" type="password" data-bind="discord.webhook" value="${esc(d.webhook)}" placeholder="https://discord.com/api/webhooks/…" autocomplete="off"></label>
      <button class="btn fill" data-act="dcTest">Send test post</button>
      <a href="#" data-act="open" data-url="https://support.discord.com/hc/en-us/articles/228383668">How do I get a webhook link?</a></div>
      <div class="small ${d.webhook ? 'ok' : 'warn'}" id="dcState">${d.webhook ? '● Webhook saved' : '● Paste a webhook link to connect'}</div></section>
    <div class="row">
      <section class="card grow1"><h2>Going-live post</h2>
        ${chk('discord.goLiveEnabled', d.goLiveEnabled, 'Post automatically when I go live')}
        <div class="g2">${sel('discord.ping', d.ping, 'Ping', [['@everyone', '@everyone'], ['@here', '@here'], ['role', 'A role…'], ['none', 'No ping']])}
          ${sel('discord.delayMin', d.delayMin, 'Wait before posting', [[0, 'Right away'], [1, '1 minute'], [2, '2 minutes'], [3, '3 minutes'], [5, '5 minutes']])}</div>
        ${d.ping === 'role' ? inp('discord.roleId', d.roleId || '', 'Role ID (Discord: Server Settings › Roles › right-click › Copy Role ID)') : ''}
        <label class="f">Message<textarea class="i" id="dcMsg" data-bind="discord.message" data-live maxlength="1500">${esc(d.message)}</textarea></label>
        <div class="chips">${['{channel}', '{title}', '{game}', '{link}'].map(v => `<button class="var" data-act="insVar" data-v="${v}" data-to="dcMsg">${v}</button>`).join('')}</div>
        ${chk('discord.showPreview', d.showPreview, 'Show a live preview image')}${chk('discord.editOnEnd', d.editOnEnd, 'Edit the post to say "ended" when I go offline')}
        <div class="btns"><span class="muted">Card color</span>${SWATCHES.map(c => `<button class="swatch ${d.embedColor === c ? 'on' : ''}" style="background:${c}" data-act="dcColor" data-c="${c}" aria-label="Color ${c}"></button>`).join('')}</div>
        <div class="btns"><button class="btn primary" data-act="dcPostNow">Post going-live now</button></div></section>
      <section class="col grow1"><div class="muted">Preview</div><div id="dcPreview">${this.preview()}</div></section>
    </div>`;
  },
  preview() {
    const d = App.S.discord, st = App.tw.stream, u = App.tw.user;
    const vars = { channel: u.name, title: st.title || '[Your stream title]', game: st.game || '[Category]', link: 'https://twitch.tv/' + u.login };
    const ping = d.ping === 'none' ? '' : d.ping === 'role' ? '@role' : d.ping;
    return `<div class="card"><div class="small"><b>${esc(App.cfg.appName)}</b> <span class="muted">Today</span></div>
      <div>${ping ? `<span class="var">${esc(ping)}</span> ` : ''}${esc(fill(d.message, vars))}</div>
      <div class="card" style="border-top:4px solid ${esc(d.embedColor)};background:var(--side)"><b style="color:#7FB7FF">${esc(vars.title)}</b><div class="muted">Playing ${esc(vars.game)}</div>
      ${d.showPreview ? '<div class="preview-frame" style="display:flex;align-items:center;justify-content:center;color:var(--soft)">Live preview image</div>' : ''}<div class="small" style="color:#7FB7FF">twitch.tv/${esc(u.login)}</div></div></div>`;
  },
  onBind(key, v, type) {
    if (key === 'discord.ping' && type === 'change') return App.rerender();
    const p = $('#dcPreview'); if (p) p.innerHTML = this.preview();
    if (key === 'discord.webhook') api.discordValid(v).then(ok => { const s = $('#dcState'); if (s) { s.className = 'small ' + (ok ? 'ok' : 'bad'); s.textContent = ok ? '● Webhook saved' : '● That is not a Discord webhook link'; } });
  }
};
Object.assign(App.actions, {
  async dcColor(el) { await App.save('discord.embedColor', el.dataset.c); App.rerender(); },
  async dcTest() {
    const d = App.S.discord;
    const r = await api.discordPost({ webhook: d.webhook, payload: { content: `✅ ${App.cfg.appName} is connected to this channel.`, allowed_mentions: { parse: [] } } });
    App.toast(r.ok ? 'Test post sent. Check your Discord channel.' : 'Discord said no: ' + ((r.data && r.data.message) || r.error || r.status), !r.ok);
  },
  async dcPostNow() { await App.postGoLive(); App.toast('Going-live post sent.'); }
});

// ====================== SCHEDULE ======================
App.pages.schedule = {
  render() {
    const s = App.S.schedule;
    return `<div class="head"><div><h1>Schedule</h1><div class="sub">Plan your week, then post it as an image to Discord.</div></div>
      <div class="btns"><button class="btn" data-act="schDownload">Download PNG</button><button class="btn primary" data-act="schPost">Post to Discord</button></div></div>
    <div class="row">
      <section class="card grow1" aria-label="This week"><h2>Week of ${esc(this.weekOf())}</h2>
        ${s.days.map((d, i) => `<div class="item"><b style="width:40px">${d.day}</b>
          <label class="chk"><input type="checkbox" data-bind="schedule.days.${i}.on" ${d.on ? 'checked' : ''} aria-label="Streaming ${d.day}"></label>
          <input class="i" style="width:110px" data-bind="schedule.days.${i}.time" data-live value="${esc(d.time)}" placeholder="7:00 PM" aria-label="${d.day} time" ${d.on ? '' : 'disabled'}>
          <input class="i" style="flex:1" data-bind="schedule.days.${i}.what" data-live value="${esc(d.what)}" placeholder="${d.on ? 'Game or plan' : 'Rest day'}" aria-label="${d.day} plan" ${d.on ? '' : 'disabled'}></div>`).join('')}
        <div class="g2">${inp('schedule.timezone', s.timezone, 'Time zone label', 'data-live')}<label class="f">Message with the post<input class="i" data-bind="schedule.postText" value="${esc(s.postText || "Here's my schedule for the week!")}"></label></div>
        <div class="muted">Syncing to Twitch's schedule tab is coming in a later beta.</div></section>
      <section class="col grow1"><canvas class="sched" id="schCanvas" width="1080" height="1080" aria-label="Schedule image preview"></canvas>
        <div class="btns"><span class="muted">Look</span>${['bold', 'minimal'].map(l => `<button class="chip ${s.look === l ? 'on' : ''}" data-act="schLook" data-l="${l}">${l[0].toUpperCase() + l.slice(1)}</button>`).join('')}</div>
        <div class="btns"><span class="muted">Accent</span>${SWATCHES.map(c => `<button class="swatch ${s.accent === c ? 'on' : ''}" style="background:${c}" data-act="schAccent" data-c="${c}" aria-label="Accent ${c}"></button>`).join('')}</div></section>
    </div>`;
  },
  weekOf() { const d = new Date(); const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); return d.toLocaleDateString([], { month: 'long', day: 'numeric' }); },
  draw() {
    const cv = $('#schCanvas'); if (!cv) return;
    const s = App.S.schedule, u = App.tw.user, x = cv.getContext('2d');
    const bold = s.look !== 'minimal';
    x.fillStyle = bold ? '#12141A' : '#F7F7F5'; x.fillRect(0, 0, 1080, 1080);
    const text = bold ? '#ECEDEF' : '#16181D', soft = bold ? '#A0A4AE' : '#5B6070';
    x.fillStyle = s.accent; x.font = '600 34px "Segoe UI", Arial'; x.fillText(String(u.name).toUpperCase(), 80, 130);
    x.fillStyle = text; x.font = '800 92px "Segoe UI", Arial'; x.fillText('Stream schedule', 76, 230);
    x.fillStyle = soft; x.font = '400 34px "Segoe UI", Arial'; x.fillText(`Week of ${this.weekOf()} · times in ${s.timezone}`, 80, 290);
    s.days.forEach((d, i) => {
      const y = 350 + i * 88;
      x.fillStyle = d.on ? (bold ? '#1A2422' : '#E9F7F4') : (bold ? '#171920' : '#EEEEEC');
      if (d.on && !bold) x.fillStyle = '#EAF0FF';
      x.beginPath(); x.roundRect(70, y, 940, 72, 14); x.fill();
      x.fillStyle = d.on ? s.accent : soft; x.font = '700 34px "Segoe UI", Arial'; x.fillText(d.day, 100, y + 48);
      x.fillStyle = d.on ? text : soft; x.font = '600 34px "Segoe UI", Arial'; x.fillText(d.on ? (d.time || 'TBA') : 'Off', 220, y + 48);
      x.fillStyle = d.on ? text : soft; x.font = '400 32px "Segoe UI", Arial';
      let w = d.on ? (d.what || '') : 'Rest day'; while (x.measureText(w).width > 560 && w.length) w = w.slice(0, -1);
      x.fillText(w !== (d.what || '') && d.on ? w + '…' : w, 430, y + 48);
    });
    x.fillStyle = soft; x.font = '400 30px "Segoe UI", Arial'; x.fillText('twitch.tv/' + u.login, 80, 1020);
  },
  png() { return $('#schCanvas').toDataURL('image/png').split(',')[1]; },
  mount() { this.draw(); },
  onBind(key, v, type) { if (/\.on$/.test(key) && type === 'change') { App.rerender(); return; } this.draw(); }
};
Object.assign(App.actions, {
  async schLook(el) { await App.save('schedule.look', el.dataset.l); App.rerender(); },
  async schAccent(el) { await App.save('schedule.accent', el.dataset.c); App.rerender(); },
  async schDownload() { if (await api.savePng(App.pages.schedule.png(), 'stream-schedule.png')) App.toast('Saved.'); },
  async schPost() {
    const d = App.S.discord;
    if (!d.webhook) return App.toast('Add your Discord webhook on the Discord page first.', true);
    const r = await api.discordPost({ webhook: d.webhook, payload: { content: App.S.schedule.postText || "Here's my schedule for the week!", allowed_mentions: { parse: [] } }, png: App.pages.schedule.png(), fileName: 'stream-schedule.png' });
    App.toast(r.ok ? 'Schedule posted to Discord.' : 'Discord said no: ' + ((r.data && r.data.message) || r.error || r.status), !r.ok);
  }
});

// ====================== GIVEAWAYS ======================
const gaIcon = (pf) => (PF_ICON[pf] || PF_ICON.twitch);
App.pages.giveaways = {
  shown: null, rolling: false,
  g() { return App.S.giveaway; },
  entriesHtml() {
    const g = this.g(), list = g.entries || [];
    if (!list.length) return `<div class="empty">${g.open ? `Waiting for chat to type <b>${esc(g.keyword)}</b>…` : 'No entries yet. Open entries to start.'}</div>`;
    const won = new Set((g.winners || []).filter(w => w.round === g.round).map(w => w.key));
    return list.slice().reverse().map(e => `<div class="item ga-entry${won.has(e.key) ? ' won' : ''}">${gaIcon(e.platform)}<span class="grow">${esc(e.name)}${won.has(e.key) ? ' <span class="tag gold-tag">WON</span>' : ''}</span>
      <button class="icon-x" data-act="gaRemove" data-key="${esc(e.key)}" title="Remove ${esc(e.name)}" aria-label="Remove ${esc(e.name)}">✕</button></div>`).join('');
  },
  winnerHtml() {
    const w = this.shown;
    if (!w) return `<div class="ga-stage idle"><div class="muted">The winner shows here.</div></div>`;
    const said = App.chat.filter(m => m.time >= w.time && (m.platform || 'twitch') === w.platform && String(m.login).toLowerCase() === String(w.login).toLowerCase());
    return `<div class="ga-stage"><div class="ga-label">WINNER</div><div class="ga-name">${gaIcon(w.platform)}${esc(w.name)}</div>
      <div class="muted">Picked at ${new Date(w.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${w.platform === 'kick' ? ' · on Kick' : ''}</div></div>
      <h3 class="small" style="margin:14px 0 6px">What they've said since</h3>
      <div class="chatbox ga-said" id="gaSaid">${said.length ? said.map(m => App.chatLine(m)).join('') : '<div class="muted small">Nothing yet. Great for checking they\'re still here.</div>'}</div>`;
  },
  pastHtml() {
    const ws = (this.g().winners || []).slice(0, 10);
    if (!ws.length) return '<div class="empty">No winners yet.</div>';
    return ws.map(w => `<div class="item">${gaIcon(w.platform)}<div class="grow"><div class="small"><b>${esc(w.name)}</b></div><div class="muted">${esc(w.keyword || '')} · ${new Date(w.time).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</div></div></div>`).join('');
  },
  render() {
    const g = this.g(), n = (g.entries || []).length, left = GiveawayKit.pool(g).length;
    const status = g.open ? `<span class="pill ok"><span class="dot" style="background:var(--accent)"></span>Open · chat types <b>${esc(g.keyword)}</b></span>` : '<span class="pill">Entries closed</span>';
    return `<div class="head"><div><h1>Giveaways</h1><div class="sub">Pick a word. Everyone who types it in Twitch or Kick chat is entered. Then pick a random winner.</div></div>${status}</div>
    <div class="row">
      <div class="col grow1">
        <section class="card"><h2>Setup</h2>
          ${inp('giveaway.keyword', g.keyword, 'Word to enter', 'maxlength="40" placeholder="!enter" ' + (g.open ? 'disabled title="Close entries to change the word"' : ''))}
          ${sel('giveaway.who', g.who, 'Who can enter', [['everyone', 'Everyone'], ['subs', 'Subscribers only']])}
          ${chk('giveaway.announce', g.announce !== false, 'Announce in Twitch chat (open, close and winner)')}
          ${chk('giveaway.removeWinners', g.removeWinners !== false, "Winners can't win again in the same giveaway")}
          <div class="btns">${g.open ? '<button class="btn primary" data-act="gaClose">Close entries</button>' : `<button class="btn primary" data-act="gaOpen">${n ? 'Reopen entries' : 'Open entries'}</button>`}
          <button class="btn danger" data-act="gaClear" ${n ? '' : 'disabled'}>Start over</button></div>
          <div class="muted">One entry per person. You can't enter your own giveaway.</div></section>
        <section class="card"><div class="card-head"><h2>Past winners</h2>${(g.winners || []).length ? '<a href="#" class="small" data-act="gaClearWinners">Clear</a>' : ''}</div><div class="list" id="gaPast">${this.pastHtml()}</div></section>
      </div>
      <section class="card grow1" aria-label="Entries"><div class="card-head"><h2>Entries <span class="muted" id="gaCount">${n}</span></h2></div>
        <div class="list ga-list" id="gaList">${this.entriesHtml()}</div></section>
      <section class="card grow1" aria-label="Winner"><div class="card-head"><h2>Winner</h2><span class="muted small" id="gaLeft">${left} in the running</span></div>
        <button class="btn primary ga-pick" data-act="gaPick" ${left && !this.rolling ? '' : 'disabled'}>${this.shown ? 'Pick again' : 'Pick winner'}</button>
        <div id="gaWinner">${this.winnerHtml()}</div></section>
    </div>`;
  },
  refreshCounts() {
    const g = this.g(), set = (id, v) => { const el = document.getElementById(id); if (el) el.innerHTML = v; };
    set('gaCount', String((g.entries || []).length)); set('gaList', this.entriesHtml());
    const left = GiveawayKit.pool(g).length; set('gaLeft', `${left} in the running`);
    const b = document.querySelector('.ga-pick'); if (b) b.disabled = !left || this.rolling;
  },
  onEntry() { this.refreshCounts(); },
  onChat(m) {
    const w = this.shown;
    if (!w || this.rolling || (m.platform || 'twitch') !== w.platform || String(m.login).toLowerCase() !== String(w.login).toLowerCase()) return;
    const box = document.getElementById('gaSaid'); if (!box) return;
    if (box.querySelector('.muted')) box.innerHTML = '';
    appendChat('gaSaid', App.chatLine(m));
  }
};

Object.assign(App.actions, {
  retryLogin() { clearInterval(App.loginRetry); App.tryLogin(App.clientId()); },
  async logSave(el) {
    if (!api.logSave) return;
    const r = await api.logSave(el.dataset.name);
    if (!r) return;
    if (r.error) return this.toast(r.error, true);
    this.toast('Log saved. Send that file to get help.');
  },
  logOpen() { if (api.logOpen) api.logOpen(); },
  async reloadEmotes() { await this.loadEmotes(); this.toast('Emotes reloaded.'); },
  async gaOpen() {
    const g = App.S.giveaway, kw = String(g.keyword || '').trim();
    if (!kw) return this.toast('Type the word people should enter with first.', true);
    if (!(g.entries || []).length) { g.round = (g.round || 0) + 1; App.pages.giveaways.shown = null; }
    g.keyword = kw; g.open = true; await this.save('giveaway', g);
    if (g.announce !== false) this.sayAsBot(`Giveaway is open! Type ${kw} in chat to enter.${g.who === 'subs' ? ' (Subscribers only)' : ''}`);
    this.rerender();
  },
  async gaClose() {
    const g = App.S.giveaway; g.open = false; await this.save('giveaway', g);
    if (g.announce !== false) this.sayAsBot(`Entries are closed! ${g.entries.length} ${g.entries.length === 1 ? 'person' : 'people'} entered. Good luck!`);
    this.rerender();
  },
  async gaClear() {
    const g = App.S.giveaway;
    if (!confirm(`Start over? This removes all ${g.entries.length} entries and closes entries.`)) return;
    g.entries = []; g.open = false; g.round = (g.round || 0) + 1; App.pages.giveaways.shown = null;
    await this.save('giveaway', g); this.rerender();
  },
  async gaRemove(el) {
    const g = App.S.giveaway; g.entries = g.entries.filter(e => e.key !== el.dataset.key);
    await this.save('giveaway', g); App.pages.giveaways.refreshCounts();
  },
  async gaClearWinners() { const g = App.S.giveaway; g.winners = []; await this.save('giveaway', g); this.rerender(); },
  async gaPick() {
    const P = App.pages.giveaways, g = App.S.giveaway, pool = GiveawayKit.pool(g);
    if (!pool.length || P.rolling) return;
    const w = GiveawayKit.pick(g);
    await this.save('giveaway', g);
    P.rolling = true; P.refreshCounts();
    const stage = document.getElementById('gaWinner');
    const quick = matchMedia('(prefers-reduced-motion: reduce)').matches || pool.length < 2;
    const finish = () => {
      P.rolling = false; P.shown = w; this.rerender();
      if (g.announce !== false) this.sayAsBot(`🎉 Congratulations @${w.name}, you won the giveaway!${w.platform === 'kick' ? ' (on Kick)' : ''}`);
    };
    if (quick || !stage) return finish();
    let i = 0;
    const spin = () => {
      const e = pool[Math.floor(Math.random() * pool.length)];
      stage.innerHTML = `<div class="ga-stage rolling"><div class="ga-label">PICKING…</div><div class="ga-name">${gaIcon(e.platform)}${esc(e.name)}</div></div>`;
      i++;
      if (i < 26) setTimeout(spin, 40 + i * 6); else setTimeout(finish, 250);
    };
    spin();
  }
});

// ====================== SETTINGS ======================
App.pages.settings = {
  render() {
    const S = App.S, u = App.tw.user, up = App.update, ap = S.appearance || {};
    const t = { ...(THEMES[ap.theme] || THEMES.hearth), ...(ap.custom || {}) };
    const readable = contrast(t.text, t.bg) >= 4.5 && contrast(t.soft, t.panel) >= 3;
    const colorField = (k, l) => `<label class="item" style="gap:10px"><input type="color" data-act-color="${k}" value="${esc(t[k])}">${l}</label>`;
    return `<div class="head"><div><h1>Settings</h1><div class="sub">Accounts, OBS, look and updates.</div></div></div>
    <div class="row"><div class="col grow1">
      <section class="card"><h2>Accounts</h2>
        <div class="item"><div class="grow"><b>Twitch</b><div class="small ok">● ${esc(u.name)}</div></div><button class="btn" data-act="logout">Log out</button></div>
        <div class="item"><div class="grow"><b>Twitch Client ID</b><div class="muted"><code>${esc(App.clientId().slice(0, 6))}…</code></div></div><button class="btn" data-act="changeClientIdSettings">Change</button></div>
        <div id="kickBox">${this.kickHtml()}</div>
        <div class="item"><div class="grow"><b>Discord</b><div class="small ${S.discord.webhook ? 'ok' : 'muted'}">${S.discord.webhook ? '● Webhook linked' : 'Not linked'}</div></div><a href="#" data-page="discord">Manage</a></div></section>
      <section class="card gold"><div class="card-head"><h2 class="warn">Pro</h2><span class="small">Free for all testers</span></div>
        <div class="muted">Pro becomes a subscription at full release. It unlocks everything in the Pro section of the menu. Testers have it all unlocked for now.</div></section>
      <section class="card" id="update"><h2>App</h2>
        ${up ? `<div class="card accent"><div class="card-head"><b class="ok">Update available</b><span class="muted">You have ${esc(App.cfg.version)} · new is ${esc(up.version)}</span></div>
          ${up.notes ? `<div class="small" style="white-space:pre-wrap;max-height:160px;overflow:auto">${esc(up.notes)}</div>` : ''}
          <div class="muted">${App.tw.stream.live ? 'You are live. Update after your stream.' : 'Download, close this app, then run the installer. Your settings stay.'}</div>
          <div class="btns"><button class="btn primary" data-act="downloadUpdate">Download update</button></div></div>` : ''}
        <div class="item"><div class="grow">Version ${esc(App.cfg.version)}</div><button class="btn fill sm" data-act="checkUpdate">Check for updates</button></div></section>
      <section class="card"><h2>Backup & help</h2><div class="btns"><button class="btn fill" data-act="exportData">Export settings</button><button class="btn fill" data-act="importData">Import settings</button></div>
        <div class="muted">Exports never include your Twitch login.</div></section>
      <section class="card" id="logsCard"><h2>Logs &amp; troubleshooting</h2>
        <div class="muted" style="margin-bottom:8px">Hearth Live keeps a log of each session: when chat connects, drops, times out and reconnects, alerts and events, and chat itself. If something goes wrong, save the log and send it to us.</div>
        <div class="btns"><button class="btn primary" data-act="logSave">Save this session's log</button><button class="btn fill" data-act="logOpen">Open logs folder</button></div>
        ${chk('settings.logChat', S.settings.logChat !== false, 'Include chat messages in the log')}
        <div id="logList" class="list"></div>
        <div class="muted">Logs stay on your PC. The newest 30 sessions are kept. They never include your Twitch login.</div></section>
    </div><div class="col grow1">
      <section class="card"><h2>OBS overlays</h2>
        <div class="g2" style="align-items:end"><label class="f">Overlay port<input class="i" type="number" min="1024" max="65535" id="portIn" value="${S.settings.overlayPort}"></label><button class="btn fill" data-act="applyPort">Apply</button></div>
        <div class="small ${App.overlay.error ? 'bad' : 'ok'}">${App.overlay.error ? esc(App.overlay.error) : '● Running at ' + esc(App.overlay.base)}</div>
        <div class="muted">If you change the port, update the links in OBS too.</div></section>
      <section class="card"><h2>Alerts & sound</h2>
        <label class="f">Master volume<input type="range" min="0" max="1" step="0.05" data-bind="settings.masterVolume" value="${S.settings.masterVolume}"></label>
        ${chk('settings.onlyAlertWhenLive', S.settings.onlyAlertWhenLive, "Only show alerts while I'm live")}
        <div class="muted">Alerts always queue so they never overlap.</div></section>
      <section class="card gold"><div class="card-head"><h2 class="warn">Appearance</h2><span class="tag pro">PRO</span></div>
        <div class="muted">Themes and custom app colors moved to the Pro section.</div><div class="btns"><a href="#" class="btn" data-page="pro-appearance">Open Appearance</a></div></section>
    </div></div>`;
  },
  kickHtml() {
    const k = App.S.kick || {}, kc = App.kick;
    if (k.chatroomId) {
      const st = kc ? kc.state : 'off';
      return `<div class="item"><div class="grow"><b>Kick <span class="tag" style="color:#0E0F13;background:#53FC18">BETA</span></b>
        <div class="small ${st === 'connected' ? 'ok' : 'warn'}">● ${esc(k.name || k.slug)} · ${esc(st)}</div>
        ${st !== 'connected' && kc && kc.lastProblem ? `<div class="small bad">${esc(kc.lastProblem)}</div>` : ''}
        <div class="muted">Chat and sub, gift and host alerts. Replies on Kick come later.</div></div>
        <button class="btn" data-act="kickDisconnect">Disconnect</button></div>`;
    }
    return `<div class="item" style="flex-direction:column;align-items:stretch"><b>Kick <span class="tag" style="color:#0E0F13;background:#53FC18">BETA</span></b>
      <div class="muted">Show your Kick chat next to Twitch, plus Kick sub, gift and host alerts. No Kick login needed.</div>
      <div class="sendrow"><input class="i" id="kickName" placeholder="Your Kick username" data-enter="kickConnect" autocomplete="off"><button class="btn primary" data-act="kickConnect" id="kickBtn">Connect</button></div>
      <details><summary class="muted" style="cursor:pointer">Advanced: enter the chatroom ID by hand</summary>
        <div class="muted" style="margin:6px 0">Open kick.com/api/v2/channels/YOURNAME in your browser and find <code>"chatroom":{"id":</code> and the top-level <code>"id"</code>.</div>
        <div class="g3"><input class="i" id="kickRoom" placeholder="Chatroom ID" inputmode="numeric"><input class="i" id="kickChan" placeholder="Channel ID" inputmode="numeric"><button class="btn" data-act="kickManual">Use these</button></div></details></div>`;
  },
  onKick() { const el = $('#kickBox'); if (el) el.innerHTML = this.kickHtml(); },
  async mount() {
    const el = document.getElementById('logList');
    if (!el || !api.logInfo) return;
    const info = await api.logInfo().catch(() => null);
    if (!info || !info.sessions || !info.sessions.length) return;
    const when = (n) => { const m = n.match(/session-(\d{4})-(\d\d)-(\d\d)-(\d\d)-(\d\d)/); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : n; };
    el.innerHTML = '<h3 class="small" style="margin:12px 0 4px">Recent sessions</h3>' + info.sessions.slice(0, 6).map((x, i) => `<div class="item"><div class="grow"><b>${esc(when(x.name))}</b>${i === 0 ? ' <span class="muted">· this session</span>' : ''}<div class="muted">${x.size > 1048576 ? (x.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(x.size / 1024)) + ' KB'}</div></div><button class="btn sm fill" data-act="logSave" data-name="${esc(x.name)}">Save</button></div>`).join('');
  }
};
Object.assign(App.actions, {
  async theme(el) { await App.save('appearance', { theme: el.dataset.t, custom: null }); App.applyTheme(); App.rerender(); },
  async themeReset() { await App.save('appearance', { theme: 'hearth', custom: null }); App.applyTheme(); App.rerender(); },
  async applyPort() {
    const p = Number($('#portIn').value);
    if (!(p >= 1024 && p <= 65535)) return App.toast('Pick a port between 1024 and 65535.', true);
    await App.save('settings.overlayPort', p);
    const r = await api.overlayRestart();
    App.overlay = await api.overlayInfo();
    App.toast(r.error ? r.error : 'Overlay server moved to port ' + p + '. Update your OBS links.', !!r.error);
    App.rerender();
  },
  async exportData() { if (await api.exportData()) App.toast('Settings exported.'); },
  async importData() { if (await api.importData()) location.reload(); },
  async kickConnect() {
    const name = ($('#kickName') || {}).value || '';
    if (!name.trim()) return App.toast('Type your Kick username first.', true);
    const btn = $('#kickBtn'); if (btn) { btn.disabled = true; btn.textContent = 'Finding…'; }
    const r = await api.kickLookup(name.trim());
    if (btn) { btn.disabled = false; btn.textContent = 'Connect'; }
    if (r.error) return App.toast(r.error, true);
    await App.save('kick', { slug: r.slug, name: r.name, chatroomId: r.chatroomId, channelId: r.channelId });
    App.kick.connect(App.S.kick);
    App.toast('Kick connected: ' + r.name);
    App.rerender();
  },
  async kickManual() {
    const room = Number($('#kickRoom').value), chan = Number($('#kickChan').value) || 0;
    const name = (($('#kickName') || {}).value || '').trim();
    if (!(room > 0)) return App.toast('Enter the chatroom ID (a number).', true);
    await App.save('kick', { slug: name.toLowerCase(), name: name || 'Kick', chatroomId: room, channelId: chan });
    App.kick.connect(App.S.kick);
    App.rerender();
  },
  async kickDisconnect() {
    App.kick.disconnect();
    if (api.kickStop) api.kickStop();
    await App.save('kick', { slug: '', name: '', chatroomId: 0, channelId: 0 });
    App.rerender();
  },
  async changeClientIdSettings() { if (confirm('Changing the Client ID logs you out. Continue?')) { await App.tw.logout(); App.renderSetup(); } }
});

// ====================== PRO › TEXT TO SPEECH ======================
const ttsVoiceOpts = (withDefault) => [...(withDefault ? [['', 'Same as the main voice']] : []), ...TtsKit.VOICES.map(([id, n, d]) => [id, `${n} · ${d}`])];
const TTS_STATE = { waiting: 'Waiting (paused)', queued: 'In line', making: 'Making the voice…', sent: 'Sent to OBS', playing: '🔊 Reading now' };
App.pages['pro-tts'] = {
  testText: 'Thanks for hanging out in the stream, chat!', testVoice: '', creating: false,
  render() {
    const T = TtsKit.settings(App.S.tts), tp = 'tts';
    const head = `<div class="head"><div><h1>Text to Speech (TTS) <span class="tag pro">PRO</span></h1><div class="sub">Viewers' messages read out loud on stream with natural HD voices. Use it with channel points, a chat command, and your alerts.</div></div>
      <label class="chk big"><input type="checkbox" data-bind="tts.enabled" ${T.enabled !== false ? 'checked' : ''}><b>${T.enabled !== false ? 'On' : 'Off'}</b></label></div>`;
    if (!App.isPro()) return head + proLocked('Text to Speech');
    const num = (k, v, l, extra = '') => `<label class="f">${l}<input class="i" type="number" min="0" data-bind="${tp}.${k}" value="${esc(v)}" ${extra}></label>`;
    const C = T.command, A = T.alerts;
    const linked = Object.entries(App.S.rewardLinks || {}).filter(([, l]) => l.action === 'tts').map(([id]) => ((App.pages.points.rewards || []).find(r => r.id === id) || {}).title || null);
    const pointsName = (App.S.points && App.S.points.name) || 'Hearth Points';
    return head + proBanner() + `<section class="card accent" id="ttsEngine">${this.engineHtml()}</section>
    <div class="row">
      <section class="card grow1"><h2>Voice</h2>
        ${sel(tp + '.voice', T.voice, 'Main voice', ttsVoiceOpts(false))}
        <div class="g2"><label class="f">Speed (${Number(T.speed).toFixed(2)}×)<input type="range" min="0.7" max="1.5" step="0.05" data-bind="${tp}.speed" data-live value="${T.speed}"></label>
          <label class="f">Volume (${Math.round(T.volume * 100)}%)<input type="range" min="0" max="1" step="0.05" data-bind="${tp}.volume" data-live value="${T.volume}"></label></div>
        ${inp(tp + '.say', T.say, 'How messages are read', 'placeholder="{user} says: {message}"')}
        <div class="muted" style="margin:-4px 0 8px">Use {user} and {message}. Leave out {user} to read only the message.</div>
        ${chk(tp + '.showText', T.showText !== false, 'Show the message on screen while it\'s read')}
        <div class="muted" style="margin-top:6px">TTS plays through your <b>Alerts</b> OBS source (Widgets › Alerts & chat), after any alert that's already showing. No extra OBS source needed.</div>
      </section>
      <section class="card grow1" id="ttsQueue">${this.queueHtml()}</section>
    </div>
    <div class="row">
      <section class="card grow1"><div class="card-head"><h2>Chat command</h2>${chk(tp + '.command.enabled', C.enabled, 'On')}</div>
        <div class="muted" style="margin-bottom:8px">Viewers type the command and their message, like <code>${esc(C.name || '!tts')} hello chat</code>.</div>
        <div class="g2">${inp(tp + '.command.name', C.name, 'Command', 'maxlength="24"')}${sel(tp + '.command.who', C.who, 'Who can use it', [['everyone', 'Everyone'], ['subs', 'Subscribers, VIPs and mods'], ['vips', 'VIPs and mods'], ['mods', 'Mods only']])}
          ${num('command.cooldown', C.cooldown, 'Cooldown per viewer (seconds)')}${num('command.cost', C.cost, `Cost in ${esc(pointsName)}`)}</div>
        <div class="muted" style="margin:-4px 0 8px">${App.pointsOn() ? `0 makes it free. Viewers earn ${esc(pointsName)} on the <a href="#" data-page="pro-points">${esc(pointsName)}</a> page.` : `Turn on <a href="#" data-page="pro-points">Hearth Points</a> to charge points for it. Until then it's free.`} Mods and you never wait or pay.</div>
        <div class="g2">${chk(tp + '.command.twitch', C.twitch !== false, PF_ICON.twitch + 'Works in Twitch chat')}${chk(tp + '.command.kick', C.kick !== false, PF_ICON.kick + 'Works in Kick chat')}</div>
        ${sel(tp + '.command.voice', C.voice, 'Voice', ttsVoiceOpts(true))}
        ${inp(tp + '.skipCommand', T.skipCommand, 'Skip command for mods', 'maxlength="24" placeholder="!skiptts"')}
        ${this.clashes(T).map(t => `<div class="warn small" style="margin-top:6px">⚠ ${esc(t)}</div>`).join('')}
      </section>
      <section class="card grow1"><h2>Channel points</h2>
        <div class="muted" style="margin-bottom:8px">Viewers redeem a reward and type their message. It's read out loud and marked done. Messages the filter blocks wait in your redeem queue so you can refund them.</div>
        ${linked.length ? `<div class="col" style="gap:6px;margin-bottom:8px">${linked.map(t => `<div class="item"><span class="dot" style="background:var(--accent)"></span><div class="grow small"><b>${esc(t || 'A reward')}</b> reads messages out loud</div></div>`).join('')}</div>` : '<div class="empty" style="margin-bottom:8px">No reward reads messages yet.</div>'}
        <div class="g2"><label class="f">Cost<input class="i" type="number" min="1" id="ttsRwCost" value="500"></label><div class="f" style="justify-content:flex-end"><button class="btn primary" data-act="ttsCreateReward" ${this.creating ? 'disabled' : ''}>${this.creating ? 'Creating…' : 'Create a TTS reward on Twitch'}</button></div></div>
        <div class="muted" style="margin:6px 0 8px">Or link a reward you already have: <a href="#" data-page="points">Channel points</a> › pick the reward › When redeemed › <b>Read the message out loud</b>. Needs Twitch Affiliate or Partner.</div>
        ${sel(tp + '.points.voice', T.points.voice, 'Voice', ttsVoiceOpts(true))}
      </section>
    </div>
    <div class="row">
      <section class="card grow1"><h2>Read alerts out loud</h2>
        <div class="muted" style="margin-bottom:8px">Reads after the alert's sound, while the alert is on screen. The alert also has to be on in <a href="#" data-page="widgets">Widgets</a>.</div>
        <div class="g2">${TtsKit.ALERT_KINDS.map(([k, l]) => chk(`${tp}.alerts.${k}`, !!A[k], l)).join('')}</div>
        <div class="g2">${sel(tp + '.alerts.read', A.read, 'What to read', [['message', 'Only the viewer\'s message'], ['both', 'The alert text and their message']])}${num('alerts.minBits', A.minBits, 'Read cheer messages from (bits)')}</div>
        <div class="muted" style="margin:-4px 0 8px">Messages come from resubs, cheers and redeems. Follows, gift subs and raids have no message, so they're only read with “The alert text and their message”.</div>
        ${sel(tp + '.alerts.voice', A.voice, 'Voice', ttsVoiceOpts(true))}
      </section>
      <section class="card grow1"><h2>Safety filter</h2>
        <div class="muted" style="margin-bottom:8px">Every message goes through this before it's read: commands, channel points and alerts.</div>
        <div class="g2">${num('maxChars', T.maxChars, 'Longest message (characters)', 'min="20" max="500"')}${num('maxRepeat', T.maxRepeat, 'Same letter in a row, at most', 'min="1" max="10"')}</div>
        <div class="g2">${chk(tp + '.stripLinks', T.stripLinks, 'Don\'t read links')}${chk(tp + '.stripEmotes', T.stripEmotes, 'Don\'t read emote names')}</div>
        <label class="f">Blocked words<textarea class="i" rows="3" data-bind="${tp}.banned" placeholder="One per line, or split with commas">${esc(T.banned)}</textarea></label>
        ${sel(tp + '.bannedMode', T.bannedMode, 'When a message has a blocked word', [['skip', 'Don\'t read the message'], ['bleep', 'Read it without the word']])}
      </section>
    </div>`;
  },
  // The TTS commands should not also be one of your other commands.
  clashes(T) {
    const out = [], names = [[String(T.command.name || '').toLowerCase(), 'TTS command'], [String(T.skipCommand || '').toLowerCase(), 'Skip command']];
    for (const [n, what] of names) {
      if (!n) continue;
      const c = (App.S.commands || []).find(x => x.enabled !== false && (String(x.name).toLowerCase() === n || (x.aliases || []).some(y => String(y).toLowerCase() === n)));
      if (c) out.push(`Your ${what} ${n} is also a custom command on the Commands page, so both will answer.`);
      const r = (((App.S.points || {}).rewards) || []).find(x => x && x.enabled !== false && String(x.command || '').toLowerCase() === n);
      if (r && App.pointsOn()) out.push(`Your ${what} ${n} is also the "${r.name}" Hearth Points reward, so both will run.`);
    }
    return out;
  },
  engineHtml() {
    const T = TtsKit.settings(App.S.tts), e = App.ttsEngine || {};
    const loading = App.ttsLoading || e.state === 'loading';
    let status;
    if (loading) status = `<div class="card-head"><h2>Getting the HD voices ready…</h2><b>${e.progress || 0}%</b></div><div class="meter"><span style="width:${Math.max(3, e.progress || 0)}%"></span></div><div class="muted">${T.downloaded ? 'Loading them from your PC.' : 'Downloading once (about 90 MB). Keep the app open. Next time they load from your PC in a few seconds.'}</div>`;
    else if (e.state === 'error') status = `<div class="card-head"><h2 class="bad">The voices couldn't start</h2><button class="btn primary" data-act="ttsDownload">Try again</button></div><div class="muted">${esc(e.error || 'Unknown problem')}</div>`;
    else if (!T.downloaded) status = `<div class="card-head"><h2>HD voices</h2><button class="btn primary" data-act="ttsDownload">Download HD voices</button></div><div class="muted">A one-time download of about 90 MB. The voices run on your PC: nothing is sent to a server, and there's no cost per message. TTS starts working once they're downloaded.</div>`;
    else status = `<div class="card-head"><h2>HD voices</h2>${e.state === 'ready' ? '<span class="ok">● Ready</span>' : '<span class="muted">○ Resting. They start for the next message.</span>'}</div>`;
    const ready = T.downloaded && !loading && e.state !== 'error';
    return status + (ready ? `<div class="tts-test"><textarea class="i" id="ttsTestText" rows="2" maxlength="300" aria-label="Text to hear">${esc(this.testText)}</textarea>
      <div class="btns"><select class="i" id="ttsTestVoice" aria-label="Voice">${ttsVoiceOpts(true).map(([v, l]) => `<option value="${v}" ${v === this.testVoice ? 'selected' : ''}>${esc(v ? l : 'Main voice')}</option>`).join('')}</select>
      <button class="btn fill" data-act="ttsTest" data-where="here">▶ Play here</button><button class="btn primary" data-act="ttsTest" data-where="stream">Send to stream</button></div></div>` : '');
  },
  queueHtml() {
    const T = TtsKit.settings(App.S.tts), q = App.ttsQueue;
    return `<div class="card-head"><h2>Queue · ${q.length}</h2><div class="btns">
      <button class="btn sm ${T.paused ? 'gold' : ''}" data-act="ttsPause">${T.paused ? '▶ Resume' : '❚❚ Pause'}</button>
      <button class="btn sm" data-act="ttsSkip">Skip current</button><button class="btn sm bad-soft" data-act="ttsClear">Clear</button></div></div>
      ${T.paused ? '<div class="warn small" style="margin-bottom:6px">Paused. New messages wait here and alerts aren\'t read until you resume.</div>' : ''}
      ${q.length ? `<div class="col" style="gap:6px">${q.slice(0, 30).map(i => `<div class="item"><div class="grow"><div class="small">${PF_ICON[i.platform] || ''}<b>${esc(i.user)}</b> ${esc(i.message)}</div><div class="muted">${TTS_STATE[i.state] || ''} · ${{ command: 'chat command', points: 'channel points', test: 'test' }[i.source] || ''}</div></div>
        ${i.state === 'playing' ? `<button class="btn sm" data-act="ttsSkip">Skip</button>` : `<button class="icon-x" data-act="ttsRemove" data-id="${i.id}" aria-label="Remove">✕</button>`}</div>`).join('')}</div>`
        : '<div class="empty">Nothing waiting. Messages from the chat command and channel points show up here.</div>'}`;
  },
  mount() {
    if (!App.pages.points.rewards && !App.pages.points.err && App.tw.user) App.pages.points.load().then(() => { if (App.page === 'pro-tts' && !(document.activeElement && document.activeElement.matches('input, textarea, select'))) App.rerender(); });
    const t = $('#ttsTestText'); if (t) t.addEventListener('input', () => { this.testText = t.value; });
    const v = $('#ttsTestVoice'); if (v) v.addEventListener('change', () => { this.testVoice = v.value; });
  },
  onTts() { const el = $('#ttsQueue'); if (el) el.innerHTML = this.queueHtml(); },
  onTtsEngine() {
    const el = $('#ttsEngine');
    if (!el) return;
    const a = document.activeElement;
    if (a && el.contains(a) && a.matches('input, textarea, select')) return; // don't wipe what's being typed
    el.innerHTML = this.engineHtml(); this.mount();
  },
  onBind(key, v, type) {
    if (type === 'change' && /^tts\.(enabled|command\.(enabled|name)|paused|skipCommand)$/.test(key)) App.rerender();
    if (/^tts\.(speed|volume)$/.test(key)) { const lab = document.querySelector(`[data-bind="${key}"]`); if (lab && lab.parentElement.firstChild) lab.parentElement.firstChild.textContent = key === 'tts.speed' ? `Speed (${Number(v).toFixed(2)}×)` : `Volume (${Math.round(v * 100)}%)`; }
    if (key === 'tts.paused' && !v) App.ttsPump();
  }
};
Object.assign(App.actions, {
  async ttsDownload() {
    App.ttsEngine = { state: 'loading', progress: 0, error: '' };
    App.pages['pro-tts'].onTtsEngine();
    const r = await App.ttsLoad();
    if (r.state === 'ready') App.toast('HD voices are ready.');
    if (App.page === 'pro-tts') App.rerender();
  },
  async ttsTest(el) {
    const P = App.pages['pro-tts'], T = TtsKit.settings(App.S.tts);
    const text = String(($('#ttsTestText') || {}).value || '').trim();
    if (!text) return App.toast('Type something to hear first.', true);
    const voice = TtsKit.voiceOr(($('#ttsTestVoice') || {}).value || P.testVoice, T.voice);
    if (el.dataset.where === 'stream') {
      if (!App.ttsOn()) return App.toast('Turn Text to Speech on first (top right).', true);
      App.ttsSay({ user: (App.tw.user || {}).name || 'You', message: text, platform: 'twitch', source: 'test', voice });
      return App.toast('Sent. It plays in your Alerts source in OBS.');
    }
    el.disabled = true; const was = el.textContent; el.textContent = 'Making…';
    try {
      const r = await App.ttsMake(text, voice, 60000);
      if (!r) return;
      const base = (App.overlay && App.overlay.base) || (await api.overlayInfo()).base;
      if (P.audio) P.audio.pause();
      P.audio = new Audio(`${base}/tts-audio/${encodeURIComponent(r.file)}`);
      P.audio.volume = Math.max(0, Math.min(1, T.volume));
      P.audio.play().catch(() => {});
    } finally { el.disabled = false; el.textContent = was; }
  },
  async ttsPause() { await App.save('tts.paused', !TtsKit.settings(App.S.tts).paused); if (!App.S.tts.paused) App.ttsPump(); App.rerender(); },
  ttsSkip() { App.ttsSkip(); },
  ttsClear() { App.ttsClear(); },
  ttsRemove(el) { App.ttsRemove(el.dataset.id); },
  async ttsCreateReward() {
    const P = App.pages['pro-tts'];
    const cost = Math.max(1, Number(($('#ttsRwCost') || {}).value) || 500);
    P.creating = true; App.rerender();
    try {
      const r = await App.tw.createReward({ title: 'Text to Speech', cost, prompt: 'Type a message and it will be read out loud on stream.', is_user_input_required: true, is_enabled: true, background_color: '#E8743B' });
      await App.save('rewardLinks.' + r.id, { action: 'tts', auto: true });
      App.pages.points.rewards = null;
      await App.pages.points.load();
      App.toast('Created the “Text to Speech” reward on Twitch.');
    } catch (e) {
      App.toast(e.status === 403 ? 'Twitch only gives channel points to Affiliates and Partners.' : /DUPLICATE/i.test(e.message || '') ? 'You already have a reward called “Text to Speech”. Link it in Channel points instead.' : e.message, true);
    } finally { P.creating = false; if (App.page === 'pro-tts') App.rerender(); }
  }
});
