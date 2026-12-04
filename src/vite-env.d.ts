/// <reference types="vite/client" />

/** 윈도우 프로그램(desktop/)에서 열었을 때만 있습니다 */
interface Window {
  phDesktop?: {
    isDesktop: true;
    setPending: (n: number) => void;
    /** 1.2 이상: 고른 프린터로 바로 출력 */
    printHtml?: (html: string) => Promise<{ ok: boolean; reason: string }>;
  };
}
