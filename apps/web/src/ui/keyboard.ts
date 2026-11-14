/** Mac e iOS usam ⌘ nos atalhos; os demais, Ctrl. */
export const IS_APPLE =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** Campos de texto têm os próprios atalhos (desfazer, digitar "/"): os atalhos globais não interferem. */
export function isTextTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLSelectElement) return true;
  return (
    target instanceof HTMLInputElement &&
    !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(
      target.type,
    )
  );
}

/** Atalhos globais ficam desligados enquanto um diálogo está aberto. */
export function isDialogOpen(): boolean {
  return document.querySelector('dialog[open]') !== null;
}
