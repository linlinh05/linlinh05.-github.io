'use strict';
{
/* ---------- Tiện ích ---------- */
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const isHan = c => /\p{Script=Han}/u.test(c);
const hans = s => [...s].filter(isHan);
const zh = s => esc(s).replace(/([\p{Script=Han}]+)/gu, '<i lang="zh-CN">$1</i>');
const shuf = a => { a = [...a]; for (let i = a.length; i-- > 1;) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const uniq = a => [...new Set(a)];

/* ---------- Lưu trữ. Máy luôn giữ một bản. Có đăng nhập thì cloud.js đẩy srs, done, talked lên mạng cho từng người. ---------- */
let NS = 'hoctrung.', cloud = null;
const store = {
  mem: {},
  get(k, d) { try { const v = localStorage.getItem(NS + k); return v ? JSON.parse(v) : d; } catch { return this.mem[NS + k] ?? d; } },
  set(k, v) { this.mem[NS + k] = v; if (cloud && /^(srs|done|talked)$/.test(k)) cloud.push(); try { v == null ? localStorage.removeItem(NS + k) : localStorage.setItem(NS + k, JSON.stringify(v)); return true; } catch { return !!cloud; } },
};
let srs, done, extra, sess, hide, chat, talked, mode;
function load() { srs = store.get('srs', {}); done = store.get('done', {}); extra = store.get('extra', { words: [], lessons: [] }); sess = store.get('sess', null); hide = store.get('hide', false); chat = store.get('chat', null); talked = store.get('talked', {}); mode = store.get('mode', 'pick'); }
load();

/* ---------- Pinyin ---------- */
const MARK = { a: 'āáǎà', e: 'ēéěè', i: 'īíǐì', o: 'ōóǒò', u: 'ūúǔù', ü: 'ǖǘǚǜ' }, UN = {};
for (const v in MARK) [...MARK[v]].forEach((c, i) => UN[c] = [v, i + 1]);
const plain = s => [...s.normalize('NFC').toLowerCase()].map(c => UN[c]?.[0] ?? c).join('');
const toneOf = s => { for (const c of s.normalize('NFC').toLowerCase()) if (UN[c]) return UN[c][1]; return 0; };
function mark(s, t) { // đặt dấu cho một âm tiết không dấu
  s = plain(s); if (!t || t > 4) return s;
  let i = s.search(/[ae]/); if (i < 0) i = s.indexOf('ou'); if (i < 0) i = s.search(/[iouü](?=[^iouü]*$)/);
  return i < 0 ? s : s.slice(0, i) + MARK[s[i]][t - 1] + s.slice(i + 1);
}
const SYL = /^(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(?:iang|iong|uang|ueng|ang|eng|ong|ian|iao|ing|uai|uan|üan|ai|ei|ao|ou|an|en|er|ia|ie|iu|in|ua|uo|ui|un|ue|üe|ün|a|o|e|i|u|ü)$/;
function syls(p, n) { // tách "lǎoshī" thành ['lǎo','shī'] đúng n âm tiết
  const s = p.split('/')[0].normalize('NFC').toLowerCase().replace(/…/g, ' ').trim(), b = plain(s), memo = {};
  const go = (i, k) => {
    while (/[\s'’·-]/.test(s[i] ?? '')) i++;
    if (i >= s.length) return k ? null : [];
    if (!k) return null;
    const key = i + ',' + k; if (key in memo) return memo[key];
    for (let l = 6; l > 0; l--) {
      const t = b.slice(i, i + l);
      if (t.length === l && (SYL.test(t) || (t === 'r' && i)) && [...s.slice(i, i + l)].filter(c => UN[c]).length < 2) {
        const r = go(i + l, k - 1); if (r) return memo[key] = [s.slice(i, i + l), ...r];
      }
    }
    return memo[key] = null;
  };
  return go(0, n) || [];
}
const W_SYL = new Map();
const wsyl = w => { const k = w.h + w.p; if (!W_SYL.has(k)) W_SYL.set(k, syls(w.p, hans(w.h).length)); return W_SYL.get(k); };
const norm = s => s.normalize('NFC').toLowerCase().replace(/[^\p{L}]/gu, '');
function typed(s) { // ni3hao3 -> nǐhǎo, v -> ü
  s = s.normalize('NFC').replace(/v/g, 'ü').replace(/V/g, 'ü');
  let m; while ((m = s.match(/[1-5]/))) {
    const a = s.slice(0, m.index), b = s.slice(m.index + 1);
    s = a.replace(/([aeiouüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]+)([^aeiouüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]*)$/i, (_, v, c) => mark(v, +m[0]) + c) + b;
  }
  return s;
}
function accepts(w) { // mọi cách viết đúng: có hoặc không ghi biến điệu
  const ss = wsyl(w), hs = hans(w.h);
  if (!ss.length) return w.p.split('/').map(norm);
  let out = [''];
  ss.forEach((s, i) => {
    let o = [s]; const t = toneOf(s);
    if (t === 3 && ss[i + 1] && toneOf(ss[i + 1]) === 3) o.push(mark(s, 2));
    if (hs[i] === '不') o = ['bù', 'bú']; if (hs[i] === '一') o = ['yī', 'yí', 'yì'];
    if (w.h.includes('多少') && hs[i] === '少') o = ['shao', 'shǎo'];
    out = out.flatMap(a => o.map(b => a + b));
  });
  return uniq([...out.map(norm), ...w.p.split('/').map(norm)]);
}

/* ---------- Cách đọc bất quy tắc: tự nhận ra từ pinyin, nên từ mới thêm cũng có ---------- */
function rules(w) {
  const hs = hans(w.h), ss = wsyl(w), R = [], add = r => R.some(x => x.id === r.id) || R.push(r);
  if (w.h === '不') add({ id: 'bu', q: 'Đứng trước một chữ thanh 4, ví dụ 不是, chữ 不 đọc thế nào?', a: 'bú (thanh 2)', o: ['bù (thanh 4)', 'bū (thanh 1)', 'bu (thanh nhẹ)'], why: '不 vốn là bù. Hai thanh 4 liền nhau khó đọc, nên trước thanh 4 nó đổi thành bú: 不是 bú shì.' });
  if (w.h === '一') add({ id: 'yi', q: 'Đứng trước một chữ thanh 4, ví dụ 一次, chữ 一 đọc thế nào?', a: 'yí (thanh 2)', o: ['yī (thanh 1)', 'yì (thanh 4)', 'yǐ (thanh 3)'], why: 'Trước thanh 4 đọc yí: 一次 yí cì. Trước thanh 1, 2, 3 đọc yì. Khi đếm số thì giữ yī.' });
  const t3 = ss.map(s => toneOf(s) === 3), i3 = t3.findIndex((x, i) => x && t3[i + 1]);
  if (i3 >= 0 && !t3[i3 + 2]) {
    const v = f => ss.map((s, i) => f(s, i)).join(' ');
    add({ id: 'ton3', q: `Khi nói, ${w.h} đọc thành thế nào?`, a: v((s, i) => i === i3 ? mark(s, 2) : s), o: [v(s => s), v((s, i) => i === i3 + 1 ? mark(s, 2) : s), v((s, i) => i === i3 ? mark(s, 4) : s)], why: `Hai thanh 3 đứng cạnh nhau thì chữ trước (${hs[i3]}) đọc thành thanh 2. Khi viết pinyin vẫn giữ thanh 3: ${v(s => s)}.` });
  }
  ss.forEach((s, i) => {
    const b = plain(s), c = hs[i], at = `${c} (${s})`;
    if (i < ss.length - 1 && toneOf(ss[i + 1]) === 4 && (c === '不' || c === '一')) add({ id: 'bd' + c, q: `Chữ ${c} trong ${w.h} đọc thanh mấy?`, a: 'Thanh 2', o: ['Thanh 1', 'Thanh 3', 'Thanh 4'], why: `Đứng trước thanh 4, ${c} đổi sang thanh 2: ${c === '不' ? 'bú' : 'yí'}.` });
    if (c === '一' && i < ss.length - 1 && [1, 2, 3].includes(toneOf(ss[i + 1])) && !/[二三四五六七八九十]/.test(w.h)) add({ id: 'yi4', q: `Chữ 一 trong ${w.h} đọc thanh mấy?`, a: 'Thanh 4 (yì)', o: ['Thanh 1 (yī)', 'Thanh 2 (yí)', 'Thanh 3 (yǐ)'], why: '一 đứng trước thanh 1, 2, 3 thì đọc yì. Đứng trước thanh 4 thì đọc yí.' });
    if (/^(zh|ch|sh|r|z|c|s)i$/.test(b)) add({ id: 'i', q: `Chữ i trong ${at} đọc thế nào?`, a: 'Gần như “ư”', o: ['Như “i” trong “đi”', 'Như “ê”', 'Như “iê”'], why: 'i đứng ngay sau zh, ch, sh, r, z, c, s không đọc là “i” mà đọc gần như “ư”.' });
    if (/^([jqx]u|yu)/.test(b)) add({ id: 'u', q: `Chữ u trong ${at} đọc thế nào?`, a: 'ü, gần như “uy”', o: ['Như “u” trong “thu”', 'Như “ư”', 'Như “o”'], why: 'Sau j, q, x, y không bao giờ có u thường. Đó là ü bỏ hai chấm khi viết.' });
    if (/[^jqxy]ui$/.test(b)) add({ id: 'ui', q: `Vần ui trong ${at} là viết gọn của vần nào?`, a: 'uei', o: ['uai', 'üi', 'uo'], why: 'Có phụ âm đầu thì uei viết gọn thành ui. Khi đọc vẫn lướt qua âm “e”, gần như “uây”.' });
    if (/iu$/.test(b)) add({ id: 'iu', q: `Vần iu trong ${at} là viết gọn của vần nào?`, a: 'iou', o: ['iao', 'iü', 'ia'], why: 'Có phụ âm đầu thì iou viết gọn thành iu. Khi đọc vẫn lướt qua âm “o”, gần như “iâu”.' });
    if (/[^jqxy]un$/.test(b)) add({ id: 'un', q: `Vần un trong ${at} là viết gọn của vần nào?`, a: 'uen', o: ['uan', 'ün', 'ong'], why: 'Có phụ âm đầu thì uen viết gọn thành un. Khi đọc vẫn lướt qua âm “e”, gần như “uân”.' });
    if (/(ian|^yan)$/.test(b)) add({ id: 'ian', q: `Chữ a trong ${at} đọc thế nào?`, a: 'Gần như “ê”', o: ['Như “a” trong “ba”', 'Như “ơ”', 'Như “o”'], why: 'Trong vần ian, chữ a bị kéo gần về “ê”, nên ian đọc gần như “iên”, không phải “i-an”.' });
  });
  return R;
}

/* ---------- Nội dung ---------- */
const SEP = /[\s。？！，、,.?!]+/;
function parse(text) {
  const L = { name: '', words: [], gram: [], talk: [], err: [] }; let mode = '';
  text.split(/\r?\n/).forEach((raw, i) => {
    const l = raw.trim(), bad = m => L.err.push(`Dòng ${i + 1}: ${m}`); if (!l) return;
    let m;
    if ((m = l.match(/^BÀI\s*:\s*(.+)$/i))) return void (L.name = m[1].trim());
    if (/^TỪ( MỚI)?\s*:?$/i.test(l)) return void (mode = 'w');
    if (/^NGỮ PHÁP\s*:?$/i.test(l)) return void (mode = 'g');
    if (/^(HỘI THOẠI|GIAO TIẾP)\s*:?$/i.test(l)) return void (mode = 'h');
    const f = l.replace(/^([*=>#~]|[AB]\s*[:：])\s*/, '').split(/[|｜]/).map(x => x.trim());
    if (mode === 'w') {
      const [h, p, ng, ex = '', ep = '', ev = '', pos = '', hv = '', tip = ''] = f;
      if (!h || !p || !ng) return bad('cần đủ chữ Hán | pinyin | nghĩa.');
      if (!hans(h).length) return bad(`“${h}” không có chữ Hán.`);
      if (L.words.some(w => w.h === h)) return bad(`từ ${h} bị lặp.`);
      L.words.push({ h, p, ng, ex, ep, ev, pos, hv, tip });
    } else if (mode === 'g') {
      if (l[0] === '*') { if (!f[0]) return bad('thiếu tên điểm ngữ pháp.'); L.gram.push({ t: f[0], f: f[1] || '', u: f[2] || '', ex: [], od: [] }); }
      else if ('=>'.includes(l[0])) {
        const g = L.gram.at(-1); if (!g) return bad('câu phải nằm dưới một điểm ngữ pháp (dòng bắt đầu bằng *).');
        if (f.length < 3) return bad('câu cần đủ chữ Hán | pinyin | nghĩa.');
        const s = sent(f[0], f[1], f[2]); if (l[0] === '>' && s.k.length < 2) return bad('câu để sắp xếp phải tách từ bằng dấu cách.');
        g[l[0] === '=' ? 'ex' : 'od'].push(s);
      } else bad('dòng ngữ pháp phải bắt đầu bằng * hoặc = hoặc >.');
    } else if (mode === 'h') {
      const k = L.talk.at(-1), who = l.match(/^([AB])\s*[:：]/)?.[1];
      if (l[0] === '#') { if (f.length < 4) return bad('hội thoại cần đủ tên | tình huống | vai A | vai B.'); L.talk.push({ t: f[0], s: f[1], A: f[2], B: f[3], l: [] }); }
      else if (who || l[0] === '~') {
        if (f.length < 3) return bad('câu cần đủ chữ Hán | pinyin | nghĩa.');
        if (!k || (l[0] === '~' && !k.l.length)) return bad('câu phải nằm dưới một hội thoại (dòng bắt đầu bằng #).');
        if (who) k.l.push({ r: who, h: f[0], p: f[1], v: f[2], no: [] }); else k.l.at(-1).no.push({ h: f[0], p: f[1], v: f[2], y: f[3] || '' });
      } else bad('dòng hội thoại phải bắt đầu bằng # hoặc A: hoặc B: hoặc ~.');
    } else bad('chưa rõ thuộc phần nào. Cần dòng TỪ, NGỮ PHÁP hoặc HỘI THOẠI ở trước.');
  });
  if (!L.name) L.err.unshift('Thiếu dòng “BÀI: tên bài”.');
  if (!L.words.length) L.err.push('Chưa có từ nào.');
  return L;
}
function sent(h, p, v) { const e = (h.match(/[。？！?!.]\s*$/) || ['。'])[0].trim(); return { k: h.replace(/[。？！?!.]\s*$/, '').trim().split(/\s+/).filter(Boolean), e, p, v }; }
let T = [], W = {};
function build() {
  T = window.NOI_DUNG.map(n => ({ id: n.id, hsk: n.hsk, src: n.nguon, ...parse(n.text) }));
  for (const l of extra.lessons) T.push({ id: l.id, hsk: l.hsk, src: 'Bài bạn thêm', own: 1, ...parse(l.text) });
  for (const w of extra.words) { const t = T.find(t => t.id === w.t) || T[0]; if (!t.words.some(x => x.h === w.h)) t.words.push({ ...w, own: 1 }); }
  W = {}; for (const t of T) for (const w of t.words) W[w.h] ??= { ...w, tid: t.id };
}
build();
const topic = id => T.find(t => t.id === id);
function cut(s) { // tách câu ví dụ thành từ theo danh sách từ đang có
  const o = []; for (let i = 0; i < s.length;) { let l = Math.min(5, s.length - i); while (l > 1 && !W[s.slice(i, i + l)]) l--; o.push(s.slice(i, i + l)); i += l; } return o;
}
function sentences(ws, ts) { // câu dùng cho dạng điền từ
  const o = []; for (const t of ts) for (const g of t.gram) o.push(...g.ex, ...g.od);
  for (const w of ws) if (w.ex && w.ev) o.push({ k: cut(w.ex.replace(/\s/g, '')), e: '', p: w.ep, v: w.ev });
  return o;
}

/* ---------- Lịch ôn: 1, 3, 7, 14, 30 ngày ---------- */
const STEP = [1, 3, 7, 14, 30];
const today = () => { const d = new Date(); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); };
function grade(h, ok, first) {
  const n = today(); let r = srs[h];
  if (!r) r = srs[h] = { s: 0, d: n + 1, l: n, x: 0 };
  else if (first) return;
  else if (ok && r.d <= n) { r.s = Math.min(r.s + 1, 4); r.d = n + STEP[r.s]; r.l = n; }
  if (!ok) { r.s = 0; r.d = n + 1; r.l = n; r.x++; }
  r.t = Date.now();
  store.set('srs', srs);
}
const learned = () => Object.keys(srs).filter(h => W[h]);
const due = () => learned().filter(h => srs[h].d <= today());

/* ---------- Âm thanh ---------- */
let voice = null, tts = null;
const synth = window.speechSynthesis;
const pick = () => { try { const v = synth.getVoices().filter(v => /^(zh|cmn)/i.test(v.lang)); voice = v.find(v => /CN|Hans/i.test(v.lang)) || v.find(v => !/HK|yue/i.test(v.lang)) || null; } catch {} };
const audioUI = () => document.documentElement.classList.toggle('mute', !canSay());
const canSay = () => !!(voice || tts);
if (synth) { pick(); synth.addEventListener?.('voiceschanged', () => { pick(); audioUI(); }); }
window.claude?.use?.('tts').then(t => { tts = t; audioUI(); }, () => {});
audioUI();
function say(s) {
  if (voice) { synth.cancel(); const u = new SpeechSynthesisUtterance(s); u.voice = voice; u.lang = voice.lang; u.rate = .8; synth.speak(u); }
  else if (tts) tts.speak(s, { language: 'zh-CN', rate: .8 }).catch(e => { if (e?.code === 'not_granted') { tts = null; audioUI(); } });
}
const spk = (s, big) => `<button class="spk${big ? ' big' : ''}" data-say="${esc(s)}" aria-label="Nghe phát âm"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>`;

/* ---------- Tạo câu hỏi ---------- */
const LES = ['', 'Nhớ chữ', 'Mặt chữ', 'Viết chữ', 'Ngữ pháp trong bài', 'Tổng hợp'];
const SUB = ['', 'Vuốt thẻ đến khi nhớ hết', 'Nhìn chữ Hán, chọn phiên âm và nghĩa', 'Viết tay chữ Hán, gõ pinyin', 'Xem ví dụ rồi sắp xếp câu', '20 câu xáo trộn, đạt từ 80%'];
function mix(n, ws, ts, weight) { // trộn các dạng câu hỏi
  const S = sentences(ws, ts), OD = ts.flatMap(t => t.gram.flatMap(g => g.od)), has = new Set(ws.map(w => w.h));
  const kinds = ['pin', 'mean', 'rev', 'listen', 'fill', 'order', 'write'], share = [3, 3, 3, 3, 3, 3, 2], out = [];
  let bag = []; const next = f => { for (let k = 0; k < 2; k++) { const i = bag.findIndex(f); if (i >= 0) return bag.splice(i, 1)[0]; bag = [...bag, ...(weight ? weight() : shuf(ws))]; } return ws.find(f); };
  let ods = shuf(OD); const usedS = new Set();
  const need = {}; let sum = 0; kinds.forEach((k, j) => { const a = Math.round(n * sum / 20); sum += share[j]; need[k] = Math.round(n * sum / 20) - a; });
  const list = kinds.flatMap(k => Array(need[k]).fill(k)); while (list.length < n) list.push('mean'); list.length = n;
  for (let k of list) {
    if (k === 'order') { if (ods.length) { out.push({ k, s: ods.pop() }); continue; } k = 'rev'; }
    if (k === 'fill') {
      const c = shuf(S).find(s => !usedS.has(s.p) && s.k.length > 1 && s.k.some(x => has.has(x)));
      if (c) { usedS.add(c.p); const i = shuf(c.k.map((x, i) => i).filter(i => has.has(c.k[i])))[0]; out.push({ k, s: c, i, w: c.k[i] }); continue; }
      k = 'mean';
    }
    out.push({ k, w: next(() => true).h });
  }
  return shuf(out);
}
function start(kind, tid, les, ws) {
  const t = topic(tid); let q = [], title = '', retry = true;
  if (kind === 'les') {
    title = `${t.name}, bài ${les}`;
    if (les === 1) q = t.words.map(w => ({ k: 'card', w: w.h }));
    if (les === 2) q = shuf(t.words).map(w => ({ k: 'face', w: w.h }));
    if (les === 3) q = shuf(t.words).map(w => ({ k: 'write', w: w.h, r: 1 }));
    if (les === 4) q = t.gram.flatMap((g, i) => [{ k: 'gram', g: i }, ...g.od.map(s => ({ k: 'order', s }))]);
    if (les === 5) { q = mix(20, t.words, [t]); retry = false; }
  } else if (kind === 'card') { title = 'Ôn lại bằng thẻ'; q = ws.map(w => ({ k: 'card', w, again: 1 })); }
  else if (kind === 'rev') {
    title = `Ôn tổng hợp ${les} câu`; retry = false; const pool = learned().map(h => W[h]), n = today();
    const wt = h => (1 + Math.min(srs[h].x, 5) * 1.5 + Math.max(0, n - srs[h].d + 1) * .8);
    q = mix(les, pool, T.filter(t => t.words.some(w => srs[w.h])), () => pool.map(w => [Math.random() ** (1 / wt(w.h)), w]).sort((a, b) => b[0] - a[0]).map(x => x[1]));
  }
  else if (kind === 'big') { // ôn cả cặp bài lớn, tid là tên cặp bài. Từ chưa hỏi ở lần trước được hỏi trước.
    title = `Ôn tổng hợp ${tid}`; retry = false; const ts = T.filter(t => t.src === tid), ws = uniq(ts.flatMap(t => t.words.map(w => w.h))).map(h => W[h]);
    const last = store.get('big', {}), old = new Set(last[tid]);
    q = mix(les, ws, ts, () => [...shuf(ws.filter(w => !old.has(w.h))), ...shuf(ws.filter(w => old.has(w.h)))]);
    last[tid] = uniq(q.map(x => x.w).filter(Boolean)); store.set('big', last);
  }
  sess = { kind, tid, les, title, q, retry, total: q.length, ok: 0, n: 0, bad: [], badS: [] };
  save(); go('hoc');
}
const save = () => store.set('sess', sess);

/* ---------- Điều hướng ---------- */
const go = h => { if (location.hash.slice(1) === h) draw(); else location.hash = h; };
addEventListener('hashchange', () => { if (!window.CAU_HINH || cloud) draw(); });
let timer = 0, keys = null;
function draw() {
  clearTimeout(timer); keys = null; try { synth?.cancel(); } catch {}
  const h = location.hash.slice(1);
  if (h === 'hoc' && sess) return sess.q.length ? ask() : finish();
  if (h === 'noi' && chat && topic(chat.tid)?.talk[chat.i]) return talkPage();
  if (h === 'them') add(); else if (h === 'nguoi-hoc' && cloud?.owner) people(); else if (topic(h)) topicPage(topic(h)); else home();
  scrollTo(0, 0);
}
const nSteps = t => t.gram.some(g => g.od.length) ? 5 : 4;
const nDone = t => [1, 2, 3, 4, 5].filter(i => done[t.id]?.[i]).length;
const BIG = 30, bigId = s => 'on ' + s;
const grid = '<svg class="mi" viewBox="0 0 100 100" aria-hidden="true"><path d="M50 0V100M0 50H100M0 0L100 100M100 0L0 100"/></svg>';
const resume = () => sess?.q.length && sess.n ? `<button class="resume" data-go="hoc"><b>Làm tiếp: ${esc(sess.title)}</b><span>Còn ${sess.q.length} câu</span></button>` : '';

function home() {
  const L = learned().length, D = due().length;
  const row = t => `<button class="topic" data-go="${t.id}"><i lang="zh-CN">${esc(uniq(t.words.flatMap(w => hans(w.h))).slice(0, 2).join(''))}</i><span><b>${esc(t.name)}</b><small>${t.words.length} từ${t.talk.length ? `, ${t.talk.length} hội thoại` : ''}</small></span><em>${nDone(t)}/${nSteps(t)} bài</em></button>`;
  const big = s => { const d = done[bigId(s)]?.[5]; return `<button class="topic onbai" data-big="${esc(s)}"><i lang="zh-CN">复习</i><span><b>Ôn tổng hợp ${esc(s)}</b><small>${BIG} câu trộn từ và ngữ pháp của cả ${T.filter(t => t.src === s).length} chủ đề</small></span><em>${d ? `Đạt ${d}%` : 'Làm bài'}</em></button>`; };
  app.innerHTML = `<header class="band"><div class="in hero"><div><h1>Học tiếng Trung</h1>
    <p>${L ? (D ? `Hôm nay có <b>${D} từ</b> đến lịch ôn.` : `Bạn đã học <b>${L} từ</b>. Hôm nay chưa có từ nào đến lịch ôn.`) : 'Bắt đầu với chủ đề Chào hỏi. Nhớ được những thẻ đầu tiên thì phần Ôn tổng hợp sẽ mở.'}</p>
    ${L ? `<h2>Ôn tổng hợp</h2><div class="cnt">${[10, 20, 40].map(n => `<button class="btn w" data-rev="${n}">Ôn ${n} câu</button>`).join('')}</div>` : `<button class="btn w" data-go="chao-hoi">Vào học</button>`}
  </div><div class="cell">${grid}<i lang="zh-CN">好</i></div></div></header>
  <main class="in">${resume()}
  ${uniq(T.map(t => t.src)).map(s => `<h2>${esc(s)}</h2><div class="list">${T.filter(t => t.src === s).map(row).join('')}${T.some(t => t.src === s && !t.own) ? big(s) : ''}</div>`).join('')}
  <button class="btn line" data-go="them">Thêm từ hoặc thêm bài</button>
  ${cloud ? `<p class="note">Đang học với tài khoản ${esc(cloud.email)}. <button class="lnk" id="out">Đăng xuất</button>${cloud.owner ? ' <button class="lnk" data-go="nguoi-hoc">Người học</button>' : ''}</p>` : '<p class="note">Tiến độ đang lưu trên máy này, chưa có đăng nhập.</p>'}</main>`;
  const out = $('#out'); if (out) out.onclick = () => cloud.signOut();
  $$('[data-big]').forEach(b => b.onclick = () => start('big', b.dataset.big, BIG));
  $$('[data-rev]').forEach(b => b.onclick = () => start('rev', 0, +b.dataset.rev));
}
function topicPage(t) {
  const nx = [1, 2, 3, 4, 5].find(i => !done[t.id]?.[i] && !(i === 4 && nSteps(t) === 4));
  app.innerHTML = `<header class="band slim"><div class="in"><button class="back" data-go="home">Trang chủ</button><h1>${esc(t.name)}</h1><p>${esc(t.src)}, ${t.words.length} từ</p></div></header>
  <main class="in">${sess?.tid === t.id ? resume() : ''}<div class="list">${[1, 2, 3, 4, 5].map(i => {
    const off = i === 4 && nSteps(t) === 4, d = done[t.id]?.[i];
    return `<button class="les${i === nx ? ' next' : ''}" data-les="${i}" ${off ? 'disabled' : ''}><b class="no">${i}</b><span><b>${LES[i]}</b><small>${off ? 'Bài này chưa có ngữ pháp' : SUB[i]}</small></span><em>${d ? (i === 5 ? d + '%' : 'Xong') : i === nx ? 'Học' : ''}</em></button>`;
  }).join('')}</div>
  ${t.talk.length ? `<section class="talk"><div><h2>Giao tiếp</h2><p>Đóng một vai và nói chuyện với web. Mỗi lần vào là một câu chuyện khác, đã luyện ${uniq(talked[t.id] || []).length}/${t.talk.length}.</p></div><button class="btn" id="tk">${chat?.tid === t.id && !chat.end ? 'Nói chuyện tiếp' : 'Vào thực hành'}</button></section>` : ''}
  <h2>Từ trong bài</h2><ul class="words">${t.words.map(w => `<li><i lang="zh-CN">${esc(w.h)}</i><span><b>${esc(w.p)}</b>${esc(w.ng)}</span>${spk(w.h)}</li>`).join('')}</ul></main>`;
  const tk = $('#tk'); if (tk) tk.onclick = () => { if (!(chat?.tid === t.id && !chat.end)) openTalk(t.id); go('noi'); };
  $$('[data-les]').forEach(b => b.onclick = () => start('les', t.id, +b.dataset.les));
}

/* ---------- Khung làm bài ---------- */
function frame(body, foot = '') {
  const p = Math.round((sess.total - sess.q.length) / sess.total * 100);
  app.innerHTML = `<div class="top"><div class="in"><button class="back" data-go="${sess.kind === 'les' ? sess.tid : 'home'}">Thoát</button><div class="bar" role="progressbar" aria-label="Tiến độ" aria-valuenow="${p}" aria-valuemin="0" aria-valuemax="100"><span style="width:${p}%"></span></div><small>còn ${sess.q.length}</small></div></div><main class="in work">${body}<div id="fb" aria-live="polite"></div><div class="foot">${foot}</div></main>`;
  scrollTo(0, 0);
}
function answered(ok) { // ghi điểm, đưa câu sai xuống cuối nếu là bài học
  const q = sess.q.shift(); sess.n++;
  if (q.w && q.k !== 'card') grade(q.w, ok);
  if (q.k === 'card' && ok) grade(q.w, true, true);
  if (ok) sess.ok++;
  else { if (q.w) { if (!sess.bad.includes(q.w)) sess.bad.push(q.w); } else if (q.s) sess.badS.push(q.s); if (sess.retry) sess.q.push(q); }
  save();
}
const nextQ = () => sess.q.length ? ask() : finish();
function result(ok, html) { // hiện đúng sai và nút tiếp
  const f = $('#fb'); f.className = ok ? 'ok' : 'no'; f.innerHTML = `<b>${ok ? 'Đúng rồi' : 'Chưa đúng'}</b>${html ? `<p>${html}</p>` : ''}`;
  $('.foot').innerHTML = '<button class="btn" id="nx">Tiếp</button>'; $('#nx').onclick = nextQ; keys = { Enter: nextQ };
  $('.foot').scrollIntoView({ block: 'nearest' });
}
function choices(opts, right, cb, cls = '') {
  const o = shuf(uniq([right, ...opts]).slice(0, 4)), box = document.createElement('div'); box.className = 'opts ' + cls;
  o.forEach(x => { const b = document.createElement('button'); b.innerHTML = zh(x); b.onclick = () => { if (box.dataset.d) return; box.dataset.d = 1; keys = null; [...box.children].forEach((c, i) => { c.disabled = true; if (o[i] === right) c.classList.add('ok'); }); if (x !== right) b.classList.add('no'); cb(x === right); }; box.append(b); });
  keys = {}; o.forEach((_, i) => keys[i + 1] = () => box.children[i].click());
  return box;
}
const pool = w => { const t = topic(W[w.h]?.tid) || T[0]; const a = shuf(t.words.filter(x => x.h !== w.h)); return a.length < 4 ? [...a, ...shuf(Object.values(W).filter(x => x.h !== w.h && x.tid !== t.id))] : a; };
function optPin(w) {
  const ss = wsyl(w), c = accepts(w), out = [];
  if (ss.length) { const i = Math.random() * ss.length | 0, v = shuf([1, 2, 3, 4].filter(t => t !== toneOf(ss[i])))
    .map(t => ss.map((s, j) => j === i ? mark(s, t) : s).join(ss.length > 1 && w.p.includes(' ') ? ' ' : '')).filter(x => !c.includes(norm(x))); out.push(...v.slice(0, 1)); }
  const n = hans(w.h).length;
  for (const x of pool(w).sort((a, b) => Math.abs(hans(a.h).length - n) - Math.abs(hans(b.h).length - n))) if (out.length < 3 && !c.includes(norm(x.p)) && !out.includes(x.p)) out.push(x.p);
  return out.map(x => /^\p{Lu}/u.test(w.p) ? x : x.toLowerCase());
}
const SYN = ['你 您', '他 她', '他们 她们', '二 两', '元 块', '日 号', '天 两天', '月 下个月', '百 一百', '两 两天', '电子 词典', '欢迎 欢迎光临', '斤 公斤', '酒 啤酒', '书 一本书 本 两本书', '东西 东西南北', '还 再', '台 部', '件 条', '说 问', '汉语 中文', '学 学习', '越南语 越南文', '爸妈 父母', '多大 多少岁 多大年纪', '这 这是 这个', '那 那是 那个', '哪 哪儿', '呢 你呢', '一本书 两本书', '做 当 工作', '去 走', '好 好吃 好喝', '请 请问 问', '多少 几', '想 要', '准备好了 准备好了吗', '很 挺…的', '高 大', '矮 小'].map(s => s.split(' '));
const same = (a, b) => SYN.some(g => g.includes(a) && g.includes(b));
const optMean = w => uniq(pool(w).filter(x => x.ng !== w.ng && !same(x.h, w.h)).map(x => x.ng)).slice(0, 3);
const optHan = (w, ps) => pool(w).filter(x => x.ng !== w.ng && !same(x.h, w.h) && (!ps || norm(x.p) !== norm(w.p))).map(x => x.h).slice(0, 3);
const info = w => `<span class="ans"><i lang="zh-CN">${esc(w.h)}</i> <b>${esc(w.p)}</b> ${esc(w.ng)}</span>`;

function ask() {
  clearTimeout(timer); keys = null; let q = sess.q[0];
  if (q.w && !W[q.w]) { sess.q.shift(); save(); return nextQ(); }
  if (q.k === 'listen' && !canSay()) q.k = 'rev';
  VIEW[q.k](q, q.w && W[q.w]);
}
const soon = f => { timer = setTimeout(f, 650); };
const VIEW = {
  card(q, w) {
    const R = rules(w);
    frame(`<p class="hint">Vuốt phải nếu đã nhớ, vuốt trái nếu chưa</p>
    <article class="card${hide ? ' hide' : ''}" id="card"><span class="tag y">Đã nhớ</span><span class="tag n">Chưa nhớ</span>
      <div class="big n${Math.min(hans(w.h).length, 5)}" lang="zh-CN">${esc(w.h)}</div>${spk(w.h)}
      <div class="sec"><p class="py">${esc(w.p)}</p><p class="mean"><mark>${esc(w.ng)}</mark></p><p class="meta">${esc([w.pos, w.hv && 'Hán Việt: ' + w.hv].filter(Boolean).join(' · '))}</p>
      ${w.ex ? `<div class="ex">${spk(w.ex)}<p><i lang="zh-CN">${esc(w.ex)}</i><br><b>${esc(w.ep)}</b><br>${esc(w.ev)}</p></div>` : ''}
      ${w.tip ? `<p class="tip"><b>Mẹo nhớ:</b> ${zh(w.tip)}</p>` : ''}
      ${R.map(r => `<p class="rule"><b>Cách đọc:</b> ${zh(r.why)}</p>`).join('')}</div><button class="show">Chạm để xem nghĩa</button></article>
    <label class="chk"><input type="checkbox" id="hide" ${hide ? 'checked' : ''}> Che phiên âm và nghĩa để tự nhớ trước</label>`,
    `<button class="btn line" id="no">Chưa nhớ</button><button class="btn" id="yes">Đã nhớ</button>`);
    const c = $('#card'); let x0 = null, y0, dx = 0, out = false;
    const end = ok => { if (out) return; out = true; c.style.transition = 'transform .22s,opacity .22s'; c.style.transform = `translateX(${ok ? 120 : -120}%) rotate(${ok ? 8 : -8}deg)`; c.style.opacity = 0; setTimeout(() => { if (!c.isConnected) return; answered(ok); nextQ(); }, 200); };
    c.onpointerdown = e => { if (e.target.closest('button')) return; x0 = e.clientX; y0 = e.clientY; dx = 0; c.style.transition = ''; };
    c.onpointermove = e => { if (x0 == null) return; dx = e.clientX - x0; if (Math.abs(dx) < 8) return; try { c.setPointerCapture(e.pointerId); } catch {} c.style.transform = `translateX(${dx}px) rotate(${dx / 30}deg)`; c.dataset.s = dx > 40 ? 'y' : dx < -40 ? 'n' : ''; };
    c.onpointerup = () => { if (x0 == null) return; x0 = null; if (Math.abs(dx) > 90) end(dx > 0); else { c.style.transition = 'transform .2s'; c.style.transform = ''; c.dataset.s = ''; if (Math.abs(dx) < 8) c.classList.remove('hide'); } };
    c.onpointercancel = () => { x0 = null; c.style.transform = ''; c.dataset.s = ''; };
    $('.show').onclick = () => c.classList.remove('hide');
    $('#hide').onchange = e => { hide = e.target.checked; store.set('hide', hide); c.classList.toggle('hide', hide); };
    $('#yes').onclick = () => end(true); $('#no').onclick = () => end(false);
    keys = { ArrowRight: () => end(true), ArrowLeft: () => end(false), ' ': () => c.classList.remove('hide') };
  },
  face(q, w) { // chọn phiên âm, rồi nghĩa, rồi cách đọc
    let bad = false; const R = rules(w)[0];
    frame(`<div class="big n${Math.min(hans(w.h).length, 5)}" lang="zh-CN">${esc(w.h)}</div><div id="st"></div>`);
    const st = $('#st'), step = (label, opts, a, nxt, cls) => { const d = document.createElement('div'); d.innerHTML = `<h3>${zh(label)}</h3>`; d.append(choices(opts, a, ok => { if (!ok) bad = true; nxt(ok); }, cls)); st.append(d); d.scrollIntoView({ block: 'nearest' }); };
    const fin = why => { answered(!bad); if (!bad && !why) { $('#fb').className = 'ok'; $('#fb').innerHTML = '<b>Đúng rồi</b>'; say(w.h); soon(nextQ); } else result(!bad, `${info(w)}${why ? '<br>' + zh(why) : ''}`); };
    step('1. Phiên âm nào đúng?', optPin(w), w.p, () => step('2. Nghĩa là gì?', optMean(w), w.ng, () => R ? step('3. ' + R.q, R.o, R.a, () => fin(R.why), 'col') : fin(), 'col'));
  },
  pin(q, w) { one(`<h3>Phiên âm nào đúng?</h3><div class="big n${Math.min(hans(w.h).length, 5)}" lang="zh-CN">${esc(w.h)}</div>`, optPin(w), w.p, w); },
  mean(q, w) { one(`<h3>Từ này nghĩa là gì?</h3><div class="big n${Math.min(hans(w.h).length, 5)}" lang="zh-CN">${esc(w.h)}</div>`, optMean(w), w.ng, w, 'col'); },
  rev(q, w) { one(`<h3>Chọn chữ Hán đúng nghĩa</h3><p class="ask"><mark>${esc(w.ng)}</mark></p>`, optHan(w), w.h, w, 'han'); },
  listen(q, w) { one(`<h3>Nghe rồi chọn chữ Hán</h3><p class="ask">${spk(w.h, 1)}</p>`, optHan(w, 1), w.h, w, 'han'); say(w.h); },
  fill(q, w) {
    const t = q.s.k.map((x, i) => i === q.i ? '<u aria-label="chỗ trống">　　</u>' : esc(x)).join('');
    one(`<h3>Điền từ vào chỗ trống</h3><p class="line-zh" lang="zh-CN">${t}${esc(q.s.e)}</p><p class="vn">${esc(q.s.v)}</p>`, optHan(w), w.h, w, 'han', `<i lang="zh-CN">${esc(q.s.k.join('') + q.s.e)}</i><br><b>${esc(q.s.p)}</b><br>`);
  },
  gram(q) {
    const g = topic(sess.tid).gram[q.g];
    frame(`<article class="gram"><h2>${zh(g.t)}</h2>${g.f ? `<p class="formula">${zh(g.f)}</p>` : ''}<p>${zh(g.u)}</p>${g.ex.map(s => `<div class="ex">${spk(s.k.join(''))}<p><i lang="zh-CN">${esc(s.k.join('') + s.e)}</i><br><b>${esc(s.p)}</b><br>${esc(s.v)}</p></div>`).join('')}</article>`, '<button class="btn" id="nx">Làm bài sắp xếp câu</button>');
    const f = () => { answered(true); nextQ(); }; $('#nx').onclick = f; keys = { Enter: f };
  },
  order(q) {
    const s = q.s, ans = []; let bank = shuf(s.k.map((x, i) => i)); if (bank.every((x, i) => x === i)) bank.reverse();
    frame(`<h3>Sắp xếp thành câu</h3><p class="ask"><mark>${esc(s.v)}</mark></p><div class="slot" id="slot"></div><div class="bank" id="bank"></div>`, '<button class="btn" id="ck" disabled>Kiểm tra</button>');
    let over = false; const chip = (i, on) => `<button data-c="${i}" ${on ? 'disabled' : ''} lang="zh-CN">${esc(s.k[i])}</button>`;
    const pt = () => { $('#slot').innerHTML = ans.map(i => chip(i)).join('') || '<small>Chạm vào các từ bên dưới theo thứ tự</small>'; $('#bank').innerHTML = bank.map(i => chip(i, ans.includes(i))).join(''); $('#ck') && ($('#ck').disabled = ans.length < s.k.length); };
    pt();
    $('#bank').onclick = e => { const b = e.target.closest('[data-c]'); if (b && !over) { ans.push(+b.dataset.c); pt(); } };
    $('#slot').onclick = e => { const b = e.target.closest('[data-c]'); if (b && !over) { ans.splice(ans.indexOf(+b.dataset.c), 1); pt(); } };
    const ck = () => { if (over || ans.length < s.k.length) return; over = true; const ok = ans.map(i => s.k[i]).join('') === s.k.join(''); $('#slot').classList.add(ok ? 'ok' : 'no'); answered(ok); say(s.k.join('')); result(ok, `<i lang="zh-CN">${esc(s.k.join('') + s.e)}</i><br><b>${esc(s.p)}</b><br>${esc(s.v)}`); };
    $('#ck').onclick = ck; keys = { Enter: ck };
  },
  async write(q, w) {
    const cs = hans(w.h), R = q.r ? rules(w).at(-1) : null; let i = 0, helped = false, pinOK = true, hw = null, live = true;
    frame(`<h3>Viết chữ Hán</h3><p class="ask"><mark>${esc(w.ng)}</mark></p><p class="meta mid">${esc([w.pos, cs.length + ' chữ'].filter(Boolean).join(' · '))}</p>
      <div class="cells" id="cells">${cs.map(() => '<span></span>').join('')}</div><div class="pad" id="pad">${grid}<div id="hw"></div></div><div class="tools" id="tools"></div><div id="st"></div>`);
    const pad = $('#pad'), box = $('#hw'), tools = $('#tools'), cell = () => $$('#cells span')[i];
    const css = v => { const e = document.createElement('i'); e.style.color = `var(${v})`; pad.append(e); const c = getComputedStyle(e).color; e.remove(); return c; };
    const nextChar = () => { cell().textContent = cs[i]; cell().className = 'on'; i++; if (i < cs.length) one1(); else pin(); };
    const one1 = async () => {
      const c = cs[i], d = await strokes(c); if (!pad.isConnected) return; box.innerHTML = ''; cell().className = 'cur';
      if (!d || !window.HanziWriter) return free(c);
      const z = Math.min(pad.clientWidth, 300);
      hw = HanziWriter.create(box, c, { width: z, height: z, padding: 14, showCharacter: false, showOutline: false, strokeColor: css('--ink'), outlineColor: css('--soft'), drawingColor: css('--red'), highlightColor: css('--red'), drawingWidth: 20, showHintAfterMisses: 3, charDataLoader: (_, ok) => ok(d) });
      const quiz = () => hw.quiz({ leniency: 1.2, onMistake: s => { if (s.mistakesOnStroke >= 3) helped = true; }, onComplete: () => setTimeout(() => pad.isConnected && nextChar(), 450) });
      quiz();
      tools.innerHTML = '<button id="see">Xem cách viết</button><button id="re">Viết lại chữ này</button>';
      $('#see').onclick = async () => { helped = true; hw.cancelQuiz(); $('#see').disabled = true; const me = hw; await me.animateCharacter(); if (!pad.isConnected || me !== hw) return; await me.hideCharacter(); $('#see').disabled = false; quiz(); };
      $('#re').onclick = () => one1();
    };
    const free = c => { // chữ chưa có dữ liệu nét: viết tự do rồi tự so
      const v = document.createElement('canvas'), z = Math.min(pad.clientWidth, 300); v.width = v.height = z * 2; v.style.cssText = `width:${z}px;height:${z}px`; box.append(v);
      const g = v.getContext('2d'); g.lineWidth = 16; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = css('--ink'); let on = false; const at = e => { const r = v.getBoundingClientRect(); return [(e.clientX - r.left) * 2, (e.clientY - r.top) * 2]; };
      v.onpointerdown = e => { on = true; v.setPointerCapture(e.pointerId); g.beginPath(); g.moveTo(...at(e)); }; v.onpointermove = e => { if (on) { g.lineTo(...at(e)); g.stroke(); } }; v.onpointerup = v.onpointercancel = () => on = false;
      tools.innerHTML = '<button id="re">Xóa</button><button id="cmp">So với mẫu</button>'; $('#re').onclick = () => one1();
      $('#cmp').onclick = () => { cell().textContent = c; tools.innerHTML = '<button id="bad">Tôi viết sai</button><button id="good">Tôi viết đúng</button>'; $('#bad').onclick = () => { helped = true; nextChar(); }; $('#good').onclick = nextChar; };
    };
    const pin = () => {
      hw = null; pad.hidden = true; tools.innerHTML = '';
      $('#st').innerHTML = `<form id="pf"><label for="py"><h3>Gõ pinyin</h3></label><input id="py" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="ví dụ ni3hao3"><div class="tones">${['¯', '´', 'ˇ', '`'].map((m, t) => `<button type="button" data-t="${t + 1}" aria-label="Thanh ${t + 1}">${m}<small>${t + 1}</small></button>`).join('')}<button type="button" data-t="v">ü</button></div><p class="hint">Gõ xong mỗi âm thì bấm dấu, hoặc gõ số 1 đến 4. Thanh nhẹ thì bỏ trống.</p><button class="btn">Kiểm tra</button></form>`;
      const f = $('#pf'), n = $('#py'); n.focus({ preventScroll: true });
      n.oninput = () => { if (/[1-5v]/i.test(n.value)) n.value = typed(n.value); };
      $$('[data-t]', f).forEach(b => { b.onpointerdown = e => e.preventDefault(); b.onclick = () => { n.value = typed(n.value + b.dataset.t); n.focus({ preventScroll: true }); }; });
      f.onsubmit = e => { e.preventDefault(); const v = norm(typed(n.value)); if (!v) return n.focus(); const A = accepts(w); pinOK = A.includes(v); n.disabled = true; n.className = pinOK ? 'ok' : 'no'; $$('button', f).forEach(b => b.remove()); $('.hint', f).textContent = pinOK ? 'Đúng.' : `${A.some(a => plain(a) === plain(v)) ? 'Đúng chữ cái nhưng sai thanh điệu' : 'Chưa đúng'}. Đáp án: ${w.p}`; R ? rule() : fin(); };
    };
    const rule = () => { const d = document.createElement('div'); d.innerHTML = `<h3>${zh(R.q)}</h3>`; d.append(choices(R.o, R.a, ok => { if (!ok) pinOK = false; fin(R.why); }, 'col')); $('#st').append(d); d.scrollIntoView({ block: 'nearest' }); };
    const fin = why => { const ok = !helped && pinOK; answered(ok); say(w.h); result(ok, `${info(w)}${helped ? '<br>Bạn cần xem gợi ý khi viết, nên từ này được tính là chưa nhớ.' : ''}${why ? '<br>' + zh(why) : ''}`); };
    one1();
  },
};
function one(head, opts, a, w, cls = '', extraHtml = '') {
  frame(head + '<div id="o"></div>');
  $('#o').append(choices(opts, a, ok => { answered(ok); if (canSay() && sess.q[0]?.k !== 'x') say(w.h); if (ok) { $('#fb').className = 'ok'; $('#fb').innerHTML = `<b>Đúng rồi</b><p>${info(w)}</p>`; timer = setTimeout(nextQ, 1100); } else result(false, extraHtml + info(w)); }, cls));
}
/* Dữ liệu nét chữ: tệp nhỏ cho bài hiện tại, tệp lớn cho các chữ HSK 1-2 khác, sau cùng là kho trên mạng */
const ST = {}, FILES = {}; const file = f => FILES[f] ??= fetch(f).then(r => r.ok ? r.json() : Promise.reject()).then(d => Object.assign(ST, d)).catch(() => { delete FILES[f]; });
async function strokes(c) {
  if (!ST[c]) await file('net-chu-1.json'); if (!ST[c]) await file('net-chu-2.json');
  if (!ST[c]) try { const r = await fetch(`https://cdn.jsdelivr.net/npm/hanzi-writer-data@2.0.1/${encodeURIComponent(c)}.json`); if (r.ok) ST[c] = await r.json(); } catch {}
  return ST[c];
}

/* ---------- Giao tiếp: hội thoại soạn sẵn, chạy không cần mạng hay AI ---------- */
let micOff = false, said = '';
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const keepChat = () => store.set('chat', chat);
function openTalk(tid, i, role) { // không lặp lại câu chuyện nào cho đến khi đi hết một vòng
  const n = topic(tid).talk.length, last = chat?.tid === tid ? chat.i : -1;
  if (i == null) { let bag = (store.get('bag', {})[tid] || []).filter(x => x < n); if (!bag.length) { bag = shuf([...Array(n).keys()]); if (n > 1 && bag[0] === last) bag.push(bag.shift()); } i = bag.shift(); store.set('bag', { ...store.get('bag', {}), [tid]: bag }); }
  chat = { tid, i, role: role || (Math.random() < .5 ? 'A' : 'B'), pos: 0, miss: [], end: false }; keepChat();
}
const hanOnly = s => hans(s).join('').replace(/她/g, '他');
function match(txt, l) { // nhận chữ Hán hoặc pinyin có dấu, không dấu
  if (hans(txt).length) return hanOnly(txt) === hanOnly(l.h) ? 'ok' : '';
  const fix = s => norm(typed(s)), a = fix(txt), b = norm(l.p); if (a === b || a === b.replace(/bú/g, 'bù')) return 'ok';
  return plain(a) === plain(b) ? 'tone' : '';
}
function talkPage() {
  const t = topic(chat.tid), k = t.talk[chat.i], me = chat.role, N = k.l.length;
  while (chat.pos < N && k.l[chat.pos].r !== me) chat.pos++;
  if (chat.pos >= N && !chat.end) { chat.end = true; talked[t.id] = uniq([...(talked[t.id] || []), chat.i]); store.set('talked', talked); }
  keepChat(); keys = null;
  const cur = k.l[chat.pos], bub = (l, i) => `<div class="bub ${l.r === me ? 'me' : 'you'}"><div>${spk(l.h)}<p><i lang="zh-CN">${esc(l.h)}</i><b>${esc(l.p)}</b><span class="vi" ${chat.end ? '' : 'hidden'}>${esc(l.v)}</span></p></div>${chat.end ? '' : '<button class="lnk" data-vi>Xem nghĩa</button>'}${chat.miss.includes(i) ? '<small>Câu này bạn cần xem lại</small>' : ''}</div>`;
  app.innerHTML = `<div class="top"><div class="in"><button class="back" data-go="${t.id}">Thoát</button><b class="ttl">${esc(k.t)}</b></div></div><main class="in work chat">
  <div class="scene"><p>${esc(k.s)}</p><p>Bạn là <b>${esc(k[me])}</b>. Web là <b>${esc(k[me === 'A' ? 'B' : 'A'])}</b>.</p>${chat.end || k.l.slice(0, chat.pos).some(l => l.r === me) ? '' : '<button class="lnk" id="swap">Đổi vai</button> <button class="lnk" id="other">Đổi câu chuyện</button>'}</div>
  <div class="log">${k.l.slice(0, chat.pos).map(bub).join('')}</div>
  ${chat.end ? endHtml(k, t) : `<section class="turn"><div class="lv" role="group" aria-label="Cách trả lời"><button data-m="pick" aria-pressed="${mode === 'pick'}">Chọn câu</button><button data-m="type" aria-pressed="${mode === 'type'}">Tự viết câu</button></div><div id="ans"></div><div id="fb" aria-live="polite"></div></section>`}</main>`;
  $$('[data-vi]').forEach(b => b.onclick = () => { b.previousElementSibling.querySelector('.vi').hidden = false; b.remove(); });
  const on = (s, f) => { const b = $(s); if (b) b.onclick = f; }, again = (i, r) => { openTalk(t.id, i, r); said = ''; talkPage(); scrollTo(0, 0); }, flip = me === 'A' ? 'B' : 'A';
  on('#swap', () => again(chat.i, flip)); on('#flip', () => again(chat.i, flip)); on('#other', () => again()); on('#more', () => again());
  const prev = k.l[chat.pos - 1], key = [chat.i, me, chat.pos].join(); if (prev && prev.r !== me && said !== key) { said = key; say(prev.h); }
  if (chat.end) { if (chat.pos) $('.done').scrollIntoView({ block: 'center' }); return; }
  $$('[data-m]').forEach(b => b.onclick = () => { mode = b.dataset.m; store.set('mode', mode); talkPage(); });
  const box = $('#ans'), miss = () => { if (!chat.miss.includes(chat.pos)) chat.miss.push(chat.pos); keepChat(); };
  const good = note => { const f = $('#fb'), nx = () => { clearTimeout(timer); chat.pos++; talkPage(); }; $$('button,input', box).forEach(e => e.disabled = true); say(cur.h); f.className = 'ok'; f.innerHTML = `<b>Đúng rồi</b><p><i lang="zh-CN">${esc(cur.h)}</i><br><b>${esc(cur.p)}</b><br>${esc(cur.v)}${note ? '<br>' + esc(note) : ''}</p><button class="btn" id="nx">Nói tiếp</button>`; $('#nx').onclick = nx; keys = { Enter: nx }; $('#nx').scrollIntoView({ block: 'nearest' }); };
  const cue = `<p class="cue">Bạn muốn nói: <mark>${esc(cur.v)}</mark></p>`;
  if (mode === 'pick') {
    const no = cur.no.length ? cur.no : shuf(uniq(t.talk.flatMap(x => x.l)).filter(l => l.h !== cur.h && l.v !== cur.v)).slice(0, 2);
    box.innerHTML = `${cur.no.length ? `<p>${chat.pos ? 'Bạn đáp lại thế nào?' : 'Bạn mở đầu thế nào?'} <button class="lnk" id="cue">Gợi ý ý cần nói</button></p>` : cue}<div class="opts col say"></div>`;
    on('#cue', () => { $('#cue').parentElement.outerHTML = cue; });
    const o = $('.say'), L = shuf([cur, ...no]); L.forEach(l => { const b = document.createElement('button'); b.innerHTML = `<i lang="zh-CN">${esc(l.h)}</i><small>${esc(l.p)}</small>`; b.onclick = () => { if (l === cur) { b.classList.add('ok'); keys = null; good(); } else { miss(); b.classList.add('no'); b.disabled = true; $('#fb').className = 'no'; $('#fb').innerHTML = `<b>Chưa hợp</b><p>${zh(l.v)}<br>${zh(l.y || 'Câu này không đúng ý cần nói.')}</p><p>Bạn chọn lại nhé.</p>`; $('#fb').scrollIntoView({ block: 'nearest' }); } }; o.append(b); });
    keys = {}; L.forEach((_, i) => keys[i + 1] = () => o.children[i].click());
  } else {
    box.innerHTML = `${cue}<form id="tf"><label for="say">Viết chữ Hán hoặc pinyin</label><input id="say" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">${SR && !micOff ? '<button type="button" class="btn line" id="mic">Nói bằng giọng</button>' : ''}<button class="btn">Trả lời</button><button type="button" class="lnk" id="mod">Xem câu mẫu</button></form><p id="mm" aria-live="polite"></p>`;
    const n = $('#say'), bad = h => { $('#fb').className = 'no'; $('#fb').innerHTML = h; $('#fb').scrollIntoView({ block: 'nearest' }); };
    $('#tf').onsubmit = e => { e.preventDefault(); if (!n.value.trim()) return n.focus(); const m = match(n.value, cur); if (m) return good(m === 'tone' ? 'Chữ cái đúng. Bạn xem lại dấu thanh ở pinyin trên nhé.' : ''); miss(); bad('<b>Chưa khớp</b><p>Bạn sửa lại, hoặc bấm “Xem câu mẫu”. Câu của bạn có thể vẫn đúng theo cách nói khác, web chỉ so với câu trong bài.</p>'); };
    $('#mod').onclick = () => { miss(); bad(`<b>Câu mẫu</b><p><i lang="zh-CN">${esc(cur.h)}</i><br><b>${esc(cur.p)}</b></p><p>Bạn viết lại câu này để nói tiếp.</p>`); };
    on('#mic', () => { const R = new SR(), b = $('#mic'); R.lang = 'zh-CN'; R.maxAlternatives = 5; b.textContent = 'Đang nghe…'; b.disabled = true;
      R.onresult = e => { const a = [...e.results[0]].map(x => x.transcript); n.value = a.find(x => match(x, cur)) || a[0]; $('#tf').requestSubmit(); };
      R.onerror = e => { if (/not-allowed|service|audio-capture/.test(e.error)) { micOff = true; b.remove(); $('#mm').textContent = 'Ở đây chưa nói bằng giọng được, bạn viết câu trả lời nhé.'; } else $('#mm').textContent = 'Chưa nghe rõ, bạn thử lại nhé.'; };
      R.onend = () => { b.textContent = 'Nói bằng giọng'; b.disabled = false; }; try { R.start(); } catch { R.onend(); } });
  }
  if (chat.pos) $('.turn').scrollIntoView({ block: 'end' });
}
const endHtml = (k, t) => { const n = k.l.filter(l => l.r === chat.role).length, m = chat.miss.length; return `<section class="done"><h2>${m ? `Bạn đáp đúng ngay ${n - m}/${n} câu` : 'Bạn đáp đúng ngay cả ' + n + ' câu'}</h2><div class="foot col">${t.talk.length > 1 ? '<button class="btn" id="more">Câu chuyện khác</button>' : ''}<button class="btn line" id="flip">Đóng vai ${esc(k[chat.role === 'A' ? 'B' : 'A'])}</button><button class="btn line" data-go="${t.id}">Về chủ đề</button></div></section>`; };

/* ---------- Kết quả ---------- */
function finish() {
  const s = sess, pc = Math.round(s.ok / (s.n || 1) * 100), test = !s.retry, pass = !test || pc >= 80;
  if (s.kind === 'les') { const d = done[s.tid] ??= {}; if (s.les === 5) { if (pass) d[5] = Math.max(d[5] || 0, pc); } else d[s.les] = 1; store.set('done', done); }
  if (s.kind === 'big' && pass) { const d = done[bigId(s.tid)] ??= {}; d[5] = Math.max(d[5] || 0, pc); store.set('done', done); }
  store.set('sess', null);
  const t = topic(s.tid), nx = s.kind === 'les' && s.les < 5 ? (s.les === 3 && nSteps(t) === 4 ? 5 : s.les + 1) : 0;
  app.innerHTML = `<header class="band"><div class="in hero"><div><h1>${test ? `${s.ok}/${s.n} câu đúng` : 'Xong bài'}</h1><p>${test ? (s.kind !== 'rev' ? (pass ? `Đạt ${pc}%, qua bài ${s.kind === 'big' ? `ôn ${esc(s.tid)}` : 'tổng hợp'}.` : `Được ${pc}%, cần từ 80% để qua. Ôn lại từ sai rồi làm lại nhé.`) : `Đạt ${pc}%. Từ sai sẽ được hỏi lại sớm hơn.`) : esc(s.title) + (s.bad.length + s.badS.length ? `. ${s.bad.length + s.badS.length} câu phải làm lại mới đúng.` : '. Không sai câu nào.')}</p></div><div class="cell">${grid}<i lang="zh-CN">${pass ? '好' : '再'}</i></div></div></header>
  <main class="in">${s.bad.length ? `<h2>${s.les === 1 || s.kind === 'card' ? 'Từ lúc đầu chưa nhớ' : 'Từ cần xem lại'}</h2><ul class="words">${s.bad.filter(h => W[h]).map(h => `<li><i lang="zh-CN">${esc(h)}</i><span><b>${esc(W[h].p)}</b>${esc(W[h].ng)}</span>${spk(h)}</li>`).join('')}</ul>` : ''}
  ${s.badS.length ? `<h2>Câu cần xem lại</h2>${uniq(s.badS).map(x => `<div class="ex">${spk(x.k.join(''))}<p><i lang="zh-CN">${esc(x.k.join('') + x.e)}</i><br><b>${esc(x.p)}</b><br>${esc(x.v)}</p></div>`).join('')}` : ''}
  <div class="foot col">${s.bad.length ? `<button class="btn${pass ? ' line' : ''}" id="ag">Ôn lại ${s.bad.length} từ này bằng thẻ</button>` : ''}${test && (s.kind === 'big' || s.kind === 'les' && !pass) ? `<button class="btn line" id="rt">${s.kind === 'big' ? `Làm ${BIG} câu khác` : 'Làm lại 20 câu'}</button>` : ''}${nx ? `<button class="btn" id="nl">Bài ${nx}: ${LES[nx]}</button>` : ''}<button class="btn line" data-go="${s.kind === 'les' ? s.tid : 'home'}">${s.kind === 'les' ? 'Về chủ đề' : 'Về trang chủ'}</button></div></main>`;
  const on = (id, f) => { const b = $(id); if (b) b.onclick = f; };
  on('#ag', () => start('card', '', 0, s.bad.filter(h => W[h]))); on('#rt', () => start(s.kind, s.tid, s.les)); on('#nl', () => start('les', s.tid, nx));
  sess = null; scrollTo(0, 0);
}

/* ---------- Thêm từ, thêm bài ---------- */
const MAU = `BÀI: Cảm ơn, xin lỗi
TỪ
谢谢 | xièxie | cảm ơn | 谢谢你！ | Xièxie nǐ! | Cảm ơn bạn! | Động từ | tạ tạ
不客气 | bú kèqi | đừng khách sáo | 不客气！ | Bú kèqi! | Đừng khách sáo!
对不起 | duìbuqǐ | xin lỗi | 老师，对不起！ | Lǎoshī, duìbuqǐ! | Em xin lỗi cô!
没关系 | méi guānxi | không sao | 没关系！ | Méi guānxi! | Không sao!
NGỮ PHÁP
* Cảm ơn ai đó | 谢谢 + người | Người được cảm ơn đứng ngay sau 谢谢.
= 谢谢 你 ！ | Xièxie nǐ! | Cảm ơn bạn!
> 谢谢 老师 ！ | Xièxie lǎoshī! | Em cảm ơn cô!
HỘI THOẠI
# Cảm ơn cô giáo | Cô vừa giúp bạn làm bài. | Học sinh | Cô giáo
A: 谢谢老师！ | Xièxie lǎoshī! | Em cảm ơn cô!
~ 对不起！ | Duìbuqǐ! | Em xin lỗi! | Được giúp thì cảm ơn, không xin lỗi.
B: 不客气！ | Bú kèqi! | Đừng khách sáo!
~ 没关系！ | Méi guānxi! | Không sao! | 没关系 dùng để đáp lại 对不起.`;
function add() {
  const d = store.get('draft', {}), own = [...extra.lessons.map(l => ({ id: l.id, n: parse(l.text).name, k: 'lessons', m: 'cả bài', o: l })), ...extra.words.map(w => ({ id: w.h, n: `${w.h} ${w.p}`, k: 'words', m: w.ng, o: w }))];
  const F = [['h', 'Chữ Hán', 1], ['p', 'Pinyin (gõ xie4xie cũng được)', 1], ['ng', 'Nghĩa tiếng Việt', 1], ['ex', 'Câu ví dụ', 0], ['ep', 'Pinyin của ví dụ', 0], ['ev', 'Nghĩa của ví dụ', 0]];
  app.innerHTML = `<header class="band slim"><div class="in"><button class="back" data-go="home">Trang chủ</button><h1>Thêm kiến thức mới</h1><p>Từ mới tự có đủ các dạng bài và vào phần Ôn tổng hợp.</p></div></header><main class="in two">
  <section><h2>Thêm từ</h2><form id="wf">${F.map(([k, l, r]) => `<label for="w-${k}">${l}${r ? '' : ' <small>không bắt buộc</small>'}</label><input id="w-${k}" type="text" value="${esc(d[k])}" autocomplete="off" autocapitalize="off" spellcheck="false" ${r ? 'required' : ''}>`).join('')}
    <label for="w-t">Vào chủ đề</label><select id="w-t">${T.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select><p id="wm" aria-live="polite"></p><button class="btn">Lưu từ</button></form></section>
  <section><h2>Thêm bài</h2><p>Dán cả bài theo mẫu vào ô dưới. <button class="lnk" id="mau" type="button">Xem bài mẫu</button></p><form id="lf"><label for="l-x">Nội dung bài</label><textarea id="l-x" rows="12" spellcheck="false">${esc(d.x)}</textarea><p id="lm" aria-live="polite"></p><button class="btn">Lưu bài</button></form></section>
  ${own.length ? `<section class="full"><h2>Đã thêm</h2><ul class="own">${own.map((o, i) => `<li><span><b>${zh(o.n)}</b> ${esc(o.m)}</span>${!cloud || cloud.owner || !o.o.by || o.o.by === cloud.uid ? `<button class="btn line" data-del="${i}">Xóa</button>` : '<small>bạn học thêm</small>'}</li>`).join('')}</ul></section>` : ''}</main>`;
  const keep = () => { const o = { x: $('#l-x').value }; F.forEach(([k]) => o[k] = $('#w-' + k).value); store.set('draft', o); };
  $$('input,textarea').forEach(e => e.addEventListener('input', keep));
  const msg = (id, ok, h) => { const m = $(id); m.className = ok ? 'ok' : 'no'; m.innerHTML = h; };
  $('#wf').onsubmit = e => { e.preventDefault(); const w = { t: $('#w-t').value }; F.forEach(([k]) => w[k] = $('#w-' + k).value.trim()); w.p = typed(w.p);
    if (!hans(w.h).length) return msg('#wm', 0, 'Ô chữ Hán chưa có chữ Hán.'); if (W[w.h]) return msg('#wm', 0, `${zh(w.h)} đã có trong chủ đề ${esc(topic(W[w.h].tid).name)}.`);
    if (!wsyl(w).length) return msg('#wm', 0, `Pinyin “${esc(w.p)}” không khớp với ${hans(w.h).length} chữ Hán. Bạn kiểm tra lại nhé.`);
    extra.words.push(w); cloud?.add('words', w); if (!store.set('extra', extra)) return msg('#wm', 0, 'Máy không cho lưu, từ sẽ mất khi đóng trang.'); build(); F.forEach(([k]) => $('#w-' + k).value = ''); keep(); add(); msg('#wm', 1, `Đã lưu ${zh(w.h)}.`); };
  $('#mau').onclick = () => { if (!$('#l-x').value.trim()) { $('#l-x').value = MAU; keep(); msg('#lm', 1, 'Đã điền bài mẫu. Bấm Lưu bài để thử.'); } else msg('#lm', 0, 'Ô đang có nội dung. Xóa hết rồi bấm lại để xem mẫu.'); };
  $('#lf').onsubmit = e => { e.preventDefault(); const text = $('#l-x').value, L = parse(text); for (const w of L.words) if (!wsyl(w).length) L.err.push(`${w.h}: pinyin “${w.p}” không khớp số chữ Hán.`);
    if (T.some(t => t.name === L.name)) L.err.push(`Đã có bài tên “${L.name}”. Đổi tên hoặc xóa bài cũ trước.`);
    if (L.err.length) return msg('#lm', 0, 'Chưa lưu được:<br>' + L.err.slice(0, 6).map(zh).join('<br>'));
    const id = 'bai-' + Date.now().toString(36); extra.lessons.push({ id, text }); cloud?.add('lessons', extra.lessons.at(-1)); if (!store.set('extra', extra)) return msg('#lm', 0, 'Máy không cho lưu, bài sẽ mất khi đóng trang.'); build(); $('#l-x').value = ''; keep(); go(id); };
  $$('[data-del]').forEach(b => b.onclick = () => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Bấm lần nữa để xóa'; return; } const o = own[b.dataset.del]; cloud?.remove(o.o); extra[o.k] = extra[o.k].filter(x => (x.id || x.h) !== o.id); store.set('extra', extra); build(); add(); });
}

function people() {
  app.innerHTML = `<header class="band slim"><div class="in"><button class="back" data-go="home">Trang chủ</button><h1>Người học</h1><p>Chỉ những email dưới đây đăng nhập được. Mỗi người có tiến độ riêng.</p></div></header><main class="in"><ul class="own"><li><span><b>${esc(cloud.email)}</b> chủ trang</span></li>${cloud.members.map((m, i) => `<li><span><b>${esc(m)}</b></span><button class="btn line" data-rm="${i}">Xóa</button></li>`).join('')}</ul>
  <form id="mf"><label for="em">Thêm email Google của người học</label><input id="em" type="text" inputmode="email" autocomplete="off" autocapitalize="off" spellcheck="false"><p id="em-m" aria-live="polite"></p><button class="btn">Cho phép vào học</button></form></main>`;
  const msg = (ok, s) => { $('#em-m').className = ok ? 'ok' : 'no'; $('#em-m').textContent = s; };
  $('#mf').onsubmit = async e => { e.preventDefault(); const m = $('#em').value.trim().toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m)) return msg(0, 'Email chưa đúng, bạn kiểm tra lại nhé.'); if (m === cloud.email.toLowerCase() || cloud.members.includes(m)) return msg(0, 'Email này đã có trong danh sách.'); try { await cloud.setMembers([...cloud.members, m]); people(); } catch { $('#em-m') && ($('#em-m').className = 'no', $('#em-m').textContent = 'Chưa lưu được. Bạn kiểm tra mạng rồi thử lại.'); } };
  $$('[data-rm]').forEach(b => b.onclick = async () => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Bấm lần nữa để xóa'; return; } try { await cloud.setMembers(cloud.members.filter((_, i) => i !== +b.dataset.rm)); people(); } catch { msg(0, 'Chưa xóa được. Bạn kiểm tra mạng rồi thử lại.'); } });
}

/* ---------- Cổng cho cloud.js ---------- */
const newer = (a, b) => !a || (b && (b.t || b.l * 864e5) > (a.t || a.l * 864e5));
function merge(r) { // gộp tiến độ trên mạng với tiến độ trên máy, giữ lần học mới nhất của từng từ
  for (const [h, v] of Object.entries(r.srs || {})) if (newer(srs[h], v)) srs[h] = { ...v };
  for (const [t, d] of Object.entries(r.done || {})) { const m = done[t] ??= {}; for (const [k, v] of Object.entries(d)) m[k] = Math.max(m[k] || 0, v); }
  for (const [t, l] of Object.entries(r.talked || {})) talked[t] = uniq([...(talked[t] || []), ...l]);
}
window.HOC = {
  start(c) { cloud = c; NS = `hoctrung.${c.uid}.`; load(); }, merge,
  save() { for (const [k, v] of [['srs', srs], ['done', done], ['talked', talked]]) store.set(k, v); },
  state: () => ({ srs, done, talked }),
  extra(x) { extra = x; store.set('extra', x); build(); }, draw,
  refresh() { if (['', 'home'].includes(location.hash.slice(1))) draw(); },
  stop() { cloud = null; NS = 'hoctrung.'; },
  screen(h) { app.innerHTML = h; },
};

document.addEventListener('click', e => { const s = e.target.closest('[data-say]'); if (s) return say(s.dataset.say); const g = e.target.closest('[data-go]'); if (g) go(g.dataset.go); });
document.addEventListener('keydown', e => { if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey) return; if (e.key === 'Enter' && e.target.tagName === 'BUTTON') return; const f = keys?.[e.key]; if (f) { e.preventDefault(); f(); } });
window._t = { syls, typed, accepts, rules, W: () => W, T: () => T, S: () => sess, C: () => chat, match, mix, optPin, optMean, optHan, cut };
if (!window.CAU_HINH) draw();
}
