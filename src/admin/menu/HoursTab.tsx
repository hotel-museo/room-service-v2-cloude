import { useState } from 'react';
import { buildSlots, editableError, toEditable, type BusinessHours } from '../../lib/hours';
import type { CategoryLabels } from '../../lib/types';
import { saveSetting } from './api';
import { Field } from './ui';

interface Props {
  hours: BusinessHours;
  labels: CategoryLabels;
  cats: string[];
  reload: () => Promise<void>;
  toast: (t: string, bad?: boolean) => void;
}

const valid = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

export function HoursTab({ hours, labels, cats, reload, toast }: Props) {
  const init = toEditable(hours);
  const [open, setOpen] = useState(init.open);
  const [close, setClose] = useState(init.close);
  const [breaks, setBreaks] = useState<[string, string][]>(init.breaks);
  const [cutoffs, setCutoffs] = useState<Record<string, string>>(hours.categoryCutoffs ?? {});
  const [busy, setBusy] = useState(false);

  const allValid = valid(open) && valid(close) && breaks.every(([a, b]) => valid(a) && valid(b));
  const err = allValid ? editableError({ open, close, breaks }) : '시간을 모두 입력해 주십시오';
  const cutOk = Object.values(cutoffs).every((v) => !v || valid(v));
  const ok = !err && cutOk;
  const slots = ok ? buildSlots({ open, close, breaks }) : [];

  const save = async () => {
    setBusy(true);
    try {
      const cleanCut = Object.fromEntries(Object.entries(cutoffs).filter(([, v]) => v));
      await saveSetting('business_hours', { ...hours, slots, categoryCutoffs: cleanCut });
      toast('영업시간을 저장했습니다');
      await reload();
    } catch (e) {
      toast('저장하지 못했습니다: ' + (e as Error).message, true);
    }
    setBusy(false);
  };

  const setBreak = (i: number, k: 0 | 1, v: string) =>
    setBreaks((p) => p.map((s, j) => (j === i ? (k === 0 ? [v, s[1]] : [s[0], v]) : s)));

  return (
    <div className="mtab hours">
      <section className="panel">
        <h2>주문 받는 시간</h2>
        <p className="meta">이 시간에만 손님이 주문할 수 있습니다. 마감 30분 전부터 손님 화면에 남은 시간이 보입니다. 임시로 쉬는 날은 주문판 위쪽의 '마감'을 누르십시오.</p>
        <div className="slot">
          <input className="inp inp--time" type="time" value={open} aria-label="영업 시작" onChange={(e) => setOpen(e.target.value)} />
          <span>~</span>
          <input className="inp inp--time" type="time" value={close} aria-label="영업 마감" onChange={(e) => setClose(e.target.value)} />
        </div>
      </section>

      <section className="panel">
        <h2>브레이크타임</h2>
        <p className="meta">이 시간에는 주문을 받지 않습니다. 손님 화면에 '브레이크타임'과 다시 주문 받는 시각이 보입니다. 브레이크타임이 없으면 비워 두십시오.</p>
        {breaks.length === 0 && <p className="meta">브레이크타임 없음 — 영업시간 내내 주문을 받습니다.</p>}
        {breaks.map(([a, b], i) => (
          <div className="slot" key={i}>
            <input className="inp inp--time" type="time" value={a} aria-label="브레이크타임 시작" onChange={(e) => setBreak(i, 0, e.target.value)} />
            <span>~</span>
            <input className="inp inp--time" type="time" value={b} aria-label="브레이크타임 끝" onChange={(e) => setBreak(i, 1, e.target.value)} />
            <button type="button" className="link danger-txt" onClick={() => setBreaks((p) => p.filter((_, j) => j !== i))}>빼기</button>
          </div>
        ))}
        <button type="button" className="btn-outline btn-sm" onClick={() => setBreaks((p) => [...p, ['15:30', '17:30']])}>+ 브레이크타임 추가</button>
        {ok && (
          <p className="meta">손님 화면 표시: <b>{slots.map(([s, e]) => `${s}–${e}`).join(' · ')}</b></p>
        )}
      </section>

      <section className="panel">
        <h2>메뉴별 주문 마감</h2>
        <p className="meta">특정 카테고리만 더 일찍 막고 싶을 때 씁니다. 비워두면 위 시간과 같습니다.</p>
        {cats.map((c) => (
          <Field key={c} label={labels[c]?.ko || c}>
            <div className="slot">
              <input className="inp inp--time" type="time" value={cutoffs[c] ?? ''} onChange={(e) => setCutoffs((p) => ({ ...p, [c]: e.target.value }))} />
              {cutoffs[c] && <button type="button" className="link" onClick={() => setCutoffs((p) => ({ ...p, [c]: '' }))}>지우기</button>}
            </div>
          </Field>
        ))}
      </section>

      <div className="hours-save">
        <button type="button" className="btn-green" disabled={!ok || busy} onClick={() => void save()}>{busy ? '저장 중…' : '저장'}</button>
        {err && <span className="danger-txt meta">{err}</span>}
        {!err && !cutOk && <span className="danger-txt meta">메뉴별 마감 시간을 확인해 주십시오</span>}
      </div>
    </div>
  );
}
