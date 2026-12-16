import { useEffect, useRef } from 'react';

/** Telas de toque (celular, tablet): onde a tela cheia vale a pena. */
const TOUCH_QUERY = '(pointer: coarse)';

/**
 * Espera antes de tratar a saída da tela cheia como "voltar": se a saída veio de a
 * página ficar oculta (troca de app, tela bloqueada), o `visibilitychange` chega
 * nesse intervalo e a saída é ignorada.
 */
const EXIT_SETTLE_MS = 250;

/**
 * Põe a página em tela cheia de verdade (Fullscreen API) enquanto o componente
 * estiver montado, só em telas de toque: some a barra do navegador e a barra de
 * status do sistema (no Android, `navigationUI: 'hide'` esconde também a de
 * navegação). O navegador só aceita o pedido logo depois de um gesto do usuário,
 * então ele é feito ao montar (vale se o toque que abriu a tela ainda conta) e de
 * novo a cada toque enquanto a página não estiver em tela cheia. Ao desmontar, sai
 * da tela cheia se fomos nós que entramos. Sem a API (o iPhone não a tem para
 * páginas) ou se o pedido falhar, nada acontece e nenhum erro aparece.
 *
 * `onSystemExit`: chamado quando a página sai da tela cheia sem ser pelo hook e
 * continua visível. No Android, o gesto de voltar em tela cheia só sai dela (não
 * navega); com isso, um único "voltar" pode sair da tela. Se a página ficou oculta
 * logo antes ou logo depois (troca de app), não é chamado, e o próximo toque volta
 * para a tela cheia.
 */
export function useFullscreen(onSystemExit?: () => void): void {
  const onExit = useRef(onSystemExit);
  onExit.current = onSystemExit;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (!document.fullscreenEnabled || typeof root.requestFullscreen !== 'function') return;
    if (!window.matchMedia?.(TOUCH_QUERY).matches) return;

    let active = true;
    let pending = false;
    let entered = false;
    /** A página ficou oculta desde a última vez que entrou em tela cheia. */
    let hiddenSince = false;
    let exitTimer: number | undefined;

    const enter = () => {
      if (!active || pending || document.fullscreenElement) return;
      pending = true;
      root
        .requestFullscreen({ navigationUI: 'hide' })
        .then(() => {
          entered = true;
          // Desmontou enquanto o pedido estava em andamento: desfaz.
          if (!active && document.fullscreenElement === root) {
            void document.exitFullscreen().catch(() => undefined);
          }
        })
        .catch(() => undefined)
        .finally(() => {
          pending = false;
        });
    };

    const onVisibility = () => {
      if (document.visibilityState !== 'visible') hiddenSince = true;
    };

    const onChange = () => {
      if (!active) return;
      if (document.fullscreenElement === root) {
        hiddenSince = document.visibilityState !== 'visible';
        window.clearTimeout(exitTimer);
        return;
      }
      if (!entered || document.fullscreenElement) return;
      entered = false;
      window.clearTimeout(exitTimer);
      exitTimer = window.setTimeout(() => {
        if (!active || hiddenSince || document.visibilityState !== 'visible') return;
        if (document.fullscreenElement) return;
        onExit.current?.();
      }, EXIT_SETTLE_MS);
    };

    enter();
    // `pointerup` (toque) e `click` são gestos que o navegador aceita para o pedido.
    document.addEventListener('pointerup', enter, true);
    document.addEventListener('click', enter, true);
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      window.clearTimeout(exitTimer);
      document.removeEventListener('pointerup', enter, true);
      document.removeEventListener('click', enter, true);
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('visibilitychange', onVisibility);
      if (entered && document.fullscreenElement === root) {
        void document.exitFullscreen().catch(() => undefined);
      }
    };
  }, []);
}
