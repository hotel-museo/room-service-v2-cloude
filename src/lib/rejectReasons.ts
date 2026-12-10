import type { Lang } from './types';

/**
 * 주문 거절 사유. 관리자는 한국어로 고르고, 손님 화면에는 손님 언어로 번역돼 보입니다.
 * 직접 입력한 사유는 번역 없이 그대로 보입니다.
 */
export const REJECT_REASONS: Record<Lang, string>[] = [
  { ko: '주문하신 메뉴 중 품절된 메뉴가 있습니다', en: 'Some items in your order are sold out.', ja: 'ご注文のメニューの一部が品切れです。', zh: '您点的部分菜品已售罄。' },
  { ko: '주방 마감 시간입니다', en: 'The kitchen has closed for today.', ja: '本日のキッチン営業は終了しました。', zh: '厨房今天已结束营业。' },
  { ko: '주문이 많아 지금은 어렵습니다', en: 'We are too busy to take this order right now.', ja: 'ただいまご注文が混み合っております。', zh: '目前订单较多，暂时无法接单。' },
  { ko: '객실 번호를 확인할 수 없습니다', en: 'We could not verify your room number.', ja: '客室番号を確認できませんでした。', zh: '无法确认您的房间号。' },
];

/** 접수한(조리 중) 주문을 취소할 때 고르는 사유. label = 버튼 글자 */
export const CANCEL_REASONS: (Record<Lang, string> & { label: string })[] = [
  { label: '고객 요청', ko: '고객님 요청으로 주문이 취소되었습니다', en: 'Your order was cancelled at your request.', ja: 'お客様のご要望により、ご注文をキャンセルしました。', zh: '已应您的要求取消订单。' },
  { label: '재료 소진', ko: '재료 소진으로 주문이 취소되었습니다', en: 'Your order was cancelled because an ingredient ran out.', ja: '食材の品切れにより、ご注文をキャンセルしました。', zh: '由于食材售罄，您的订单已取消。' },
  { label: '매장 사정', ko: '매장 사정으로 주문이 취소되었습니다', en: 'Your order was cancelled due to circumstances at the restaurant.', ja: '店舗の都合により、ご注文をキャンセルしました。', zh: '由于餐厅原因，您的订单已取消。' },
];
const OTHER: Record<Lang, string>[] = [
  { ko: '주문이 취소되었습니다', en: 'Your order has been cancelled.', ja: 'ご注文はキャンセルされました。', zh: '您的订单已取消。' },
];
const ALL: Record<Lang, string>[] = [...REJECT_REASONS, ...CANCEL_REASONS, ...OTHER];

// 예전에 쓰던 문구도 번역되게
const LEGACY: Record<string, number> = {
  '재료가 모두 소진됐어요': 0,
  '주문하신 메뉴 중 품절된 메뉴가 있어요': 0,
  '주방 마감 시간이에요': 1,
  '주문이 많아 지금은 어려워요': 2,
  '객실 번호를 확인할 수 없어요': 3,
};

/** 프리셋 사유면 손님 언어로, 직접 입력이면 null */
export function translateReason(reason: string, lang: Lang): string | null {
  const t = reason.trim();
  const i = ALL.findIndex((r) => r.ko === t);
  const idx = i >= 0 ? i : LEGACY[t];
  return idx === undefined ? null : ALL[idx][lang];
}
