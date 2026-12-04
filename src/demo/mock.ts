/**
 * 확인용(데모) 사이트 전용: 실제 DB 대신 브라우저 안의 예시 데이터로 동작합니다.
 * VITE_DEMO=1 로 빌드할 때만 들어갑니다. 주문·수정은 이 브라우저 안에서만 바뀌고 실제 DB에는 아무것도 가지 않습니다.
 * Supabase(PostgREST) 요청 중 이 앱이 쓰는 것만 흉내 냅니다.
 */
const realFetch = window.fetch.bind(window);

type Row = Record<string, unknown>;
type DB = Record<string, Row[]>;

const ROOT = /\/(admin|front)\/?([^/]*)$/.test(location.pathname) ? '../' : './';
const KEYED: Record<string, string> = { site_settings: 'key' };
const LS = 'demo-db-v1';

let db: DB | null = null;
const ready: Promise<DB> = (async () => {
  try {
    const saved = localStorage.getItem(LS);
    if (saved) return (db = JSON.parse(saved) as DB);
  } catch { /* 무시 */ }
  const res = await realFetch(ROOT + 'demo/data.json');
  const d = (await res.json()) as DB;
  const fix = (u: unknown) => (typeof u === 'string' && u && !/^https?:/.test(u) ? ROOT + u : u);
  for (const t of ['menus', 'set_menus']) d[t].forEach((r) => (r.image_url = fix(r.image_url)));
  return (db = d);
})();
const save = () => { try { localStorage.setItem(LS, JSON.stringify(db)); } catch { /* 무시 */ } };

function parseVal(v: string): unknown {
  if (v === 'null') return null;
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v.replace(/^"|"$/g, '');
}

function test(row: Row, col: string, expr: string): boolean {
  const i = expr.indexOf('.');
  const op = expr.slice(0, i);
  const raw = expr.slice(i + 1);
  const v = row[col];
  switch (op) {
    case 'eq': { const x = parseVal(raw); return v === x || String(v) === String(x); }
    case 'neq': return String(v) !== String(parseVal(raw));
    case 'is': return raw === 'null' ? v == null : v === parseVal(raw);
    case 'in': return raw.replace(/^\(|\)$/g, '').split(',').map((s) => String(parseVal(s))).includes(String(v));
    case 'gte': return String(v ?? '') >= String(parseVal(raw));
    case 'gt': return String(v ?? '') > String(parseVal(raw));
    case 'lt': return String(v ?? '') < String(parseVal(raw));
    case 'lte': return String(v ?? '') <= String(parseVal(raw));
    case 'not': { const [op2, ...rest] = raw.split('.'); return !test(row, col, `${op2}.${rest.join('.')}`); }
    default: return true;
  }
}

/** or=(a.gte."x",b.in.(p,q)) */
function testOr(row: Row, expr: string): boolean {
  const inner = expr.replace(/^\(|\)$/g, '');
  const parts: string[] = [];
  let depth = 0, cur = '';
  for (const ch of inner) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) parts.push(cur);
  return parts.some((p) => { const i = p.indexOf('.'); return test(row, p.slice(0, i), p.slice(i + 1)); });
}

const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);

function filterRows(rows: Row[], q: URLSearchParams): Row[] {
  return rows.filter((r) => {
    for (const [k, v] of q) {
      if (RESERVED.has(k)) continue;
      if (k === 'or') { if (!testOr(r, v)) return false; continue; }
      if (!test(r, k, v)) return false;
    }
    return true;
  });
}

function orderRows(rows: Row[], order: string | null): Row[] {
  if (!order) return rows;
  const keys = order.split(',').map((s) => { const [c, dir] = s.split('.'); return { c, desc: dir === 'desc' }; });
  return [...rows].sort((a, b) => {
    for (const { c, desc } of keys) {
      const x = a[c] as never, y = b[c] as never;
      if (x === y) continue;
      const r = x == null ? -1 : y == null ? 1 : x < y ? -1 : 1;
      return desc ? -r : r;
    }
    return 0;
  });
}

function embed(table: string, rows: Row[], select: string | null): Row[] {
  if (table === 'option_groups' && select?.includes('option_items')) {
    return rows.map((g) => ({ ...g, option_items: db!.option_items.filter((i) => i.group_id === g.id) }));
  }
  return rows;
}

function pick(rows: Row[], select: string | null): Row[] {
  if (!select || select.includes('*')) return rows;
  const cols = select.split(',').map((s) => s.trim());
  return rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c]])));
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const nextId = (rows: Row[]) => Math.max(0, ...rows.map((r) => Number(r.id) || 0)) + 1;

// 데모 로그인: 이메일에 cafe/lounge/라운지가 있으면 카페 계정, front/프런트면 프런트, 그 밖은 보테가 관리자
const roleOf = (email: string) => (/cafe|lounge|라운지/i.test(email) ? 'cafe' : /front|프런트/i.test(email) ? 'front' : 'admin');
const b64 = (o: unknown) => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
function session(email: string) {
  const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
  const user = { id: '00000000-0000-0000-0000-000000000001', aud: 'authenticated', role: 'authenticated', email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  const access_token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email, role: 'authenticated', exp, aud: 'authenticated' })}.demo`;
  return { access_token, token_type: 'bearer', expires_in: 30 * 86400, expires_at: exp, refresh_token: 'demo', user };
}
let currentEmail = (() => { try { return localStorage.getItem('demo-email') ?? ''; } catch { return ''; } })();

async function handle(url: URL, init: RequestInit | undefined, accept: string): Promise<Response> {
  const d = await ready;
  const method = (init?.method ?? 'GET').toUpperCase();
  const path = url.pathname;

  // ---- 로그인 ----
  if (path.includes('/auth/v1/token')) {
    const body = JSON.parse(String(init?.body ?? '{}')) as { email?: string };
    currentEmail = body.email ?? currentEmail ?? 'admin@demo';
    try { localStorage.setItem('demo-email', currentEmail); } catch { /* 무시 */ }
    return json(session(currentEmail));
  }
  if (path.includes('/auth/v1/user')) return json(session(currentEmail || 'admin@demo').user);
  if (path.includes('/auth/v1/logout')) return json(undefined, 204);
  if (path.includes('/storage/v1/')) return json({ message: '확인용 사이트에서는 사진을 올릴 수 없습니다' }, 400);
  if (path.includes('/functions/v1/')) return json({ translatedText: '' });

  // ---- DB 함수 ----
  const rpc = path.match(/\/rest\/v1\/rpc\/(\w+)/)?.[1];
  if (rpc) {
    const args = JSON.parse(String(init?.body ?? '{}')) as Record<string, string>;
    if (rpc === 'my_role') return json(roleOf(currentEmail));
    if (rpc === 'check_staff_pin') return json(args.p === '0000');
    if (rpc === 'change_staff_pin') return json(true);
    if (rpc === 'get_order_status') return json(null, 200);
    if (rpc === 'cancel_pending_order') return json('not_found');
    return json(null);
  }

  const table = path.match(/\/rest\/v1\/(\w+)/)?.[1];
  if (!table) return realFetch(url.toString(), init);
  const rows = (d[table] ??= []);
  const q = url.searchParams;
  const single = accept.includes('vnd.pgrst.object');

  if (method === 'GET' || method === 'HEAD') {
    let out = orderRows(filterRows(rows, q), q.get('order'));
    const off = Number(q.get('offset') ?? 0), lim = q.get('limit');
    out = out.slice(off, lim ? off + Number(lim) : undefined);
    out = pick(embed(table, out, q.get('select')), q.get('select'));
    if (single) return out.length ? json(out[0]) : json({ message: 'no rows', code: 'PGRST116' }, 406);
    return json(out);
  }

  // 손님 주문은 막음 (확인용)
  if (table === 'orders' && method === 'POST') return json({ message: 'DEMO_NO_ORDER', details: '확인용 사이트라 주문은 들어가지 않습니다' }, 400);

  const body = init?.body ? JSON.parse(String(init.body)) as Row | Row[] : {};
  if (method === 'POST') {
    const list = Array.isArray(body) ? body : [body];
    const key = KEYED[table];
    const out: Row[] = [];
    for (const r of list) {
      const hit = key ? rows.find((x) => x[key] === r[key]) : null;
      if (hit) { Object.assign(hit, r); out.push(hit); continue; }
      const row = key ? { ...r } : { id: nextId(rows), ...r };
      rows.push(row);
      out.push(row);
    }
    save();
    return single ? json(out[0], 201) : json(out, 201);
  }
  if (method === 'PATCH') {
    const hit = filterRows(rows, q);
    hit.forEach((r) => Object.assign(r, body));
    save();
    return single ? json(hit[0] ?? null) : json(hit);
  }
  if (method === 'DELETE') {
    const hit = new Set(filterRows(rows, q));
    d[table] = rows.filter((r) => !hit.has(r));
    save();
    return json([], 200);
  }
  return json([]);
}

window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
  if (!url.hostname.endsWith('supabase.co')) return realFetch(input, init);
  const h = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  return handle(url, init, h.get('accept') ?? '');
};

// 화면 왼쪽 가장자리의 작은 '확인용' 탭 (누르면 펼쳐져 화면 이동·초기화)
function banner() {
  const box = document.createElement('div');
  box.setAttribute('style', 'position:fixed;left:0;top:42%;z-index:99999;font:12px/1.4 system-ui,sans-serif;display:flex;align-items:flex-start');
  const tab = document.createElement('button');
  tab.textContent = '확인용';
  tab.setAttribute('style', 'writing-mode:vertical-rl;border:0;background:rgba(20,20,20,.78);color:#e3c995;padding:8px 4px;border-radius:0 8px 8px 0;font:inherit;cursor:pointer');
  const panel = document.createElement('div');
  panel.setAttribute('style', 'display:none;flex-direction:column;gap:6px;background:rgba(20,20,20,.9);color:#fff;padding:10px 12px;border-radius:0 10px 10px 0;max-width:210px');
  panel.innerHTML = '<span>확인용 사이트입니다. 실제 주문·DB와 연결되지 않습니다.</span>';
  const links: [string, string][] = [['손님 화면', ROOT], ['관리자 (보테가·카페)', ROOT + 'admin/'], ['프런트', ROOT + 'front/']];
  for (const [label, href] of links) {
    const a = document.createElement('a');
    a.href = href; a.textContent = label; a.setAttribute('style', 'color:#e3c995;text-decoration:underline');
    panel.appendChild(a);
  }
  const b = document.createElement('button');
  b.textContent = '처음 상태로 되돌리기';
  b.setAttribute('style', 'font:inherit;border:0;border-radius:6px;padding:4px 6px;cursor:pointer;margin-top:4px');
  b.onclick = () => resetDemo();
  panel.appendChild(b);
  tab.onclick = () => { panel.style.display = panel.style.display === 'none' ? 'flex' : 'none'; };
  box.append(panel, tab);
  document.body.appendChild(box);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', banner); else banner();

/** 확인용 데이터를 처음 상태로 되돌리기 */
export function resetDemo() {
  try { localStorage.removeItem(LS); localStorage.removeItem('demo-email'); } catch { /* 무시 */ }
  location.reload();
}
(window as unknown as { resetDemo: () => void }).resetDemo = resetDemo;
