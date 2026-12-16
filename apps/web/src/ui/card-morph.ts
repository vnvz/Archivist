import { flushSync } from 'react-dom';

const DURATION = 280;
const EASE_SETTLE = 'cubic-bezier(0.22, 1, 0.36, 1)';

/**
 * A carta clicada na grade "voa" até o diálogo de detalhe. Técnica FLIP: mede a imagem de
 * origem, abre o diálogo no mesmo quadro (`flushSync` + o `useLayoutEffect` do diálogo), mede a
 * moldura da carta no diálogo e anima a moldura de onde a carta estava até o lugar dela, só com
 * `transform` (compositor). O resto do diálogo entra em fade (`.card-dialog[data-morphed]`,
 * styles/motion.css), sem o `glass-pop`, para não haver dois movimentos ao mesmo tempo.
 *
 * A marca fica no próprio diálogo até ele fechar (e não só durante o voo): tirar a regra que
 * desliga o `glass-pop` com o diálogo aberto fazia a animação dele recomeçar, e a carta parecia
 * abrir duas vezes.
 *
 * Não usa View Transitions de propósito: durante uma, o navegador entrega os cliques à raiz do
 * documento, e um clique no diálogo logo depois de abrir se perdia (o e2e do catálogo pegou).
 * Sem imagem de origem (aberto pelo teclado), com "reduzir movimento" ou sem a Web Animations
 * API, abre como sempre.
 */
export function openWithCardMorph(source: HTMLElement | null | undefined, open: () => void) {
  const reduce =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!source || reduce || typeof Element.prototype.animate !== 'function') {
    open();
    return;
  }
  const from = source.getBoundingClientRect();
  // Pode haver mais de um diálogo de carta na tela (catálogo e deck, no editor): marca os
  // fechados antes de abrir, para o `glass-pop` nem começar, e depois só fica a marca no que abriu.
  const closed = [
    ...document.querySelectorAll<HTMLDialogElement>('dialog.card-dialog:not([open])'),
  ];
  if (closed.length === 0 || from.width === 0) {
    open();
    return;
  }
  for (const element of closed) element.dataset.morphed = '';
  flushSync(open);
  const dialog = closed.find((element) => element.open);
  for (const element of closed) if (element !== dialog) delete element.dataset.morphed;
  if (!dialog) return;
  dialog.addEventListener('close', () => delete dialog.dataset.morphed, { once: true });
  const target = dialog.querySelector<HTMLElement>('.card-frame');
  const to = target?.getBoundingClientRect();
  if (!target || !to || to.width === 0 || to.height === 0) return;
  target.animate(
    [
      {
        transformOrigin: 'top left',
        transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${
          from.width / to.width
        }, ${from.height / to.height})`,
      },
      { transformOrigin: 'top left', transform: 'none' },
    ],
    { duration: DURATION, easing: EASE_SETTLE },
  );
}
