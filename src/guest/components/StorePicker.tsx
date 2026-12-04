import { useEffect, useState } from 'react';
import type { StringKey } from '../../i18n/strings';
import { DEFAULT_HOURS, hoursState, type BusinessHours } from '../../lib/hours';
import { STORE_IDS, STORES, skey, type StoreId } from '../../lib/store';
import { supabase } from '../../lib/supabase';
import type { Lang } from '../../lib/types';
import { Back } from './Icons';

/**
 * 룸서비스 → 가게 선택 (PASTA HOUSE / AMERICANO LOUNGE).
 * 카드마다 지금 주문 가능한지(영업 상태 + 주문 가능 시간)를 보여줍니다.
 */
const B = import.meta.env.BASE_URL;
const CARD: Record<StoreId, { img: string; pos: string; sub: StringKey; lines: string[] }> = {
  pasta: { img: `${B}pasta/pomodoro.jpg`, pos: '50% 48%', sub: 'store_pasta_sub', lines: ['PASTA HOUSE'] },
  cafe: { img: `${B}cafe/lounge.jpg`, pos: '46% 50%', sub: 'store_cafe_sub', lines: ['AMERICANO', 'LOUNGE'] },
};

export function StorePicker({ t, lang, ordered, onPick, onBack, onOpenLang }: {
  t: (k: StringKey, v?: Record<string, string | number>) => string;
  lang: Lang;
  /** 주문 현황이 남아 있는 가게 */
  ordered: Record<StoreId, boolean>;
  onPick: (s: StoreId) => void;
  onBack: () => void;
  onOpenLang: () => void;
}) {
  const [open, setOpen] = useState<Partial<Record<StoreId, boolean>>>({});

  useEffect(() => {
    const keys = STORE_IDS.map((s) => skey('business_hours', s));
    void Promise.all([
      supabase.from('service_status').select('id, status').in('id', STORE_IDS.map((s) => STORES[s].statusId)),
      supabase.from('site_settings').select('key, settings').in('key', keys),
    ]).then(([st, bh]) => {
      const next: Partial<Record<StoreId, boolean>> = {};
      for (const s of STORE_IDS) {
        const status = (st.data as { id: number; status: string }[] | null)?.find((r) => r.id === STORES[s].statusId)?.status;
        const h = (bh.data as { key: string; settings: BusinessHours }[] | null)?.find((r) => r.key === skey('business_hours', s))?.settings;
        const serviceOk = status === 'open' || status === 'busy';
        next[s] = serviceOk && hoursState({ ...DEFAULT_HOURS, ...(h ?? {}) }).open;
      }
      setOpen(next);
    });
  }, []);

  return (
    <main className="pick-stores">
      <header className="ps-top">
        <button type="button" className="pill pill--btn pill--icon" onClick={onBack} aria-label={t('home_back')}><Back size={18} /></button>
        <span className="ps-mark">HOTEL MUSEO</span>
        <button type="button" className="pill pill--btn" onClick={onOpenLang} aria-label="Language">{lang.toUpperCase()}</button>
      </header>
      <div className="ps-head">
        <div className="ps-eb">{t('pick_eb')}</div>
        <h1 className="ps-title">{t('pick_title')}</h1>
      </div>
      {STORE_IDS.map((s) => {
        const c = CARD[s];
        const on = open[s];
        return (
          <button type="button" key={s} className={`ps-card ps-card--${s}`} onClick={() => onPick(s)}>
            <img src={c.img} alt="" style={{ objectPosition: c.pos }} decoding="async" />
            <span className="ps-bar" aria-hidden="true" />
            {ordered[s] && <span className="ps-order">{t('myOrder')}</span>}
            <span className="ps-txt">
              <span className="ps-name">{c.lines.map((l, i) => <span key={i} style={{ display: 'block' }}>{l}</span>)}</span>
              <span className="ps-sub">{t(c.sub)}</span>
              {on !== undefined && (
                <span className={`ps-tag${on ? '' : ' ps-tag--off'}`}><i />{t(on ? 'pick_open' : 'pick_closed')}</span>
              )}
            </span>
          </button>
        );
      })}
      <p className="ps-foot">{t('pick_foot')}</p>
    </main>
  );
}
