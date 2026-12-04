import type { CartLine } from './cart';
import type { DeliveryPref } from '../lib/delivery';
import { supabase } from '../lib/supabase';
import type { StoreId } from '../lib/store';
import type { OrderItem, OrderStatus, PaymentMethod } from '../lib/types';

export interface PlaceOrderInput {
  store: StoreId;
  room: string;
  guestName: string;
  phone: string;
  note: string;
  allergy: string;
  cutlery: number;
  deliveryPref: DeliveryPref;
  payment: PaymentMethod;
  items: OrderItem[];
  /** 후불일 때 손님이 동의한 문구 (손님 언어 그대로) */
  consentText?: string;
}

export interface TrackedOrder {
  token: string;
  placedAt: string;
  room: string;
  total: number;
  payment: PaymentMethod;
  deliveryPref?: DeliveryPref;
  /** 주문 수정 때 장바구니로 되돌릴 원래 내용 */
  cartLines?: CartLine[];
  /** 손님은 자기 주문 내역을 DB에서 읽을 수 없어서, 보낸 내용을 이 기기에 보관합니다. */
  lines: { name: string; detail: string; qty: number; total: number }[];
}

export type PlaceResult = { ok: true; token: string } | { ok: false; reason: 'price' | 'closed' | 'cutoff' | 'name' | 'consent' | 'room' | 'generic' };

function makeToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function placeOrder(input: PlaceOrderInput): Promise<PlaceResult> {
  const token = makeToken();
  const total = input.items.reduce((a, i) => a + i.price * i.quantity, 0);
  const { error } = await supabase.from('orders').insert({
    store: input.store,
    room_number: input.room.trim(),
    guest_name: input.payment === 'checkout' ? input.guestName.trim() : '',
    phone: input.phone.trim(),
    status: 'pending',
    total_amount: total,
    request_note: input.note.trim(),
    allergy_note: input.allergy.trim() || null,
    disposable_cutlery_qty: input.cutlery,
    delivery_pref: input.deliveryPref,
    order_items: input.items,
    ordered_at: new Date().toISOString(),
    payment_method: input.payment,
    order_token: token,
    checkout_consent_at: input.payment === 'checkout' ? new Date().toISOString() : null,
    checkout_consent_text: input.payment === 'checkout' ? input.consentText ?? null : null,
  });
  if (error) {
    const msg = `${error.message} ${error.details ?? ''}`;
    if (/ORDER_CLOSED/.test(msg)) return { ok: false, reason: 'closed' };
    if (/ROOM_NOT_FOUND/.test(msg)) return { ok: false, reason: 'room' };
    if (/GUEST_NAME_REQUIRED/.test(msg)) return { ok: false, reason: 'name' };
    if (/CHECKOUT_CONSENT_REQUIRED/.test(msg)) return { ok: false, reason: 'consent' };
    if (/ITEM_CUT_OFF/.test(msg)) return { ok: false, reason: 'cutoff' };
    if (/PRICE_CHANGED|MENU_NOT_AVAILABLE|TOTAL_MISMATCH|SET_|INVALID_OPTIONS/.test(msg)) return { ok: false, reason: 'price' };
    return { ok: false, reason: 'generic' };
  }
  return { ok: true, token };
}

export interface OrderStatusRow {
  id: number;
  status: OrderStatus | null;
  accepted_at: string | null;
  completed_at: string | null;
  estimated_minutes: number | null;
  rejection_reason: string | null;
}

/**
 * 손님은 주문 표를 직접 못 읽습니다. 자기 번호표로 그 주문 하나의 상태만 받아옵니다 (DB 함수 get_order_status)
 * 돌려주는 값: 주문 정보 / 'gone'(그 주문이 없어짐 — 삭제된 테스트 주문 등) / null(인터넷 문제 등 잠깐 실패)
 */
export async function fetchOrderStatus(token: string): Promise<OrderStatusRow | 'gone' | null> {
  const { data, error } = await supabase.rpc('get_order_status', { p_token: token }).maybeSingle();
  if (error) return null;
  const row = data as OrderStatusRow | null;
  // 손님이 수정하려고 취소한 주문은 없어진 것으로 봐요
  if (!row || row.status === ('canceled' as OrderStatusRow['status'])) return 'gone';
  return row;
}

// 가게마다 따로 기억합니다 (파스타는 예전 키 그대로)
const trackKey = (s: StoreId) => (s === 'pasta' ? 'ph-tracked-order-v1' : `ph-tracked-order-v1-${s}`);

export function loadTracked(store: StoreId): TrackedOrder | null {
  try {
    const raw = localStorage.getItem(trackKey(store));
    if (!raw) return null;
    const t = JSON.parse(raw) as TrackedOrder;
    // 하루가 지난 주문은 추적하지 않습니다
    if (Date.now() - new Date(t.placedAt).getTime() > 24 * 3600_000) return null;
    return t;
  } catch {
    return null;
  }
}

export function saveTracked(store: StoreId, t: TrackedOrder | null) {
  try {
    if (t) localStorage.setItem(trackKey(store), JSON.stringify(t));
    else localStorage.removeItem(trackKey(store));
  } catch {
    /* 무시 */
  }
}

/**
 * 주문 수정: 아직 접수 전이면 그 주문을 취소하고 'canceled'를 돌려줘요 (화면에서 장바구니로 되돌림).
 * 이미 접수됐으면 지금 상태('cooking' 등), 인터넷 문제면 null.
 */
export async function cancelPendingOrder(token: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('cancel_pending_order', { p_token: token });
  if (error) return null;
  return String(data);
}
