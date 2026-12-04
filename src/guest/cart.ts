import { useEffect, useState } from 'react';
import { nameOf } from '../lib/menu';
import { optName, optionsPrice, setExtras, toChosen } from '../lib/options';
import type { StoreId } from '../lib/store';
import type { Lang, Menu, OptionLinks, OrderItem, SetMenu } from '../lib/types';

export interface CartLine {
  key: string;
  kind: 'menu' | 'set';
  id: number; // menu id 또는 set id
  qty: number;
  /** 고른 옵션 항목 id */
  options?: number[];
  /** 세트 구성: 컴포넌트 순서대로 고른 메뉴 id 목록 */
  choices?: { category: string; ids: number[] }[];
}

// 장바구니는 가게마다 따로 (파스타는 예전 키 그대로)
const cartKey = (s: StoreId) => (s === 'pasta' ? 'ph-cart-v2' : `ph-cart-v2-${s}`);
const sameOpts = (a: number[] = [], b: number[] = []) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

export function useCart(store: StoreId) {
  const STORAGE_KEY = cartKey(store);
  const [lines, setLines] = useState<CartLine[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as CartLine[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
    } catch {
      /* 저장 불가 환경은 무시 */
    }
  }, [lines]);

  const addMenu = (id: number, qty: number, options: number[] = []) =>
    setLines((prev) => {
      const found = prev.find((l) => l.kind === 'menu' && l.id === id && sameOpts(l.options, options));
      if (found) return prev.map((l) => (l === found ? { ...l, qty: Math.min(99, l.qty + qty) } : l));
      return [...prev, { key: `m${id}-${Date.now()}`, kind: 'menu', id, qty, options }];
    });

  const addSet = (id: number, choices: { category: string; ids: number[] }[], options: number[] = []) =>
    setLines((prev) => [...prev, { key: `s${id}-${Date.now()}`, kind: 'set', id, qty: 1, choices, options }]);

  const setQty = (key: string, qty: number) =>
    setLines((prev) => (qty <= 0 ? prev.filter((l) => l.key !== key) : prev.map((l) => (l.key === key ? { ...l, qty: Math.min(99, qty) } : l))));

  const clear = () => setLines([]);
  /** 주문 수정: 보냈던 장바구니를 그대로 되돌려요 */
  const replace = (next: CartLine[]) => setLines(next);

  return { lines, addMenu, addSet, setQty, clear, replace };
}

export interface ResolvedLine {
  line: CartLine;
  name: string;
  detail: string;
  image: string | null;
  unitPrice: number;
  total: number;
  valid: boolean;
}

function optionText(links: OptionLinks, ids: number[] | undefined, lang: Lang): string {
  if (!ids?.length) return '';
  const byId = new Map(links.groups.flatMap((g) => g.option_items).map((i) => [i.id, i]));
  return ids.map((id) => byId.get(id)).filter(Boolean).map((i) => optName(i!, lang)).join(', ');
}

/** 장바구니 줄을 현재 메뉴 데이터 기준으로 풀어냅니다. 사라진 메뉴는 valid=false */
export function resolveLines(lines: CartLine[], menus: Menu[], sets: SetMenu[], links: OptionLinks, lang: Lang, isCut: (m: Menu) => boolean = () => false): ResolvedLine[] {
  const byId = new Map(menus.map((m) => [m.id, m]));
  const setById = new Map(sets.map((s) => [s.id, s]));
  return lines.map((line) => {
    const opts = optionText(links, line.options, lang);
    const optPrice = optionsPrice(links, line.options ?? []);
    if (line.kind === 'menu') {
      const m = byId.get(line.id);
      const unit = (m?.price ?? 0) + optPrice;
      return { line, name: m ? nameOf(m, lang) : '—', detail: opts, image: m?.image_url ?? null, unitPrice: unit, total: unit * line.qty, valid: !!m && !m.is_hidden && !isCut(m) };
    }
    const s = setById.get(line.id);
    const picked = (line.choices ?? []).flatMap((c) => c.ids.map((id) => byId.get(id)).filter(Boolean) as Menu[]);
    const unit = s ? s.price + setExtras(s, line.choices ?? []) + optPrice : 0;
    return {
      line,
      name: s ? nameOf(s, lang) : '—',
      detail: [picked.map((m) => nameOf(m, lang)).join(' · '), opts].filter(Boolean).join(' / '),
      image: s?.image_url ?? null,
      unitPrice: unit,
      total: unit * line.qty,
      valid: !!s && s.is_active && !s.is_hidden && !picked.some(isCut),
    };
  });
}

/** 주문 저장 형식 (기존 사이트·관리자 화면과 호환 + 옵션) */
export function toOrderItems(lines: CartLine[], menus: Menu[], sets: SetMenu[], links: OptionLinks): OrderItem[] {
  const byId = new Map(menus.map((m) => [m.id, m]));
  const setById = new Map(sets.map((s) => [s.id, s]));
  return lines.flatMap<OrderItem>((line) => {
    const options = toChosen(links, line.options ?? []);
    const optPrice = options.reduce((a, o) => a + o.price, 0);
    if (line.kind === 'menu') {
      const m = byId.get(line.id);
      if (!m) return [];
      const unit = m.price + optPrice;
      return [{
        id: m.id, menu_id: m.id, name: m.name, name_en: m.name_en || m.name, name_ja: m.name_ja || m.name, name_zh: m.name_zh || m.name,
        price: unit, base_price: m.price, quantity: line.qty, subtotal: unit * line.qty, options,
        is_set: false, set_menu_id: null, set_components: null, set_component_text: '',
      }];
    }
    const s = setById.get(line.id);
    if (!s) return [];
    const components = (line.choices ?? []).map((c) => ({
      category: c.category,
      quantity: c.ids.length,
      items: c.ids.map((id) => {
        const m = byId.get(id);
        return { id, name: m?.name ?? '', name_en: m?.name_en ?? '', name_ja: m?.name_ja ?? '', name_zh: m?.name_zh ?? '' };
      }),
    }));
    const unit = s.price + setExtras(s, line.choices ?? []) + optPrice;
    return [{
      id: -s.id, name: s.name, name_en: s.name_en || s.name, name_ja: s.name_ja || s.name, name_zh: s.name_zh || s.name,
      price: unit, base_price: s.price, quantity: line.qty, subtotal: unit * line.qty, options,
      is_set: true, set_menu_id: s.id, set_components: components,
      set_component_text: components.flatMap((c) => c.items.map((i) => i.name)).join(', '),
    }];
  });
}
