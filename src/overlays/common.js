// Shared helpers for OBS overlays.
window.OV = {
  params: new URLSearchParams(location.search),
  esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  async config(name) {
    try { const r = await fetch('/config/' + name, { cache: 'no-store' }); return await r.json(); } catch { return {}; }
  },
  listen(channel, fn) {
    const es = new EventSource('/events/' + channel + (this.params.get('preview') === '1' ? '?preview=1' : ''));
    es.onmessage = (e) => { try { fn(JSON.parse(e.data)); } catch (err) { console.error(err); } };
    return es;
  },
  rgba(hex, a) {
    const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex || '#000000') || [0, '00', '00', '00'];
    return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`;
  },
  sleep(ms) { return new Promise(r => setTimeout(r, ms)); },
  play(file, volume) {
    if (!file) return null;
    const a = new Audio('/media/' + encodeURIComponent(file));
    a.volume = Math.max(0, Math.min(1, volume));
    a.play().catch(() => {});
    return a;
  }
};
