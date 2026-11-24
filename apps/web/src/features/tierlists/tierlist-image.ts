import { tierTextColor } from '@ga-deckbuilder/core';
import {
  CARD_RATIO,
  IMAGE_PRESETS,
  IMAGE_SCALE,
  PALETTES,
  drawBrandMark,
  fitText,
  loadImage,
  roundRect,
  setTracking,
  withAlpha,
  type DeckImageResult,
  type ImageFonts,
  type ImagePreset,
  type ImageTheme,
} from '../export/deck-image';
import { naturalSize, resample } from '../export/image-resample';

/**
 * Imagem da tierlist (spec 04): mesmos formatos, temas, escala 2× e redução em
 * etapas da imagem do deck. Título, uma linha por tier (rótulo colorido e
 * cartas) e o rodapé do site. Um tier com muitas cartas quebra em várias
 * linhas; o tamanho das cartas diminui até tudo caber (sem cortes).
 */

export interface TierImageRow {
  readonly label: string;
  /** Cor do rótulo (`#rrggbb`); o texto é preto ou branco, o de maior contraste. */
  readonly color: string;
  readonly cards: readonly { readonly name: string; readonly imageUrl: string | null }[];
}

export interface TierlistImageInput {
  readonly title: string;
  /** Linha sob o título (ex.: "Champions · 42 cartas"). */
  readonly subtitle: string;
  readonly eyebrow: string;
  readonly rows: readonly TierImageRow[];
  readonly footer: string;
  readonly canvasUnavailable: string;
}

const MIN_CARD = 18;
const MAX_CARD = 150;

/** Maior largura de carta em que todas as linhas cabem na altura disponível. */
function fitCardWidth(
  counts: readonly number[],
  areaW: number,
  areaH: number,
  gap: number,
  rowGap: number,
): number {
  for (let w = MAX_CARD; w > MIN_CARD; w--) {
    const perRow = Math.max(1, Math.floor((areaW + gap) / (w + gap)));
    const h = w * CARD_RATIO;
    const total = counts.reduce(
      (sum, n) => sum + Math.max(1, Math.ceil(n / perRow)) * (h + gap) - gap,
      rowGap * (counts.length - 1),
    );
    if (total <= areaH) return w;
  }
  return MIN_CARD;
}

export async function renderTierlistImage(
  canvas: HTMLCanvasElement,
  input: TierlistImageInput,
  preset: ImagePreset,
  fonts: ImageFonts,
  theme: ImageTheme = 'dark',
  scale: number = IMAGE_SCALE,
): Promise<DeckImageResult> {
  const { width: W, height: H } = IMAGE_PRESETS[preset];
  const colors = PALETTES[theme];
  const u = preset === 'wide' ? H / 900 : W / 1080;
  const pad = Math.round(56 * u);
  const family = fonts.body || 'system-ui, sans-serif';
  const display = fonts.display || 'Georgia, serif';
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(input.canvasUnavailable);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  try {
    await document.fonts.load(`600 48px ${display}`);
  } catch {
    // Sem a fonte, o canvas usa as alternativas da pilha.
  }

  const urls = new Set(
    input.rows.flatMap((r) => r.cards.flatMap((c) => (c.imageUrl ? [c.imageUrl] : []))),
  );
  const images = new Map<string, HTMLImageElement | null>();
  await Promise.all([...urls].map(async (url) => images.set(url, await loadImage(url))));
  const missing = new Set<string>();
  const sampled = new Map<string, HTMLCanvasElement>();
  const sharp = (url: string, img: HTMLImageElement, w: number, h: number) => {
    const pw = Math.round(w * scale);
    const ph = Math.round(h * scale);
    const key = `${url}@${pw}x${ph}`;
    let out = sampled.get(key);
    if (!out) {
      const { w: iw, h: ih } = naturalSize(img);
      out = resample(img, { x: 0, y: 0, w: iw, h: ih }, pw, ph);
      sampled.set(key, out);
    }
    return out;
  };

  // ---------- Fundo e moldura ----------
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.85, 0, 0, W * 0.85, 0, W * 0.9);
  glow.addColorStop(0, colors.glow);
  glow.addColorStop(1, withAlpha(colors.bg, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  const inset = 18 * u;
  roundRect(ctx, inset, inset, W - 2 * inset, H - 2 * inset, 18 * u);
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = Math.max(1, 1.5 * u);
  ctx.stroke();

  // ---------- Cabeçalho ----------
  let y = pad;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  drawBrandMark(ctx, pad - 5 * u, y - 2 * u, 30 * u, colors.accent);
  ctx.fillStyle = colors.accent;
  ctx.font = `600 ${19 * u}px ${display}`;
  setTracking(ctx, 3 * u);
  ctx.fillText(input.eyebrow.toUpperCase(), pad + 32 * u, y + 13 * u);
  setTracking(ctx, 0);
  y += 40 * u;
  const titleSize = 54 * u;
  ctx.fillStyle = colors.text;
  const title = fitText(ctx, input.title, W - 2 * pad, titleSize, 600, display);
  ctx.fillText(title, pad, y + titleSize * 0.55);
  y += titleSize * 1.15;
  ctx.fillStyle = colors.muted;
  ctx.font = `500 ${22 * u}px ${family}`;
  ctx.fillText(fitText(ctx, input.subtitle, W - 2 * pad, 22 * u, 500, family), pad, y + 14 * u);
  y += 44 * u;

  // ---------- Linhas ----------
  const footerH = 40 * u;
  const areaTop = y;
  const areaH = H - pad - footerH - areaTop;
  const labelW = Math.round(110 * u);
  const labelGap = 14 * u;
  const gap = Math.max(3, 6 * u);
  const rowGap = 12 * u;
  const cardsX = pad + labelW + labelGap;
  const cardsW = W - pad - cardsX;
  const w = fitCardWidth(
    input.rows.map((r) => r.cards.length),
    cardsW,
    areaH,
    gap,
    rowGap,
  );
  const h = w * CARD_RATIO;
  const perRow = Math.max(1, Math.floor((cardsW + gap) / (w + gap)));
  const radius = Math.max(3, w * 0.045);

  for (const row of input.rows) {
    const lines = Math.max(1, Math.ceil(row.cards.length / perRow));
    const rowH = lines * (h + gap) - gap;
    // Rótulo: bloco colorido da altura da linha.
    roundRect(ctx, pad, y, labelW, rowH, 10 * u);
    ctx.fillStyle = row.color;
    ctx.fill();
    ctx.fillStyle = tierTextColor(row.color);
    ctx.textAlign = 'center';
    const labelSize = Math.min(44 * u, rowH * 0.5);
    ctx.fillText(
      fitText(ctx, row.label, labelW - 12 * u, labelSize, 700, family, 12 * u),
      pad + labelW / 2,
      y + rowH / 2,
    );
    // Faixa das cartas.
    roundRect(ctx, cardsX - 6 * u, y, cardsW + 6 * u, rowH, 10 * u);
    ctx.fillStyle = colors.surface;
    ctx.fill();
    row.cards.forEach((card, i) => {
      const cx = cardsX + (i % perRow) * (w + gap);
      const cy = y + Math.floor(i / perRow) * (h + gap);
      const img = card.imageUrl ? images.get(card.imageUrl) : null;
      ctx.save();
      roundRect(ctx, cx, cy, w, h, radius);
      ctx.clip();
      if (img && card.imageUrl) ctx.drawImage(sharp(card.imageUrl, img, w, h), cx, cy, w, h);
      else {
        missing.add(card.name);
        ctx.fillStyle = colors.surface3;
        ctx.fillRect(cx, cy, w, h);
        ctx.fillStyle = colors.muted;
        ctx.textAlign = 'center';
        ctx.fillText(
          fitText(ctx, card.name, w * 0.9, w * 0.14, 600, family),
          cx + w / 2,
          cy + h / 2,
        );
      }
      ctx.restore();
    });
    y += rowH + rowGap;
  }

  // ---------- Rodapé ----------
  ctx.textAlign = 'center';
  ctx.fillStyle = colors.muted;
  ctx.font = `500 ${16 * u}px ${family}`;
  ctx.fillText(
    fitText(ctx, input.footer, W - 2 * pad, 16 * u, 500, family),
    W / 2,
    H - pad + 6 * u,
  );

  return { missingImages: [...missing], tileWidth: w };
}
