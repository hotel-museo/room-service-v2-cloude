import { DELIVERY_KO } from '../lib/delivery';
import { STORES, orderStore } from '../lib/store';
import { won } from '../lib/menu';
import { escapeHtml, kstTime, orderNo } from '../lib/format';
import type { Order } from '../lib/types';


/**
 * 주방 영수증 (80mm 감열지 기준).
 * 'PASTA HOUSE 주문' 프로그램(1.3 이상)에서 주방 프린터를 골라 두면 인쇄 창 없이 글자 방식으로 바로 출력합니다(1~2초).
 * 프로그램이 아니거나 프린터를 안 골랐으면 지금처럼 인쇄 창을 띄웁니다.
 * 메뉴명은 손님 언어와 상관없이 항상 한국어로 찍힙니다.
 */
/** 프로그램에 보내는 영수증 한 줄. s: 0 보통 | 1 세로 2배 | 2 가로·세로 2배, inv: 흰 글씨 검정 바탕 */
export type TicketLine = { t?: string; a?: 'c' | 'r'; s?: 0 | 1 | 2; b?: boolean; inv?: boolean; hr?: boolean };

/** 객실 번호 옆 결제 표시: 투숙객 후불(객실 합산) = GL, 그 외 = 카드 */
const payTag = (o: Order) => (o.payment_method === 'checkout' ? 'GL' : '카드');

const COLS = 42; // 80mm 기본 글꼴 한 줄 칸 수 (한글은 2칸)
const cols = (s: string) => [...s].reduce((n, ch) => n + (/[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch) ? 2 : 1), 0);
const row = (l: string, r: string): TicketLine => ({ t: l + ' '.repeat(Math.max(1, COLS - cols(l) - cols(r))) + r });

function ticketLines(o: Order): TicketLine[] {
  const pay = payTag(o);
  const L: TicketLine[] = [
    { t: `${STORES[orderStore(o)].name} 룸서비스`, a: 'c' },
    { t: `${o.room_number ?? ''}호  ${pay}`, a: 'c', s: 2, b: true },
    { t: `주문 ${orderNo(o.id, o.store)}  주문 ${kstTime(o.created_at)}  접수 ${kstTime(o.accepted_at ?? new Date().toISOString())}`, a: 'c' },
    { t: `약속 ${o.estimated_minutes ?? ''}분`, a: 'c', s: 1, b: true },
    { hr: true },
  ];
  for (const it of o.order_items ?? []) {
    L.push({ ...row(it.name, `${it.quantity}개`), s: 1, b: true });
    if (it.is_set) for (const c of it.set_components ?? []) for (const i of c.items) L.push({ t: `    - ${i.name}` });
    for (const op of it.options ?? []) L.push({ t: `    + ${op.name}`, b: true });
  }
  L.push({ hr: true });
  if (o.allergy_note) L.push({ t: ` 알레르기: ${o.allergy_note} `, s: 1, b: true, inv: true });
  if (o.request_note) L.push({ t: ` 요청: ${o.request_note} `, b: true, inv: true });
  if (o.delivery_pref === 'door') L.push({ t: ` 배달: ${DELIVERY_KO.door} `, b: true, inv: true });
  L.push(row('일회용 수저', `${o.disposable_cutlery_qty ?? 0}개`));
  L.push(row(`${o.payment_method === 'checkout' ? '객실 합산' : '카드 결제'}${o.guest_name ? ` (${o.guest_name})` : ''}`, `${won(o.total_amount ?? 0)}원`));
  return L;
}

export async function printTicket(o: Order): Promise<void> {
  // 프로그램에서 프린터를 골라 뒀으면 글자 방식으로 바로 출력
  const direct = window.phDesktop?.printLines;
  if (direct) {
    const r = await direct(ticketLines(o)).catch(() => ({ ok: false, reason: 'error' }));
    if (r.ok) return;
    if (r.reason !== 'no_printer') alert(`주방 프린터로 인쇄하지 못했습니다 (${r.reason}).\n인쇄 창으로 다시 엽니다. 프린터 전원과 연결을 확인해 주십시오.`);
  }
  const items = (o.order_items ?? [])
    .map((it) => {
      const sub = it.is_set ? (it.set_components ?? []).flatMap((c) => c.items.map((i) => i.name)) : [];
      const opts = (it.options ?? []).map((op) => op.name);
      return `<div class="it row"><span>${escapeHtml(it.name)}</span><span>${it.quantity}개</span></div>${sub.map((n) => `<div class="sub">- ${escapeHtml(n)}</div>`).join('')}${opts.map((n) => `<div class="sub opt">+ ${escapeHtml(n)}</div>`).join('')}`;
    })
    .join('');
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>주방 영수증 ${o.id}</title>
<style>
@page { size: 80mm auto; margin: 4mm; }
body { font-family: 'Noto Sans KR', 'Malgun Gothic', sans-serif; width: 72mm; margin: 0; color: #000; }
.room { font-size: 34px; font-weight: 900; text-align: center; margin: 4px 0; }
.meta { font-size: 13px; text-align: center; }
hr { border: 0; border-top: 1px dashed #000; margin: 8px 0; }
.it { font-size: 18px; font-weight: 700; margin: 6px 0 2px; }
.it.row { font-size: 18px; }
.sub { font-size: 14px; margin-left: 18px; }
.opt { font-weight: 700; }
.note { background: #000; color: #fff; padding: 6px 8px; font-size: 16px; font-weight: 700; margin: 8px 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.row { display: flex; justify-content: space-between; font-size: 14px; }
</style></head><body>
<div class="meta">${STORES[orderStore(o)].name} 룸서비스</div>
<div class="room">${escapeHtml(o.room_number ?? '')}호&nbsp;&nbsp;${payTag(o)}</div>
<div class="meta">주문 ${orderNo(o.id, o.store)} · 주문 ${kstTime(o.created_at)} · 접수 ${kstTime(o.accepted_at ?? new Date().toISOString())}</div>
<div class="meta"><b>약속 ${o.estimated_minutes ?? ''}분</b></div>
<hr>${items}<hr>
${o.allergy_note ? `<div class="note">⚠ 알레르기: ${escapeHtml(o.allergy_note)}</div>` : ''}
${o.request_note ? `<div class="note">요청: ${escapeHtml(o.request_note)}</div>` : ''}
${o.delivery_pref === 'door' ? `<div class="note">배달: ${DELIVERY_KO.door}</div>` : ''}
<div class="row"><span>일회용 수저</span><span>${o.disposable_cutlery_qty ?? 0}개</span></div>
<div class="row"><span>${o.payment_method === 'checkout' ? '객실 합산' : '카드 결제'}${o.guest_name ? ` (${escapeHtml(o.guest_name)})` : ''}</span><span>${won(o.total_amount ?? 0)}원</span></div>
</body></html>`;
  const withDialog = html.replace('</body>', '<script>window.onload=function(){window.print();setTimeout(function(){window.close();},300);};</script></body>');
  const w = window.open('', '_blank', 'width=420,height=640');
  if (!w) {
    alert('팝업이 막혀 있어서 인쇄하지 못했습니다. 브라우저 주소창 오른쪽에서 팝업을 허용해 주십시오.');
    return;
  }
  w.document.open();
  w.document.write(withDialog);
  w.document.close();
}
