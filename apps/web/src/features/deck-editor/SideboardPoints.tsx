import type { SideboardPointsSummary } from '@ga-deckbuilder/core';
import { useI18n } from '../../i18n/store';
import { InfoTip } from '../../ui/InfoTip';

/**
 * Contador do Sideboard em pontos (`X / 15 pts`), para formatos com limite de
 * pontos (docs/DECK-VALIDATION.md §8). A quantidade de cartas fica num balão
 * que abre ao passar o mouse, ao focar e ao tocar; o nome acessível do botão
 * já traz as duas informações.
 */
export function SideboardPoints({ summary }: { readonly summary: SideboardPointsSummary }) {
  const t = useI18n().m.deckView;
  const { points, limit, cards, incomplete } = summary;
  const over = points > limit;
  return (
    <InfoTip
      className="deck-zone__count"
      over={over}
      ariaLabel={t.sideboardPointsLabel(points, limit, cards)}
      label={t.sideboardPoints(points, limit)}
      tip={
        <>
          {t.sideboardCards(cards)}
          {over && ` · ${t.sideboardOver(limit)}`}
          {incomplete && ` · ${t.sideboardIncomplete}`}
        </>
      }
    />
  );
}
