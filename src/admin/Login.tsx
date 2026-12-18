import { useEffect, useState, type FormEvent } from 'react';
import { autoLoginOn, LINK_ERROR_IN_URL, resetRedirectUrl, setAutoLogin, supabase } from '../lib/supabase';

const SAVED_ID_KEY = 'ph-admin-saved-email';

function readSaved(): string {
  try {
    return localStorage.getItem(SAVED_ID_KEY) ?? '';
  } catch {
    return '';
  }
}

export function Login({ sub = 'ROOM SERVICE ADMIN', title = '관리자 로그인' }: { sub?: string; title?: string } = {}) {
  const saved = readSaved();
  const [email, setEmail] = useState(saved);
  const [remember, setRemember] = useState(!!saved);
  const [auto, setAuto] = useState(autoLoginOn);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(
    LINK_ERROR_IN_URL ? '재설정 링크가 만료되었거나 이미 사용되었습니다. 메일을 다시 받아 주세요.' : null,
  );
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const [resetMsg, setResetMsg] = useState<string | null>(null);

  useEffect(() => {
    if (LINK_ERROR_IN_URL) history.replaceState(null, '', location.pathname + location.search);
  }, []);

  const sendReset = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setResetMsg(null);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: resetRedirectUrl() });
    setBusy(false);
    if (error) {
      setResetMsg(/rate|seconds|limit/i.test(error.message)
        ? '메일을 너무 자주 보냈습니다. 잠시(최대 1시간) 뒤에 다시 시도해 주세요.'
        : '보내지 못했습니다: ' + error.message);
      return;
    }
    setResetMsg('메일을 보냈습니다. 메일의 링크를 한 번만 눌러 새 비밀번호를 정하세요. (스팸함도 확인)');
  };

  if (mode === 'reset') {
    return (
      <div className="login">
        <form className="login-card" onSubmit={sendReset}>
          <div className="brand">
            <div className="brand-name">PASTA HOUSE</div>
            <div className="brand-sub">{sub}</div>
          </div>
          <h1>비밀번호 재설정</h1>
          <p className="login-hint">계정 이메일로 재설정 링크를 보냅니다. 링크를 누르면 이 화면에서 새 비밀번호를 정할 수 있어요.</p>
          <label htmlFor="remail">이메일</label>
          <input id="remail" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          {resetMsg && <p className="login-hint" role="status" style={{ fontWeight: 700 }}>{resetMsg}</p>}
          <button type="submit" className="btn-green" disabled={busy}>{busy ? '보내는 중…' : '재설정 메일 보내기'}</button>
          <button type="button" className="login-link" onClick={() => { setMode('login'); setResetMsg(null); }}>← 로그인으로</button>
        </form>
      </div>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setAutoLogin(auto);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) {
      setError('이메일 또는 비밀번호가 맞지 않습니다.');
      return;
    }
    try {
      if (remember) localStorage.setItem(SAVED_ID_KEY, email.trim());
      else localStorage.removeItem(SAVED_ID_KEY);
    } catch {
      /* 저장 불가 환경은 무시 */
    }
  };

  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="brand">
          <div className="brand-name">PASTA HOUSE</div>
          <div className="brand-sub">{sub}</div>
        </div>
        <h1>{title}</h1>
        <label htmlFor="email">이메일</label>
        <input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <label htmlFor="pw">비밀번호</label>
        <input id="pw" type="password" autoComplete="current-password" autoFocus={!!saved} value={password} onChange={(e) => setPassword(e.target.value)} required />
        <div className="checks">
          <label className="check">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span>아이디 저장</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            <span>자동 로그인</span>
          </label>
        </div>
        {auto && <p className="login-hint">로그아웃을 누르기 전까지 이 컴퓨터에서 로그인이 유지됩니다.</p>}
        {error && <p className="login-error" role="alert">{error}</p>}
        <button type="submit" className="btn-green" disabled={busy}>{busy ? '확인 중…' : '로그인'}</button>
        <button type="button" className="login-link" onClick={() => { setMode('reset'); setError(null); }}>비밀번호를 잊으셨나요?</button>
      </form>
    </div>
  );
}
