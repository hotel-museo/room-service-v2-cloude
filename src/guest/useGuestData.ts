import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { DEFAULT_HOURS, type BusinessHours } from '../lib/hours';
import { EMPTY_LINKS, loadOptionLinks } from '../lib/options';
import { isPreview, onPreviewChange } from '../lib/preview';
import { DEFAULT_ETA, type EtaSettings } from '../lib/delivery';
import { STORES, skey, type StoreId } from '../lib/store';
import type { CategoryLabels, Menu, OptionLinks, ServiceStatus, SetMenu } from '../lib/types';

export interface GuestData {
  menus: Menu[];
  sets: SetMenu[];
  labels: CategoryLabels;
  service: ServiceStatus;
  options: OptionLinks;
  hours: BusinessHours;
  catOrder: string[];
  /** 주문 받는 객실 번호 (비어 있으면 모두 받음) */
  rooms: string[];
  /** 예상 도착 시간 설정 */
  eta: EtaSettings;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
}

// 관리자 미리보기는 더 자주 새로 불러옵니다 (바꾼 즉시 알림도 받습니다)
const REFRESH_MS = isPreview ? 15_000 : 60_000;

export function useGuestData(store: StoreId): GuestData {
  const [menus, setMenus] = useState<Menu[]>([]);
  const [sets, setSets] = useState<SetMenu[]>([]);
  const [labels, setLabels] = useState<CategoryLabels>({});
  const [service, setService] = useState<ServiceStatus>(store === 'cafe' ? 'closed' : 'open');
  const [options, setOptions] = useState<OptionLinks>(EMPTY_LINKS);
  const [hours, setHours] = useState<BusinessHours>(DEFAULT_HOURS);
  const [catOrder, setCatOrder] = useState<string[]>([]);
  const [rooms, setRooms] = useState<string[]>([]);
  const [eta, setEta] = useState<EtaSettings>(DEFAULT_ETA);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const [m, s, l, st, op, bh, co, rl, et] = await Promise.all([
      supabase.from('menus').select('*').eq('store', store).order('sort_order', { ascending: true }),
      supabase.from('set_menus').select('*').eq('store', store).order('sort_order', { ascending: true }),
      supabase.from('site_settings').select('settings').eq('key', skey('category_translations', store)).maybeSingle(),
      supabase.from('service_status').select('status').eq('id', STORES[store].statusId).maybeSingle(),
      loadOptionLinks(store),
      supabase.from('site_settings').select('settings').eq('key', skey('business_hours', store)).maybeSingle(),
      supabase.from('site_settings').select('settings').eq('key', skey('category_order', store)).maybeSingle(),
      supabase.from('site_settings').select('settings').eq('key', 'room_list').maybeSingle(),
      supabase.from('site_settings').select('settings').eq('key', skey('eta', store)).maybeSingle(),
    ]);
    if (et.data?.settings) setEta({ ...DEFAULT_ETA, ...(et.data.settings as Partial<EtaSettings>) });
    setRooms(((rl.data?.settings as { rooms?: string[] } | undefined)?.rooms) ?? []);
    setCatOrder(((co.data?.settings as { order?: string[] } | undefined)?.order) ?? []);
    if (bh.data?.settings) setHours({ ...DEFAULT_HOURS, ...(bh.data.settings as BusinessHours) });
    setOptions(op);
    if (m.error || s.error) {
      setError((m.error || s.error)!.message);
    } else {
      setMenus((m.data ?? []) as Menu[]);
      setSets((s.data ?? []) as SetMenu[]);
      setError(null);
    }
    if (l.data?.settings) setLabels(l.data.settings as CategoryLabels);
    if (st.data?.status) setService(st.data.status as ServiceStatus);
    setLoading(false);
  }, [store]);

  useEffect(() => {
    void reload();
    const t = window.setInterval(() => void reload(), REFRESH_MS);
    const onFocus = () => void reload();
    window.addEventListener('focus', onFocus);
    const off = isPreview ? onPreviewChange(() => void reload()) : () => undefined;
    return () => {
      off();
      window.clearInterval(t);
      window.removeEventListener('focus', onFocus);
    };
  }, [reload]);

  return { menus, sets, labels, service, options, hours, catOrder, rooms, eta, loading, error, reload };
}
