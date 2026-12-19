/* C PLUS TV — admin panel. Storage = the GitHub repository itself (Contents API). No token is ever stored in code. */
'use strict';
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, err) => { const t = $('#toast'); t.textContent = m; t.className = 'toast show' + (err ? ' err' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => t.className = 'toast', 3200); };
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = { fromBytes: (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }, toBytes: (s) => Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)) };
  const hex = (buf) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
  const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  let AUTH = { hash: null, salt: null }, PW = '', GH = { owner: '', repo: '', token: '' }, SITE = {}, NEWS = [];

  // ---------------- crypto for "remember me" ----------------
  async function aesKey(pw, salt) { const base = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey']); return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 210000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); }
  async function saveToken(tok, remember) {
    sessionStorage.setItem('cpTok', tok); localStorage.removeItem('cpTokEnc');
    if (remember) { const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), k = await aesKey(PW, salt);
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, enc.encode(tok)); localStorage.setItem('cpTokEnc', JSON.stringify({ s: b64.fromBytes(salt), i: b64.fromBytes(iv), c: b64.fromBytes(new Uint8Array(ct)) })); }
  }
  async function loadToken() {
    const s = sessionStorage.getItem('cpTok'); if (s) return s;
    const e = localStorage.getItem('cpTokEnc'); if (!e) return '';
    try { const o = JSON.parse(e), k = await aesKey(PW, b64.toBytes(o.s)); const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64.toBytes(o.i) }, k, b64.toBytes(o.c)); const t = dec.decode(pt); sessionStorage.setItem('cpTok', t); return t; } catch (_) { return ''; }
  }

  // ---------------- GitHub Contents API ----------------
  const API = 'https://api.github.com';
  const hdr = (extra) => ({ Authorization: 'Bearer ' + GH.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...extra });
  const cpath = (p) => `${API}/repos/${encodeURIComponent(GH.owner)}/${encodeURIComponent(GH.repo)}/contents/${p.split('/').map(encodeURIComponent).join('/')}`;
  const raw = (p) => `https://raw.githubusercontent.com/${GH.owner}/${GH.repo}/HEAD/${p}?t=${Date.now()}`;
  async function ghMeta(p) { const r = await fetch(cpath(p) + '?t=' + Date.now(), { headers: hdr(), cache: 'no-store' }); if (r.status === 404) return null; if (!r.ok) throw new Error(await ghErr(r)); return r.json(); }
  async function ghErr(r) { let m = ''; try { m = (await r.json()).message; } catch (_) {} return ({ 401: 'التوكن غير صحيح أو منتهي', 403: 'لا توجد صلاحية (تأكد من Contents: Read and write)', 404: 'المستودع أو الملف غير موجود' }[r.status] || 'GitHub: ' + r.status) + (m ? ' — ' + m : ''); }
  async function ghGetText(p) {
    const m = await ghMeta(p); if (!m) return { sha: null, text: null };
    if (m.content && m.encoding === 'base64') return { sha: m.sha, text: dec.decode(b64.toBytes(m.content)) };
    const r = await fetch(cpath(p) + '?t=' + Date.now(), { headers: hdr({ Accept: 'application/vnd.github.raw+json' }), cache: 'no-store' }); return { sha: m.sha, text: await r.text() };
  }
  function ghPut(p, contentB64, sha, message, onProg) {
    return new Promise((res, rej) => { const x = new XMLHttpRequest(); x.open('PUT', cpath(p)); Object.entries(hdr({ 'Content-Type': 'application/json' })).forEach(([k, v]) => x.setRequestHeader(k, v));
      if (onProg) x.upload.onprogress = (e) => e.lengthComputable && onProg(e.loaded / e.total);
      x.onload = () => { if (x.status >= 200 && x.status < 300) res(JSON.parse(x.responseText)); else { const e = new Error('GitHub ' + x.status + ' ' + (x.responseText || '').slice(0, 160)); e.status = x.status; rej(e); } };
      x.onerror = () => rej(new Error('انقطع الاتصال بالإنترنت')); x.send(JSON.stringify({ message, content: contentB64, ...(sha ? { sha } : {}) })); });
  }
  // write with automatic retry on 409/422 (file changed meanwhile)
  async function ghWrite(p, contentB64, message, onProg) {
    for (let a = 0; a < 4; a++) { const m = await ghMeta(p); try { return await ghPut(p, contentB64, m && m.sha, message, onProg); } catch (e) { if ((e.status === 409 || e.status === 422) && a < 3) { await sleep(600 * (a + 1)); continue; } throw e; } }
  }
  async function ghJson(p, mutate, message) { // read-modify-write with conflict retry
    for (let a = 0; a < 4; a++) { const { sha, text } = await ghGetText(p); const obj = mutate(text ? JSON.parse(text) : null);
      try { return await ghPut(p, b64.fromBytes(enc.encode(JSON.stringify(obj, null, 1))), sha, message), obj; } catch (e) { if ((e.status === 409 || e.status === 422) && a < 3) { await sleep(600 * (a + 1)); continue; } throw e; } }
  }
  async function ghDelete(p, message) { const m = await ghMeta(p); if (!m) return; const r = await fetch(cpath(p), { method: 'DELETE', headers: hdr({ 'Content-Type': 'application/json' }), body: JSON.stringify({ message, sha: m.sha }) }); if (!r.ok && r.status !== 404) throw new Error(await ghErr(r)); }
  async function ghList(p) { const r = await fetch(cpath(p) + '?t=' + Date.now(), { headers: hdr(), cache: 'no-store' }); if (r.status === 404) return []; if (!r.ok) throw new Error(await ghErr(r)); return r.json(); }

  // ---------------- gate: password → GitHub ----------------
  const lock = { get: () => +(localStorage.getItem('cpLockUntil') || 0), fails: () => +(localStorage.getItem('cpFails') || 0) };
  async function boot() {
    try { AUTH = await fetch('data/auth.json?t=' + Date.now(), { cache: 'no-store' }).then(r => r.json()); } catch (_) {}
    try { SITE = await fetch('data/site.json?t=' + Date.now(), { cache: 'no-store' }).then(r => r.json()); } catch (_) {}
    const gh = SITE.github || {}; let o = gh.owner || '', r = gh.repo || '';
    if (!o && /\.github\.io$/.test(location.hostname)) { o = location.hostname.split('.')[0]; r = location.pathname.split('/').filter(Boolean)[0] || `${o}.github.io`; if (r.endsWith('.html')) r = `${o}.github.io`; }
    $('#ghOwner').value = localStorage.getItem('cpOwner') || o; $('#ghRepo').value = localStorage.getItem('cpRepo') || r;
    if (!AUTH.hash) { $('#pwHint').innerHTML = '👋 أول مرة: <b>أنشئ كلمة سر الإدارة</b> (8 أحرف على الأقل). تُحفظ كبصمة مشفّرة فقط.'; $('#pw2').hidden = false; $('#pw').autocomplete = 'new-password'; $('#pwGo').textContent = 'إنشاء كلمة السر'; }
    $('#pw').focus();
  }
  $('#pw').onkeydown = $('#pw2').onkeydown = (e) => { if (e.key === 'Enter') $('#pwGo').click(); };
  $('#pwGo').onclick = async () => {
    const err = $('#pwErr'); err.textContent = '';
    const until = lock.get(); if (Date.now() < until) { err.textContent = `🔒 مقفلة مؤقتاً. حاول بعد ${Math.ceil((until - Date.now()) / 60000)} دقيقة.`; return; }
    const pw = $('#pw').value;
    if (!AUTH.hash) { if (pw.length < 8) return err.textContent = 'كلمة السر قصيرة (8 أحرف على الأقل).'; if (pw !== $('#pw2').value) return err.textContent = 'كلمتا السر غير متطابقتين.'; PW = pw; AUTH = { salt: rid() + rid(), hash: null, pending: true }; }
    else { const h = await sha256(AUTH.salt + ':' + pw); if (h !== AUTH.hash) { const f = lock.fails() + 1; localStorage.setItem('cpFails', f); if (f >= 5) { localStorage.setItem('cpLockUntil', Date.now() + 5 * 60000); localStorage.setItem('cpFails', 0); err.textContent = '🔒 5 محاولات خاطئة — اللوحة مقفلة 5 دقائق.'; } else err.textContent = `كلمة السر غير صحيحة (${f} من 5).`; return; }
      localStorage.setItem('cpFails', 0); PW = pw; }
    GH.owner = $('#ghOwner').value.trim(); GH.repo = $('#ghRepo').value.trim(); GH.token = await loadToken();
    if (GH.token && GH.owner && GH.repo && !AUTH.pending) { try { await ghMeta('data/site.json'); return enter(); } catch (_) { sessionStorage.removeItem('cpTok'); } }
    $('#stepPw').hidden = true; $('#stepGh').hidden = false; $('#ghToken').focus();
  };
  $('#ghGo').onclick = async () => {
    const err = $('#ghErr'); err.textContent = ''; GH = { owner: $('#ghOwner').value.trim(), repo: $('#ghRepo').value.trim(), token: $('#ghToken').value.trim() };
    if (!GH.owner || !GH.repo || !GH.token) return err.textContent = 'أكمل اسم الحساب والمستودع والتوكن.';
    $('#ghGo').disabled = true; $('#ghGo').textContent = 'جارٍ التحقق…';
    try {
      const r = await fetch(`${API}/repos/${GH.owner}/${GH.repo}`, { headers: hdr() }); if (!r.ok) throw new Error(await ghErr(r));
      const repo = await r.json(); if (repo.permissions && !repo.permissions.push) throw new Error('التوكن لا يملك صلاحية الكتابة على هذا المستودع.');
      if (AUTH.pending) { const hash = await sha256(AUTH.salt + ':' + PW); await ghWrite('data/auth.json', b64.fromBytes(enc.encode(JSON.stringify({ salt: AUTH.salt, hash }))), 'admin: set password'); AUTH = { salt: AUTH.salt, hash }; toast('✔ تم إنشاء كلمة السر'); }
      await saveToken(GH.token, $('#remember').checked); localStorage.setItem('cpOwner', GH.owner); localStorage.setItem('cpRepo', GH.repo); $('#ghToken').value = '';
      enter();
    } catch (e) { err.textContent = e.message; } finally { $('#ghGo').disabled = false; $('#ghGo').textContent = 'ربط ومتابعة'; }
  };
  $('#logout').onclick = () => { sessionStorage.removeItem('cpTok'); location.reload(); };

  // ---------------- app ----------------
  async function enter() {
    $('#gate').hidden = true; $('#app').hidden = false; setSync('تحميل البيانات…');
    await reload(); setSync('✔ متصل بـ ' + GH.owner + '/' + GH.repo);
    if (!(SITE.github || {}).owner) { SITE.github = { owner: GH.owner, repo: GH.repo }; ghJson('data/site.json', (s) => ({ ...(s || {}), github: { owner: GH.owner, repo: GH.repo } }), 'admin: link repo').catch(() => {}); }
    show('dash');
  }
  const setSync = (t) => { $('#sync').textContent = t; };
  async function reload() { const [s, n] = await Promise.all([ghGetText('data/site.json'), ghGetText('data/news.json')]); SITE = s.text ? JSON.parse(s.text) : {}; NEWS = n.text ? JSON.parse(n.text) : []; renderAll(); }
  const mediaUrl = (p) => !p ? '' : /^https?:/.test(p) ? p : raw(p);
  const cover = (n) => n.image || (n.images || [])[0] || '';
  function renderAll() { renderStats(); renderList(); fillCats(); renderCats(); fillSettings(); fillLive(); }
  const TITLES = { live: 'البث المباشر', dash: 'الإحصاءات', list: 'الأخبار', edit: 'خبر جديد', cats: 'الأقسام', media: 'الوسائط', settings: 'الإعدادات' };
  function show(v) { $$('.view').forEach(x => x.classList.toggle('on', x.id === 'v-' + v)); $$('#nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); $('#vTitle').textContent = v === 'edit' && EDIT.id ? 'تعديل خبر' : TITLES[v]; $('.side').classList.remove('open'); if (v === 'media') loadMedia(); if (v === 'edit' && !EDIT.touched) newEdit(); window.scrollTo(0, 0); }
  $('#nav').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; if (b.dataset.v === 'edit') EDIT = { touched: false }; show(b.dataset.v); };
  $('#menuBtn').onclick = () => $('.side').classList.toggle('open');

  // stats
  function countUp(el, to) { const t0 = performance.now(); const f = (t) => { const p = Math.min(1, (t - t0) / 900); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); }
  function renderStats() {
    const S = [['📰', 'إجمالي الأخبار', NEWS.length], ['📝', 'نصية', NEWS.filter(n => n.type === 'text').length], ['🖼', 'مصورة', NEWS.filter(n => n.type === 'image').length], ['🎬', 'فيديو', NEWS.filter(n => n.type === 'video').length], ['🔴', 'عاجلة', NEWS.filter(n => n.breaking).length, 'red']];
    $('#stats').innerHTML = S.map(([i, l, v, c]) => `<div class="stat ${c || ''}"><i>${i}</i><b data-n="${v}">0</b><span>${l}</span></div>`).join('');
    $$('#stats b').forEach(b => countUp(b, +b.dataset.n));
    $('#recent').innerHTML = [...NEWS].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 6).map(n => `<div class="recent-i"><span>${n.breaking ? '🔴 ' : ''}${esc(n.title)}</span><small>${esc(n.category)} · ${new Date(n.createdAt).toLocaleDateString('ar-IQ')}</small></div>`).join('') || '<p class="hint">لا توجد أخبار بعد.</p>';
  }

  // list
  function fillCats() { const cs = SITE.categories || []; $('#lcat').innerHTML = '<option value="">كل الأقسام</option>' + cs.map(c => `<option>${esc(c)}</option>`).join(''); $('#eCat').innerHTML = cs.map(c => `<option>${esc(c)}</option>`).join(''); }
  function renderList() {
    const q = $('#lq').value.trim(), c = $('#lcat').value;
    const l = [...NEWS].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).filter(n => (!c || n.category === c) && (!q || (n.title + n.summary).includes(q)));
    $('#list').innerHTML = l.map(n => `<div class="nitem" data-id="${esc(n.id)}">${cover(n) ? `<img src="${esc(mediaUrl(cover(n)))}" alt="" loading="lazy">` : `<span class="noimg">${n.type === 'video' ? '🎬' : '📝'}</span>`}
      <div class="t"><b>${esc(n.title)}</b><small>${esc(n.category)} · ${{ text: 'نص', image: 'صور', video: 'فيديو' }[n.type] || ''} · ${new Date(n.createdAt).toLocaleString('ar-IQ', { dateStyle: 'medium', timeStyle: 'short' })}</small></div>
      <div class="acts"><button class="tg br ${n.breaking ? 'on' : ''}" data-a="br">🔴 عاجل</button><button class="tg ft ${n.featured ? 'on' : ''}" data-a="ft">⭐ رئيسي</button><button class="tg" data-a="ed">✏️ تعديل</button><button class="tg" data-a="del" style="color:#ff6b6b">🗑</button></div></div>`).join('') || '<p class="hint">لا توجد نتائج.</p>';
  }
  $('#lq').oninput = renderList; $('#lcat').onchange = renderList;
  $('#list').onclick = async (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return; const id = b.closest('[data-id]').dataset.id, n = NEWS.find(x => x.id === id);
    if (b.dataset.a === 'ed') { EDIT = { ...structuredClone(n), touched: true, imgs: (n.images || (n.image ? [n.image] : [])).map(p => ({ path: p, url: mediaUrl(p) })), removed: [] }; loadEdit(); show('edit'); return; }
    if (b.dataset.a === 'del') { if (!confirm(`حذف الخبر «${n.title}» وملفاته نهائياً؟`)) return; setSync('حذف…');
      try { NEWS = await ghJson('data/news.json', (l) => (l || []).filter(x => x.id !== id), 'admin: delete ' + id);
        const files = [...new Set([...(n.images || []), n.image, n.video].filter(p => p && p.startsWith('media/')))];
        for (const f of files) { if (!NEWS.some(x => [...(x.images || []), x.image, x.video].includes(f))) await ghDelete(f, 'admin: delete media').catch(() => {}); }
        renderAll(); toast('✔ تم الحذف'); } catch (er) { toast(er.message, true); } setSync('✔ محفوظ'); return; }
    const key = b.dataset.a === 'br' ? 'breaking' : 'featured';
    try { b.disabled = true; NEWS = await ghJson('data/news.json', (l) => (l || []).map(x => x.id === id ? { ...x, [key]: !x[key] } : x), `admin: toggle ${key}`); renderAll(); toast('✔ تم التحديث'); } catch (er) { toast(er.message, true); }
  };

  // ---------------- editor ----------------
  let EDIT = { touched: false };
  const localISO = (d) => { const z = new Date(d - new Date().getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); };
  function newEdit() { EDIT = { touched: true, type: 'text', imgs: [], removed: [], category: (SITE.categories || [])[0] || '', author: localStorage.getItem('cpAuthor') || '', createdAt: new Date().toISOString() }; loadEdit(); }
  function loadEdit() {
    $('#eTitle').value = EDIT.title || ''; $('#eSum').value = EDIT.summary || ''; $('#eBody').value = EDIT.body || ''; $('#eAuthor').value = EDIT.author || '';
    $('#eCat').value = EDIT.category || ''; $('#eDate').value = localISO(new Date(EDIT.createdAt || Date.now())); $('#eBreak').checked = !!EDIT.breaking; $('#eFeat').checked = !!EDIT.featured;
    $('#eVideo').value = EDIT.video && !EDIT.video.startsWith('media/') ? EDIT.video : ''; setType(EDIT.type || 'text'); renderThumbs(); vPreview();
    $('#eSave').textContent = EDIT.id ? '💾 حفظ التعديلات' : '💾 نشر الخبر'; $('#vTitle').textContent = EDIT.id ? 'تعديل خبر' : 'خبر جديد';
  }
  function setType(t) { EDIT.type = t; $$('#etype button').forEach(b => b.classList.toggle('on', b.dataset.t === t)); $('#eVidBox').hidden = t !== 'video'; $('#eImgBox').querySelector('small').textContent = t === 'video' ? 'صورة غلاف للفيديو (اختياري)' : 'تُضغط تلقائياً إلى WebP بعرض حتى 1920px — الصورة الأولى هي الغلاف'; }
  $('#etype').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) setType(b.dataset.t); };
  // images
  async function toWebp(file) { const bmp = await createImageBitmap(file); const k = Math.min(1, 1920 / bmp.width), c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); return new Promise(r => c.toBlob(r, 'image/webp', 0.82)); }
  async function addFiles(files) { for (const f of files) { if (!f.type.startsWith('image/')) continue; const blob = await toWebp(f); EDIT.imgs.push({ blob, url: URL.createObjectURL(blob), size: blob.size }); } renderThumbs(); }
  function renderThumbs() {
    $('#thumbs').innerHTML = (EDIT.imgs || []).map((im, i) => `<div class="th ${i === 0 ? 'cover' : ''}"><img src="${esc(im.url)}" alt="">${i === 0 ? '<span class="cv">الغلاف</span>' : ''}${im.size ? `<span class="sz">${(im.size / 1024).toFixed(0)}KB</span>` : ''}
      <div class="tb"><button type="button" data-ti="${i}" data-m="up" title="اجعلها أسبق">→</button><button type="button" data-ti="${i}" data-m="cover" title="غلاف">★</button><button type="button" data-ti="${i}" data-m="del" title="حذف">✕</button></div></div>`).join('');
  }
  $('#thumbs').onclick = (e) => { const b = e.target.closest('[data-ti]'); if (!b) return; const i = +b.dataset.ti, a = EDIT.imgs;
    if (b.dataset.m === 'del') { const [x] = a.splice(i, 1); if (x.path) EDIT.removed.push(x.path); }
    if (b.dataset.m === 'cover') { const [x] = a.splice(i, 1); a.unshift(x); }
    if (b.dataset.m === 'up' && i > 0) [a[i - 1], a[i]] = [a[i], a[i - 1]]; renderThumbs(); };
  const drop = $('#drop'); drop.onclick = () => $('#eFiles').click(); $('#eFiles').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => addFiles(e.dataTransfer.files));
  // video
  function embed(u) { let m; u = (u || '').trim();
    if ((m = u.match(/youtube\.com\/shorts\/([\w-]{6,})/)) || (m = u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|live\/))([\w-]{6,})/))) return `https://www.youtube-nocookie.com/embed/${m[1]}`;
    if ((m = u.match(/vimeo\.com\/(?:video\/)?(\d+)/))) return `https://player.vimeo.com/video/${m[1]}`;
    if ((m = u.match(/tiktok\.com\/.*video\/(\d+)/))) return `https://www.tiktok.com/embed/v2/${m[1]}`;
    if (/facebook\.com|fb\.watch/.test(u)) return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(u)}&show_text=false`; return ''; }
  function vPreview() { const u = $('#eVideo').value, e = embed(u), box = $('#vprev');
    if (EDIT.vfile) box.innerHTML = `<video src="${esc(EDIT.vfileUrl)}" controls></video><p class="hint">📁 ${esc(EDIT.vfile.name)} — ${(EDIT.vfile.size / 1048576).toFixed(1)}MB</p>`;
    else if (e) box.innerHTML = `<iframe src="${esc(e)}" allowfullscreen></iframe>`;
    else if (EDIT.video && EDIT.video.startsWith('media/')) box.innerHTML = `<video src="${esc(mediaUrl(EDIT.video))}" controls></video>`;
    else box.innerHTML = u ? '<p class="err">الرابط غير مدعوم.</p>' : ''; }
  $('#eVideo').oninput = () => { EDIT.vfile = null; vPreview(); };
  $('#vdrop').onclick = () => $('#eVFile').click();
  $('#eVFile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; if (f.size > 25 * 1048576) return toast('الملف أكبر من 25MB — ارفعه على يوتيوب وضع الرابط', true); EDIT.vfile = f; EDIT.vfileUrl = URL.createObjectURL(f); $('#eVideo').value = ''; vPreview(); };
  $('#eNewCat').onclick = async () => { const n = prompt('اسم القسم الجديد:'); if (!n || !n.trim()) return; const c = n.trim(); if ((SITE.categories || []).includes(c)) return ($('#eCat').value = c);
    try { SITE = await ghJson('data/site.json', (s) => ({ ...s, categories: [...(s.categories || []), c] }), 'admin: add category'); fillCats(); renderCats(); $('#eCat').value = c; toast('✔ أُضيف القسم'); } catch (e) { toast(e.message, true); } };
  $('#eCancel').onclick = () => { EDIT = { touched: false }; show('list'); };
  const prog = (t, p) => { const b = $('#eProg'); b.hidden = false; b.querySelector('span').textContent = t; b.querySelector('i').style.width = Math.round((p || 0) * 100) + '%'; };
  $('#ef').onsubmit = async (e) => {
    e.preventDefault(); const title = $('#eTitle').value.trim(); if (!title) return toast('اكتب العنوان', true);
    const btn = $('#eSave'); btn.disabled = true; const id = EDIT.id || ('n' + rid());
    try {
      const newImgs = EDIT.imgs.filter(x => x.blob), total = newImgs.length + (EDIT.vfile ? 1 : 0); let k = 0;
      for (const im of EDIT.imgs) if (im.blob) { k++; const p = `media/images/${id}-${rid()}.webp`; const data = b64.fromBytes(new Uint8Array(await im.blob.arrayBuffer()));
        await ghWrite(p, data, 'admin: upload image', (f) => prog(`رفع الصورة ${k} من ${total}…`, ((k - 1) + f) / total)); im.path = p; im.blob = null; }
      let video = $('#eVideo').value.trim();
      if (EDIT.vfile) { k++; const ext = (EDIT.vfile.name.split('.').pop() || 'mp4').toLowerCase(), p = `media/videos/${id}.${ext}`; const data = b64.fromBytes(new Uint8Array(await EDIT.vfile.arrayBuffer()));
        await ghWrite(p, data, 'admin: upload video', (f) => prog(`رفع الفيديو…`, ((k - 1) + f) / total)); video = p; EDIT.vfile = null; }
      else if (!video && EDIT.video && EDIT.video.startsWith('media/')) video = EDIT.video;
      prog('حفظ الخبر…', 0.98);
      const images = EDIT.imgs.map(x => x.path).filter(Boolean);
      const item = { id, type: EDIT.type, title, summary: $('#eSum').value.trim(), body: $('#eBody').value.trim(), category: $('#eCat').value, author: $('#eAuthor').value.trim(), image: images[0] || '', images, video: EDIT.type === 'video' ? video : '', breaking: $('#eBreak').checked, featured: $('#eFeat').checked, createdAt: new Date($('#eDate').value || Date.now()).toISOString() };
      NEWS = await ghJson('data/news.json', (l) => { l = l || []; const i = l.findIndex(x => x.id === id); if (i >= 0) l[i] = item; else l.unshift(item); return l; }, (EDIT.id ? 'admin: edit ' : 'admin: add ') + id);
      for (const p of EDIT.removed || []) if (!NEWS.some(x => (x.images || []).includes(p) || x.image === p)) await ghDelete(p, 'admin: remove image').catch(() => {});
      localStorage.setItem('cpAuthor', item.author); prog('✔ تم النشر', 1); toast(EDIT.id ? '✔ تم حفظ التعديلات' : '✔ تم نشر الخبر — يظهر في الموقع خلال دقيقة');
      EDIT = { touched: false }; renderAll(); setTimeout(() => { $('#eProg').hidden = true; show('list'); }, 700);
    } catch (er) { toast(er.message, true); prog('فشل: ' + er.message, 0); } finally { btn.disabled = false; }
  };

  // ---------------- categories ----------------
  function renderCats() {
    const cs = SITE.categories || [];
    $('#catList').innerHTML = cs.map((c, i) => `<div class="citem" data-i="${i}"><b>${esc(c)}</b><small>${NEWS.filter(n => n.category === c).length} خبر</small>
      <button class="btn sm" data-c="up" ${i ? '' : 'disabled'}>↑</button><button class="btn sm" data-c="down" ${i < cs.length - 1 ? '' : 'disabled'}>↓</button><button class="btn sm" data-c="ren">✏️</button><button class="btn sm danger" data-c="del">🗑</button></div>`).join('') || '<p class="hint">لا توجد أقسام.</p>';
  }
  async function saveCats(cs, moveFrom, moveTo, msg) {
    setSync('حفظ…'); SITE = await ghJson('data/site.json', (s) => ({ ...s, categories: cs }), msg);
    if (moveFrom != null) NEWS = await ghJson('data/news.json', (l) => (l || []).map(n => n.category === moveFrom ? { ...n, category: moveTo } : n), 'admin: move category news');
    renderAll(); setSync('✔ محفوظ');
  }
  $('#addCat').onclick = async () => { const c = $('#newCat').value.trim(); if (!c) return; if ((SITE.categories || []).includes(c)) return toast('القسم موجود', true); try { await saveCats([...(SITE.categories || []), c], null, null, 'admin: add category'); $('#newCat').value = ''; toast('✔ أُضيف'); } catch (e) { toast(e.message, true); } };
  $('#catList').onclick = async (e) => {
    const b = e.target.closest('[data-c]'); if (!b) return; const i = +b.closest('[data-i]').dataset.i, cs = [...(SITE.categories || [])], c = cs[i];
    try {
      if (b.dataset.c === 'up' || b.dataset.c === 'down') { const j = i + (b.dataset.c === 'up' ? -1 : 1); [cs[i], cs[j]] = [cs[j], cs[i]]; await saveCats(cs, null, null, 'admin: reorder categories'); }
      if (b.dataset.c === 'ren') { const n = (prompt('الاسم الجديد للقسم:', c) || '').trim(); if (!n || n === c) return; if (cs.includes(n)) return toast('الاسم مستخدم', true); cs[i] = n; await saveCats(cs, c, n, 'admin: rename category'); toast('✔ تمت إعادة التسمية ونُقلت أخباره'); }
      if (b.dataset.c === 'del') { const cnt = NEWS.filter(n => n.category === c).length, rest = cs.filter(x => x !== c);
        let to = rest[0]; if (cnt) { const a = prompt(`في القسم «${c}» ${cnt} خبر. اكتب رقم القسم الذي تُنقل إليه:\n` + rest.map((x, k) => `${k + 1}. ${x}`).join('\n'), '1'); if (a === null) return; to = rest[(+a || 1) - 1]; if (!to) return toast('رقم غير صحيح', true); }
        else if (!confirm(`حذف القسم «${c}»؟`)) return;
        await saveCats(rest, cnt ? c : null, to, 'admin: delete category'); toast('✔ حُذف القسم'); }
    } catch (er) { toast(er.message, true); }
  };

  // ---------------- media ----------------
  async function loadMedia() {
    $('#mGrid').innerHTML = '<p class="hint">تحميل…</p>';
    try { const [a, b] = await Promise.all([ghList('media/images'), ghList('media/videos')]); const files = [...a, ...b].filter(f => f.type === 'file'), used = new Set(NEWS.flatMap(n => [...(n.images || []), n.image, n.video]).filter(Boolean)); if (SITE.logo) used.add(SITE.logo);
      const total = files.reduce((s, f) => s + f.size, 0); $('#mInfo').textContent = `${files.length} ملف · ${(total / 1048576).toFixed(1)} MB`;
      $('#mGrid').innerHTML = files.map(f => `<div class="mitem"><div class="mp">${/\.(webp|png|jpe?g|gif|svg)$/i.test(f.name) ? `<img src="${esc(raw(f.path))}" loading="lazy" alt="">` : '🎬'}</div><div class="mi"><b title="${esc(f.name)}">${esc(f.name)}</b><span>${(f.size / 1024).toFixed(0)} KB · ${used.has(f.path) ? '<span class="use">مستخدم</span>' : '<span class="unused">غير مستخدم</span>'}</span><button class="btn sm danger" data-del="${esc(f.path)}">🗑 حذف</button></div></div>`).join('') || '<p class="hint">لا توجد ملفات.</p>';
    } catch (e) { $('#mGrid').innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }
  $('#mReload').onclick = loadMedia;
  $('#mGrid').onclick = async (e) => { const b = e.target.closest('[data-del]'); if (!b) return; const p = b.dataset.del, inUse = NEWS.some(n => [...(n.images || []), n.image, n.video].includes(p));
    if (!confirm(inUse ? '⚠️ هذا الملف مستخدم في خبر! حذفه سيترك الخبر بدون صورة. متابعة؟' : 'حذف الملف نهائياً؟')) return;
    try { await ghDelete(p, 'admin: delete media'); toast('✔ حُذف'); loadMedia(); } catch (er) { toast(er.message, true); } };

  // ---------------- live stream ----------------
  const LDAYS = ['يومياً', 'السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
  let LSCH = [];
  function liveEmbed(u) { let m; u = (u || '').trim(); if (!u) return '';
    if ((m = u.match(/youtube\.com\/channel\/(UC[\w-]{10,})/))) return `https://www.youtube.com/embed/live_stream?channel=${m[1]}&mute=1`;
    if ((m = u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|live\/))([\w-]{6,})/))) return `https://www.youtube.com/embed/${m[1]}?mute=1`;
    if (/facebook\.com|fb\.watch/.test(u)) return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(u)}&show_text=false`;
    if ((m = u.match(/twitch\.tv\/(\w+)/))) return `https://player.twitch.tv/?channel=${m[1]}&parent=${location.hostname}&muted=true`;
    if ((m = u.match(/kick\.com\/([\w-]+)/))) return `https://player.kick.com/${m[1]}?muted=true`; return ''; }
  function lPrev() { const u = $('#lUrl').value.trim(), e = liveEmbed(u); $('#lPrev').innerHTML = e ? `<iframe src="${esc(e)}" allowfullscreen></iframe>` : /\.m3u8/i.test(u) ? '<p class="hint">✔ رابط HLS — يُشغَّل في الموقع بمشغل مدمج.</p>' : u ? '<p class="hint">سيُعرض الرابط كما هو داخل الموقع.</p>' : ''; }
  function fillLive() { const L = SITE.live || {}; $('#lOn').checked = !!L.on; $('#lTitle').value = L.title || ''; $('#lNote').value = L.note || ''; $('#lUrl').value = L.url || ''; LSCH = structuredClone(L.schedule || []); renderSched(); lPrev(); }
  function renderSched() {
    $('#lSched').innerHTML = LSCH.map((s, i) => `<div class="citem" data-i="${i}"><select data-k="day" style="width:110px">${LDAYS.map(d => `<option ${d === s.day ? 'selected' : ''}>${d}</option>`).join('')}</select><input type="time" data-k="time" value="${esc(s.time)}" style="width:120px"><input data-k="title" value="${esc(s.title)}" placeholder="اسم البرنامج"><button type="button" class="btn sm danger" data-del>🗑</button></div>`).join('') || '<p class="hint">لا توجد برامج بعد.</p>';
    $$('#lSched [data-k]').forEach(i => i.oninput = () => { LSCH[+i.closest('[data-i]').dataset.i][i.dataset.k] = i.value; });
    $$('#lSched [data-del]').forEach(b => b.onclick = () => { LSCH.splice(+b.closest('[data-i]').dataset.i, 1); renderSched(); });
  }
  $('#lAdd').onclick = () => { LSCH.push({ day: 'يومياً', time: '20:00', title: '' }); renderSched(); };
  $('#lUrl').oninput = lPrev;
  $('#lf').onsubmit = async (e) => { e.preventDefault(); const btn = $('#lSave'); btn.disabled = true;
    try { const live = { on: $('#lOn').checked, title: $('#lTitle').value.trim(), note: $('#lNote').value.trim(), url: $('#lUrl').value.trim(), schedule: LSCH.filter(s => s.title && s.time) };
      SITE = await ghJson('data/site.json', (s) => ({ ...s, live }), 'admin: live stream'); fillLive(); toast(live.on ? '🔴 البث المباشر مفعّل — يظهر في الموقع خلال دقيقة' : '✔ حُفظ'); }
    catch (er) { toast(er.message, true); } finally { btn.disabled = false; } };

  // ---------------- settings ----------------
  function fillSettings() {
    const s = SITE, so = s.social || {};
    $('#sName').value = s.name || ''; $('#sNameEn').value = s.nameEn || ''; $('#sTag').value = s.tagline || ''; $('#sAbout').value = s.about || ''; $('#sColor').value = s.color || '#FFD014'; $('#sColor2').value = s.color2 || '#010159';
    $('#sEmail').value = s.email || ''; $('#sTicker').value = (s.ticker || []).join('\n'); $('#sWa').value = s.whatsapp || '';
    $('#sFb').value = so.facebook || ''; $('#sIg').value = so.instagram || ''; $('#sYt').value = so.youtube || ''; $('#sTt').value = so.tiktok || ''; $('#sX').value = so.x || ''; $('#sTg').value = so.telegram || '';
    $('#sLogoPrev').src = s.logo ? mediaUrl(s.logo) : 'assets/img/logo.png';
  }
  let LOGO = null; $('#sLogo').onchange = (e) => { LOGO = e.target.files[0] || null; if (LOGO) $('#sLogoPrev').src = URL.createObjectURL(LOGO); };
  $('#sf').onsubmit = async (e) => {
    e.preventDefault(); const btn = $('#sSave'); btn.disabled = true;
    try {
      let logo = SITE.logo || '';
      if (LOGO) { const ext = LOGO.type.includes('svg') ? 'svg' : LOGO.type.includes('webp') ? 'webp' : 'png', p = `media/images/logo-${rid()}.${ext}`; await ghWrite(p, b64.fromBytes(new Uint8Array(await LOGO.arrayBuffer())), 'admin: logo'); logo = p; LOGO = null; }
      const patch = { name: $('#sName').value.trim(), nameEn: $('#sNameEn').value.trim(), tagline: $('#sTag').value.trim(), about: $('#sAbout').value.trim(), color: $('#sColor').value, color2: $('#sColor2').value, email: $('#sEmail').value.trim(), ticker: $('#sTicker').value.split('\n').map(x => x.trim()).filter(Boolean), whatsapp: $('#sWa').value.trim(), logo,
        social: { facebook: $('#sFb').value.trim(), instagram: $('#sIg').value.trim(), youtube: $('#sYt').value.trim(), tiktok: $('#sTt').value.trim(), x: $('#sX').value.trim(), telegram: $('#sTg').value.trim() } };
      SITE = await ghJson('data/site.json', (s) => ({ ...s, ...patch }), 'admin: settings'); fillSettings(); toast('✔ حُفظت الإعدادات');
    } catch (er) { toast(er.message, true); } finally { btn.disabled = false; }
  };
  $('#backup').onclick = () => { const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), site: SITE, news: NEWS }, null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `cplus-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); };
  $('#pf').onsubmit = async (e) => {
    e.preventDefault(); const o = $('#pOld').value, n = $('#pNew').value;
    if (await sha256(AUTH.salt + ':' + o) !== AUTH.hash) return toast('كلمة السر الحالية غير صحيحة', true);
    if (n.length < 8) return toast('الجديدة قصيرة (8 أحرف على الأقل)', true); if (n !== $('#pNew2').value) return toast('التأكيد غير مطابق', true);
    try { const salt = rid() + rid(), hash = await sha256(salt + ':' + n); await ghWrite('data/auth.json', b64.fromBytes(enc.encode(JSON.stringify({ salt, hash }))), 'admin: change password'); AUTH = { salt, hash }; PW = n;
      if (localStorage.getItem('cpTokEnc')) await saveToken(GH.token, true); $('#pf').reset(); toast('✔ تم تغيير كلمة السر'); } catch (er) { toast(er.message, true); }
  };

  boot();
})();
