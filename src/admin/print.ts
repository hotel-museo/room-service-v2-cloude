import { DELIVERY_KO } from '../lib/delivery';
import { won } from '../lib/menu';
import { escapeHtml, kstTime } from '../lib/format';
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

const orderNo = (o: Order) => `#${String(o.id).padStart(4, '0')}`;
/** 매장용 맨 아래 줄과 같은 결제 표시: '객실 합산 (성함)' / '카드 결제' */
const payLabel = (o: Order) => `${o.payment_method === 'checkout' ? '객실 합산' : '카드 결제'}${o.guest_name ? ` (${o.guest_name})` : ''}`;

/** 매장용 (주방): 메뉴·수량·요청사항 크게 */
function storeLines(o: Order): TicketLine[] {
  const pay = payTag(o);
  const L: TicketLine[] = [
    { t: '[ 매장용 ]', a: 'c', b: true },
    { t: 'PASTA HOUSE 룸서비스', a: 'c' },
    { t: `${o.room_number ?? ''}호  ${pay}`, a: 'c', s: 2, b: true },
    { t: `주문 ${orderNo(o)}  주문 ${kstTime(o.created_at)}  접수 ${kstTime(o.accepted_at ?? new Date().toISOString())}`, a: 'c' },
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

/** 고객용 특이사항 줄: 알레르기·요청·배달 방법 (있는 것만) */
const customerNotes = (o: Order): string[] => [
  ...(o.allergy_note ? [`알레르기: ${o.allergy_note}`] : []),
  ...(o.request_note ? [`요청: ${o.request_note}`] : []),
  ...(o.delivery_pref ? [`배달: ${DELIVERY_KO[o.delivery_pref]}`] : []),
];

/** 고객용: 메뉴별 금액·특이사항·수저·합계·결제 방법 (음식과 함께 전달) */
function customerLines(o: Order): TicketLine[] {
  const L: TicketLine[] = [
    { t: '[ 고객용 ]', a: 'c', b: true },
    { t: `${o.room_number ?? ''}호  ${payTag(o)}`, a: 'c', s: 2, b: true },
    { hr: true },
    row('주문번호', orderNo(o)),
    row('주문 시각', kstTime(o.created_at)),
    { hr: true },
  ];
  for (const it of o.order_items ?? []) {
    L.push({ ...row(`${it.name} x${it.quantity}`, `${won(it.subtotal ?? it.price * it.quantity)}원`), b: true });
    if (it.is_set) for (const c of it.set_components ?? []) for (const i of c.items) L.push({ t: `    - ${i.name}` });
    for (const op of it.options ?? []) L.push({ t: `    + ${op.name}` });
  }
  L.push({ hr: true });
  // 특이사항·수저 (매장용과 같은 내용, 고객용은 검정 바탕 없이 굵게)
  for (const n of customerNotes(o)) L.push({ t: n, b: true });
  L.push(row('일회용 수저', `${o.disposable_cutlery_qty ?? 0}개`));
  L.push({ hr: true });
  L.push({ ...row('합계', `${won(o.total_amount ?? 0)}원`), s: 1, b: true });
  L.push(row('결제', payLabel(o)));
  L.push({ hr: true });
  L.push({ t: '이용해 주셔서 감사합니다', a: 'c' });
  return L;
}

const CSS = `
@page { size: 80mm auto; margin: 4mm; }
body { font-family: 'Noto Sans KR', 'Malgun Gothic', sans-serif; width: 72mm; margin: 0; color: #000; }
.copy { page-break-after: always; break-after: page; }
.copy:last-child { page-break-after: auto; break-after: auto; }
.tag { font-size: 14px; font-weight: 900; text-align: center; }
.room { font-size: 34px; font-weight: 900; text-align: center; margin: 4px 0; }
.brand { font-size: 18px; font-weight: 800; text-align: center; margin: 2px 0; }
.meta { font-size: 13px; text-align: center; }
hr { border: 0; border-top: 1px dashed #000; margin: 8px 0; }
.it { font-size: 18px; font-weight: 700; margin: 6px 0 2px; }
.sub { font-size: 14px; margin-left: 18px; }
.opt { font-weight: 700; }
.note { background: #000; color: #fff; padding: 6px 8px; font-size: 16px; font-weight: 700; margin: 8px 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.row { display: flex; justify-content: space-between; font-size: 14px; }
.row.b { font-weight: 700; }
.total { font-size: 18px; font-weight: 900; }
`;

const subHtml = (it: NonNullable<Order['order_items']>[number], boldOpt: boolean) => {
  const sub = it.is_set ? (it.set_components ?? []).flatMap((c) => c.items.map((i) => i.name)) : [];
  const opts = (it.options ?? []).map((op) => op.name);
  return `${sub.map((n) => `<div class="sub">- ${escapeHtml(n)}</div>`).join('')}${opts.map((n) => `<div class="sub${boldOpt ? ' opt' : ''}">+ ${escapeHtml(n)}</div>`).join('')}`;
};

function storeHtml(o: Order): string {
  const items = (o.order_items ?? []).map((it) => `<div class="it row"><span>${escapeHtml(it.name)}</span><span>${it.quantity}개</span></div>${subHtml(it, true)}`).join('');
  return `<div class="copy">
<div class="tag">[ 매장용 ]</div>
<div class="meta">PASTA HOUSE 룸서비스</div>
<div class="room">${escapeHtml(o.room_number ?? '')}호&nbsp;&nbsp;${payTag(o)}</div>
<div class="meta">주문 ${orderNo(o)} · 주문 ${kstTime(o.created_at)} · 접수 ${kstTime(o.accepted_at ?? new Date().toISOString())}</div>
<div class="meta"><b>약속 ${o.estimated_minutes ?? ''}분</b></div>
<hr>${items}<hr>
${o.allergy_note ? `<div class="note">⚠ 알레르기: ${escapeHtml(o.allergy_note)}</div>` : ''}
${o.request_note ? `<div class="note">요청: ${escapeHtml(o.request_note)}</div>` : ''}
${o.delivery_pref === 'door' ? `<div class="note">배달: ${DELIVERY_KO.door}</div>` : ''}
<div class="row"><span>일회용 수저</span><span>${o.disposable_cutlery_qty ?? 0}개</span></div>
<div class="row"><span>${o.payment_method === 'checkout' ? '객실 합산' : '카드 결제'}${o.guest_name ? ` (${escapeHtml(o.guest_name)})` : ''}</span><span>${won(o.total_amount ?? 0)}원</span></div>
</div>`;
}

function customerHtml(o: Order): string {
  const items = (o.order_items ?? [])
    .map((it) => `<div class="row b"><span>${escapeHtml(it.name)} x${it.quantity}</span><span>${won(it.subtotal ?? it.price * it.quantity)}원</span></div>${subHtml(it, false)}`)
    .join('');
  return `<div class="copy">
<div class="tag">[ 고객용 ]</div>
<div class="room">${escapeHtml(o.room_number ?? '')}호&nbsp;&nbsp;${payTag(o)}</div>
<hr>
<div class="row"><span>주문번호</span><span>${orderNo(o)}</span></div>
<div class="row"><span>주문 시각</span><span>${kstTime(o.created_at)}</span></div>
<hr>${items}<hr>
${customerNotes(o).map((n) => `<div class="row b"><span>${escapeHtml(n)}</span></div>`).join('')}
<div class="row"><span>일회용 수저</span><span>${o.disposable_cutlery_qty ?? 0}개</span></div>
<hr>
<div class="row total"><span>합계</span><span>${won(o.total_amount ?? 0)}원</span></div>
<div class="row"><span>결제</span><span>${escapeHtml(payLabel(o))}</span></div>
<hr><div class="meta">이용해 주셔서 감사합니다</div>
</div>`;
}

/** 영수증 2장: 매장용 → 고객용 (각각 따로 잘림) */
export async function printTicket(o: Order): Promise<void> {
  // 프로그램에서 프린터를 골라 뒀으면 글자 방식으로 바로 출력 (한 번 보낼 때마다 한 장씩 잘림)
  const direct = window.phDesktop?.printLines;
  if (direct) {
    const fail = (): { ok: false; reason: string } => ({ ok: false, reason: 'error' });
    const r = await direct(storeLines(o)).catch(fail);
    if (r.ok) {
      const r2 = await direct(customerLines(o)).catch(fail);
      if (!r2.ok) alert(`고객용 영수증을 인쇄하지 못했습니다 (${r2.reason}).\n주문판의 '인쇄' 버튼으로 다시 뽑아 주십시오.`);
      return;
    }
    if (r.reason !== 'no_printer') alert(`주방 프린터로 인쇄하지 못했습니다 (${r.reason}).\n인쇄 창으로 다시 엽니다. 프린터 전원과 연결을 확인해 주십시오.`);
  }
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>룸서비스 영수증 ${o.id}</title>
<style>${CSS}</style></head><body>
${storeHtml(o)}
${customerHtml(o)}
<script>window.onload=function(){window.print();setTimeout(function(){window.close();},300);};</script></body></html>`;
  const w = window.open('', '_blank', 'width=420,height=640');
  if (!w) {
    alert('팝업이 막혀 있어서 인쇄하지 못했습니다. 브라우저 주소창 오른쪽에서 팝업을 허용해 주십시오.');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}
