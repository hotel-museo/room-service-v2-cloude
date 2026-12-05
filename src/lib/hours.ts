/** 운영시간 (site_settings.business_hours) — 서버의 is_order_time_open / is_menu_cut_off 와 같은 규칙 */
export interface BusinessHours {
  tz: string;
  slots: [string, string][];
  warnMinutes?: number;
  categoryCutoffs?: Record<string, string>;
}

export const DEFAULT_HOURS: BusinessHours = { tz: 'Asia/Seoul', slots: [], warnMinutes: 30, categoryCutoffs: {} };

const GRACE_MIN = 2;

function toMin(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** 한국 시간 기준 하루 중 분 */
export function nowMinutes(now = new Date()): number {
  const kst = new Date(now.getTime() + 9 * 3600_000);
  return kst.getUTCHours() * 60 + kst.getUTCMinutes();
}

/**
 * 관리자 화면용: slots ↔ (영업 시작, 영업 마감, 브레이크타임 목록)
 * 저장은 계속 slots 로 합니다 — 브레이크타임은 slots 사이의 빈 시간입니다. (서버 규칙 그대로)
 */
export interface EditableHours {
  open: string;
  close: string;
  breaks: [string, string][];
}

export function toEditable(h: BusinessHours): EditableHours {
  const s = [...h.slots].sort((x, y) => toMin(x[0]) - toMin(y[0]));
  if (!s.length) return { open: '11:00', close: '20:30', breaks: [] };
  const breaks: [string, string][] = [];
  for (let i = 0; i < s.length - 1; i++) breaks.push([s[i][1], s[i + 1][0]]);
  return { open: s[0][0], close: s[s.length - 1][1], breaks };
}

export function buildSlots(e: EditableHours): [string, string][] {
  const br = [...e.breaks].sort((x, y) => toMin(x[0]) - toMin(y[0]));
  const out: [string, string][] = [];
  let start = e.open;
  for (const [a, b] of br) {
    out.push([start, a]);
    start = b;
  }
  out.push([start, e.close]);
  return out;
}

/** 브레이크타임이 영업시간 안에 있고, 서로 겹치지 않는지 */
export function editableError(e: EditableHours): string | null {
  if (toMin(e.open) >= toMin(e.close)) return '영업 시작이 마감보다 빨라야 합니다';
  const br = [...e.breaks].sort((x, y) => toMin(x[0]) - toMin(y[0]));
  let prev = toMin(e.open);
  for (const [a, b] of br) {
    if (toMin(a) >= toMin(b)) return '브레이크타임 시작이 끝보다 빨라야 합니다';
    if (toMin(a) <= prev) return '브레이크타임은 영업 시작 뒤에, 서로 겹치지 않게 넣어야 합니다';
    prev = toMin(b);
  }
  if (br.length && prev >= toMin(e.close)) return '브레이크타임은 영업 마감 전에 끝나야 합니다';
  return null;
}

export interface HoursState {
  open: boolean;
  /** 영업시간 중 브레이크타임이라 닫혀 있음 */
  inBreak: boolean;
  /** 마감까지 남은 분 (열려 있을 때) */
  minutesToClose: number | null;
  /** 다음 주문 시작 시각 "17:30" (닫혀 있을 때) */
  nextOpen: string | null;
  warn: boolean;
}

export function hoursState(h: BusinessHours, now = new Date()): HoursState {
  if (!h.slots.length) return { open: true, inBreak: false, minutesToClose: null, nextOpen: null, warn: false };
  const n = nowMinutes(now);
  for (const [a, b] of h.slots) {
    if (n >= toMin(a) && n < toMin(b) + GRACE_MIN) {
      const left = Math.max(0, toMin(b) - n);
      return { open: true, inBreak: false, minutesToClose: left, nextOpen: null, warn: left <= (h.warnMinutes ?? 30) };
    }
  }
  const starts = h.slots.map(([a]) => a).sort((x, y) => toMin(x) - toMin(y));
  const later = starts.find((a) => toMin(a) > n);
  const inBreak = !!later && n > toMin(starts[0]);
  return { open: false, inBreak, minutesToClose: null, nextOpen: later ?? starts[0], warn: false };
}

/** 카테고리 마감 시각이 지났으면 그 시각("20:00")을, 아니면 null */
export function cutoffFor(h: BusinessHours, category: string, now = new Date()): string | null {
  const cut = h.categoryCutoffs?.[category];
  if (!cut) return null;
  return nowMinutes(now) >= toMin(cut) ? cut : null;
}

export function hoursText(h: BusinessHours): string {
  return h.slots.map(([a, b]) => `${a}–${b}`).join(' · ');
}
