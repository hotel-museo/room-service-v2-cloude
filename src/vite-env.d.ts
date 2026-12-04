/// <reference types="vite/client" />

/** 윈도우 프로그램(desktop/)에서 열었을 때만 있습니다 */
interface Window {
  phDesktop?: {
    isDesktop: true;
    setPending: (n: number) => void;
    /** 1.3 이상: 주방 영수증을 글자 방식으로 고른 프린터에 바로 출력 */
    printLines?: (lines: import('./admin/print').TicketLine[]) => Promise<{ ok: boolean; reason: string }>;
  };
}
