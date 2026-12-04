/**
 * 룸서비스 '가게' 구분: PASTA HOUSE(보테가) · AMERICANO LOUNGE(카페)
 *
 * - DB: menus·set_menus·option_groups·orders 의 store 칸 ('pasta' | 'cafe')
 * - 영업 상태: service_status id 1(파스타) / 2(카페)
 * - 가게별 설정: PASTA HOUSE는 기존 키 그대로, 카페는 '키_cafe' (예: business_hours_cafe)
 * - 함께 쓰는 설정(객실 목록, 문의 연락처, 호텔 첫 화면)은 SHARED_KEYS
 *
 * 관리자 화면은 로그인한 계정에 따라 시작할 때 setStore()로 한 번 정합니다.
 */
export type StoreId = 'pasta' | 'cafe';

export interface StoreInfo {
  id: StoreId;
  /** 화면·영수증에 쓰는 이름 */
  name: string;
  /** 직원 명단 팀 이름 (front_staff.team) */
  team: 'bottega' | 'cafe';
  /** 직원이 부르는 이름 */
  short: string;
  statusId: number;
  /** 주문번호 앞에 붙는 글자 */
  prefix: string;
}

export const STORES: Record<StoreId, StoreInfo> = {
  pasta: { id: 'pasta', name: 'PASTA HOUSE', team: 'bottega', short: '보테가', statusId: 1, prefix: '' },
  cafe: { id: 'cafe', name: 'AMERICANO LOUNGE', team: 'cafe', short: '아메리카노 라운지', statusId: 2, prefix: 'C-' },
};

export const STORE_IDS: StoreId[] = ['pasta', 'cafe'];

export const isStoreId = (s: unknown): s is StoreId => s === 'pasta' || s === 'cafe';

const SHARED_KEYS = new Set(['room_list', 'contacts', 'hotel_portal', 'theme', 'translation_locks']);

let current: StoreId = 'pasta';
export const getStore = (): StoreId => current;
export const setStore = (s: StoreId) => {
  current = s;
  document.documentElement.dataset.store = s;
};
export const storeInfo = (s: StoreId = current): StoreInfo => STORES[s];

/** 가게별 site_settings 키 */
export function skey(base: string, s: StoreId = current): string {
  if (SHARED_KEYS.has(base) || s === 'pasta') return base;
  return `${base}_${s}`;
}

/** 주문의 가게 (예전 주문은 store 칸이 없으면 파스타) */
export const orderStore = (o: { store?: string | null }): StoreId => (o.store === 'cafe' ? 'cafe' : 'pasta');
