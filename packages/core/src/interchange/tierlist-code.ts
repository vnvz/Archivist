import type { CardId, CatalogCard, EditionId } from '../domain/card';
import {
  TIERLIST_SCHEMA_VERSION,
  TIERS_MAX,
  TIER_LABEL_MAX_LENGTH,
  TIERLIST_NAME_MAX_LENGTH,
  type Tier,
  type TierItem,
  type Tierlist,
  type TierlistSubject,
} from '../domain/tierlist';

/**
 * Código da tierlist (spec 04; docs/IMPORT-EXPORT.md §6): texto compacto com a
 * tierlist inteira, no estilo do código do deck (`GADB1`).
 *
 *   GATL1;{nome};{assunto};{tier};{tier}…[;U:{itens}]
 *   assunto = "h" (Champions) ou "c" (Cartas)
 *   tier    = "T" + cor (6 dígitos hex, sem "#") + rótulo + ":" + itens
 *   itens   = uuid oficial da carta (10 caracteres) [+ "*" + uuid da edição],
 *             separados por ","
 *
 * Nome e rótulo usam `encodeURIComponent` (que codifica ";", "," e ":"); a cor
 * tem tamanho fixo, então nenhum texto digitado quebra o código. Ex.:
 *   GATL1;Champions%20Fire;h;Tff7f7fS:abcdefghij;Tffbf7fA:;U:klmnopqrst*uvwxyzABCD
 *
 * Versionado pelo prefixo. O filtro do assunto e a descrição não entram.
 */

export const TIERLIST_CODE_PREFIX = 'GATL1';

const ID = '[0-9A-Za-z]{10}';
const ITEM = new RegExp(`^(${ID})(?:\\*(${ID}))?$`);
const TIER = /^T([0-9a-f]{6})([^:]*):(.*)$/;

const encodeItems = (items: readonly TierItem[]) =>
  items.map((i) => `${i.cardId}${i.editionId ? `*${i.editionId}` : ''}`).join(',');

export function encodeTierlistCode(tierlist: Tierlist): string {
  const parts = [
    TIERLIST_CODE_PREFIX,
    encodeURIComponent(tierlist.name),
    tierlist.subject.kind === 'champions' ? 'h' : 'c',
    ...tierlist.tiers.map(
      (tier) =>
        `T${tier.color.slice(1)}${encodeURIComponent(tier.label)}:${encodeItems(tierlist.placements[tier.id] ?? [])}`,
    ),
  ];
  if (tierlist.unranked.length > 0) parts.push(`U:${encodeItems(tierlist.unranked)}`);
  return parts.join(';');
}

export function isTierlistCode(input: string): boolean {
  return /^GATL\d+;/.test(input.trim());
}

export interface DecodedTierlist {
  readonly name: string;
  readonly subjectKind: TierlistSubject['kind'];
  readonly tiers: readonly {
    readonly label: string;
    readonly color: string;
    readonly items: readonly { cardId: CardId; editionId: EditionId | null }[];
  }[];
  readonly unranked: readonly { cardId: CardId; editionId: EditionId | null }[];
}

export type DecodeTierlistResult =
  | { readonly ok: true; readonly value: DecodedTierlist }
  | { readonly ok: false; readonly reason: string };

function decodeText(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

function decodeItems(text: string) {
  if (text === '') return [];
  const items = [];
  for (const part of text.split(',')) {
    const match = ITEM.exec(part);
    if (!match) return null;
    items.push({ cardId: match[1]!, editionId: match[2] ?? null });
  }
  return items;
}

/** Lê o código; qualquer parte malformada invalida o código inteiro (nada é adivinhado). */
export function decodeTierlistCode(input: string): DecodeTierlistResult {
  const parts = input.trim().split(';');
  if (parts[0] !== TIERLIST_CODE_PREFIX) return { ok: false, reason: 'not a GATL1 code' };
  const name = decodeText(parts[1] ?? '');
  if (!name || name.trim() === '' || name.length > TIERLIST_NAME_MAX_LENGTH)
    return { ok: false, reason: 'invalid name' };
  const subject = parts[2];
  if (subject !== 'h' && subject !== 'c') return { ok: false, reason: 'invalid subject' };
  const tiers: DecodedTierlist['tiers'][number][] = [];
  let unranked: DecodedTierlist['unranked'] = [];
  for (const [index, part] of parts.slice(3).entries()) {
    if (part.startsWith('U:') && index === parts.length - 4) {
      const items = decodeItems(part.slice(2));
      if (!items) return { ok: false, reason: 'invalid unranked items' };
      unranked = items;
      continue;
    }
    const match = TIER.exec(part);
    if (!match) return { ok: false, reason: `invalid tier ${index + 1}` };
    const label = decodeText(match[2]!);
    const items = decodeItems(match[3]!);
    if (!label || label.trim() === '' || label.length > TIER_LABEL_MAX_LENGTH || !items)
      return { ok: false, reason: `invalid tier ${index + 1}` };
    tiers.push({ label, color: `#${match[1]}`, items });
  }
  if (tiers.length < 1 || tiers.length > TIERS_MAX)
    return { ok: false, reason: 'invalid number of tiers' };
  return {
    ok: true,
    value: { name, subjectKind: subject === 'h' ? 'champions' : 'cards', tiers, unranked },
  };
}

export interface BuiltTierlist {
  readonly tierlist: Tierlist;
  /** Cartas do código que não estão no catálogo (ficam, com o uuid como nome). */
  readonly unknown: number;
}

/**
 * Monta a tierlist de um código decodificado. Cartas repetidas ficam só na
 * primeira posição; edição que não é da carta vira `null` (a padrão).
 */
export function buildTierlistFromCode(
  decoded: DecodedTierlist,
  getCard: (id: CardId) => CatalogCard | undefined,
  input: { readonly id: string; readonly now: string; readonly name?: string },
): BuiltTierlist {
  const seen = new Set<CardId>();
  let unknown = 0;
  const toItems = (items: DecodedTierlist['unranked']): TierItem[] =>
    items.flatMap(({ cardId, editionId }) => {
      if (seen.has(cardId)) return [];
      seen.add(cardId);
      const card = getCard(cardId);
      if (!card) unknown++;
      const validEdition =
        editionId && card?.editions.some((e) => e.id === editionId) ? editionId : null;
      return [{ cardId, nameSnapshot: card?.name ?? cardId, editionId: validEdition }];
    });
  const tiers: Tier[] = decoded.tiers.map((t, i) => ({
    id: `t${i + 1}`,
    label: t.label,
    color: t.color,
  }));
  const placements = Object.fromEntries(
    decoded.tiers.map((t, i) => [tiers[i]!.id, toItems(t.items)]),
  );
  return {
    tierlist: {
      schemaVersion: TIERLIST_SCHEMA_VERSION,
      id: input.id,
      name: input.name ?? decoded.name,
      description: '',
      subject: { kind: decoded.subjectKind, filter: null },
      tiers,
      placements,
      unranked: toItems(decoded.unranked),
      createdAt: input.now,
      updatedAt: input.now,
      revision: 0,
    },
    unknown,
  };
}

/** Texto simples: uma linha por tier, `S: Carta A, Carta B` (e "Sem tier" se pedido). */
export function tierlistText(
  tierlist: Tierlist,
  nameOf: (item: TierItem) => string,
  options: { readonly includeUnranked: boolean; readonly unrankedLabel: string },
): string {
  const line = (label: string, items: readonly TierItem[]) =>
    `${label}: ${items.map(nameOf).join(', ')}`.trimEnd();
  const lines = [
    tierlist.name,
    '',
    ...tierlist.tiers.map((tier) => line(tier.label, tierlist.placements[tier.id] ?? [])),
  ];
  if (options.includeUnranked && tierlist.unranked.length > 0)
    lines.push(line(options.unrankedLabel, tierlist.unranked));
  return lines.join('\n');
}
