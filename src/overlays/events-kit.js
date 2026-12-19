'use strict';
// Shared by the Recent events overlay and the tests: defaults, which events a widget shows, and how each one reads.
(function (root) {
  const KINDS = ['follow', 'sub', 'gift', 'bits', 'raid', 'redeem'];
  const DEFAULT = {
    id: '', name: 'Recent events',
    kinds: { follow: true, sub: true, gift: true, bits: false, raid: false, redeem: false },
    platform: 'both', count: 5,
    layout: 'ticker', // single, list, rotate, ticker
    direction: 'left', speed: 80, // ticker: left = moves right to left
    transition: 'fade', every: 5, // rotate and single: fade, slide-left, slide-right, slide-up, slide-down, pop, none
    newestOnTop: true,
    label: '', separator: '•', emptyText: 'No one yet',
    formats: { follow: '{user}', sub: '{user} · sub', resub: '{user} · {months} months', gift: '{user} · {amount} gifted', bits: '{user} · {amount} bits', raid: '{user} · {amount} raiders', redeem: '{user} · {reward}' },
    style: { font: 'Inter', size: 28, color: '#FFFFFF', nameColor: '#FF7A3D', labelColor: '#FFC25C', bg: '#13100E', bgOpacity: 0.75, radius: 12, padding: 14, gap: 28, align: 'left', bold: true, upper: false, shadow: true, logos: true }
  };

  function normalize(w) {
    w = w || {};
    const out = { ...DEFAULT, ...w, kinds: { ...DEFAULT.kinds, ...(w.kinds || {}) }, formats: { ...DEFAULT.formats, ...(w.formats || {}) }, style: { ...DEFAULT.style, ...(w.style || {}) } };
    out.newestOnTop = !(w.newestOnTop === false || w.newestOnTop === 'false');
    return out;
  }

  // Resubs count as subs for the "Subs" switch.
  const group = (kind) => (kind === 'resub' ? 'sub' : kind);

  function pick(recent, w) {
    w = normalize(w);
    const n = Math.max(1, Math.min(30, Number(w.count) || 5));
    return (recent || []).filter(e => e && w.kinds[group(e.kind)] && (w.platform === 'both' || (e.platform || 'twitch') === w.platform)).slice(0, n);
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Fills a format like "{user} · {amount} bits". The name is wrapped so it can have its own color.
  function format(ev, w) {
    w = normalize(w);
    const f = w.formats[ev.kind] || w.formats[group(ev.kind)] || '{user}';
    const vals = { amount: ev.amount ?? '', months: ev.months ?? '', reward: ev.reward ?? '' };
    return esc(f).replace(/\{(user|amount|months|reward)\}/g, (_, k) => k === 'user' ? `<span class="name">${esc(ev.user || 'Someone')}</span>` : esc(vals[k]));
  }

  const api = { KINDS, DEFAULT, normalize, pick, format, esc };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EventsKit = api;
})(this);
