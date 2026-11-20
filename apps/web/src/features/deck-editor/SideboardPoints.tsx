import { useId, useState } from 'react';
import type { SideboardPointsSummary } from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';

/**
 * Contador do Sideboard em pontos (`X / 15 pts`), para formatos com limite de
 * pontos (docs/DECK-VALIDATION.md §8). A quantidade de cartas fica num balão
 * que abre ao passar o mouse, ao focar e ao tocar; o nome acessível do botão
 * já traz as duas informações.
 */
export function SideboardPoints({ summary }: { readonly summary: SideboardPointsSummary }) {
  const [open, setOpen] = useState(false);
  const tipId = useId();
  const t = useI18n().m.deckView;
  const { points, limit, cards, incomplete } = summary;
  const over = points > limit;
  return (
    <span className="deck-zone__count points-tip" data-over={over || undefined}>
      <button
        type="button"
        className="points-tip__button"
        aria-label={t.sideboardPointsLabel(points, limit, cards)}
        aria-describedby={tipId}
        aria-expanded={open}
        data-open={open || undefined}
        onClick={() => setOpen((v) => !v)}
        onBlur={() => setOpen(false)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && open) {
            event.stopPropagation();
            setOpen(false);
          }
        }}
      >
        {t.sideboardPoints(points, limit)}
      </button>
      <span id={tipId} role="tooltip" className="points-tip__bubble">
        {t.sideboardCards(cards)}
        {over && ` · ${t.sideboardOver(limit)}`}
        {incomplete && ` · ${t.sideboardIncomplete}`}
      </span>
    </span>
  );
}
