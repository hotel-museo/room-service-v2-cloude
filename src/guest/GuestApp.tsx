import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LANGS, translate, type StringKey } from '../i18n/strings';
import { cutoffFor, hoursState } from '../lib/hours';
import { won } from '../lib/menu';
import type { Lang, Menu } from '../lib/types';
import { resolveLines, toOrderItems, useCart } from './cart';
import { CartPage, type CheckoutForm } from './components/CartPage';
import { Chevron } from './components/Icons';
import { MenuPage } from './components/MenuPage';
import { HomePage } from './components/HomePage';
import { StorePicker } from './components/StorePicker';
import { STORE_IDS, STORES, isStoreId, setStore, type StoreId } from '../lib/store';
import { MenuSheet } from './components/MenuSheet';
import { SetSheet } from './components/SetSheet';
import { Sheet } from './components/Sheet';
import { StatusPage } from './components/StatusPage';
import { cancelPendingOrder, fetchOrderStatus, loadTracked, placeOrder, saveTracked, type TrackedOrder } from './orders';
import { useGuestData } from './useGuestData';
import { isPreview } from '../lib/preview';

type View = 'menu' | 'cart' | 'status';
type Screen = 'home' | 'stores' | StoreId;

function initialLang(): Lang {
  const q = new URLSearchParams(location.search).get('lang');
  if (q && (LANGS as string[]).includes(q)) return q as Lang;
  try {
    const saved = localStorage.getItem('ph-lang');
    if (saved && (LANGS as string[]).includes(saved)) return saved as Lang;
  } catch { /* 무시 */ }
  const nav = navigator.language.slice(0, 2);
  return (['en', 'ja', 'zh'] as string[]).includes(nav) ? (nav as Lang) : 'ko';
}

function initialRoom(): string {
  return (new URLSearchParams(location.search).get('room') ?? '').replace(/[^0-9A-Za-z-]/g, '').slice(0, 6);
}

function initialScreen(): Screen {
  const q = new URLSearchParams(location.search);
  const st = q.get('store');
  if (isStoreId(st)) return st;
  return q.get('view') === 'menu' ? 'pasta' : 'home';
}

/**
 * 손님 화면 전체: 호텔 첫 화면 → (룸서비스) 가게 선택 → 가게별 메뉴·장바구니·주문 현황.
 * 가게 화면(StoreApp)은 key로 가게마다 새로 그려서 장바구니·주문 현황이 섞이지 않습니다.
 */
export function GuestApp() {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [langOpen, setLangOpen] = useState(false);
  // 첫 화면 '주문 현황 보기'로 들어가면 그 가게 주문 현황부터
  const [statusFirst, setStatusFirst] = useState(false);
  const go = (s: Screen, status = false) => { setStatusFirst(status); setScreen(s); };
  const room = useMemo(initialRoom, []);
  const t = useCallback((k: StringKey, v?: Record<string, string | number>) => translate(lang, k, v), [lang]);
  const setLang = (l: Lang) => {
    setLangState(l);
    try { localStorage.setItem('ph-lang', l); } catch { /* 무시 */ }
  };
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => { window.scrollTo(0, 0); }, [screen]);
  // 가게 화면이면 색(테마)도 그 가게로
  useEffect(() => { setStore(isStoreId(screen) ? screen : 'pasta'); }, [screen]);
  // 처음 그리기 전에도 맞춰 둡니다 (깜빡임 방지)
  if (isStoreId(screen)) setStore(screen);

  // 첫 화면·가게 선택에서 '주문 현황' 표시
  const ordered = useMemo(
    () => Object.fromEntries(STORE_IDS.map((s) => [s, !isPreview && !!loadTracked(s)])) as Record<StoreId, boolean>,
    [screen], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const anyOrder = STORE_IDS.find((s) => ordered[s]);

  const langSheet = (
    <Sheet open={langOpen} onClose={() => setLangOpen(false)} label="Language" closeLabel={t('close')}>
      <div className="sheet-body">
        <div className="langlist">
          {LANGS.map((l) => (
            <button type="button" key={l} className={`langopt${l === lang ? ' is-on' : ''}`} aria-pressed={l === lang} onClick={() => { setLang(l); setLangOpen(false); }}>
              {translate(l, 'langName')}
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  );

  let body: JSX.Element;
  if (screen === 'home') {
    body = <HomePage lang={lang} t={t} room={room} hasOrder={!!anyOrder} onRoomService={() => go('stores')} onMyOrder={() => anyOrder && go(anyOrder, true)} onOpenLang={() => setLangOpen(true)} />;
  } else if (screen === 'stores') {
    body = <StorePicker t={t} lang={lang} ordered={ordered} onPick={(s) => go(s)} onBack={() => go('home')} onOpenLang={() => setLangOpen(true)} />;
  } else {
    body = (
      <StoreApp
        key={screen}
        store={screen}
        lang={lang}
        t={t}
        startOnStatus={statusFirst}
        onOpenLang={() => setLangOpen(true)}
        onStores={() => go('stores')}
      />
    );
  }
  return (
    <>
      {body}
      {langSheet}
    </>
  );
}

/** 가게 하나의 메뉴 → 장바구니 → 주문 현황 */
function StoreApp({ store, lang, t, startOnStatus, onOpenLang, onStores }: {
  store: StoreId;
  lang: Lang;
  t: (k: StringKey, v?: Record<string, string | number>) => string;
  /** 이 가게 주문 현황이 남아 있으면 '주문 현황 보기'로 들어왔을 때 바로 현황부터 */
  startOnStatus: boolean;
  onOpenLang: () => void;
  onStores: () => void;
}) {
  const data = useGuestData(store);
  const cart = useCart(store);
  const [tracked, setTracked] = useState<TrackedOrder | null>(() => (isPreview ? null : loadTracked(store)));
  // 이 휴대폰에 기억된 주문이 이제 없으면(삭제된 테스트 주문 등) '주문 현황 보기'를 지웁니다
  useEffect(() => {
    if (!tracked) return;
    void fetchOrderStatus(tracked.token).then((r) => {
      if (r === 'gone') { saveTracked(store, null); setTracked(null); }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [view, setView] = useState<View>(() => (startOnStatus && tracked ? 'status' : 'menu'));
  // 메뉴로 갈 때 로고 인트로를 건너뛸지 (장바구니·주문 현황에서 돌아올 때만 건너뜀)
  const skipIntro = useRef(false);
  const goMenu = (fromInside: boolean) => { skipIntro.current = fromInside; setView('menu'); };
  const [menuId, setMenuId] = useState<number | null>(null);
  const [setId, setSetId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<CheckoutForm>({ room: initialRoom(), guestName: '', phone: '', note: '', hasAllergy: false, allergy: '', cutlery: 1, deliveryPref: 'knock', payment: 'checkout', consent: false });

  const [clock, setClock] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setClock(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const hours = useMemo(() => hoursState(data.hours, new Date(clock)), [data.hours, clock]);
  const isCut = useCallback((m: Menu) => !!cutoffFor(data.hours, m.category, new Date(clock)), [data.hours, clock]);

  useEffect(() => { window.scrollTo(0, 0); }, [view]);

  const lines = useMemo(() => resolveLines(cart.lines, data.menus, data.sets, data.options, lang, isCut), [cart.lines, data.menus, data.sets, data.options, lang, isCut]);
  const count = cart.lines.reduce((a, l) => a + l.qty, 0);
  const total = lines.reduce((a, l) => a + l.total, 0);
  const qtyByMenu = useMemo(() => {
    const m = new Map<number, number>();
    cart.lines.forEach((l) => l.kind === 'menu' && m.set(l.id, (m.get(l.id) ?? 0) + l.qty));
    return m;
  }, [cart.lines]);
  const canOrder = (data.service === 'open' || data.service === 'busy') && hours.open;

  const submit = async () => {
    if (isPreview) {
      setError('미리보기 화면이라 주문이 들어가지 않습니다.');
      return;
    }
    if (import.meta.env.VITE_DEMO === '1') {
      setError('확인용 사이트라 주문은 들어가지 않습니다. (실제 주문 화면에서는 여기서 주문이 접수됩니다)');
      return;
    }
    setSubmitting(true);
    setError(null);
    const items = toOrderItems(cart.lines, data.menus, data.sets, data.options);
    const orderTotal = items.reduce((a, i) => a + i.price * i.quantity, 0);
    const consentText = form.payment === 'checkout' ? t('consentText', { room: form.room.trim(), name: form.guestName.trim(), total: won(orderTotal) }) : undefined;
    const res = await placeOrder({ ...form, store, allergy: form.hasAllergy ? form.allergy : '', items, consentText });
    setSubmitting(false);
    if (!res.ok) {
      const key = res.reason === 'price' ? 'errPrice' : res.reason === 'closed' ? 'errClosed' : res.reason === 'cutoff' ? 'errCutoff' : res.reason === 'name' ? 'errName' : res.reason === 'consent' ? 'errConsent' : res.reason === 'room' ? 'errRoomUnknown' : 'errGeneric';
      setError(t(key));
      void data.reload();
      return;
    }
    const tr: TrackedOrder = {
      token: res.token,
      placedAt: new Date().toISOString(),
      room: form.room,
      total,
      payment: form.payment,
      deliveryPref: form.deliveryPref,
      cartLines: cart.lines,
      lines: lines.map((l) => ({ name: l.name, detail: l.detail, qty: l.line.qty, total: l.total })),
    };
    saveTracked(store, tr);
    setTracked(tr);
    cart.clear();
    setForm((f) => ({ ...f, note: '' }));
    setView('status');
  };

  if (view === 'status' && tracked) {
    return (
      <StatusPage
        lang={lang}
        t={t}
        order={tracked}
        onMenu={() => goMenu(true)}
        onNewOrder={() => { saveTracked(store, null); setTracked(null); goMenu(true); }}
        onGone={() => { saveTracked(store, null); setTracked(null); setView('menu'); }}
        onEdit={async () => {
          const r = await cancelPendingOrder(tracked.token);
          if (r === 'canceled') {
            // 접수 전이라 취소됨 → 보냈던 장바구니를 그대로 되돌려 다시 고치게
            cart.replace(tracked.cartLines ?? []);
            saveTracked(store, null);
            setTracked(null);
            setError(null);
            setView('cart');
            return null;
          }
          if (r === 'not_found') { saveTracked(store, null); setTracked(null); setView('menu'); return null; }
          if (r === null) return t('st_edit_fail');
          return t('st_edit_late');
        }}
      />
    );
  }

  if (view === 'cart') {
    return (
      <CartPage
        rooms={data.rooms}
        eta={data.service === 'busy' ? data.eta.busy : data.eta.open}
        lang={lang}
        t={t}
        lines={lines}
        form={form}
        setForm={setForm}
        canOrder={canOrder}
        submitting={submitting}
        error={error}
        onQty={cart.setQty}
        onBack={() => goMenu(true)}
        onSubmit={submit}
      />
    );
  }

  const menu = data.menus.find((m) => m.id === menuId) ?? null;
  const set = data.sets.find((s) => s.id === setId) ?? null;

  return (
    <>
      {data.loading ? (
        <div className="loading" aria-busy="true">{STORES[store].name}</div>
      ) : (
        <MenuPage
          store={store}
          skipIntro={skipIntro.current}
          lang={lang}
          t={t}
          menus={data.menus}
          sets={data.sets}
          labels={data.labels}
          service={data.service}
          hours={data.hours}
          catOrder={data.catOrder}
          hoursNow={hours}
          isCut={isCut}
          qtyByMenu={qtyByMenu}
          onOpenMenu={setMenuId}
          onOpenSet={setSetId}
          onOpenLang={onOpenLang}
          onHome={onStores}
        />
      )}

      {tracked && count === 0 && (
        <button type="button" className="float-bar float-bar--ghost" onClick={() => setView('status')}>
          <span>{t('myOrder')}</span>
          <Chevron />
        </button>
      )}

      {count > 0 && (
        <button type="button" className="float-bar" onClick={() => { setError(null); setView('cart'); }}>
          <span className="float-total">{won(total)}<span className="float-count"> · {t('items', { n: count })}</span></span>
          <span className="float-cta">{t('viewOrder')} <Chevron /></span>
        </button>
      )}

      <MenuSheet menu={menu} links={data.options} lang={lang} canOrder={canOrder} cutAt={menu ? cutoffFor(data.hours, menu.category, new Date(clock)) : null} t={t} onClose={() => setMenuId(null)} onAdd={cart.addMenu} />
      <SetSheet set={set} menus={data.menus} links={data.options} labels={data.labels} lang={lang} canOrder={canOrder} isCut={isCut} t={t} onClose={() => setSetId(null)} onAdd={cart.addSet} />
    </>
  );
}
