/**
 * Geração da imagem da decklist com o `<canvas>` nativo (sem dependências).
 * As imagens oficiais vêm de api.gatcg.com, que responde com
 * `Access-Control-Allow-Origin: *`; carregadas com `crossOrigin = 'anonymous'`,
 * o canvas não fica "contaminado" e pode ser exportado como PNG.
 *
 * Layouts inspirados nas referências do usuário (`referências/ref_exported_*`):
 * cabeçalho com a carta principal, grade por zona com ×N, painel de
 * estatísticas e rodapé.
 */

export type ImagePreset = 'stories' | 'feed' | 'square' | 'wide';

export const IMAGE_PRESETS: Readonly<
  Record<ImagePreset, { label: string; ratio: string; width: number; height: number }>
> = {
  stories: { label: 'Stories e Reels', ratio: '9:16', width: 1080, height: 1920 },
  feed: { label: 'Post do Instagram', ratio: '4:5', width: 1080, height: 1350 },
  square: { label: 'Quadrado', ratio: '1:1', width: 1080, height: 1080 },
  wide: { label: 'X e Facebook', ratio: '16:9', width: 1600, height: 900 },
};

export const PRESET_ORDER: readonly ImagePreset[] = ['stories', 'feed', 'square', 'wide'];

export interface ImageTile {
  readonly name: string;
  readonly quantity: number;
  readonly imageUrl: string | null;
}

export interface ImageSection {
  readonly label: string;
  readonly count: number;
  readonly tiles: readonly ImageTile[];
}

export interface ImageStats {
  readonly scope: string;
  readonly curve: readonly { label: string; count: number }[];
  readonly average: number | null;
  readonly elements: readonly { label: string; count: number }[];
  readonly types: readonly { label: string; count: number }[];
}

export interface DeckImageInput {
  readonly title: string;
  readonly cardCount: string;
  readonly format: string;
  /** `true` só quando a validação completa deu "válido". */
  readonly valid: boolean;
  readonly date: string;
  readonly hero: ImageTile | null;
  readonly sections: readonly ImageSection[];
  readonly stats: ImageStats | null;
}

export interface DeckImageResult {
  /** Cartas cuja imagem não pôde ser carregada (desenhadas com o nome). */
  readonly missingImages: readonly string[];
  /** Largura final das cartas na grade, em px (para avisar se ficou pequena). */
  readonly tileWidth: number;
}

const COLORS = {
  bgTop: '#122238',
  bgBottom: '#070f1a',
  frame: 'rgba(255,255,255,0.10)',
  panel: 'rgba(255,255,255,0.045)',
  panelBorder: 'rgba(255,255,255,0.10)',
  text: '#f3f5f8',
  muted: '#9fb0c4',
  accent: '#d9b25f',
  ok: '#4cc38a',
  bar: '#4f8fd8',
  tile: '#1a2a3e',
};

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();

function loadImage(url: string): Promise<HTMLImageElement | null> {
  let cached = imageCache.get(url);
  if (!cached) {
    cached = new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
    imageCache.set(url, cached);
    // Falhas não ficam em cache: uma nova tentativa pode funcionar.
    void cached.then((img) => {
      if (!img) imageCache.delete(url);
    });
  }
  return cached;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Texto numa linha: reduz a fonte até `minSize` e, se preciso, corta com "…". */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  size: number,
  weight: number,
  family: string,
  minSize = size * 0.6,
): string {
  let current = size;
  ctx.font = `${weight} ${current}px ${family}`;
  while (ctx.measureText(text).width > maxWidth && current > minSize) {
    current -= 1;
    ctx.font = `${weight} ${current}px ${family}`;
  }
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut}…`;
}

const CARD_RATIO = 7 / 5; // imagens oficiais 500×700

interface GridLayout {
  readonly tileW: number;
  readonly cols: number;
  readonly gap: number;
  readonly labelH: number;
  readonly nameH: number;
}

/** Maior largura de carta que faz todas as seções caberem na área. */
function fitGrid(
  sections: readonly ImageSection[],
  areaW: number,
  areaH: number,
  u: number,
): GridLayout {
  const gap = Math.round(12 * u);
  const labelH = Math.round(40 * u);
  const layoutFor = (tileW: number): GridLayout & { height: number } => {
    const cols = Math.max(1, Math.floor((areaW + gap) / (tileW + gap)));
    const nameH = Math.round(Math.max(14 * u, tileW * 0.12) * 1.35);
    const rowH = tileW * CARD_RATIO + nameH + gap;
    const height = sections.reduce(
      (h, s) => h + labelH + Math.ceil(s.tiles.length / cols) * rowH,
      0,
    );
    return { tileW, cols, gap, labelH, nameH, height };
  };
  let lo = 30 * u;
  let hi = Math.min(areaW / 3, 240 * u);
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (layoutFor(mid).height <= areaH) lo = mid;
    else hi = mid;
  }
  return layoutFor(Math.floor(lo));
}

export async function renderDeckImage(
  canvas: HTMLCanvasElement,
  input: DeckImageInput,
  preset: ImagePreset,
  fontFamily: string,
): Promise<DeckImageResult> {
  const { width: W, height: H } = IMAGE_PRESETS[preset];
  const wide = preset === 'wide';
  const u = wide ? H / 900 : W / 1080;
  const pad = Math.round(56 * u);
  const family = fontFamily || 'system-ui, sans-serif';
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas indisponível neste navegador.');

  // Carrega todas as imagens antes de desenhar (falhas viram placeholders).
  const urls = new Set<string>();
  if (input.hero?.imageUrl) urls.add(input.hero.imageUrl);
  for (const s of input.sections) for (const t of s.tiles) if (t.imageUrl) urls.add(t.imageUrl);
  const images = new Map<string, HTMLImageElement | null>();
  await Promise.all([...urls].map(async (url) => images.set(url, await loadImage(url))));
  const missing = new Set<string>();

  // Fundo e moldura.
  const bg = ctx.createLinearGradient(0, 0, W * 0.3, H);
  bg.addColorStop(0, COLORS.bgTop);
  bg.addColorStop(1, COLORS.bgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 2 * u;
  for (const r of [0.35, 0.55, 0.75]) {
    ctx.beginPath();
    ctx.arc(W * 0.62, H * 0.52, Math.max(W, H) * r, 0, Math.PI * 2);
    ctx.stroke();
  }
  roundRect(ctx, 16 * u, 16 * u, W - 32 * u, H - 32 * u, 18 * u);
  ctx.strokeStyle = COLORS.frame;
  ctx.lineWidth = 1.5 * u;
  ctx.stroke();

  const drawCard = (tile: ImageTile, x: number, y: number, w: number) => {
    const h = w * CARD_RATIO;
    const img = tile.imageUrl ? images.get(tile.imageUrl) : null;
    ctx.save();
    roundRect(ctx, x, y, w, h, Math.max(4, w * 0.045));
    ctx.clip();
    if (img) ctx.drawImage(img, x, y, w, h);
    else {
      missing.add(tile.name);
      ctx.fillStyle = COLORS.tile;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = COLORS.muted;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(fitText(ctx, tile.name, w * 0.9, w * 0.11, 600, family), x + w / 2, y + h / 2);
    }
    ctx.restore();
    roundRect(ctx, x, y, w, h, Math.max(4, w * 0.045));
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = Math.max(1, u);
    ctx.stroke();
  };

  const drawQuantity = (n: number, x: number, y: number, w: number) => {
    const size = Math.max(16 * u, w * 0.2);
    ctx.font = `700 ${size * 0.62}px ${family}`;
    const text = `×${n}`;
    const bw = Math.max(size, ctx.measureText(text).width + size * 0.45);
    const bx = x + w - bw - w * 0.05;
    const by = y + w * CARD_RATIO - size - w * 0.05;
    roundRect(ctx, bx, by, bw, size, size * 0.22);
    ctx.fillStyle = 'rgba(8,16,28,0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = Math.max(1, 1.5 * u);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + bw / 2, by + size / 2 + 1);
  };

  // ---------- Cabeçalho ----------
  const headerX = pad;
  const headerY = pad;
  const heroH = Math.round((preset === 'stories' ? 330 : preset === 'square' ? 170 : 210) * u);
  const heroW = input.hero ? Math.round(heroH / CARD_RATIO) : 0;
  if (input.hero) drawCard(input.hero, headerX, headerY, heroW);
  const textX = headerX + heroW + (input.hero ? 32 * u : 0);
  const textMax = (wide ? 520 * u : W - pad) - textX;
  const blockH = 170 * u;
  let ty = headerY + Math.max(0, (heroH - blockH) / 2);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = COLORS.accent;
  ctx.fillRect(textX, ty + 13 * u, 28 * u, 2.5 * u);
  ctx.font = `600 ${22 * u}px ${family}`;
  ctx.fillText('Grand Archive TCG', textX + 40 * u, ty);
  ty += 38 * u;
  ctx.fillStyle = COLORS.text;
  const titleSize = (wide ? 52 : 64) * u;
  ctx.fillText(fitText(ctx, input.title, textMax, titleSize, 800, family, 30 * u), textX, ty);
  ty += titleSize * 1.12;
  ctx.font = `400 ${26 * u}px ${family}`;
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(fitText(ctx, input.cardCount, textMax, 26 * u, 400, family), textX, ty);
  ty += 44 * u;

  // Selo do formato (✓ só se a validação completa deu "válido") e data.
  const badge = (input.valid ? '✓ ' : '') + input.format;
  ctx.font = `600 ${22 * u}px ${family}`;
  const bw = ctx.measureText(badge).width + 32 * u;
  roundRect(ctx, textX, ty, bw, 40 * u, 20 * u);
  ctx.fillStyle = input.valid ? 'rgba(76,195,138,0.16)' : 'rgba(255,255,255,0.08)';
  ctx.fill();
  ctx.fillStyle = input.valid ? COLORS.ok : COLORS.text;
  ctx.textBaseline = 'middle';
  ctx.fillText(badge, textX + 16 * u, ty + 20 * u + 1);
  ctx.font = `400 ${22 * u}px ${family}`;
  ctx.fillStyle = COLORS.muted;
  if (wide) {
    ctx.textBaseline = 'top';
    ctx.fillText(input.date, textX, ty + 56 * u);
  } else ctx.fillText(input.date, textX + bw + 20 * u, ty + 20 * u + 1);
  ctx.textBaseline = 'top';

  const headerBottom = headerY + Math.max(heroH, ty + 40 * u - headerY);

  // ---------- Rodapé ----------
  const footerH = 44 * u;
  const footerY = H - pad - footerH;
  const footerRight = wide ? 520 * u : W - pad;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = `800 ${26 * u}px ${family}`;
  // No 16:9 a coluna é estreita: crédito numa segunda linha.
  const brandY = wide ? footerY : footerY + footerH / 2;
  ctx.fillStyle = COLORS.text;
  ctx.fillText('Grand Archive', pad, brandY);
  const brandW = ctx.measureText('Grand Archive ').width;
  ctx.fillStyle = COLORS.accent;
  ctx.fillText('Deckbuilder', pad + brandW, brandY);
  ctx.textAlign = wide ? 'left' : 'right';
  ctx.font = `400 ${18 * u}px ${family}`;
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(
    'Cartas e imagens: api.gatcg.com · projeto de fã',
    wide ? pad : footerRight,
    wide ? footerY + footerH : footerY + footerH / 2,
  );
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  // ---------- Estatísticas ----------
  let statsTop = footerY;
  if (input.stats) {
    const statsH = Math.round((wide ? 330 : preset === 'square' ? 170 : 200) * u);
    const sx = pad;
    const sw = (wide ? 520 * u : W - pad) - pad;
    const sy = wide ? headerBottom + 36 * u : footerY - 28 * u - statsH;
    drawStats(ctx, input.stats, sx, sy, sw, statsH, u, family, wide);
    if (!wide) statsTop = sy;
  }

  // ---------- Grade de cartas por zona ----------
  const gridX = wide ? 560 * u : pad;
  const gridY = wide ? pad : headerBottom + 28 * u;
  const gridW = W - pad - gridX;
  const gridH = (wide ? H - pad : statsTop - 24 * u) - gridY;
  if (!wide) {
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(pad, headerBottom + 14 * u, W - 2 * pad, Math.max(1, u));
  }
  const layout = fitGrid(input.sections, gridW, gridH, u);
  const rowW = (n: number) => n * (layout.tileW + layout.gap) - layout.gap;
  let y = gridY;
  for (const section of input.sections) {
    const x0 = gridX + (gridW - rowW(layout.cols)) / 2;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${20 * u}px ${family}`;
    ctx.fillStyle = COLORS.accent;
    const label = section.label.toUpperCase();
    ctx.fillText(label, x0, y + layout.labelH / 2);
    const lw = ctx.measureText(label).width;
    ctx.font = `600 ${20 * u}px ${family}`;
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(String(section.count), x0 + lw + 12 * u, y + layout.labelH / 2);
    y += layout.labelH;
    section.tiles.forEach((tile, i) => {
      const col = i % layout.cols;
      const row = Math.floor(i / layout.cols);
      const x = x0 + col * (layout.tileW + layout.gap);
      const ty2 = y + row * (layout.tileW * CARD_RATIO + layout.nameH + layout.gap);
      drawCard(tile, x, ty2, layout.tileW);
      drawQuantity(tile.quantity, x, ty2, layout.tileW);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = COLORS.text;
      const nameSize = Math.max(13 * u, layout.tileW * 0.105);
      ctx.fillText(
        fitText(
          ctx,
          tile.name,
          layout.tileW + layout.gap * 0.6,
          nameSize,
          500,
          family,
          nameSize * 0.75,
        ),
        x + layout.tileW / 2,
        ty2 + layout.tileW * CARD_RATIO + 5 * u,
      );
    });
    y +=
      Math.ceil(section.tiles.length / layout.cols) *
      (layout.tileW * CARD_RATIO + layout.nameH + layout.gap);
  }

  return { missingImages: [...missing], tileWidth: layout.tileW };
}

function drawStats(
  ctx: CanvasRenderingContext2D,
  stats: ImageStats,
  x: number,
  y: number,
  w: number,
  h: number,
  u: number,
  family: string,
  stacked: boolean,
) {
  roundRect(ctx, x, y, w, h, 16 * u);
  ctx.fillStyle = COLORS.panel;
  ctx.fill();
  ctx.strokeStyle = COLORS.panelBorder;
  ctx.lineWidth = Math.max(1, u);
  ctx.stroke();

  const inner = 24 * u;
  const titleY = y + inner;
  const heading = (text: string, hx: number, extra?: string, extraRight?: number) => {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `600 ${20 * u}px ${family}`;
    ctx.fillStyle = COLORS.text;
    ctx.fillText(text, hx, titleY);
    if (extra && extraRight !== undefined) {
      ctx.textAlign = 'right';
      ctx.font = `400 ${18 * u}px ${family}`;
      ctx.fillStyle = COLORS.muted;
      ctx.fillText(extra, extraRight, titleY + 2 * u);
    }
  };

  // Curva de custo.
  const curveW = stacked ? w - 2 * inner : w * 0.46;
  const curveX = x + inner;
  const curveH = stacked ? h * 0.42 : h - 2 * inner;
  const avg =
    stats.average === null ? undefined : `Média ${stats.average.toFixed(1).replace('.', ',')}`;
  heading(`Curva de custo · ${stats.scope}`, curveX, avg, curveX + curveW);
  const max = Math.max(1, ...stats.curve.map((b) => b.count));
  const slot = curveW / stats.curve.length;
  const barTop = titleY + 58 * u;
  const barBottom = y + (stacked ? inner + curveH : h - inner) - 26 * u;
  stats.curve.forEach((b, i) => {
    const bx = curveX + i * slot + slot * 0.18;
    const bwid = slot * 0.64;
    const bh = b.count === 0 ? 0 : Math.max(3 * u, ((barBottom - barTop) * b.count) / max);
    ctx.fillStyle = COLORS.bar;
    if (bh > 0) {
      roundRect(ctx, bx, barBottom - bh, bwid, bh, 3 * u);
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.font = `600 ${16 * u}px ${family}`;
    ctx.fillStyle = COLORS.text;
    if (b.count > 0) ctx.fillText(String(b.count), bx + bwid / 2, barBottom - bh - 4 * u);
    ctx.textBaseline = 'top';
    ctx.font = `400 ${15 * u}px ${family}`;
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(b.label, bx + bwid / 2, barBottom + 6 * u);
  });

  // Elementos e tipos.
  const list = (
    title: string,
    items: ImageStats['elements'],
    lx: number,
    ly: number,
    lw: number,
    rows: number,
  ) => {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `600 ${20 * u}px ${family}`;
    ctx.fillStyle = COLORS.text;
    ctx.fillText(title, lx, ly);
    items.slice(0, rows).forEach((item, i) => {
      const iy = ly + 34 * u + i * 28 * u;
      ctx.font = `700 ${18 * u}px ${family}`;
      ctx.fillStyle = COLORS.text;
      ctx.textAlign = 'right';
      ctx.fillText(String(item.count), lx + 36 * u, iy);
      ctx.textAlign = 'left';
      ctx.fillStyle = COLORS.muted;
      ctx.fillText(fitText(ctx, item.label, lw - 48 * u, 18 * u, 400, family), lx + 48 * u, iy);
    });
  };
  if (stacked) {
    const ly = y + inner + curveH + 16 * u;
    const rows = Math.max(1, Math.floor((y + h - inner - ly - 34 * u) / (28 * u)));
    const half = (w - 2 * inner) / 2;
    list('Elementos', stats.elements, x + inner, ly, half, rows);
    list('Tipos', stats.types, x + inner + half, ly, half, rows);
  } else {
    const rows = Math.max(1, Math.floor((h - 2 * inner - 34 * u) / (28 * u)));
    const rest = w - inner - curveW - 2 * inner;
    list('Elementos', stats.elements, curveX + curveW + 2 * inner, titleY, rest / 2, rows);
    list('Tipos', stats.types, curveX + curveW + 2 * inner + rest / 2, titleY, rest / 2, rows);
  }
}
