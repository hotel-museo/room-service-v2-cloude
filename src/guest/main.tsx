import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/guest.css';
import { GuestApp } from './GuestApp';
import { isPreview } from '../lib/preview';

// 확인용 사이트(VITE_DEMO=1)는 예시 데이터를 먼저 준비하고 그립니다
const boot = import.meta.env.VITE_DEMO === '1' ? import('../demo/mock') : Promise.resolve();
void boot.then(() => {
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('booting')));
  createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <GuestApp />
    {isPreview && window.self === window.top && <div className="preview-badge" aria-hidden="true">미리보기 · 주문 안 됨</div>}
  </StrictMode>,
  );
});
