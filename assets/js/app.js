/* C PLUS TV — news site (static, data from /data/*.json) */
'use strict';
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (_) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} } };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let SITE = {}, NEWS = [], CAT = 'all', QUERY = '', SHOWN = 12;
  const PAGE = 12;

  // ---------- helpers ----------
  const ago = (iso) => { const d = (Date.now() - new Date(iso)) / 1000; if (isNaN(d)) return '';
    if (d < 60) return 'الآن'; const m = Math.floor(d / 60); if (m < 60) return `قبل ${m} ${m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتين' : m <= 10 ? 'دقائق' : 'دقيقة'}`;
    const h = Math.floor(m / 60); if (h < 24) return `قبل ${h} ${h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h <= 10 ? 'ساعات' : 'ساعة'}`;
    const dd = Math.floor(h / 24); if (dd < 30) return `قبل ${dd} ${dd === 1 ? 'يوم' : dd === 2 ? 'يومين' : dd <= 10 ? 'أيام' : 'يوماً'}`;
    return new Date(iso).toLocaleDateString('ar-IQ', { year: 'numeric', month: 'long', day: 'numeric' }); };
  const norm = (s) => String(s || '').replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').toLowerCase().trim();
  const cover = (n) => n.image || (n.images && n.images[0]) || '';
  const sorted = () => [...NEWS].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  // video URL → embed
  function videoEmbed(url) {
    if (!url) return null; const u = url.trim(); let m;
    if ((m = u.match(/youtube\.com\/shorts\/([\w-]{6,})/))) return { src: `https://www.youtube-nocookie.com/embed/${m[1]}`, portrait: true };
    if ((m = u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|live\/))([\w-]{6,})/))) return { src: `https://www.youtube-nocookie.com/embed/${m[1]}` };
    if ((m = u.match(/vimeo\.com\/(?:video\/)?(\d+)/))) return { src: `https://player.vimeo.com/video/${m[1]}` };
    if ((m = u.match(/tiktok\.com\/.*video\/(\d+)/))) return { src: `https://www.tiktok.com/embed/v2/${m[1]}`, portrait: true };
    if (/facebook\.com|fb\.watch/.test(u)) return { src: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(u)}&show_text=false` };
    if (/\.(mp4|webm|mov)(\?|$)/i.test(u) || u.startsWith('media/')) return { file: u };
    return null;
  }

  // ---------- data ----------
  async function load() {
    const bust = '?v=' + Math.floor(Date.now() / 60000);
    const [s, n] = await Promise.all([fetch('data/site.json' + bust).then(r => r.json()).catch(() => ({})), fetch('data/news.json' + bust).then(r => r.json()).catch(() => [])]);
    SITE = s || {}; NEWS = Array.isArray(n) ? n : [];
  }

  // ---------- theme ----------
  const applyTheme = (t) => { document.documentElement.dataset.theme = t; $('#themeBtn').textContent = t === 'dark' ? '☀️' : '🌙'; $('meta[name=theme-color]').content = t === 'dark' ? '#010159' : '#ffffff'; };
  $('#themeBtn').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; applyTheme(t); store.set('theme', t); };

  // ---------- site identity ----------
  function identity() {
    const r = document.documentElement.style;
    if (SITE.color) r.setProperty('--brand', SITE.color); if (SITE.color2) r.setProperty('--brand2', SITE.color2);
    const en = SITE.nameEn || 'C PLUS TV', parts = en.split(' '), last = parts.pop();
    $('#brandEn').innerHTML = `${esc(parts.join(' '))} <b>${esc(last)}</b>`; $('#brandTag').textContent = SITE.tagline || '';
    $('#about').textContent = SITE.about || ''; $('#copyName').textContent = `${SITE.name || ''} ${en}`.trim(); $('#yr').textContent = new Date().getFullYear();
    $('#aiName').textContent = `مساعد ${SITE.name || en}`;
    if (SITE.logo) $$('img[src="assets/img/logo.png"]').forEach(i => i.src = SITE.logo);
    const S = SITE.social || {}, ICON = { facebook: 'f', instagram: 'IG', youtube: '▶', tiktok: '♪', x: '𝕏', telegram: '✈' }, NAME = { facebook: 'فيسبوك', instagram: 'إنستغرام', youtube: 'يوتيوب', tiktok: 'تيك توك', x: 'X', telegram: 'تيليغرام' };
    $('#social').innerHTML = Object.entries(S).filter(([, v]) => v).map(([k, v]) => `<a href="${esc(v)}" target="_blank" rel="noopener" title="${NAME[k] || k}" aria-label="${NAME[k] || k}">${ICON[k] || '🔗'}</a>`).join('') || '<span class="count">—</span>';
    $('#mail').innerHTML = SITE.email ? `✉️ <a href="mailto:${esc(SITE.email)}">${esc(SITE.email)}</a>` : '';
    const wa = String(SITE.whatsapp || '').replace(/\D/g, ''); if (wa) { $('#fabWa').href = `https://wa.me/${wa}`; $('#fabWa').hidden = false; }
    document.title = `${SITE.name || ''} ${en} — ${SITE.tagline || ''}`.trim();
  }

  // ---------- categories ----------
  function cats() {
    const list = SITE.categories || [...new Set(NEWS.map(n => n.category).filter(Boolean))];
    $('#cats').innerHTML = [`<button class="chip ${CAT === 'all' ? 'on' : ''}" data-cat="all">الرئيسية</button>`, ...list.map(c => `<button class="chip ${CAT === c ? 'on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`)].join('');
    $('#footCats').innerHTML = list.map(c => `<a href="#" data-cat="${esc(c)}">${esc(c)}</a>`).join('');
  }
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (!b) return; e.preventDefault(); CAT = b.dataset.cat; SHOWN = PAGE; QUERY = ''; $('#q').value = ''; cats(); renderGrid(); $('#hero').style.display = CAT === 'all' ? '' : 'none'; window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); b.scrollIntoView?.({ inline: 'center', block: 'nearest' }); });

  // ---------- ticker ----------
  function ticker() {
    const br = sorted().filter(n => n.breaking).slice(0, 12), fixed = (SITE.ticker || []).filter(Boolean);
    if (!br.length && !fixed.length) return;
    const items = [...br.map(n => `<span><a href="?n=${esc(n.id)}" data-open="${esc(n.id)}">${esc(n.title)}</a></span>`), ...fixed.map(t => `<span>${esc(t)}</span>`)];
    $('#tickRun').innerHTML = items.join('');
    $('#tickRun').style.animationDuration = Math.max(20, items.join('').replace(/<[^>]+>/g, '').length * 0.18) + 's';
    $('#ticker').hidden = false;
  }

  // ---------- hero slider ----------
  const SL = { i: 0, t: null, start: 0, dur: 6000, auto: store.get('sliderAuto', '1') === '1', paused: false, items: [] };
  function slider() {
    const all = sorted(), main = all.filter(n => n.featured && cover(n)), rest = all.filter(n => !main.includes(n) && cover(n));
    SL.items = [...main, ...rest].slice(0, 5);
    const el = $('#slider'); el.classList.remove('sk');
    if (!SL.items.length) { $('#hero').style.display = 'none'; return; }
    el.innerHTML = SL.items.map((n, i) => `<div class="slide" data-i="${i}" data-open="${esc(n.id)}" role="group" aria-label="${i + 1} من ${SL.items.length}">
      <img src="${esc(cover(n))}" alt="" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}><div class="shade"></div>
      <div class="cap"><div>${n.breaking ? '<span class="tag red">● عاجل</span> ' : ''}<span class="tag">${esc(n.category || '')}</span></div><h2>${esc(n.title)}</h2><p>${esc(n.summary || '')}</p></div></div>`).join('') +
      `<button class="sl-nav sl-prev" aria-label="السابق">›</button><button class="sl-nav sl-next" aria-label="التالي">‹</button>
       <button class="sl-mode" id="slMode"></button><div class="dots">${SL.items.map((_, i) => `<button aria-label="شريحة ${i + 1}" data-dot="${i}"></button>`).join('')}</div><div class="sl-prog" id="slProg"></div>`;
    $('#slList').innerHTML = SL.items.map((n, i) => `<div class="sl-item" data-go="${i}"><img src="${esc(cover(n))}" alt="" loading="lazy"><h4>${esc(n.title)}</h4></div>`).join('');
    $('.sl-prev', el).onclick = (e) => { e.stopPropagation(); go(SL.i - 1); }; $('.sl-next', el).onclick = (e) => { e.stopPropagation(); go(SL.i + 1); };
    $$('[data-dot]', el).forEach(d => d.onclick = (e) => { e.stopPropagation(); go(+d.dataset.dot); });
    $$('[data-go]').forEach(d => d.onclick = () => go(+d.dataset.go));
    $('#slMode').onclick = (e) => { e.stopPropagation(); SL.auto = !SL.auto; store.set('sliderAuto', SL.auto ? '1' : '0'); modeBtn(); go(SL.i); };
    el.onmouseenter = () => { SL.paused = true; }; el.onmouseleave = () => { SL.paused = false; SL.start = performance.now() - SL.elapsed; };
    // swipe
    let sx = null; el.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
    el.addEventListener('touchend', (e) => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 45) go(SL.i + (dx > 0 ? 1 : -1)); sx = null; });
    modeBtn(); go(0); requestAnimationFrame(tick);
  }
  const modeBtn = () => { $('#slMode').textContent = SL.auto ? '⏸ تلقائي' : '▶ يدوي'; };
  function go(i) {
    const n = SL.items.length; SL.i = (i + n) % n; SL.start = performance.now(); SL.elapsed = 0;
    $$('.slide').forEach((s, k) => s.classList.toggle('on', k === SL.i)); $$('[data-dot]').forEach((s, k) => s.classList.toggle('on', k === SL.i)); $$('.sl-item').forEach((s, k) => s.classList.toggle('on', k === SL.i));
  }
  function tick(now) {
    requestAnimationFrame(tick); if (!SL.items.length) return;
    const busy = SL.paused || $('#modal').classList.contains('open') || document.hidden;
    if (!SL.auto) { $('#slProg').style.width = '0'; return; }
    if (busy) { SL.start = now - (SL.elapsed || 0); return; }
    SL.elapsed = now - SL.start; const p = Math.min(1, SL.elapsed / SL.dur); $('#slProg').style.width = (p * 100) + '%';
    if (p >= 1) go(SL.i + 1);
  }
  document.addEventListener('keydown', (e) => { if ($('#modal').classList.contains('open') || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return; if (e.key === 'ArrowLeft') go(SL.i + 1); if (e.key === 'ArrowRight') go(SL.i - 1); });

  // ---------- grid ----------
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => es.forEach(x => { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }), { rootMargin: '0px 0px -40px' }) : null;
  function filtered() { let l = sorted(); if (CAT !== 'all') l = l.filter(n => n.category === CAT); if (QUERY) { const q = norm(QUERY).split(/\s+/); l = l.filter(n => { const h = norm(`${n.title} ${n.summary} ${n.body} ${n.category}`); return q.every(w => h.includes(w)); }); } return l; }
  function card(n, i) {
    const img = cover(n), vid = n.type === 'video';
    return `<article class="card ${img ? '' : 'text-only'}" data-open="${esc(n.id)}" style="transition-delay:${Math.min(i % PAGE, 8) * 45}ms">
      <div class="ph">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : `<b>${esc((SITE.nameEn || 'C+').split(' ')[0])}</b>`}
      <span class="tag">${esc(n.category || '')}</span>${n.breaking ? '<span class="tag red">● عاجل</span>' : ''}${vid ? '<span class="play"><i>▶</i></span>' : ''}</div>
      <div class="bd"><h4>${esc(n.title)}</h4><p>${esc(n.summary || '')}</p><div class="meta"><span>🕒 ${ago(n.createdAt)}</span>${n.type === 'image' && (n.images || []).length > 1 ? `<span>🖼 ${n.images.length}</span>` : ''}</div></div></article>`;
  }
  function renderGrid() {
    const l = filtered(), g = $('#grid');
    $('#secTitle').textContent = QUERY ? `نتائج البحث: «${QUERY}»` : CAT === 'all' ? 'آخر الأخبار' : CAT;
    $('#count').textContent = l.length ? `${l.length} خبر` : '';
    g.innerHTML = l.slice(0, SHOWN).map(card).join('') || `<div class="empty">لا توجد أخبار ${QUERY ? 'تطابق البحث' : 'في هذا القسم بعد'}.</div>`;
    $$('.card', g).forEach(c => io ? io.observe(c) : c.classList.add('in'));
    $('#moreBtn').hidden = l.length <= SHOWN;
  }
  $('#moreBtn').onclick = () => { SHOWN += PAGE; renderGrid(); };
  let qT; $('#q').addEventListener('input', (e) => { clearTimeout(qT); qT = setTimeout(() => { QUERY = e.target.value.trim(); SHOWN = PAGE; $('#hero').style.display = QUERY || CAT !== 'all' ? 'none' : ''; renderGrid(); }, 180); });

  // ---------- article modal ----------
  function open(id, push = true) {
    const n = NEWS.find(x => x.id === id); if (!n) return;
    const v = n.type === 'video' ? videoEmbed(n.video) : null, imgs = (n.images || []).filter(Boolean);
    let media = '';
    if (v && v.file) media = `<div class="media"><video src="${esc(v.file)}" controls playsinline preload="metadata" poster="${esc(cover(n))}"></video></div>`;
    else if (v) media = `<div class="media ${v.portrait ? 'portrait' : ''}"><iframe src="${esc(v.src)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy" title="فيديو"></iframe></div>`;
    else if (cover(n)) media = `<div class="media"><img src="${esc(cover(n))}" alt=""></div>`;
    const url = location.origin + location.pathname + '?n=' + encodeURIComponent(n.id), t = encodeURIComponent(n.title + '\n' + url);
    $('#article').innerHTML = `<button class="x" aria-label="إغلاق">✕</button>${media}
      <div class="ab"><div>${n.breaking ? '<span class="tag red">● عاجل</span> ' : ''}<span class="tag">${esc(n.category || '')}</span></div>
      <h1>${esc(n.title)}</h1><div class="meta" style="margin:0 0 14px">${n.author ? `<span>✍️ ${esc(n.author)}</span>` : ''}<span>🕒 ${ago(n.createdAt)}</span></div>
      ${n.summary ? `<p class="sum">${esc(n.summary)}</p>` : ''}<div class="body">${esc(n.body || '')}</div>
      ${imgs.length > 1 ? `<div class="gallery">${imgs.map(s => `<img src="${esc(s)}" alt="" loading="lazy">`).join('')}</div>` : ''}
      <div class="share"><button data-copy>🔗 نسخ الرابط</button><a class="wa" href="https://wa.me/?text=${t}" target="_blank" rel="noopener">واتساب</a><a class="fb" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}" target="_blank" rel="noopener">فيسبوك</a><a class="tg" href="https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(n.title)}" target="_blank" rel="noopener">تيليغرام</a>${navigator.share ? '<button data-native>📤 مشاركة</button>' : ''}</div></div>`;
    $('#modal').classList.add('open'); $('#modal').scrollTop = 0; document.body.style.overflow = 'hidden';
    if (push) history.pushState({ n: id }, '', '?n=' + encodeURIComponent(id));
    document.title = n.title + ' — ' + (SITE.nameEn || 'C PLUS TV');
    $('.x', $('#article')).onclick = () => history.state?.n ? history.back() : close();
    $('[data-copy]', $('#article')).onclick = async (e) => { try { await navigator.clipboard.writeText(url); e.target.textContent = '✔ تم النسخ'; } catch (_) { prompt('انسخ الرابط:', url); } };
    const nb = $('[data-native]', $('#article')); if (nb) nb.onclick = () => navigator.share({ title: n.title, url }).catch(() => {});
    $$('.gallery img', $('#article')).forEach(im => im.onclick = () => { $('#lightbox img').src = im.src; $('#lightbox').classList.add('open'); });
  }
  function close() { $('#modal').classList.remove('open'); document.body.style.overflow = ''; $$('video, iframe', $('#article')).forEach(m => { if (m.tagName === 'VIDEO') m.pause(); else m.src = 'about:blank'; }); document.title = `${SITE.name || ''} ${SITE.nameEn || ''} — ${SITE.tagline || ''}`.trim(); }
  $('#modal').onclick = (e) => { if (e.target.id === 'modal') history.state?.n ? history.back() : close(); };
  $('#lightbox').onclick = () => $('#lightbox').classList.remove('open');
  window.addEventListener('popstate', () => { const id = new URLSearchParams(location.search).get('n'); if (id) open(id, false); else close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if ($('#lightbox').classList.contains('open')) $('#lightbox').classList.remove('open'); else if ($('#modal').classList.contains('open')) history.state?.n ? history.back() : close(); } });
  document.addEventListener('click', (e) => { const o = e.target.closest('[data-open]'); if (!o || e.target.closest('.sl-nav,.sl-mode,.dots')) return; e.preventDefault(); open(o.dataset.open); });

  // ---------- scroll: reading bar + back to top ----------
  addEventListener('scroll', () => { const h = document.documentElement, p = h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight); $('#readbar').style.width = (p * 100) + '%'; $('#fabTop').classList.toggle('show', h.scrollTop > 600); }, { passive: true });
  $('#modal').addEventListener('scroll', (e) => { const m = e.target, p = m.scrollTop / Math.max(1, m.scrollHeight - m.clientHeight); $('#readbar').style.width = (p * 100) + '%'; }, { passive: true });
  $('#fabTop').onclick = () => window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });

  // ---------- assistant (search helper — not generative AI) ----------
  const chat = $('#chat'), msgs = $('#msgs');
  const say = (html, me) => { const d = document.createElement('div'); d.className = 'msg ' + (me ? 'me' : 'bot'); d.innerHTML = html; msgs.appendChild(d); msgs.scrollTop = msgs.scrollHeight; return d; };
  const results = (list) => `<div class="res">${list.slice(0, 5).map(n => `<a data-open="${esc(n.id)}">${cover(n) ? `<img src="${esc(cover(n))}" alt="">` : ''}<span>${esc(n.title)}</span></a>`).join('')}</div>`;
  let lastHits = [];
  function answer(qRaw) {
    const q = norm(qRaw), all = sorted(), cs = SITE.categories || [], has = (...w) => w.some(x => q.includes(norm(x)));
    if (!q) return 'اكتب سؤالك 🙂';
    if (has('لخص', 'تلخيص', 'ملخص')) { const n = lastHits[0] || all[0]; if (!n) return 'لا توجد أخبار لتلخيصها.'; const sents = String(n.body || n.summary || '').split(/(?<=[.!؟?])\s+|\n+/).filter(s => s.trim().length > 20).slice(0, 3); return `📝 <b>${esc(n.title)}</b>\n${esc(n.summary || '')}\n${sents.length ? '• ' + sents.map(esc).join('\n• ') : ''}` + results([n]); }
    if (has('عاجل')) { const l = all.filter(n => n.breaking); lastHits = l; return l.length ? `🔴 الأخبار العاجلة (${l.length}):` + results(l) : 'لا توجد أخبار عاجلة الآن.'; }
    if (has('فيديو', 'فديو', 'مقطع')) { const l = all.filter(n => n.type === 'video'); lastHits = l; return l.length ? `🎬 أحدث الفيديوهات:` + results(l) : 'لا توجد فيديوهات بعد.'; }
    if (has('صور', 'مصور', 'البوم')) { const l = all.filter(n => n.type === 'image'); lastHits = l; return l.length ? `🖼 أحدث التقارير المصورة:` + results(l) : 'لا توجد أخبار مصورة بعد.'; }
    if (has('تواصل', 'اتصال', 'رقم', 'واتساب', 'ايميل', 'بريد')) { const S = SITE.social || {}; const links = Object.entries(S).filter(([, v]) => v).map(([k, v]) => `<a href="${esc(v)}" target="_blank" rel="noopener">${k}</a>`).join(' · ');
      return `📞 للتواصل مع ${esc(SITE.name || '')}:\n${SITE.whatsapp ? `واتساب: <a href="https://wa.me/${esc(String(SITE.whatsapp).replace(/\D/g, ''))}" target="_blank" rel="noopener">${esc(SITE.whatsapp)}</a>\n` : ''}${SITE.email ? `البريد: ${esc(SITE.email)}\n` : ''}${links || ''}`; }
    if (has('من انتم', 'من نحن', 'عن القناه', 'تعريف', 'من انت')) return `ℹ️ ${esc(SITE.about || '')}\n\nأنا مساعد بحث في أخبار الموقع فقط، ولست ذكاءً اصطناعياً توليدياً.`;
    const cat = cs.find(c => q.includes(norm(c)));
    if (cat) { const l = all.filter(n => n.category === cat); lastHits = l; return l.length ? `📂 أحدث أخبار ${esc(cat)}:` + results(l) : `لا توجد أخبار في قسم ${esc(cat)} بعد.`; }
    if (has('اخر', 'جديد', 'اليوم', 'اهم')) { lastHits = all; return '🆕 آخر الأخبار:' + results(all); }
    const stop = new Set(['عن', 'في', 'من', 'على', 'الى', 'اخبار', 'خبر', 'ابحث', 'اريد', 'شنو', 'ماذا', 'هل', 'ما']);
    const words = q.split(/\s+/).filter(w => w.length > 1 && !stop.has(w));
    const scored = all.map(n => { const t = norm(n.title), b = norm(`${n.summary} ${n.body} ${n.category}`); let s = 0; words.forEach(w => { if (t.includes(w)) s += 3; else if (b.includes(w)) s += 1; }); return [n, s]; }).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).map(x => x[0]);
    lastHits = scored;
    return scored.length ? `🔎 وجدت ${scored.length} نتيجة:` + results(scored) + '\nاكتب «لخّص» لتلخيص أول نتيجة.' : 'لم أجد خبراً مطابقاً. جرّب كلمة أخرى أو اسم قسم.';
  }
  function ask(q) { if (!q.trim()) return; say(esc(q), true); const t = say('<span class="typing"><i></i><i></i><i></i></span>'); setTimeout(() => { t.innerHTML = answer(q); msgs.scrollTop = msgs.scrollHeight; }, reduce ? 0 : 550); }
  function initAi() {
    say(`أهلاً 👋 أنا <b>مساعد ${esc(SITE.name || '')}</b>.\nأبحث لك في أخبار الموقع: آخر الأخبار، العاجل، الأقسام، الفيديوهات، أو أي كلمة.\n<small style="color:var(--muted)">ℹ️ أنا مساعد بحث وليس ذكاءً اصطناعياً توليدياً.</small>`);
    const chips = ['آخر الأخبار', 'العاجل', 'الفيديوهات', ...(SITE.categories || []).slice(0, 4).map(c => 'أخبار ' + c), 'لخّص', 'التواصل', 'من أنتم؟'];
    $('#aiChips').innerHTML = chips.map(c => `<button>${esc(c)}</button>`).join('');
    $$('#aiChips button').forEach(b => b.onclick = () => ask(b.textContent));
  }
  $('#fabAi').onclick = () => { chat.classList.toggle('open'); if (chat.classList.contains('open')) setTimeout(() => $('#aiIn').focus(), 300); };
  $('#aiClose').onclick = () => chat.classList.remove('open');
  $('#aiForm').onsubmit = (e) => { e.preventDefault(); const v = $('#aiIn').value; $('#aiIn').value = ''; ask(v); };
  msgs.addEventListener('click', (e) => { if (e.target.closest('[data-open]') && innerWidth < 720) chat.classList.remove('open'); });

  // ---------- PWA ----------
  let deferred = null; const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream, standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const barHidden = () => Date.now() < +store.get('ibarHide', '0');
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; $('#installBtn').classList.add('show'); if (!barHidden()) setTimeout(() => $('#ibar').classList.add('show'), 4000); });
  const install = async () => { if (deferred) { deferred.prompt(); await deferred.userChoice.catch(() => {}); deferred = null; $('#installBtn').classList.remove('show'); $('#ibar').classList.remove('show'); } else if (isIOS) $('#iosSheet').classList.add('open'); };
  $('#installBtn').onclick = install; $('#ibarGo').onclick = install;
  $('#ibarX').onclick = () => { $('#ibar').classList.remove('show'); store.set('ibarHide', String(Date.now() + 7 * 864e5)); };
  $('#iosOk').onclick = () => $('#iosSheet').classList.remove('open');
  if (isIOS && !standalone) { $('#installBtn').classList.add('show'); if (!barHidden()) setTimeout(() => $('#ibar').classList.add('show'), 5000); }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));

  // ---------- boot ----------
  (async () => {
    applyTheme(document.documentElement.dataset.theme || 'dark');
    await load(); identity(); cats(); ticker(); slider(); renderGrid(); initAi();
    const id = new URLSearchParams(location.search).get('n'); if (id) { history.replaceState({ n: id }, '', location.href); open(id, false); }
    setTimeout(() => $('#splash').classList.add('hide'), reduce ? 0 : 900);
    setInterval(() => $$('.card .meta span:first-child').forEach(() => {}), 60000);
  })();
})();

/* posts of any size (1:1, 4:5, 9:16, 16:9…): if an image's shape differs from its frame, show it whole over a blurred copy instead of cropping */
(() => {
  const FRAMES = '.card .ph, .slide, .article .media, .sl-item';
  const apply = (img) => { const box = img.parentElement; if (!box || !box.matches || !box.matches(FRAMES) || !img.naturalWidth) return;
    const ir = img.naturalWidth / img.naturalHeight, isArticle = box.matches('.article .media');
    if (isArticle) { box.classList.add('fitimg'); box.style.setProperty('--ar', ir); return; }
    const br = box.clientWidth / Math.max(1, box.clientHeight); if (Math.abs(Math.log(ir / br)) > 0.18) { box.classList.add('poster'); box.style.setProperty('--bg', `url("${img.currentSrc || img.src}")`); } };
  document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') apply(e.target); }, true);
  const scan = () => document.querySelectorAll(FRAMES.split(',').map(f => f.trim() + ' > img').join(',')).forEach(img => img.complete && apply(img));
  new MutationObserver(() => requestAnimationFrame(scan)).observe(document.body, { childList: true, subtree: true }); scan();
})();

