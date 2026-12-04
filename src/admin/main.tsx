import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Session } from '@supabase/supabase-js';
import '../styles/admin.css';
import { supabase } from '../lib/supabase';
import { Board } from './Board';
import { Login } from './Login';
import { setStore, storeInfo } from '../lib/store';

// 주소에 ?store=cafe 가 있으면 카페 화면으로 시작 (로그인 화면 이름도)
setStore(new URLSearchParams(location.search).get('store') === 'cafe' ? 'cafe' : 'pasta');

/** 로그인은 됐지만 직원 명단(staff_roles)에 없는 계정 */
function NoAccess() {
  return (
    <div className="login">
      <div className="login-card">
        <h1>권한이 없는 계정입니다</h1>
        <p className="meta">이 계정은 직원 명단에 등록되어 있지 않습니다. 관리자에게 등록을 요청해 주십시오.</p>
        <button type="button" className="btn-green" onClick={() => void supabase.auth.signOut()}>로그아웃</button>
      </div>
    </div>
  );
}

function AdminApp() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const [role, setRole] = useState<string | null>(null);
  useEffect(() => {
    if (!session) { setRole(null); return; }
    void supabase.rpc('my_role').then(({ data }) => {
      const r = (data as string) ?? 'none';
      if (r === 'front') { location.replace('../front/'); return; }
      // 카페 계정은 항상 카페 화면, 관리자 계정은 주소(?store=cafe)대로
      if (r === 'cafe') setStore('cafe');
      setRole(r);
    });
  }, [session]);

  if (session === undefined || (session && role === null)) return <div className="boot">{storeInfo().name}</div>;
  if (session && role === 'none') return <NoAccess />;
  return session ? <Board /> : <Login />;
}

// 확인용 사이트(VITE_DEMO=1)는 예시 데이터를 먼저 준비하고 그립니다
const boot = import.meta.env.VITE_DEMO === '1' ? import('../demo/mock') : Promise.resolve();
void boot.then(() =>
  createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AdminApp />
  </StrictMode>,
),
);
