'use strict';
// Đăng nhập bằng Google và lưu tiến độ riêng từng người trên Firestore. Chỉ chạy khi cau-hinh.js có thông tin Firebase.
if (window.CAU_HINH) (async () => {
  const C = window.CAU_HINH, H = window.HOC, esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const page = (h, p, b = '') => H.screen(`<header class="band"><div class="in"><h1>${h}</h1><p>${p}</p>${b}</div></header>`);
  if (!C.firebase) return page('Học tiếng Trung', 'Web sắp xong, đang chờ nối phần đăng nhập.');
  page('Học tiếng Trung', 'Đang mở…');
  const js = s => new Promise((ok, no) => { const e = document.createElement('script'); e.src = s; e.onload = ok; e.onerror = no; document.body.append(e); });
  try { for (const f of ['app', 'auth', 'firestore']) await js(`firebase/firebase-${f}-compat.js`); }
  catch { return page('Chưa mở được', 'Mạng đang yếu. Bạn tải lại trang nhé.'); }
  firebase.initializeApp(C.firebase);
  const auth = firebase.auth(), db = firebase.firestore();
  if (C.emu) { auth.useEmulator('http://127.0.0.1:9099', { disableWarnings: true }); db.useEmulator('127.0.0.1', 8080); }
  try { await db.enablePersistence({ synchronizeTabs: true }); } catch {}
  let stops = [], timer = 0, last = {}, pushNow = null;

  function login(note = '') {
    page('Học tiếng Trung', 'Trang riêng cho người được mời. Bạn đăng nhập bằng tài khoản Google để học và lưu tiến độ.', `<div class="cnt"><button class="btn w" id="gg">Đăng nhập bằng Google</button></div><p id="lg" role="alert">${esc(note)}</p>`);
    document.getElementById('gg').onclick = async () => {
      try { const p = new firebase.auth.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); await auth.signInWithPopup(p); }
      catch (e) { const m = document.getElementById('lg'); if (m) m.textContent = /popup-closed|cancelled/.test(e.code) ? 'Bạn đã đóng cửa sổ đăng nhập. Bấm lại để thử.' : /network/.test(e.code) ? 'Không có mạng. Bạn thử lại nhé.' : /unauthorized-domain/.test(e.code) ? 'Địa chỉ web này chưa được cho phép trong Firebase.' : 'Chưa đăng nhập được. Hãy mở trang này bằng trình duyệt Chrome rồi thử lại.'; }
    };
  }
  const denied = e => e?.code === 'permission-denied';

  auth.onAuthStateChanged(async u => {
    stops.forEach(f => f()); stops = []; clearTimeout(timer); H.stop(); last = {};
    if (!u) return login();
    page('Học tiếng Trung', 'Đang lấy tiến độ của bạn…');
    const me = db.doc('nguoi-hoc/' + u.uid), mem = db.doc('quan-tri/thanh-vien'), box = db.collection('noi-dung');
    const cloud = { uid: u.uid, email: u.email, owner: false, members: [], signOut: async () => { await pushNow?.(); auth.signOut(); },
      setMembers: async l => { await mem.set({ emails: l }); cloud.members = l; },
      add(k, o) { const d = k === 'lessons' ? box.doc(o.id) : box.doc(); o.by = u.uid; o.doc = d.id; d.set({ k, o: JSON.stringify(o), by: u.uid, t: Date.now() }).catch(warn); },
      remove(o) { if (o.doc) box.doc(o.doc).delete().catch(warn); },
      push() { clearTimeout(timer); timer = setTimeout(pushNow, 700); },
    };
    const warn = e => { console.warn(e); if (denied(e)) blocked(); };
    const blocked = () => { stops.forEach(f => f()); stops = []; H.stop(); page('Chưa được mời', `Email ${esc(u.email)} chưa có trong danh sách người học. Bạn nhờ chủ trang thêm email này rồi tải lại trang.`, '<div class="cnt"><button class="btn w" id="so">Dùng email khác</button></div>'); document.getElementById('so').onclick = () => auth.signOut(); };
    // chỉ gửi phần thay đổi, để hai máy không ghi đè lên nhau
    pushNow = async () => {
      clearTimeout(timer); const s = H.state(), p = {}, sent = {};
      for (const k of ['srs', 'done', 'talked']) for (const [i, v] of Object.entries(s[k])) { const j = JSON.stringify(v); if (last[k + i] !== j) { (p[k] ??= {})[i] = JSON.parse(j); sent[k + i] = j; } }
      if (!Object.keys(p).length) return; const old = { ...last }; Object.assign(last, sent);
      const w = me.set(p, { merge: true }); w.catch(e => { last = old; warn(e); });
      await Promise.race([w.catch(() => {}), new Promise(r => setTimeout(r, 1500))]);
    };
    const seen = r => { for (const k of ['srs', 'done', 'talked']) for (const [i, v] of Object.entries(r[k] || {})) last[k + i] = JSON.stringify(v); };
    let snap;
    try { snap = await me.get(); }
    catch (e) { if (denied(e)) return blocked(); return page('Chưa kết nối được', 'Lần đầu đăng nhập trên máy này cần có mạng. Bạn kiểm tra mạng rồi tải lại trang.'); }
    // chỉ chủ trang đọc được danh sách này (luật Firestore), nên không cần ghi email chủ trang trong mã
    try { cloud.members = (await mem.get()).data()?.emails || []; cloud.owner = true; } catch {}
    if (auth.currentUser?.uid !== u.uid) return;
    H.start(cloud); if (snap.exists) { seen(snap.data()); H.merge(snap.data()); } H.save();
    let first = true;
    stops.push(box.onSnapshot(q => {
      const x = { words: [], lessons: [] }; q.docs.sort((a, b) => a.data().t - b.data().t).forEach(d => { try { const v = d.data(); x[v.k].push({ ...JSON.parse(v.o), by: v.by, doc: d.id }); } catch {} });
      H.extra(x); if (first) { first = false; H.draw(); } else H.refresh();
    }, warn));
    stops.push(me.onSnapshot(d => { if (!d.exists || d.metadata.hasPendingWrites) return; const r = d.data(), b = JSON.stringify(H.state()); seen(r); H.merge(r); if (JSON.stringify(H.state()) !== b) { H.save(); H.refresh(); } }, warn));
  });
  addEventListener('visibilitychange', () => { if (document.hidden) pushNow?.(); });
})();
