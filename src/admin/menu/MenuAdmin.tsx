import { useCallback, useEffect, useState } from 'react';
import type { BusinessHours } from '../../lib/hours';
import type { CategoryLabels, Menu, SetMenu } from '../../lib/types';
import { orderedCategories } from '../../lib/categories';
import { loadMenuAdminData } from './api';
import { CategoryTab } from './CategoryTab';
import { MenuTab } from './MenuTab';
import { SetTab } from './SetTab';
import { OptionTab } from './OptionTab';
import { useToast } from './ui';
import { notifyPreview } from '../../lib/preview';

type Tab = 'menu' | 'set' | 'opt' | 'cat';

export function MenuAdmin() {
  const [tab, setTab] = useState<Tab>('menu');
  const [data, setData] = useState<{ menus: Menu[]; sets: SetMenu[]; labels: CategoryLabels; hours: BusinessHours; catOrder: string[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();

  const reload = useCallback(async () => {
    try {
      setData(await loadMenuAdminData());
      setErr(null);
      notifyPreview();
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const cats = data ? orderedCategories(data.catOrder, data.menus) : [];

  return (
    <div className="madmin">
      <div className="mtabs" role="tablist" aria-label="메뉴 관리">
        {([['menu', '단품 메뉴'], ['set', '세트'], ['opt', '옵션'], ['cat', '카테고리']] as [Tab, string][]).map(([k, label]) => (
          <button type="button" role="tab" key={k} aria-selected={tab === k} className={tab === k ? 'is-on' : ''} onClick={() => setTab(k)}>{label}</button>
        ))}
        <span className="grow" />
        <span className="meta">바꾼 내용은 손님 화면에 1분 안에 반영됩니다 · 오른쪽 위 '손님 화면'에서 바로 확인</span>
      </div>

      {err && <p className="alert-bad">불러오지 못했습니다: {err}</p>}
      {!data && !err && <p className="meta pad">불러오는 중…</p>}
      {data && tab === 'menu' && <MenuTab menus={data.menus} cats={cats} labels={data.labels} reload={reload} toast={toast.show} />}
      {data && tab === 'set' && <SetTab sets={data.sets} menus={data.menus} labels={data.labels} reload={reload} toast={toast.show} />}
      {data && tab === 'opt' && <OptionTab menus={data.menus} labels={data.labels} toast={toast.show} onChanged={notifyPreview} />}
      {data && tab === 'cat' && <CategoryTab key={cats.join('|') + JSON.stringify(data.labels)} cats={cats} menus={data.menus} labels={data.labels} reload={reload} toast={toast.show} />}
      {toast.node}
    </div>
  );
}
