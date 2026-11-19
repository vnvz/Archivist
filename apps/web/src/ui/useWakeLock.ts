import { useEffect } from 'react';

/**
 * Mantém a tela acesa enquanto o componente estiver montado (Screen Wake Lock
 * API). O navegador solta o bloqueio quando a aba fica oculta; ele é pedido de
 * novo quando a aba volta a ficar visível e liberado ao desmontar. Sem a API
 * (ou se o pedido falhar, ex.: modo de economia de bateria), nada acontece e
 * nenhum erro aparece: a tela só segue o tempo de bloqueio normal.
 */
export function useWakeLock(): void {
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    const wakeLock = navigator.wakeLock;
    let sentinel: WakeLockSentinel | null = null;
    let active = true;

    const acquire = () => {
      if (!active || document.visibilityState !== 'visible') return;
      if (sentinel && !sentinel.released) return;
      wakeLock
        .request('screen')
        .then((lock) => {
          if (active) sentinel = lock;
          else void lock.release().catch(() => undefined);
        })
        .catch(() => undefined);
    };

    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', acquire);
      void sentinel?.release().catch(() => undefined);
      sentinel = null;
    };
  }, []);
}
