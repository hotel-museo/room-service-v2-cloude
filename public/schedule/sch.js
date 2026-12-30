// 보테가 근무 스케줄: 화면(앱)과 Supabase를 잇는 연결부
// 공개 키는 브라우저에 노출되도록 설계된 키예요. 데이터 보호는 DB 함수와 RLS가 맡아요.
(() => {
  const URL_ = 'https://yookspgooyewhnkobckw.supabase.co';
  const KEY =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inlvb2tzcGdvb3lld2hua29iY2t3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODYzNDc2MTYsImV4cCI6MjEwMTkyMzYxNn0.CO6lAn0LpXpA3lBvBEgTgnhes68PDoUVolU5z0f9zYM';
  const MODE = window.SCH_MODE === 'admin' ? 'admin' : 'staff';
  const TK = 'sch_token';
  const ATK = 'att_token'; // 출퇴근 앱 등록 (알바는 이걸로 바로 열려요)
  const $ = (s) => document.querySelector(s);
  const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
  let ready;
  const readyP = new Promise((r) => (ready = r));
  const NS = {};

  async function rpc(fn, args) {
    const r = await fetch(URL_ + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(args || {}),
    });
    if (!r.ok) throw new Error('서버 오류 (' + r.status + ')');
    return r.json();
  }

  /* ---------- 문서 저장소: 화면 쪽에서는 예전과 같은 doc/collection 모양으로 보여요 ---------- */
  function makeStore() {
    const docs = new Map();
    const subs = new Set();
    let extra = (path, v) => v;
    const val = (path) => extra(path, docs.has(path) ? docs.get(path) : null);
    const snap = (id, data) => ({
      id, exists: data != null, data: () => (data == null ? undefined : clone(data)),
      metadata: { fromCache: false, hasPendingWrites: false },
    });
    const colList = (col) => [...docs.keys()].filter((p) => p.startsWith(col + '/') && p.indexOf('/', col.length + 1) < 0).sort()
      .map((p) => [p.slice(col.length + 1), val(p)]);
    function fire(s, force) {
      const v = s.kind === 'doc' ? val(s.path) : colList(s.path);
      const key = JSON.stringify(v);
      if (!force && key === s.last) return;
      s.last = key;
      try {
        if (s.kind === 'doc') s.cb(snap(s.path.split('/').pop(), v));
        else { const ds = v.map(([id, d]) => snap(id, d)); s.cb({ docs: ds, size: ds.length, empty: !ds.length, docChanges: () => [], metadata: { fromCache: false, hasPendingWrites: false } }); }
      } catch (e) { console.error(e); }
    }
    return {
      docs, subs, val, snap,
      setExtra(fn) { extra = fn; },
      notify() { subs.forEach((s) => fire(s)); },
      touch(path) { subs.forEach((s) => { if (s.path === path) s.last = null; }); subs.forEach((s) => fire(s)); },
      sub(kind, path, cb, loaded) { const s = { kind, path, cb, last: null }; subs.add(s); if (loaded()) setTimeout(() => fire(s, true)); return () => subs.delete(s); },
      fireNew(s) { fire(s, true); },
    };
  }

  const linksOf = (cfg) => Object.fromEntries(((cfg && cfg.staff) || []).map((p) => [p.id, p.id]));

  /* ---------- 직원 휴대폰 ---------- */
  function staffDb(token, first, tkKey) {
    const st = makeStore();
    const months = new Set();
    let sid = first.sid, loadedOnce = false, timer = null, wv = 0, writing = 0;
    st.setExtra((path, v) => (path === 'acl/main' ? { perms: (v && v.perms) || {}, links: linksOf(st.docs.get('config/main')) } : v));
    let att = {}, attKey = '';
    function apply(r) {
      const ak = JSON.stringify(r.att || {});
      att = r.att || {};
      if (ak !== attKey) { attKey = ak; setTimeout(() => dispatchEvent(new Event('sch-att'))); }
      st.docs.set('config/main', r.config || null);
      st.docs.set('acl/main', { perms: r.perms || {} });
      for (const m of months) st.docs.set('months/' + m, (r.months && r.months[m]) || null);
      st.docs.set('reqs/' + sid, r.req || null);
      st.docs.set('appr/' + sid, r.appr || null);
      loadedOnce = true;
      st.notify();
    }
    let q = Promise.resolve(), queued = false;
    function load() {
      if (queued) return q;
      queued = true;
      q = q.then(async () => {
        queued = false;
        try {
          const w0 = wv;
          const r = await rpc('sch_load', { p_token: token, p_months: [...months].slice(-6) });
          if (!r.ok) { if (r.error === 'no_device' && tkKey === TK) localStorage.removeItem(TK); location.reload(); return; }
          if (w0 !== wv || writing) { setTimeout(load, 300); return; }
          apply(r);
        } catch (e) { /* 연결이 잠깐 끊겨도 다음에 다시 불러와요 */ }
      });
      return q;
    }
    function schedule() { clearTimeout(timer); timer = setTimeout(async () => { await load(); schedule(); }, 30000); }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
    addEventListener('focus', () => load());
    apply(first); schedule();
    const own = () => 'reqs/' + sid;
    async function save(data) {
      writing++; wv++;
      try {
        const r = await rpc('sch_save', { p_token: token, p_doc: data });
        if (!r.ok) throw new Error(r.error === 'no_device' ? '등록이 해제됐어요' : '저장하지 못했어요');
        st.docs.set(own(), r.req); st.notify();
        setTimeout(() => st.touch(own()), 50);
      } finally { writing--; wv++; }
    }
    const deny = () => Promise.reject(new Error('권한이 없어요'));
    function doc(path) {
      const isMonth = path.startsWith('months/');
      const track = () => { const m = path.slice(7); if (isMonth && !months.has(m)) { months.add(m); return true; } return false; };
      return {
        path, id: path.split('/').pop(),
        async get() { if (track()) await load(); return st.snap(path.split('/').pop(), st.val(path)); },
        onSnapshot(cb) { const fresh = track(); const un = st.sub('doc', path, cb, () => loadedOnce && !fresh); if (fresh) load(); return un; },
        set(data) { return path === own() ? save(clone(data)) : deny(); },
        update(part) { return path === own() ? save({ ...(clone(st.docs.get(own())) || {}), ...clone(part) }) : deny(); },
        delete: deny,
      };
    }
    function collection(path) {
      return { path, onSnapshot(cb) { return st.sub('col', path, cb, () => loadedOnce); }, get: async () => ({ docs: [] }), doc: (id) => doc(path + '/' + id) };
    }
    NS.db = { doc, collection };
    window.SCHX = { att: () => att, pt: () => !!first.pt };
    NS.user = { id: async () => sid, isOwner: async () => false, isAdmin: async () => false, canEdit: async () => false, profiles: async () => ({}) };
  }

  /* ---------- 관리자 ---------- */
  function adminDb(sb, me) {
    const st = makeStore();
    let loadedOnce = false, timer = null, wv = 0, writing = 0;
    st.setExtra((path, v) => (path === 'acl/main' ? { perms: (v && v.perms) || {}, links: linksOf(st.docs.get('config/main')) } : v));
    const must = (r) => { if (r.error) throw new Error(r.error.message); return r.data; };
    let q = Promise.resolve(), queued = false;
    function load() {
      if (queued) return q;
      queued = true;
      q = q.then(async () => {
        queued = false;
        try {
          const w0 = wv;
          const rows = must(await sb.from('sch_docs').select('path,data'));
          if (w0 !== wv || writing) { setTimeout(load, 300); return; }
          st.docs.clear();
          rows.forEach((x) => st.docs.set(x.path, x.data));
          loadedOnce = true; st.notify();
        } catch (e) { console.error(e); }
      });
      return q;
    }
    function schedule() { clearTimeout(timer); timer = setTimeout(async () => { await load(); schedule(); }, 15000); }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
    addEventListener('focus', () => load());
    async function put(path, data) {
      writing++; wv++;
      try {
        must(await sb.from('sch_docs').upsert({ path, data }, { onConflict: 'path' }));
        st.docs.set(path, data); st.notify();
      } finally { writing--; wv++; }
    }
    function doc(path) {
      return {
        path, id: path.split('/').pop(),
        async get() { if (!loadedOnce) await load(); return st.snap(path.split('/').pop(), st.val(path)); },
        onSnapshot(cb) { return st.sub('doc', path, cb, () => loadedOnce); },
        set(data) { return put(path, clone(data)); },
        async update(part) {
          const cur = st.docs.get(path);
          if (cur == null) throw new Error('없는 문서예요');
          return put(path, { ...clone(cur), ...clone(part) });
        },
        async delete() { must(await sb.from('sch_docs').delete().eq('path', path)); st.docs.delete(path); st.notify(); },
      };
    }
    function collection(path) {
      return { path, onSnapshot(cb) { return st.sub('col', path, cb, () => loadedOnce); }, get: async () => ({ docs: [] }), doc: (id) => doc(path + '/' + id) };
    }
    NS.db = { doc, collection };
    NS.user = { id: async () => me.staff_id || 'admin', isOwner: async () => !!me.owner, isAdmin: async () => true, canEdit: async () => true, profiles: async () => ({}) };
    window.SCHX = {
      newCode: async (sid) => must(await sb.rpc('sch_admin_new_code', { p_staff: sid })),
      unregister: async (sid) => must(await sb.rpc('sch_admin_unregister', { p_staff: sid })),
      devices: async () => must(await sb.from('sch_devices').select('staff_id,created_at,last_used')),
      attStaff: async () => must(await sb.rpc('sch_admin_att_staff')),
      // 배포한 달 잠금 풀기: 비밀번호를 다시 확인한 뒤 서버에 30분 잠금 해제를 요청 (팀장 계정만)
      unlock: async (ym, pw) => {
        const { data: u } = await sb.auth.getUser();
        const em = u?.user?.email || me.email;
        const { error } = await sb.auth.signInWithPassword({ email: em, password: pw });
        if (error) throw new Error('비밀번호가 맞지 않습니다.');
        const r = must(await sb.rpc('sch_unlock_month', { p_ym: ym }));
        if (!r || !r.ok) throw new Error(r?.error === 'owner' ? '팀장 계정만 풀 수 있습니다.' : '비밀번호 확인이 끝나지 않았습니다. 다시 해 주세요.');
        return r.until;
      },
      lock: async (ym) => must(await sb.rpc('sch_lock_month', { p_ym: ym })),
      unlockState: async () => must(await sb.rpc('sch_unlock_state')),
    };
    load().then(schedule);
  }

  /* ---------- 엑셀 내려받기 ---------- */
  NS.downloads = {
    async save({ filename, data }) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(data); a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    },
  };

  window.claude = { use: async (name) => { await readyP; return NS[name] || null; } };

  const esc = (t) => String(t).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  /* ---------- 들어가기 (직원 등록 / 관리자 로그인) ---------- */
  const gate = () => $('#sch-gate');
  function showGate(html) { const g = gate(); g.innerHTML = html; g.hidden = false; }
  function hideGate() { gate().hidden = true; }


  /* ---------- 홈 화면에 추가 안내 (처음 열 때) ---------- */
  const UA = navigator.userAgent;
  const IS_IOS = /iP(hone|ad|od)/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const IS_AND = /Android/i.test(UA);
  const IN_KAKAO = /KAKAOTALK/i.test(UA);
  const IN_APP = IN_KAKAO || /(NAVER\(inapp|Instagram|FBAN|FBAV|Line\/|DaumApps|everytimeApp)/i.test(UA);
  const STANDALONE = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let bip = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); bip = e; const b = document.getElementById('a2-install'); if (b) b.hidden = false; });
  const SHARE_SVG = '<svg class="g-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const DOTS_SVG = '<svg class="g-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="19" r="2" fill="currentColor"/></svg>';
  const PLUS_SVG = '<svg class="g-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 8v8M8 12h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  function installGuide(appName, skipKey) {
    return new Promise((done) => {
      let skipped = false;
      try { skipped = localStorage.getItem(skipKey) === '1'; } catch (e) {}
      if (STANDALONE || skipped || !(IS_IOS || IS_AND)) { done(); return; }
      const later = '<button type="button" class="g-sub" id="a2-later">나중에 할게요 (이 화면에서 계속)</button>';
      let html;
      if (IN_APP) {
        const url = location.href;
        const go = IS_IOS
          ? (IN_KAKAO ? 'kakaotalk://web/openExternal?url=' + encodeURIComponent(url) : '')
          : 'intent://' + url.replace(/^https?:\/\//, '') + '#Intent;scheme=https;package=com.android.chrome;end';
        html = '<h1>' + (IN_KAKAO ? '카카오톡' : '다른 앱') + ' 안에서 열렸어요</h1><p>여기서는 홈 화면에 추가할 수 없어요. ' + (IS_IOS ? 'Safari' : '크롬') + '로 열어 주세요.</p>'
          + (go ? '<button type="button" id="a2-open">' + (IS_IOS ? 'Safari로 열기' : '크롬으로 열기') + '</button>' : '')
          + '<p class="g-mut">버튼이 안 되면 화면 ' + (IS_IOS ? '아래' : '위') + '쪽 ' + (IS_IOS ? SHARE_SVG : DOTS_SVG) + ' 메뉴에서 <b>' + (IS_IOS ? 'Safari로 열기' : '다른 브라우저로 열기') + '</b>를 눌러요.</p>' + later;
        showGate('<div class="g-card">' + html + '</div>');
        const o = document.getElementById('a2-open');
        if (o) o.onclick = () => { location.href = go; };
      } else if (IS_IOS) {
        html = '<h1>홈 화면에 추가해 주세요</h1><p>앱처럼 아이콘으로 열 수 있어요' + (MODE === 'admin' ? '. 아이폰은 이렇게 열어야 알림을 받을 수 있어요.' : '.') + '</p>'
          + '<ol class="g-steps2"><li><span class="g-n">1</span><span>Safari 아래쪽 <b>⋯ 버튼</b>을 누르고 ' + SHARE_SVG + ' <b>공유</b>를 눌러요. (아래쪽 가운데에 ' + SHARE_SVG + ' 버튼이 있으면 그걸 눌러요)</span></li>'
          + '<li><span class="g-n">2</span><span>목록을 위로 올려서 ' + PLUS_SVG + ' <b>홈 화면에 추가</b>를 눌러요. 안 보이면 <b>더 보기</b>에서 찾아요.</span></li>'
          + '<li><span class="g-n">3</span><span><b>웹 앱으로 열기</b>가 보이면 켠 채로 오른쪽 위 <b>추가</b>를 누르고, 홈 화면의 <b>' + appName + '</b> 아이콘으로 열어요.</span></li>'
          + (MODE === 'admin' ? '' : '<li><span class="g-n">4</span><span>아이콘으로 연 화면에서 <b>등록 코드</b>를 넣어요.</span></li>') + '</ol>'
          + '<p class="g-mut">아이폰은 Safari와 홈 화면 아이콘을 따로 기억해요. 꼭 아이콘으로 연 다음 ' + (MODE === 'admin' ? '로그인' : '등록') + '해 주세요.</p>' + later;
        showGate('<div class="g-card">' + html + '</div>');
      } else {
        html = '<h1>홈 화면에 추가해 주세요</h1><p>앱처럼 아이콘으로 바로 열 수 있어요.</p>'
          + '<button type="button" id="a2-install"' + (bip ? '' : ' hidden') + '>홈 화면에 추가하기</button>'
          + '<ol class="g-steps2"><li><span class="g-n">1</span><span>화면 오른쪽 위 ' + DOTS_SVG + ' <b>메뉴</b>를 눌러요. (삼성 인터넷은 아래쪽 ≡)</span></li>'
          + '<li><span class="g-n">2</span><span><b>홈 화면에 추가</b> 또는 <b>앱 설치</b>를 눌러요.</span></li>'
          + '<li><span class="g-n">3</span><span>홈 화면의 <b>' + appName + '</b> 아이콘으로 열어요.</span></li></ol>' + later;
        showGate('<div class="g-card">' + html + '</div>');
        document.getElementById('a2-install').onclick = async () => {
          if (!bip) return;
          bip.prompt();
          const r = await bip.userChoice.catch(() => null);
          bip = null;
          if (r && r.outcome === 'accepted') showGate('<div class="g-card"><h1>추가됐어요</h1><p>홈 화면의 <b>' + appName + '</b> 아이콘으로 열어 주세요. 이 화면에서 계속해도 돼요.</p><button type="button" id="a2-later">이 화면에서 계속</button></div>'), (document.getElementById('a2-later').onclick = () => { try { localStorage.setItem(skipKey, '1'); } catch (e) {} done(); });
        };
      }
      document.getElementById('a2-later').onclick = () => { try { localStorage.setItem(skipKey, '1'); } catch (e) {} done(); };
    });
  }

  async function staffStart() {
    // 1) 근무 앱 등록  2) 출퇴근 앱 등록(알바)  순서로 확인해요. 출퇴근 앱 등록 정보는 절대 지우지 않아요.
    for (const key of [TK, ATK]) {
      const tok = localStorage.getItem(key);
      if (!tok) continue;
      try {
        const r = await rpc('sch_load', { p_token: tok, p_months: [] });
        if (r.ok) { staffDb(tok, r, key); hideGate(); ready(); setTimeout(() => staffPushUI(tok), 0); return; }
        if (key === TK && r.error === 'no_device') localStorage.removeItem(TK);
      } catch (e) {
        showGate('<div class="g-card"><h1>연결할 수 없어요</h1><p>인터넷 연결을 확인하고 다시 열어 주세요.</p><button id="g-retry">다시 시도</button></div>');
        $('#g-retry').onclick = () => location.reload();
        return;
      }
    }
    await installGuide('보테가 근무', 'sch_a2hs_skip');
    showGate('<form class="g-card" id="g-reg" autocomplete="off"><h1>처음 한 번만 등록해요</h1><p>관리자에게 받은 <b>등록 코드 8자리</b>를 넣으면 이 휴대폰이 등록돼요. 다음부터는 링크만 열면 바로 내 근무가 보여요.</p>' +
      '<label>등록 코드<input id="g-code" required autocapitalize="characters" autocomplete="one-time-code" maxlength="9" placeholder="예: ABCD-2345"></label>' +
      '<p class="g-err" id="g-err"></p><button type="submit" id="g-btn">등록하기</button><p class="g-mut">코드는 10분 동안 3번까지 쓸 수 있어요. 홈 화면 앱에서 한 번 더 물어보면 같은 코드를 다시 넣으세요.</p></form>');
    $('#g-code').addEventListener('input', (e) => {
      const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      e.target.value = v.length > 4 ? v.slice(0, 4) + '-' + v.slice(4) : v;
    });
    $('#g-reg').onsubmit = async (e) => {
      e.preventDefault();
      const b = $('#g-btn'); b.disabled = true; $('#g-err').textContent = '';
      try {
        const r = await rpc('sch_register', { p_code: $('#g-code').value });
        if (!r.ok) { $('#g-err').textContent = r.error === 'no_staff' ? '직원 명단에 없는 코드예요. 관리자에게 물어봐 주세요.' : '코드가 맞지 않거나 시간이 지났어요. 관리자에게 새 코드를 받아 주세요.'; return; }
        localStorage.setItem(TK, r.token);
        location.reload();
      } catch (x) { $('#g-err').textContent = '연결 실패: 인터넷을 확인해 주세요.'; }
      finally { b.disabled = false; }
    };
  }

  async function adminStart() {
    // 비밀번호 재설정 메일 링크로 들어온 경우 (#...type=recovery / 만료된 링크는 #error=...)
    const hash = new URLSearchParams(location.hash.slice(1));
    const isRecovery = hash.get('type') === 'recovery';
    const linkErr = hash.get('error_code') || hash.get('error');
    const sb = window.supabase.createClient(URL_, KEY, { auth: { storageKey: 'sch_admin_auth', persistSession: true } });
    const { data: s0 } = await sb.auth.getSession();
    if (isRecovery || linkErr) history.replaceState(null, '', location.pathname);
    if (!s0.session && !isRecovery) await installGuide('근무 관리', 'sch_a2hs_skip_admin');
    function newPwForm(msg) {
      showGate('<form class="g-card" id="g-newpw"><h1>새 비밀번호 정하기</h1><p>' + esc((s0.session && s0.session.user && s0.session.user.email) || '') + ' 계정의 새 비밀번호를 넣어 주세요. 룸서비스 관리자 로그인도 같은 비밀번호로 바뀌어요.</p>' +
        '<label>새 비밀번호 (8자 이상)<input type="password" id="g-np1" required minlength="8" autocomplete="new-password"></label>' +
        '<label>한 번 더<input type="password" id="g-np2" required minlength="8" autocomplete="new-password"></label>' +
        '<p class="g-err" id="g-err">' + (msg || '') + '</p><button type="submit" id="g-btn">비밀번호 바꾸기</button></form>');
      $('#g-newpw').onsubmit = async (e) => {
        e.preventDefault(); const a = $('#g-np1').value, b2 = $('#g-np2').value;
        if (a.length < 8) { $('#g-err').textContent = '8자 이상으로 정해 주세요.'; return; }
        if (a !== b2) { $('#g-err').textContent = '두 칸이 서로 달라요.'; return; }
        const b = $('#g-btn'); b.disabled = true;
        const { error } = await sb.auth.updateUser({ password: a });
        b.disabled = false;
        if (error) { $('#g-err').textContent = /different|same/i.test(error.message) ? '예전과 다른 비밀번호로 정해 주세요.' : /weak|short|least/i.test(error.message) ? '더 어려운 비밀번호로 정해 주세요.' : '바꾸지 못했어요. 메일 링크를 다시 받아 주세요.'; return; }
        showGate('<div class="g-card"><h1>비밀번호를 바꿨어요</h1><p>다음부터 새 비밀번호로 로그인해요. 휴대폰 브라우저가 저장하겠냐고 물으면 저장해 두세요.</p><button id="g-go">근무 관리 열기</button></div>');
        $('#g-go').onclick = () => check();
      };
    }
    function forgotForm() {
      showGate('<form class="g-card" id="g-forgot"><h1>비밀번호 찾기</h1><p>관리자 계정 이메일을 넣으면 비밀번호를 새로 정하는 링크를 메일로 보내요.</p>' +
        '<label>이메일<input type="email" id="g-femail" required autocomplete="username"></label>' +
        '<p class="g-err" id="g-err"></p><button type="submit" id="g-btn">메일 보내기</button><button type="button" class="g-sub" id="g-back">로그인으로 돌아가기</button></form>');
      $('#g-back').onclick = () => loginForm();
      $('#g-forgot').onsubmit = async (e) => {
        e.preventDefault(); const b = $('#g-btn'); b.disabled = true; $('#g-err').textContent = '';
        const { error } = await sb.auth.resetPasswordForEmail($('#g-femail').value.trim(), { redirectTo: location.origin + location.pathname });
        b.disabled = false;
        if (error && /rate|seconds|limit/i.test(error.message)) { $('#g-err').textContent = '잠시 뒤에 다시 시도해 주세요. (메일은 1분에 한 번 보낼 수 있어요)'; return; }
        showGate('<div class="g-card"><h1>메일을 확인해 주세요</h1><p>관리자 계정이 맞으면 몇 분 안에 메일이 와요. 메일의 링크를 누르면 새 비밀번호를 정하는 화면이 열려요. 링크는 한 번만 쓸 수 있고, 안 보이면 스팸함도 확인해 주세요.</p><button class="g-sub" id="g-back2">로그인으로 돌아가기</button></div>');
        $('#g-back2').onclick = () => loginForm();
      };
    }
    const loginForm = (msg) => {
      showGate('<form class="g-card" id="g-login"><h1>관리자 로그인</h1><p>보테가 관리자 계정으로 들어와요.</p>' +
        '<label>이메일<input type="email" id="g-email" required autocomplete="username"></label>' +
        '<label>비밀번호<input type="password" id="g-pw" required autocomplete="current-password"></label>' +
        '<p class="g-err" id="g-err">' + (msg || '') + '</p><button type="submit" id="g-btn">로그인</button><button type="button" class="g-sub" id="g-forgot-btn">비밀번호를 잊었어요</button></form>');
      $('#g-forgot-btn').onclick = () => forgotForm();
      $('#g-login').onsubmit = async (e) => {
        e.preventDefault(); const b = $('#g-btn'); b.disabled = true; $('#g-err').textContent = '';
        const { error } = await sb.auth.signInWithPassword({ email: $('#g-email').value.trim(), password: $('#g-pw').value });
        b.disabled = false;
        if (error) { $('#g-err').textContent = '로그인 실패: 이메일 또는 비밀번호를 확인해 주세요.'; return; }
        check();
      };
    };
    async function check() {
      const { data } = await sb.auth.getSession();
      if (!data.session) { loginForm(); return; }
      const r = await sb.rpc('sch_me_admin');
      if (r.error || !r.data || !r.data.admin) { await sb.auth.signOut(); loginForm('근무 스케줄 관리자로 등록된 계정이 아니에요.'); return; }
      adminDb(sb, r.data);
      const lo = document.createElement('button');
      lo.className = 'btn ghost'; lo.textContent = '로그아웃'; lo.onclick = async () => { await sb.auth.signOut(); location.reload(); };
      document.querySelector('header .acts')?.appendChild(lo);
      pushUI(sb, r.data);
      hideGate(); ready();
    }
    if (isRecovery && s0.session) { newPwForm(); return; }
    if (linkErr && !s0.session) { loginForm('비밀번호 재설정 링크가 만료됐거나 이미 썼어요. "비밀번호를 잊었어요"로 다시 받아 주세요.'); return; }
    check();
  }

  /* ---------- 관리자 알림 (웹 푸시) ---------- */
  const VAPID = 'BEK1VcuhqEvYA8Ej9hoImktHmhocQSmeAoagA-B7_QcNHhRhZNO2a2Ag3OMyes0gDplZHgvG16D5aFtcr6YoeYI';
  // 관리자: 승인 알림 / 직원: 근무표 배포 알림. 저장·삭제·테스트 방법만 다르고 화면은 같아요.
  function pushUI(sb, me) {
    return pushUIx({
      save: async (j) => { const r = await sb.from('sch_push_subs').upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, email: me.email, ua: navigator.userAgent.slice(0, 200) }, { onConflict: 'endpoint' }); if (r.error) throw new Error(r.error.message); },
      remove: async (ep) => { await sb.from('sch_push_subs').delete().eq('endpoint', ep); },
      test: async () => { const r = await sb.rpc('sch_push_test'); if (r.error) throw new Error(r.error.message); },
      title: '승인 알림', desc: '휴무 신청, 연장소진 신청, 연장 수정 요청이 들어오면 이 휴대폰으로 바로 알려드려요.', app: '근무 관리',
    });
  }
  function staffPushUI(tok) {
    return pushUIx({
      save: async (j) => { const r = await rpc('sch_staff_push_sub', { p_token: tok, p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: navigator.userAgent.slice(0, 200) }); if (!r.ok) throw new Error(r.error || ''); },
      remove: async (ep) => { await rpc('sch_staff_push_unsub', { p_token: tok, p_endpoint: ep }); },
      test: null,
      title: '근무표 알림', desc: '관리자가 근무표를 새로 올리거나 바꾸면 이 휴대폰으로 알려드려요.', app: '보테가 근무',
    });
  }
  function pushUIx(o) {
    const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    const btn = document.createElement('button');
    btn.className = 'btn ghost'; btn.textContent = '🔔 알림';
    document.querySelector('header .acts')?.prepend(btn);
    let reg = null, cur = 'off';
    const b64 = (k) => { const p = '='.repeat((4 - (k.length % 4)) % 4); const r = atob((k + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
    async function save(sub) { await o.save(sub.toJSON()); }
    async function state() {
      if (!supported) return 'none';
      reg = reg || (await navigator.serviceWorker.register('sw.js'));
      const sub = await reg.pushManager.getSubscription();
      if (Notification.permission === 'denied') return 'denied';
      if (sub && Notification.permission === 'granted') { try { await save(sub); } catch (x) {} return 'on'; }
      return 'off';
    }
    const paint = () => { btn.textContent = cur === 'on' ? '🔔 알림 켜짐' : '🔕 알림 꺼짐'; };
    state().then((st) => { cur = st; paint(); }).catch(() => {});
    const dlg = document.createElement('div');
    dlg.className = 'sch-gate'; dlg.hidden = true; dlg.setAttribute('role', 'dialog');
    document.body.appendChild(dlg);
    const close = () => { dlg.hidden = true; };
    dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-x]')) close(); });
    async function open() {
      cur = await state().catch(() => 'none'); paint();
      let body = '';
      if (cur === 'none') body = isIOS && !standalone
        ? '<p>아이폰은 홈 화면에 추가한 앱에서만 알림을 받을 수 있어요.</p><ol class="g-steps"><li>Safari 아래쪽 <b>공유 버튼</b>(네모에 화살표)을 눌러요.</li><li><b>홈 화면에 추가</b>를 눌러요.</li><li>홈 화면의 <b>' + o.app + '</b> 아이콘으로 열어요.</li><li>여기서 다시 <b>알림 받기</b>를 눌러요.</li></ol><p class="g-mut">iOS 16.4 이상이어야 해요.</p>'
        : '<p>이 브라우저에서는 알림을 받을 수 없어요. 크롬이나 삼성 인터넷으로 열어 주세요.</p>';
      else if (cur === 'denied') body = '<p>알림이 차단돼 있어요. 휴대폰 <b>설정 → 알림</b>에서 ' + (isIOS ? '<b>' + o.app + '</b>' : '이 브라우저(크롬·삼성 인터넷)') + ' 알림을 허용한 뒤 다시 열어 주세요.</p>';
      else if (cur === 'off') body = '<p>' + o.desc + '</p><button id="p-on">이 휴대폰에서 알림 받기</button>' + (!isIOS && !standalone ? '<p class="g-mut">홈 화면에 추가해 두면 앱처럼 열 수 있어요. (크롬 메뉴 ⋮ → 홈 화면에 추가)</p>' : '');
      else body = '<p>이 휴대폰으로 알림이 와요.</p>' + (o.test ? '<button id="p-test">테스트 알림 보내기</button>' : '') + '<button id="p-off" class="g-sub">이 휴대폰 알림 끄기</button>';
      dlg.innerHTML = '<div class="g-card"><h1>' + o.title + '</h1>' + body + '<p class="g-err" id="p-err"></p><button data-x class="g-sub">닫기</button></div>';
      dlg.hidden = false;
      const err = (t) => { dlg.querySelector('#p-err').textContent = t; };
      dlg.querySelector('#p-on')?.addEventListener('click', async (e) => {
        e.target.disabled = true;
        try {
          const perm = await Notification.requestPermission();
          if (perm !== 'granted') { err('알림을 허용해야 받을 수 있어요.'); e.target.disabled = false; return; }
          const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(VAPID) });
          await save(sub); open();
        } catch (x) { err('알림을 켜지 못했어요. ' + (x.message || '')); e.target.disabled = false; }
      });
      dlg.querySelector('#p-test')?.addEventListener('click', async (e) => {
        e.target.disabled = true;
        try { await o.test(); err('보냈어요. 몇 초 안에 알림이 와요.'); } catch (x) { err('보내지 못했어요. ' + (x.message || '')); }
        setTimeout(() => { e.target.disabled = false; }, 3000);
      });
      dlg.querySelector('#p-off')?.addEventListener('click', async () => {
        try {
          const sub = await reg.pushManager.getSubscription();
          if (sub) { await o.remove(sub.endpoint); await sub.unsubscribe(); }
        } catch (x) {}
        open();
      });
    }
    btn.addEventListener('click', open);
  }

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  const go = () => (MODE === 'admin' ? adminStart() : staffStart());
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
