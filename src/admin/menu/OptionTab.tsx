import { useCallback, useEffect, useState } from 'react';
import { won } from '../../lib/menu';
import { getStore } from '../../lib/store';
import { supabase } from '../../lib/supabase';
import type { CategoryLabels, Menu, OptionGroup, OptionItem } from '../../lib/types';
import { autoTranslate } from './api';
import { TR_LANGS } from './translate';
import { Confirm, Drawer, Field, Toggle } from './ui';

/**
 * 메뉴 옵션 관리 (예: 온도 HOT/ICE 필수, 샷 추가 +500원 선택).
 * - 옵션 그룹 = 한 번에 고르는 묶음. 고르는 방식: 필수 1개 / 선택 1개 / 선택 여러 개
 * - 그룹마다 어떤 메뉴에 붙일지 체크
 * - 외국어 이름은 저장할 때 빈 칸만 자동 번역
 * 지금 로그인한 가게(PASTA HOUSE / AMERICANO LOUNGE)의 옵션만 보이고 바뀝니다.
 */
type Mode = 'req1' | 'opt1' | 'optN';
const MODES: [Mode, string, string][] = [
  ['req1', '필수 · 1개', '반드시 하나 고름 (예: HOT / ICE)'],
  ['opt1', '선택 · 1개까지', '안 골라도 됨, 고르면 하나 (예: 시럽 종류)'],
  ['optN', '선택 · 여러 개', '안 골라도 됨, 여러 개 가능 (예: 샷 추가, 휘핑)'],
];
const modeOf = (g: Pick<OptionGroup, 'min_select' | 'max_select'>): Mode => (g.min_select >= 1 ? 'req1' : g.max_select === 1 ? 'opt1' : 'optN');
const modeLabel = (g: OptionGroup) => MODES.find(([k]) => k === modeOf(g))![1];

interface Row { id?: number; name: string; price: string; is_available: boolean; name_en: string; name_ja: string; name_zh: string }

function check<T extends { error: { message: string } | null }>(r: T): T {
  if (r.error) throw new Error(r.error.message);
  return r;
}

async function loadAll() {
  const store = getStore();
  const [g, mg] = await Promise.all([
    supabase.from('option_groups').select('*, option_items(*)').eq('store', store).order('sort_order').order('id'),
    supabase.from('menu_option_groups').select('menu_id, group_id'),
  ]);
  check(g);
  check(mg);
  const groups = (g.data as OptionGroup[]).map((x) => ({ ...x, option_items: [...(x.option_items ?? [])].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id) }));
  const mine = new Set(groups.map((x) => x.id));
  const links: Record<number, number[]> = {};
  for (const r of mg.data as { menu_id: number; group_id: number }[]) if (mine.has(r.group_id)) (links[r.group_id] ??= []).push(r.menu_id);
  return { groups, links };
}

export function OptionTab({ menus, labels, toast, onChanged }: { menus: Menu[]; labels: CategoryLabels; toast: (t: string, bad?: boolean) => void; onChanged: () => void }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadAll>> | null>(null);
  const [editing, setEditing] = useState<OptionGroup | 'new' | null>(null);

  const reload = useCallback(async () => {
    try { setData(await loadAll()); } catch (e) { toast('옵션을 불러오지 못했습니다: ' + (e as Error).message, true); }
  }, [toast]);
  useEffect(() => { void reload(); }, [reload]);

  const menuName = (id: number) => menus.find((m) => m.id === id)?.name ?? `#${id}`;

  return (
    <div className="mtab">
      <div className="mtab-bar">
        <p className="meta" style={{ margin: 0 }}>음료 온도·샷 추가처럼 메뉴를 담을 때 고르는 항목입니다. 필수 옵션은 고르지 않으면 장바구니에 담기지 않습니다.</p>
        <span className="grow" />
        <button type="button" className="btn-green" onClick={() => setEditing('new')}>+ 옵션 그룹 추가</button>
      </div>
      {!data && <p className="meta pad">불러오는 중…</p>}
      {data && data.groups.length === 0 && <p className="meta pad">아직 옵션이 없습니다. '옵션 그룹 추가'로 만들어 주십시오.</p>}
      {data && data.groups.map((g) => (
        <section className="mcat" key={g.id}>
          <h3>
            {g.name} <span className="meta">{modeLabel(g)}{g.is_active ? '' : ' · 사용 안 함'}</span>
            <button type="button" className="link" style={{ marginLeft: 8 }} onClick={() => setEditing(g)}>수정</button>
          </h3>
          <div className="meta">{g.option_items.map((i) => `${i.name}${i.price ? ` +${won(i.price)}원` : ''}${i.is_available ? '' : '(품절)'}`).join(' · ') || '항목 없음'}</div>
          <div className="meta" style={{ marginTop: 4 }}>붙은 메뉴: {(data.links[g.id] ?? []).map(menuName).join(', ') || '없음'}</div>
        </section>
      ))}
      {editing && data && (
        <GroupEditor
          group={editing === 'new' ? null : editing}
          linked={editing === 'new' ? [] : data.links[editing.id] ?? []}
          menus={menus}
          labels={labels}
          nextSort={Math.max(0, ...data.groups.map((x) => x.sort_order)) + 1}
          onClose={() => setEditing(null)}
          onSaved={async (m) => { setEditing(null); toast(m); await reload(); onChanged(); }}
          onError={(m) => toast(m, true)}
        />
      )}
    </div>
  );
}

function GroupEditor({ group, linked, menus, labels, nextSort, onClose, onSaved, onError }: {
  group: OptionGroup | null;
  linked: number[];
  menus: Menu[];
  labels: CategoryLabels;
  nextSort: number;
  onClose: () => void;
  onSaved: (m: string) => Promise<void>;
  onError: (m: string) => void;
}) {
  const [name, setName] = useState(group?.name ?? '');
  const [mode, setMode] = useState<Mode>(group ? modeOf(group) : 'req1');
  const [maxN, setMaxN] = useState(group && modeOf(group) === 'optN' ? group.max_select : 5);
  const [active, setActive] = useState(group?.is_active ?? true);
  const [rows, setRows] = useState<Row[]>(() =>
    group?.option_items.length
      ? group.option_items.map((i: OptionItem) => ({ id: i.id, name: i.name, price: String(i.price), is_available: i.is_available, name_en: i.name_en ?? '', name_ja: i.name_ja ?? '', name_zh: i.name_zh ?? '' }))
      : [{ name: '', price: '0', is_available: true, name_en: '', name_ja: '', name_zh: '' }, { name: '', price: '0', is_available: true, name_en: '', name_ja: '', name_zh: '' }],
  );
  const [picked, setPicked] = useState<Set<number>>(new Set(linked));
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);

  const filled = rows.filter((r) => r.name.trim());
  const valid = !!name.trim() && filled.length > 0 && (mode !== 'optN' || maxN >= 1);
  const setRow = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));

  const cats = [...new Set(menus.map((m) => m.category))];

  const tr = async (src: string, cur: string, l: (typeof TR_LANGS)[number]) => {
    if (cur.trim() || !src.trim()) return cur;
    try { return await autoTranslate(src, l); } catch { return ''; }
  };

  const save = async () => {
    setBusy(true);
    try {
      const store = getStore();
      const [min, max] = mode === 'req1' ? [1, 1] : mode === 'opt1' ? [0, 1] : [0, Math.max(1, Math.min(filled.length, maxN))];
      const gTr = { name_en: await tr(name, group?.name === name ? group?.name_en ?? '' : '', 'en'), name_ja: await tr(name, group?.name === name ? group?.name_ja ?? '' : '', 'ja'), name_zh: await tr(name, group?.name === name ? group?.name_zh ?? '' : '', 'zh') };
      const gRow = { name: name.trim(), ...gTr, min_select: min, max_select: max, is_active: active, store };
      let gid = group?.id;
      if (gid) check(await supabase.from('option_groups').update(gRow).eq('id', gid));
      else gid = (check(await supabase.from('option_groups').insert({ ...gRow, sort_order: nextSort }).select('id').single()).data as { id: number }).id;

      // 항목: 지운 것 삭제, 있는 것 수정, 새것 추가
      const keepIds = filled.filter((r) => r.id).map((r) => r.id!);
      const removed = (group?.option_items ?? []).filter((i) => !keepIds.includes(i.id)).map((i) => i.id);
      if (removed.length) check(await supabase.from('option_items').delete().in('id', removed));
      for (const [i, r] of filled.entries()) {
        const orig = group?.option_items.find((x) => x.id === r.id);
        const sameName = orig?.name === r.name.trim();
        const row = {
          group_id: gid, name: r.name.trim(), price: Number(r.price) || 0, is_available: r.is_available, sort_order: i + 1,
          name_en: await tr(r.name, sameName ? r.name_en : '', 'en'),
          name_ja: await tr(r.name, sameName ? r.name_ja : '', 'ja'),
          name_zh: await tr(r.name, sameName ? r.name_zh : '', 'zh'),
        };
        if (r.id) check(await supabase.from('option_items').update(row).eq('id', r.id));
        else check(await supabase.from('option_items').insert(row));
      }

      // 붙일 메뉴
      const add = [...picked].filter((id) => !linked.includes(id));
      const del = linked.filter((id) => !picked.has(id));
      if (del.length) check(await supabase.from('menu_option_groups').delete().eq('group_id', gid).in('menu_id', del));
      if (add.length) check(await supabase.from('menu_option_groups').insert(add.map((menu_id) => ({ menu_id, group_id: gid, sort_order: 0 }))));

      await onSaved(group ? '옵션을 저장했습니다' : '옵션 그룹을 만들었습니다');
    } catch (e) {
      onError('저장하지 못했습니다: ' + (e as Error).message);
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      check(await supabase.from('menu_option_groups').delete().eq('group_id', group!.id));
      check(await supabase.from('option_items').delete().eq('group_id', group!.id));
      check(await supabase.from('option_groups').delete().eq('id', group!.id));
      await onSaved('옵션 그룹을 삭제했습니다');
    } catch (e) {
      onError('삭제하지 못했습니다: ' + (e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Drawer
      title={group ? '옵션 그룹 수정' : '새 옵션 그룹'}
      onClose={onClose}
      footer={
        <>
          {group && <button type="button" className="btn-outline danger" disabled={busy} onClick={() => setConfirmDel(true)}>삭제</button>}
          <div className="grow" />
          <button type="button" className="btn-outline" onClick={onClose}>취소</button>
          <button type="button" className="btn-green" disabled={!valid || busy} onClick={() => void save()}>{busy ? '저장 중… (번역 포함)' : '저장'}</button>
        </>
      }
    >
      <Field label="그룹 이름" hint="손님 화면에 보이는 제목입니다 (예: 온도, 추가)">
        <input className="inp" value={name} onChange={(e) => setName(e.target.value)} placeholder="온도" />
      </Field>

      <div className="f">
        <span className="f-label">고르는 방식</span>
        {MODES.map(([k, label, hint]) => (
          <label key={k} className="opt-mode">
            <input type="radio" name="mode" checked={mode === k} onChange={() => setMode(k)} />
            <span><b>{label}</b> <span className="meta">{hint}</span></span>
          </label>
        ))}
        {mode === 'optN' && (
          <label className="opt-mode">최대 <input className="inp inp--xs" inputMode="numeric" value={maxN} onChange={(e) => setMaxN(Number(e.target.value.replace(/[^0-9]/g, '')) || 0)} />개까지</label>
        )}
      </div>

      <div className="f">
        <span className="f-label">항목 <span className="meta">추가 금액이 없으면 0</span></span>
        {rows.map((r, i) => (
          <div className="opt-row" key={r.id ?? `n${i}`}>
            <input className="inp" placeholder={i === 0 ? 'HOT' : i === 1 ? 'ICE' : '항목 이름'} value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} aria-label="항목 이름" />
            <span className="opt-plus">+</span>
            <input className="inp inp--price" inputMode="numeric" value={r.price} onChange={(e) => setRow(i, { price: e.target.value.replace(/[^0-9]/g, '') })} aria-label="추가 금액" />
            <span className="meta">원</span>
            <Toggle on={r.is_available} onChange={() => setRow(i, { is_available: !r.is_available })} label="판매" onText="판매" offText="품절" />
            <button type="button" className="link" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} aria-label="항목 빼기">빼기</button>
          </div>
        ))}
        <button type="button" className="btn-outline btn-sm" onClick={() => setRows((rs) => [...rs, { name: '', price: '0', is_available: true, name_en: '', name_ja: '', name_zh: '' }])}>+ 항목 추가</button>
      </div>

      <div className="f">
        <span className="f-label">이 옵션을 붙일 메뉴 <span className="meta">{picked.size}개</span></span>
        {cats.map((c) => (
          <div key={c} className="opt-menus">
            <div className="meta">{labels[c]?.ko || c}</div>
            {menus.filter((m) => m.category === c).map((m) => (
              <label key={m.id} className="opt-menu">
                <input type="checkbox" checked={picked.has(m.id)} onChange={() => setPicked((s) => { const n = new Set(s); if (n.has(m.id)) n.delete(m.id); else n.add(m.id); return n; })} />
                {m.name}
              </label>
            ))}
          </div>
        ))}
      </div>

      <Toggle on={active} onChange={() => setActive(!active)} label="사용" onText="사용 중" offText="사용 안 함" />

      {confirmDel && group && (
        <Confirm title="옵션 그룹을 삭제하시겠습니까?" danger body={<p><strong>{group.name}</strong> 그룹과 항목, 메뉴 연결이 모두 지워집니다.<br />잠깐 안 쓸 거라면 '사용 안 함'으로 두십시오.</p>} okLabel="삭제" onCancel={() => setConfirmDel(false)} onOk={() => { setConfirmDel(false); void remove(); }} />
      )}
    </Drawer>
  );
}
