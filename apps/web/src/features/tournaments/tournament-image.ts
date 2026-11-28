import {
  CARD_RATIO,
  IMAGE_SCALE,
  PALETTES,
  drawBrandMark,
  fitText,
  loadImage,
  roundRect,
  withAlpha,
  type ImageFonts,
  type ImageTheme,
  type Palette,
} from '../export/deck-image';
import { naturalSize, resample } from '../export/image-resample';

/**
 * Imagem do torneio (2026-11-28, referência do usuário em
 * `referências/ref_tournament_logger`): cabeçalho com a arte do Champion usado, o
 * retrospecto e os dados do evento; uma faixa por rodada (arte do Champion do oponente,
 * selos de dado, 1º/2º e resultado, com o tom do resultado à direita) e o comentário logo
 * abaixo; a decklist, se pedida. Largura fixa e altura pelo conteúdo (o número de rodadas
 * e de comentários muda de torneio para torneio). Mesma paleta, fontes e escala 2× da
 * imagem do deck (`export/deck-image.ts`).
 */

/** Largura lógica da imagem (o arquivo sai em `IMAGE_SCALE`×). */
export const TOURNAMENT_IMAGE_WIDTH = 1080;
/** Comentário longo: linhas a partir daqui viram "…". */
const MAX_COMMENT_LINES = 6;

export interface ImageChampion {
  readonly name: string;
  readonly artUrl: string | null;
  /** Cores dos elementos (1 ou 2); vazio = dourado do tema. */
  readonly colors: readonly string[];
}

export type ImageRoundResult = 'win' | 'loss' | 'draw' | 'bye' | 'noShow';

export interface TournamentImageRound {
  readonly number: number;
  readonly champion: ImageChampion | null;
  readonly title: string;
  /** Etiqueta antes do nome (rótulo da rodada ou "Playoff"). */
  readonly chip: string | null;
  /** Só quando o usuário escolhe incluir os nomes. */
  readonly opponentName: string | null;
  /** Linha discreta: deck do oponente, placar em jogos. */
  readonly details: string;
  readonly dice: 'won' | 'lost' | null;
  /** "1º"/"2º" no jogo 1. */
  readonly start: string | null;
  readonly result: ImageRoundResult;
  readonly resultShort: string;
  readonly comment: string | null;
}

export interface TournamentImageZone {
  readonly label: string;
  readonly cards: readonly {
    readonly name: string;
    readonly imageUrl: string | null;
    readonly quantity: number;
  }[];
}

export interface TournamentImageInput {
  /** Nome do torneio (null = o usuário tirou da imagem). */
  readonly title: string | null;
  readonly date: string;
  readonly tags: readonly string[];
  readonly placement: string | null;
  readonly hero: ImageChampion | null;
  readonly deckLine: string;
  readonly score: string;
  readonly recordNote: string | null;
  readonly rounds: readonly TournamentImageRound[];
  readonly noRounds: string;
  readonly vs: string;
  readonly deck: { readonly title: string; readonly zones: readonly TournamentImageZone[] } | null;
  readonly madeWith: string;
  readonly brand: string;
  readonly footer: string;
  readonly canvasUnavailable: string;
}

export interface TournamentImageResult {
  /** Imagens que não carregaram (desenhadas com o nome ou o emblema). */
  readonly missingImages: readonly string[];
  /** Altura lógica (a largura é `TOURNAMENT_IMAGE_WIDTH`). */
  readonly height: number;
}

// ---------- Medidas (px lógicos) ----------
const W = TOURNAMENT_IMAGE_WIDTH;
const MARGIN = 32;
const PAD = 32;
const X0 = MARGIN + PAD;
const X1 = W - MARGIN - PAD;
const INNER = X1 - X0;
const HERO = 176;
const ROW_H = 112;
const TILE = 80;
const BADGE = 60;
const BADGE_GAP = 10;
const ROUND_GAP = 18;
const COMMENT_FONT = 26;
const COMMENT_LINE = 36;
const COMMENT_PAD = 18;
const COMMENT_INSET = 30;
/** O painel do comentário começa por baixo da faixa da rodada. */
const COMMENT_TUCK = 16;
const DECK_COLS = 8;
const DECK_GAP = 10;
const FOOTER_H = 72;

export function resultColor(result: ImageRoundResult, colors: Palette): string {
  if (result === 'win' || result === 'noShow') return colors.ok;
  if (result === 'loss') return colors.error;
  if (result === 'draw') return colors.warn;
  return colors.accent;
}

/** Quebra em linhas que cabem em `max`; palavras longas demais são cortadas. */
export function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  max: number,
  maxLines: number,
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.trim().split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      if (!word) continue;
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= max) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = word;
      while (line.length > 1 && ctx.measureText(line).width > max) {
        let cut = line;
        while (cut.length > 1 && ctx.measureText(cut).width > max) cut = cut.slice(0, -1);
        lines.push(cut);
        line = line.slice(cut.length);
      }
    }
    lines.push(line);
  }
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1] ?? '';
  while (last.length > 1 && ctx.measureText(`${last}…`).width > max) last = last.slice(0, -1);
  kept[maxLines - 1] = `${last}…`;
  return kept;
}

function deckRows(zone: TournamentImageZone): number {
  return Math.max(1, Math.ceil(zone.cards.length / DECK_COLS));
}

const deckCardW = (INNER - (DECK_COLS - 1) * DECK_GAP) / DECK_COLS;
const deckCardH = deckCardW * CARD_RATIO;

export async function renderTournamentImage(
  canvas: HTMLCanvasElement,
  input: TournamentImageInput,
  fonts: ImageFonts,
  theme: ImageTheme = 'dark',
  scale: number = IMAGE_SCALE,
): Promise<TournamentImageResult> {
  const colors = PALETTES[theme];
  const family = fonts.body || 'system-ui, sans-serif';
  const display = fonts.display || 'Georgia, serif';
  try {
    await document.fonts.load(`600 40px ${display}`);
  } catch {
    // Sem a fonte, o canvas usa as alternativas da pilha.
  }

  // ---------- Medir (comentários quebram em linhas) ----------
  let ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(input.canvasUnavailable);
  ctx.font = `400 ${COMMENT_FONT}px ${family}`;
  const commentWidth = INNER - 2 * COMMENT_INSET - 2 * COMMENT_PAD;
  const comments = input.rounds.map((r) =>
    r.comment ? wrapText(ctx!, r.comment, commentWidth, MAX_COMMENT_LINES) : null,
  );
  const commentHeight = (lines: readonly string[]) => lines.length * COMMENT_LINE + 2 * COMMENT_PAD;

  let height = MARGIN + PAD + HERO + 56;
  if (input.rounds.length === 0) height += 60;
  input.rounds.forEach((_, i) => {
    const lines = comments[i];
    height += ROW_H + (lines ? commentHeight(lines) : 0) + ROUND_GAP;
  });
  if (input.deck && input.deck.zones.length > 0) {
    height += 28 + 52;
    for (const zone of input.deck.zones) height += 44 + deckRows(zone) * (deckCardH + DECK_GAP);
  }
  const panelBottom = Math.ceil(height - ROUND_GAP + PAD);
  const H = panelBottom + FOOTER_H;

  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(input.canvasUnavailable);
  const c = ctx;
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = 'high';
  c.textBaseline = 'middle';

  // ---------- Imagens ----------
  const urls = new Set<string>();
  const champions = [input.hero, ...input.rounds.map((r) => r.champion)];
  for (const champion of champions) if (champion?.artUrl) urls.add(champion.artUrl);
  for (const zone of input.deck?.zones ?? [])
    for (const card of zone.cards) if (card.imageUrl) urls.add(card.imageUrl);
  const images = new Map<string, HTMLImageElement | null>();
  await Promise.all([...urls].map(async (url) => images.set(url, await loadImage(url))));
  const missing = new Set<string>();

  const art = (champion: ImageChampion | null) => {
    if (!champion?.artUrl) return null;
    const img = images.get(champion.artUrl) ?? null;
    if (!img) missing.add(champion.name);
    return img;
  };

  // ---------- Peças ----------
  const text = (
    value: string,
    x: number,
    y: number,
    size: number,
    weight: number,
    color: string,
    align: CanvasTextAlign = 'left',
    font = family,
    /** Largura máxima: a fonte diminui até `min` e depois o texto é cortado com "…". */
    max?: number,
    min?: number,
  ) => {
    c.font = `${weight} ${size}px ${font}`;
    const shown = max === undefined ? value : fitText(c, value, max, size, weight, font, min);
    c.fillStyle = color;
    c.textAlign = align;
    c.fillText(shown, x, y);
  };

  const chipWidth = (label: string, size: number) => {
    c.font = `600 ${size}px ${family}`;
    return c.measureText(label).width + size * 1.1;
  };
  /** Etiqueta com contorno (`color` em `#rrggbb`); devolve a largura. `x` é a borda esquerda. */
  const chip = (label: string, x: number, cy: number, size: number, color: string) => {
    const w = chipWidth(label, size);
    const h = size * 1.75;
    roundRect(c, x, cy - h / 2, w, h, 8);
    c.fillStyle = withAlpha(color, 0.12);
    c.fill();
    c.strokeStyle = withAlpha(color, 0.55);
    c.lineWidth = 1.5;
    c.stroke();
    text(label, x + w / 2, cy + 1, size, 600, color, 'center');
    return w;
  };

  /** Arte do Champion: quadrado com borda nas cores do elemento e brilho. */
  const tile = (champion: ImageChampion | null, x: number, y: number, size: number) => {
    const [first = colors.accent, second = first] = champion?.colors ?? [];
    const radius = size * 0.16;
    c.save();
    c.shadowColor = withAlpha(first, 0.55);
    c.shadowBlur = size * 0.22;
    roundRect(c, x, y, size, size, radius);
    c.fillStyle = first;
    c.fill();
    c.restore();
    const border = c.createLinearGradient(x, y, x + size, y + size);
    border.addColorStop(0, first);
    border.addColorStop(1, second);
    roundRect(c, x, y, size, size, radius);
    c.fillStyle = border;
    c.fill();
    const inset = Math.max(3, size * 0.045);
    const inner = size - 2 * inset;
    c.save();
    roundRect(c, x + inset, y + inset, inner, inner, radius - inset * 0.6);
    c.clip();
    const img = art(champion);
    if (img) {
      // Mesmo recorte da arte que `ChampionTile` usa no site (styles/tournaments.css).
      const { w: iw, h: ih } = naturalSize(img);
      const crop = { x: iw * 0.178, y: ih * 0.0903, w: iw * 0.645, h: ih * 0.461 };
      const px = Math.round(inner * scale);
      c.drawImage(resample(img, crop, px, px), x + inset, y + inset, inner, inner);
    } else {
      c.fillStyle = colors.surface3;
      c.fillRect(x + inset, y + inset, inner, inner);
      drawBrandMark(c, x + size * 0.25, y + size * 0.25, size * 0.5, colors.muted);
    }
    c.restore();
  };

  const die = (x: number, y: number, size: number, color: string) => {
    const s = size * 0.5;
    const dx = x + (size - s) / 2;
    const dy = y + (size - s) / 2;
    roundRect(c, dx, dy, s, s, s * 0.22);
    c.fillStyle = color;
    c.fill();
    c.fillStyle = colors.surface;
    for (const [px, py] of [
      [0.3, 0.3],
      [0.5, 0.5],
      [0.7, 0.7],
    ] as const) {
      c.beginPath();
      c.arc(dx + s * px, dy + s * py, s * 0.1, 0, Math.PI * 2);
      c.fill();
    }
  };

  const badge = (x: number, y: number, w: number, color: string) => {
    roundRect(c, x, y, w, BADGE, 10);
    c.fillStyle = withAlpha(color, 0.12);
    c.fill();
    c.strokeStyle = withAlpha(color, 0.6);
    c.lineWidth = 1.5;
    c.stroke();
  };

  // ---------- Fundo e moldura ----------
  c.fillStyle = colors.bg;
  c.fillRect(0, 0, W, H);
  const glow = c.createRadialGradient(W * 0.85, 0, 0, W * 0.85, 0, W * 0.9);
  glow.addColorStop(0, colors.glow);
  glow.addColorStop(1, withAlpha(colors.bg, 0));
  c.fillStyle = glow;
  c.fillRect(0, 0, W, H);
  roundRect(c, MARGIN, MARGIN, W - 2 * MARGIN, panelBottom - MARGIN, 28);
  c.fillStyle = withAlpha(colors.surface, 0.55);
  c.fill();
  c.strokeStyle = colors.border;
  c.lineWidth = 2;
  c.stroke();

  // ---------- Cabeçalho ----------
  let y = MARGIN + PAD;
  tile(input.hero, X0, y, HERO);
  const rightW = INNER * 0.44;
  const infoX = X0 + HERO + 28;
  const infoW = X1 - rightW - 24 - infoX;

  text(input.deckLine, infoX, y + 36, 26, 500, colors.muted, 'left', family, infoW, 18);
  text(input.score, infoX, y + 108, 92, 700, colors.text, 'left', family, infoW, 48);
  if (input.recordNote)
    text(input.recordNote, infoX, y + 162, 22, 500, colors.muted, 'left', family, infoW, 16);

  let ry = y + 22;
  if (input.title) {
    text(input.title, X1, ry, 36, 700, colors.text, 'right', display, rightW, 22);
    ry += 40;
  }
  text(input.date, X1, ry, 22, 500, colors.muted, 'right', family, rightW);
  ry += 50;
  const chips = [
    ...(input.placement ? [{ label: input.placement, color: colors.accent }] : []),
    // Da direita para a esquerda: a primeira etiqueta (formato) fica à esquerda.
    ...[...input.tags].reverse().map((label) => ({ label, color: colors.muted })),
  ];
  let chipRight = X1;
  for (const item of chips) {
    const label = fitText(c, item.label, rightW * 0.6, 22, 600, family, 22);
    const w = chipWidth(label, 22);
    if (X1 - (chipRight - w) > rightW) break;
    chip(label, chipRight - w, ry, 22, item.color);
    chipRight -= w + 10;
  }
  // "Feito com" + emblema + nome do site.
  const madeY = y + HERO - 14;
  c.font = `700 22px ${display}`;
  const brandW = c.measureText(input.brand).width;
  text(input.brand, X1, madeY, 22, 700, colors.accent, 'right', display);
  drawBrandMark(c, X1 - brandW - 32, madeY - 15, 30, colors.accent);
  text(input.madeWith, X1 - brandW - 40, madeY, 20, 500, colors.muted, 'right');

  y += HERO + 28;
  c.fillStyle = colors.border;
  c.fillRect(X0, y, INNER, 2);
  y += 28;

  // ---------- Rodadas ----------
  if (input.rounds.length === 0) {
    text(input.noRounds, W / 2, y + 22, 24, 500, colors.muted, 'center');
    y += 60;
  }
  input.rounds.forEach((round, i) => {
    const lines = comments[i];
    const color = resultColor(round.result, colors);

    if (lines) {
      const ch = commentHeight(lines);
      roundRect(
        c,
        X0 + COMMENT_INSET,
        y + ROW_H - COMMENT_TUCK,
        INNER - 2 * COMMENT_INSET,
        ch + COMMENT_TUCK,
        18,
      );
      c.fillStyle = colors.surface2;
      c.fill();
      c.strokeStyle = colors.border;
      c.lineWidth = 1.5;
      c.stroke();
      lines.forEach((line, n) => {
        text(
          line,
          X0 + COMMENT_INSET + COMMENT_PAD,
          y + ROW_H + COMMENT_PAD + COMMENT_LINE * n + COMMENT_LINE / 2,
          COMMENT_FONT,
          400,
          colors.text,
        );
      });
    }

    // Faixa: fundo, tom do resultado à direita e contorno.
    roundRect(c, X0, y, INNER, ROW_H, 18);
    c.fillStyle = colors.surface;
    c.fill();
    c.save();
    roundRect(c, X0, y, INNER, ROW_H, 18);
    c.clip();
    const tint = c.createLinearGradient(X0 + INNER * 0.55, 0, X1, 0);
    tint.addColorStop(0, withAlpha(color, 0));
    tint.addColorStop(1, withAlpha(color, theme === 'dark' ? 0.42 : 0.26));
    c.fillStyle = tint;
    c.fillRect(X0, y, INNER, ROW_H);
    c.restore();
    roundRect(c, X0, y, INNER, ROW_H, 18);
    c.strokeStyle = colors.border;
    c.lineWidth = 2;
    c.stroke();

    const cy = y + ROW_H / 2;
    text(String(round.number), X0 + 28, cy, 26, 600, colors.muted, 'center');
    tile(round.champion, X0 + 54, y + (ROW_H - TILE) / 2, TILE);

    // Selos (da direita para a esquerda: resultado, 1º/2º, dado).
    c.font = `700 24px ${family}`;
    const resultW = Math.max(BADGE, c.measureText(round.resultShort).width + 26);
    let bx = X1 - 20 - resultW;
    const by = y + (ROW_H - BADGE) / 2;
    badge(bx, by, resultW, color);
    text(round.resultShort, bx + resultW / 2, cy + 1, 24, 700, color, 'center');
    if (round.start) {
      c.font = `700 20px ${family}`;
      const w = Math.max(BADGE, c.measureText(round.start).width + 24);
      bx -= w + BADGE_GAP;
      badge(bx, by, w, colors.muted);
      text(round.start, bx + w / 2, cy + 1, 20, 700, colors.text, 'center');
    }
    if (round.dice) {
      const diceColor = round.dice === 'won' ? colors.ok : colors.error;
      bx -= BADGE + BADGE_GAP;
      badge(bx, by, BADGE, diceColor);
      die(bx, by, BADGE, diceColor);
    }
    c.fillStyle = withAlpha(colors.muted, 0.35);
    c.fillRect(bx - 14, y + 22, 2, ROW_H - 44);

    // Texto: nome (com etiqueta) e, abaixo, oponente e detalhes.
    const tx = X0 + 54 + TILE + 20;
    const maxText = bx - 28 - tx;
    const hasSecond = Boolean(round.opponentName || round.details);
    const line1 = hasSecond ? y + 38 : cy;
    let lx = tx;
    if (round.chip) {
      const label = fitText(c, round.chip, maxText * 0.4, 20, 600, family, 20);
      lx += chip(label, lx, line1, 20, colors.muted) + 12;
    }
    text(round.title, lx, line1, 32, 700, colors.text, 'left', family, tx + maxText - lx, 20);
    if (hasSecond) {
      const line2 = y + 80;
      let sx = tx;
      if (round.opponentName) {
        sx += chip(input.vs, sx, line2, 18, colors.muted) + 10;
        const name = fitText(c, round.opponentName, (tx + maxText - sx) * 0.7, 22, 600, family, 22);
        text(name, sx, line2, 22, 600, colors.text);
        c.font = `600 22px ${family}`;
        sx += c.measureText(name).width + 14;
      }
      if (round.details && tx + maxText - sx > 40) {
        text(
          round.details,
          sx,
          line2,
          22,
          500,
          colors.muted,
          'left',
          family,
          tx + maxText - sx,
          16,
        );
      }
    }

    y += ROW_H + (lines ? commentHeight(lines) : 0) + ROUND_GAP;
  });

  // ---------- Decklist ----------
  if (input.deck && input.deck.zones.length > 0) {
    y += 28 - ROUND_GAP;
    c.fillStyle = colors.border;
    c.fillRect(X0, y, INNER, 2);
    y += 18;
    text(input.deck.title, X0, y + 16, 28, 600, colors.text, 'left', display, INNER);
    y += 34 + ROUND_GAP;
    for (const zone of input.deck.zones) {
      const count = zone.cards.reduce((sum, card) => sum + card.quantity, 0);
      text(`${zone.label.toUpperCase()} · ${count}`, X0, y + 16, 20, 700, colors.accent);
      y += 44;
      zone.cards.forEach((card, n) => {
        const x = X0 + (n % DECK_COLS) * (deckCardW + DECK_GAP);
        const top = y + Math.floor(n / DECK_COLS) * (deckCardH + DECK_GAP);
        const img = card.imageUrl ? (images.get(card.imageUrl) ?? null) : null;
        c.save();
        roundRect(c, x, top, deckCardW, deckCardH, 6);
        c.clip();
        if (img) {
          const { w: iw, h: ih } = naturalSize(img);
          c.drawImage(
            resample(
              img,
              { x: 0, y: 0, w: iw, h: ih },
              Math.round(deckCardW * scale),
              Math.round(deckCardH * scale),
            ),
            x,
            top,
            deckCardW,
            deckCardH,
          );
        } else {
          missing.add(card.name);
          c.fillStyle = colors.surface3;
          c.fillRect(x, top, deckCardW, deckCardH);
          text(
            card.name,
            x + deckCardW / 2,
            top + deckCardH / 2,
            14,
            600,
            colors.muted,
            'center',
            family,
            deckCardW * 0.9,
            9,
          );
        }
        c.restore();
        if (card.quantity > 1) {
          const label = `×${card.quantity}`;
          c.font = `700 18px ${family}`;
          const w = c.measureText(label).width + 14;
          roundRect(c, x + deckCardW - w - 4, top + deckCardH - 30, w, 26, 6);
          c.fillStyle = 'rgba(0, 0, 0, 0.78)';
          c.fill();
          text(
            label,
            x + deckCardW - w / 2 - 4,
            top + deckCardH - 16,
            18,
            700,
            '#ffffff',
            'center',
          );
        }
      });
      y += deckRows(zone) * (deckCardH + DECK_GAP);
    }
  }

  // ---------- Rodapé ----------
  text(
    input.footer,
    W / 2,
    panelBottom + FOOTER_H / 2,
    20,
    500,
    colors.muted,
    'center',
    family,
    W - 2 * MARGIN,
  );

  return { missingImages: [...missing], height: H };
}
