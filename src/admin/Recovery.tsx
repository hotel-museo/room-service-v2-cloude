import { useEffect, useState, type FormEvent } from 'react';
import { RECOVERY_IN_URL, supabase } from '../lib/supabase';

/** 재설정 메일 링크로 들어온 상태인지 */
export function useRecovery(): [boolean, () => void] {
  const [on, setOn] = useState(RECOVERY_IN_URL);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((e) => {
      if (e === 'PASSWORD_RECOVERY') setOn(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return [on, () => setOn(false)];
}

export function NewPassword({ onDone, sub = 'ROOM SERVICE ADMIN' }: { onDone: () => void; sub?: string }) {
  const [pw1, setPw1] = useState('');
  const [pw2, setPw2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (pw1.length < 8) return setError('8자 이상으로 정해 주세요.');
    if (pw1 !== pw2) return setError('두 비밀번호가 다릅니다.');
    setBusy(true);
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      setBusy(false);
      return setError('재설정 링크가 만료되었습니다. 로그인 화면에서 메일을 다시 받아 주세요.');
    }
    const { error } = await supabase.auth.updateUser({ password: pw1 });
    setBusy(false);
    if (error) {
      setError(/same|different/i.test(error.message) ? '지금 비밀번호와 다른 비밀번호로 정해 주세요.' : '변경하지 못했습니다: ' + error.message);
      return;
    }
    history.replaceState(null, '', location.pathname + location.search);
    alert('비밀번호를 바꿨습니다. 다른 컴퓨터·앱에서도 새 비밀번호로 다시 로그인해 주세요.');
    onDone();
  };

  const cancel = async () => {
    await supabase.auth.signOut();
    history.replaceState(null, '', location.pathname + location.search);
    onDone();
  };

  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="brand">
          <div className="brand-name">PASTA HOUSE</div>
          <div className="brand-sub">{sub}</div>
        </div>
        <h1>새 비밀번호 정하기</h1>
        <p className="login-hint">바꾸면 룸서비스 관리자·프런트·PC 주문 앱 모두 새 비밀번호로 다시 로그인해야 합니다.</p>
        <label htmlFor="npw1">새 비밀번호 (8자 이상)</label>
        <input id="npw1" type="password" autoComplete="new-password" autoFocus value={pw1} onChange={(e) => setPw1(e.target.value)} required />
        <label htmlFor="npw2">새 비밀번호 확인</label>
        <input id="npw2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} required />
        {error && <p className="login-error" role="alert">{error}</p>}
        <button type="submit" className="btn-green" disabled={busy}>{busy ? '바꾸는 중…' : '비밀번호 바꾸기'}</button>
        <button type="button" className="login-link" onClick={() => void cancel()}>취소하고 로그인 화면으로</button>
      </form>
    </div>
  );
}
