/* C PLUS TV — live stream: header button, on-air banner, player + programme schedule (settings in data/site.json → live) */
'use strict';
(() => {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  let L = { on: false, schedule: [] }, hls = null;

  // stream URL → player
  function player(url) {
    const u = String(url || '').trim(); let m;
    if (!u) return null;
    if ((m = u.match(/youtube\.com\/(?:channel\/)(UC[\w-]{10,})/))) return { iframe: `https://www.youtube.com/embed/live_stream?channel=${m[1]}&autoplay=1&mute=1` };
    if ((m = u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|live\/|shorts\/))([\w-]{6,})/))) return { iframe: `https://www.youtube.com/embed/${m[1]}?autoplay=1&mute=1` };
    if (/facebook\.com|fb\.watch/.test(u)) return { iframe: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(u)}&show_text=false&autoplay=true&mute=true` };
    if ((m = u.match(/twitch\.tv\/([\w]+)/))) return { iframe: `https://player.twitch.tv/?channel=${m[1]}&parent=${location.hostname}&muted=true` };
    if ((m = u.match(/kick\.com\/([\w-]+)/))) return { iframe: `https://player.kick.com/${m[1]}?muted=true&autoplay=true` };
    if (/\.m3u8(\?|$)/i.test(u)) return { hls: u };
    if (/\.(mp4|webm)(\?|$)/i.test(u)) return { file: u };
    if (/^https?:\/\//.test(u)) return { iframe: u };
    return null;
  }
  const loadScript = (src) => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  async function mount() {
    const box = $('#livePlayer'), p = L.on ? player(L.url) : null; stop();
    if (!p) { box.innerHTML = `<div class="live-off"><div><img src="assets/img/logo.png" alt=""><b>${L.on ? 'البث يبدأ قريباً' : 'البث المباشر متوقف حالياً'}</b>${nextText() ? `<span>البرنامج القادم: ${esc(nextText())}</span>` : 'تابعوا جدول البرامج بالأسفل'}</div></div>`; return; }
    if (p.iframe) box.innerHTML = `<iframe src="${esc(p.iframe)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen title="البث المباشر"></iframe>`;
    else { box.innerHTML = `<video id="liveVid" controls autoplay muted playsinline></video>`; const v = $('#liveVid');
      if (p.file) v.src = p.file;
      else if (v.canPlayType('application/vnd.apple.mpegurl')) v.src = p.hls;
      else { try { if (!window.Hls) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/hls.js/1.5.13/hls.min.js'); hls = new Hls({ lowLatencyMode: true }); hls.loadSource(p.hls); hls.attachMedia(v); } catch (_) { box.innerHTML = '<div class="live-off"><b>تعذّر تشغيل البث</b></div>'; } } }
  }
  function stop() { if (hls) { try { hls.destroy(); } catch (_) {} hls = null; } const b = $('#livePlayer'); if (b) b.innerHTML = ''; }

  // schedule
  const mins = (t) => { const m = String(t || '').match(/(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
  function todays() { const d = DAYS[new Date().getDay()]; return (L.schedule || []).filter(s => s.day === 'يومياً' || s.day === d).map(s => ({ ...s, m: mins(s.time) })).filter(s => s.m != null).sort((a, b) => a.m - b.m); }
  function nowNext() { const t = todays(), n = new Date(), c = n.getHours() * 60 + n.getMinutes(); let now = null, next = null; t.forEach((s, i) => { const end = t[i + 1] ? t[i + 1].m : s.m + 60; if (c >= s.m && c < end) now = s; if (!next && s.m > c) next = s; }); return { now, next }; }
  const nextText = () => { const { next } = nowNext(); return next ? `${next.title} — ${next.time}` : ''; };
  function renderSchedule() {
    const { now, next } = nowNext(), d = DAYS[new Date().getDay()];
    const list = [...(L.schedule || [])].sort((a, b) => (a.day === b.day ? 0 : a.day === 'يومياً' ? -1 : b.day === 'يومياً' ? 1 : DAYS.indexOf(a.day) - DAYS.indexOf(b.day)) || (mins(a.time) - mins(b.time)));
    $('#sched').innerHTML = list.map(s => { const isNow = now && s.title === now.title && s.time === now.time && (s.day === d || s.day === 'يومياً'), isNext = !isNow && next && s.title === next.title && s.time === next.time;
      return `<div class="sch ${isNow ? 'now' : isNext ? 'next' : ''}"><span class="tm">${esc(s.time)}</span><span class="dy">${esc(s.day)}</span><b>${esc(s.title)}</b>${isNow ? '<span class="st">الآن</span>' : isNext ? '<span class="st">التالي</span>' : '<span></span>'}</div>`; }).join('') || '<p class="hint">لم يُضف جدول بعد.</p>';
  }

  // open / close
  function open(push = true) {
    $('#lTitle').textContent = L.title || 'البث المباشر'; $('#lNote').textContent = L.note || ''; $('#lNote').hidden = !L.note;
    const b = $('#lBadge'); b.textContent = L.on ? '● مباشر' : 'غير متاح الآن'; b.classList.toggle('off', !L.on);
    renderSchedule(); mount(); $('#liveModal').classList.add('open'); document.body.style.overflow = 'hidden';
    if (push) history.pushState({ live: 1 }, '', '?live');
  }
  function close() { $('#liveModal').classList.remove('open'); stop(); document.body.style.overflow = ''; }
  $('#liveBtn').onclick = () => open();
  $('#onair').onclick = (e) => { e.preventDefault(); open(); };
  $('#liveX').onclick = () => history.state?.live ? history.back() : close();
  $('#liveModal').onclick = (e) => { if (e.target.id === 'liveModal') history.state?.live ? history.back() : close(); };
  $('#liveCopy').onclick = async (e) => { const url = location.origin + location.pathname + '?live'; try { await navigator.clipboard.writeText(url); e.target.textContent = '✔ تم النسخ'; } catch (_) { prompt('انسخ الرابط:', url); } };
  addEventListener('popstate', () => { if (new URLSearchParams(location.search).has('live')) open(false); else if ($('#liveModal').classList.contains('open')) close(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#liveModal').classList.contains('open')) history.state?.live ? history.back() : close(); });

  (async () => {
    try { const s = await fetch('data/site.json?v=' + Math.floor(Date.now() / 60000)).then(r => r.json()); L = { on: false, schedule: [], ...(s.live || {}) }; } catch (_) {}
    $('#liveBtn').classList.toggle('on', !!L.on);
    if (L.on) { const { now } = nowNext(); $('#onair').hidden = false; $('#onairT').textContent = now ? '· ' + now.title : (L.title ? '· ' + L.title : ''); }
    if (new URLSearchParams(location.search).has('live')) { history.replaceState({ live: 1 }, '', location.href); open(false); }
    setInterval(() => { if ($('#liveModal').classList.contains('open')) renderSchedule(); }, 60000);
  })();
})();
