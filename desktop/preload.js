// 관리자 웹페이지 ↔ 윈도우 프로그램 연결. 웹페이지는 window.phDesktop.setPending(건수)만 쓸 수 있어요.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('phDesktop', {
  isDesktop: true,
  setPending: (n) => ipcRenderer.send('ph:pending', Number(n) || 0),
  // 주방 영수증(글자 줄 목록)을 고른 프린터로 바로 출력 → { ok, reason }
  printLines: (lines) => ipcRenderer.invoke('ph:print-lines', lines),
});
