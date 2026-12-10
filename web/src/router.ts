// hash ルーター（app.tsx と views の循環参照を避けるため独立ファイル）
import { signal } from '@preact/signals';
import { closeAllModals } from './modal';

export const route = signal(location.hash.replace(/^#/, '') || '/');
window.addEventListener('hashchange', () => {
  route.value = location.hash.replace(/^#/, '') || '/';
  // ページが替わったら開いているシートを閉じる（URL や戻る操作で移ったとき、前のページのシートが残らないように。見直し P2-16）
  closeAllModals();
  window.scrollTo(0, 0);
});
export const go = (path: string) => { location.hash = path; };
