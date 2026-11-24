import type { CardQuery } from '../catalog/search';
import type { CardId, EditionId } from './card';

/**
 * Tierlists (spec 04; docs/ARCHITECTURE.md §5.22): classificações pessoais de
 * cartas de GA. Organização pessoal, sem regras de jogo. Salvas no navegador,
 * sincronizadas com a conta e compartilhadas por código/link, como os decks.
 *
 * Invariante: cada carta (`cardId`) aparece no máximo uma vez na tierlist
 * inteira (num tier ou em "Sem tier"). Todas as operações são puras e a
 * preservam.
 */

/**
 * Versão do esquema persistido. Incrementar ao mudar a forma e acrescentar a
 * migração em `parseStoredTierlist`.
 *
 * Histórico:
 * - 1: modelo inicial (2026-11-24).
 */
export const TIERLIST_SCHEMA_VERSION = 1;

export type TierlistId = string;
export type TierId = string;

export const TIERLIST_NAME_MAX_LENGTH = 100;
export const TIERLIST_DESCRIPTION_MAX_LENGTH = 500;
export const TIER_LABEL_MAX_LENGTH = 12;
export const TIERS_MIN = 1;
export const TIERS_MAX = 10;
/** Onde ficam as cartas ainda não classificadas. */
export const UNRANKED = 'unranked';

/** Cor livre do tier, em `#rrggbb` (decisão do usuário, 2026-11-24). */
export type TierColor = string;

export interface Tier {
  readonly id: TierId;
  readonly label: string;
  readonly color: TierColor;
}

export interface TierItem {
  readonly cardId: CardId;
  /** Nome ao ser adicionada (exibição sem o catálogo), como no deck. */
  readonly nameSnapshot: string;
  /** Edição exibida; `null` = a padrão da carta. */
  readonly editionId: EditionId | null;
}

/**
 * Filtro que montou a tierlist (para mostrar o recorte e acrescentar cartas
 * novas do mesmo assunto). Reaproveita a consulta do catálogo; `levels`
 * restringe Champions por nível (vazio = todos).
 */
export interface TierlistFilter {
  readonly query: CardQuery;
  readonly levels: readonly number[];
}

export interface TierlistSubject {
  readonly kind: 'champions' | 'cards';
  readonly filter: TierlistFilter | null;
}

export interface Tierlist {
  readonly schemaVersion: typeof TIERLIST_SCHEMA_VERSION;
  readonly id: TierlistId;
  readonly name: string;
  readonly description: string;
  readonly subject: TierlistSubject;
  /** Ordem de exibição, de cima para baixo (1 a 10). */
  readonly tiers: readonly Tier[];
  /** Itens de cada tier, em ordem. Todo tier tem uma chave (lista possivelmente vazia). */
  readonly placements: Readonly<Record<TierId, readonly TierItem[]>>;
  readonly unranked: readonly TierItem[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly revision: number;
}

/** Tiers ao criar: S, A, B, C, D nas cores clássicas de tierlist. */
export const DEFAULT_TIERS: readonly Tier[] = [
  { id: 't1', label: 'S', color: '#ff7f7f' },
  { id: 't2', label: 'A', color: '#ffbf7f' },
  { id: 't3', label: 'B', color: '#ffdf7f' },
  { id: 't4', label: 'C', color: '#bfff7f' },
  { id: 't5', label: 'D', color: '#7fbfff' },
];

export type TierlistOperationErrorCode =
  | 'invalid-name'
  | 'invalid-description'
  | 'invalid-label'
  | 'invalid-color'
  | 'too-many-tiers'
  | 'last-tier'
  | 'unknown-tier';

/** Erro de operação; a interface escolhe a mensagem traduzida por `code`. */
export class TierlistOperationError extends Error {
  override readonly name = 'TierlistOperationError';
  constructor(
    readonly code: TierlistOperationErrorCode,
    message: string,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Cores
// ---------------------------------------------------------------------------

const HEX_COLOR = /^#[0-9a-f]{6}$/;

/** Normaliza uma cor (`#RGB` ou `#RRGGBB`, maiúsculas ou não) para `#rrggbb`. */
export function normalizeTierColor(color: string): TierColor {
  const value = color.trim().toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(value);
  const full = short
    ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`
    : value;
  if (!HEX_COLOR.test(full))
    throw new TierlistOperationError('invalid-color', `Invalid color: ${color}`);
  return full;
}

function luminance(hex: TierColor): number {
  const channel = (i: number) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** Contraste WCAG entre duas cores `#rrggbb` (1 a 21). */
export function contrastRatio(a: TierColor, b: TierColor): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * Cor do texto do rótulo sobre a cor do tier: preto ou branco, o que der mais
 * contraste. Com cores livres, o contraste é calculado: com preto puro e
 * branco, o pior caso (fundo de luminância ~0,18) ainda dá ~4,58:1, acima do
 * mínimo WCAG AA de 4,5:1 para texto comum.
 */
export function tierTextColor(background: TierColor): '#000000' | '#ffffff' {
  return contrastRatio(background, '#000000') >= contrastRatio(background, '#ffffff')
    ? '#000000'
    : '#ffffff';
}

// ---------------------------------------------------------------------------
// Criação e campos
// ---------------------------------------------------------------------------

export function normalizeTierlistName(name: string): string {
  const value = name.trim().replace(/\s+/g, ' ');
  if (value === '') throw new TierlistOperationError('invalid-name', 'Empty tierlist name');
  if (value.length > TIERLIST_NAME_MAX_LENGTH)
    throw new TierlistOperationError('invalid-name', 'Tierlist name too long');
  return value;
}

export function normalizeTierLabel(label: string): string {
  const value = label.trim().replace(/\s+/g, ' ');
  if (value === '' || value.length > TIER_LABEL_MAX_LENGTH)
    throw new TierlistOperationError('invalid-label', `Invalid tier label: ${label}`);
  return value;
}

export interface NewTierlistInput {
  readonly id: TierlistId;
  readonly name: string;
  readonly subject: TierlistSubject;
  readonly now: string;
}

export function createTierlist({ id, name, subject, now }: NewTierlistInput): Tierlist {
  return {
    schemaVersion: TIERLIST_SCHEMA_VERSION,
    id,
    name: normalizeTierlistName(name),
    description: '',
    subject,
    tiers: DEFAULT_TIERS,
    placements: Object.fromEntries(DEFAULT_TIERS.map((tier) => [tier.id, []])),
    unranked: [],
    createdAt: now,
    updatedAt: now,
    revision: 0,
  };
}

export const renameTierlist = (tierlist: Tierlist, name: string): Tierlist => ({
  ...tierlist,
  name: normalizeTierlistName(name),
});

export function setTierlistDescription(tierlist: Tierlist, description: string): Tierlist {
  const value = description.trim();
  if (value.length > TIERLIST_DESCRIPTION_MAX_LENGTH)
    throw new TierlistOperationError('invalid-description', 'Description too long');
  return { ...tierlist, description: value };
}

export const touchTierlist = (tierlist: Tierlist, now: string): Tierlist => ({
  ...tierlist,
  updatedAt: now,
});

export interface DuplicateTierlistInput {
  readonly id: TierlistId;
  readonly name: string;
  readonly now: string;
}

export function duplicateTierlist(source: Tierlist, input: DuplicateTierlistInput): Tierlist {
  return {
    ...structuredClone(source),
    id: input.id,
    name: normalizeTierlistName(input.name),
    createdAt: input.now,
    updatedAt: input.now,
    revision: 0,
  };
}

// ---------------------------------------------------------------------------
// Itens
// ---------------------------------------------------------------------------

export type ItemLocation = { readonly tier: TierId | typeof UNRANKED; readonly index: number };

/** Onde a carta está (tier ou "Sem tier"), ou `null` se não está na tierlist. */
export function locateItem(tierlist: Tierlist, cardId: CardId): ItemLocation | null {
  for (const tier of tierlist.tiers) {
    const index = (tierlist.placements[tier.id] ?? []).findIndex((i) => i.cardId === cardId);
    if (index >= 0) return { tier: tier.id, index };
  }
  const index = tierlist.unranked.findIndex((i) => i.cardId === cardId);
  return index >= 0 ? { tier: UNRANKED, index } : null;
}

export function countTierItems(tierlist: Tierlist): number {
  return (
    tierlist.unranked.length +
    tierlist.tiers.reduce((sum, tier) => sum + (tierlist.placements[tier.id]?.length ?? 0), 0)
  );
}

/** Todos os itens, na ordem de exibição (tiers de cima para baixo, depois "Sem tier"). */
export function allTierItems(tierlist: Tierlist): TierItem[] {
  return [
    ...tierlist.tiers.flatMap((tier) => tierlist.placements[tier.id] ?? []),
    ...tierlist.unranked,
  ];
}

export interface AddItemsResult {
  readonly tierlist: Tierlist;
  readonly added: number;
  /** Já estavam na tierlist (não duplica). */
  readonly skipped: number;
}

/** Acrescenta cartas em "Sem tier", sem duplicar as que já estão em qualquer lugar. */
export function addTierItems(
  tierlist: Tierlist,
  cards: readonly { readonly cardId: CardId; readonly name: string }[],
): AddItemsResult {
  const present = new Set(allTierItems(tierlist).map((i) => i.cardId));
  const fresh: TierItem[] = [];
  for (const card of cards) {
    if (present.has(card.cardId)) continue;
    present.add(card.cardId);
    fresh.push({ cardId: card.cardId, nameSnapshot: card.name, editionId: null });
  }
  return {
    tierlist:
      fresh.length > 0 ? { ...tierlist, unranked: [...tierlist.unranked, ...fresh] } : tierlist,
    added: fresh.length,
    skipped: cards.length - fresh.length,
  };
}

function listOf(tierlist: Tierlist, where: TierId | typeof UNRANKED): readonly TierItem[] {
  if (where === UNRANKED) return tierlist.unranked;
  const list = tierlist.placements[where];
  if (!list) throw new TierlistOperationError('unknown-tier', `Unknown tier: ${where}`);
  return list;
}

function withList(
  tierlist: Tierlist,
  where: TierId | typeof UNRANKED,
  items: readonly TierItem[],
): Tierlist {
  return where === UNRANKED
    ? { ...tierlist, unranked: items }
    : { ...tierlist, placements: { ...tierlist.placements, [where]: items } };
}

/**
 * Move a carta para um tier (ou "Sem tier") na posição `index` (fim, se
 * omitida ou fora do intervalo). Mover dentro da mesma lista reordena.
 * Carta que não está na tierlist: inalterada.
 */
export function moveTierItem(
  tierlist: Tierlist,
  cardId: CardId,
  to: TierId | typeof UNRANKED,
  index?: number,
): Tierlist {
  const from = locateItem(tierlist, cardId);
  if (!from) return tierlist;
  listOf(tierlist, to); // valida o destino antes de mexer
  const item = listOf(tierlist, from.tier)[from.index]!;
  const removed = withList(
    tierlist,
    from.tier,
    listOf(tierlist, from.tier).filter((i) => i.cardId !== cardId),
  );
  const target = [...listOf(removed, to)];
  const at = index === undefined ? target.length : Math.max(0, Math.min(index, target.length));
  target.splice(at, 0, item);
  return withList(removed, to, target);
}

export function removeTierItem(tierlist: Tierlist, cardId: CardId): Tierlist {
  const from = locateItem(tierlist, cardId);
  if (!from) return tierlist;
  return withList(
    tierlist,
    from.tier,
    listOf(tierlist, from.tier).filter((i) => i.cardId !== cardId),
  );
}

export function setTierItemEdition(
  tierlist: Tierlist,
  cardId: CardId,
  editionId: EditionId | null,
): Tierlist {
  const from = locateItem(tierlist, cardId);
  if (!from) return tierlist;
  return withList(
    tierlist,
    from.tier,
    listOf(tierlist, from.tier).map((i) => (i.cardId === cardId ? { ...i, editionId } : i)),
  );
}

/** Tudo de volta para "Sem tier", na ordem de exibição atual. */
export function resetTierPlacements(tierlist: Tierlist): Tierlist {
  return {
    ...tierlist,
    placements: Object.fromEntries(tierlist.tiers.map((tier) => [tier.id, []])),
    unranked: allTierItems(tierlist),
  };
}

/** Atualiza os nomes salvos com os nomes atuais do catálogo (cartas renomeadas). */
export function refreshTierNameSnapshots(
  tierlist: Tierlist,
  nameOf: (cardId: CardId) => string | undefined,
): Tierlist {
  let changed = false;
  const refresh = (items: readonly TierItem[]) =>
    items.map((item) => {
      const name = nameOf(item.cardId);
      if (!name || name === item.nameSnapshot) return item;
      changed = true;
      return { ...item, nameSnapshot: name };
    });
  const placements = Object.fromEntries(
    Object.entries(tierlist.placements).map(([id, items]) => [id, refresh(items)]),
  );
  const unranked = refresh(tierlist.unranked);
  return changed ? { ...tierlist, placements, unranked } : tierlist;
}

// ---------------------------------------------------------------------------
// Tiers
// ---------------------------------------------------------------------------

/** Próximo id livre (`t1`, `t2`…): determinístico, sem aleatoriedade. */
export function nextTierId(tierlist: Tierlist): TierId {
  const used = new Set(tierlist.tiers.map((t) => t.id));
  let n = tierlist.tiers.length + 1;
  while (used.has(`t${n}`)) n++;
  return `t${n}`;
}

export function addTier(tierlist: Tierlist, label: string, color: TierColor): Tierlist {
  if (tierlist.tiers.length >= TIERS_MAX)
    throw new TierlistOperationError('too-many-tiers', `At most ${TIERS_MAX} tiers`);
  const tier: Tier = {
    id: nextTierId(tierlist),
    label: normalizeTierLabel(label),
    color: normalizeTierColor(color),
  };
  return {
    ...tierlist,
    tiers: [...tierlist.tiers, tier],
    placements: { ...tierlist.placements, [tier.id]: [] },
  };
}

export function updateTier(
  tierlist: Tierlist,
  tierId: TierId,
  changes: { readonly label?: string; readonly color?: TierColor },
): Tierlist {
  if (!tierlist.tiers.some((t) => t.id === tierId))
    throw new TierlistOperationError('unknown-tier', `Unknown tier: ${tierId}`);
  return {
    ...tierlist,
    tiers: tierlist.tiers.map((tier) =>
      tier.id === tierId
        ? {
            ...tier,
            ...(changes.label !== undefined ? { label: normalizeTierLabel(changes.label) } : {}),
            ...(changes.color !== undefined ? { color: normalizeTierColor(changes.color) } : {}),
          }
        : tier,
    ),
  };
}

/** Move o tier para a posição `index` (0 = topo). */
export function moveTier(tierlist: Tierlist, tierId: TierId, index: number): Tierlist {
  const from = tierlist.tiers.findIndex((t) => t.id === tierId);
  if (from < 0) throw new TierlistOperationError('unknown-tier', `Unknown tier: ${tierId}`);
  const tiers = [...tierlist.tiers];
  const [tier] = tiers.splice(from, 1);
  tiers.splice(Math.max(0, Math.min(index, tiers.length)), 0, tier!);
  return { ...tierlist, tiers };
}

/** Exclui o tier; os itens dele vão para o fim de "Sem tier". Sempre sobra ao menos um tier. */
export function removeTier(tierlist: Tierlist, tierId: TierId): Tierlist {
  if (!tierlist.tiers.some((t) => t.id === tierId))
    throw new TierlistOperationError('unknown-tier', `Unknown tier: ${tierId}`);
  if (tierlist.tiers.length <= TIERS_MIN)
    throw new TierlistOperationError('last-tier', 'A tierlist needs at least one tier');
  const { [tierId]: orphans = [], ...placements } = tierlist.placements;
  return {
    ...tierlist,
    tiers: tierlist.tiers.filter((t) => t.id !== tierId),
    placements,
    unranked: [...tierlist.unranked, ...orphans],
  };
}
