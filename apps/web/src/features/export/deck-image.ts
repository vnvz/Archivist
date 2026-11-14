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
  /** Informação extra no rótulo (ex.: pontos do sideboard). */
  readonly detail: string | null;
  readonly tiles: readonly ImageTile[];
}

export interface ImageCount {
  readonly label: string;
  readonly count: number;
  readonly note: string | null;
  /** Destaque visual (Floating Memory). */
  readonly highlight: boolean;
}

export interface ImageElement {
  /** Valor da API (ex.: `WATER`), usado para a cor. */
  readonly id: string;
  readonly label: string;
  readonly count: number;
  readonly percent: number;
}

/**
 * Painel no estilo dos sites de resultados competitivos: contagens do Main
 * Deck (Floating Memory e tipos) e elementos com %. A curva de custo é
 * secundária (linha compacta no título).
 */
export interface ImageStats {
  readonly scope: string;
  readonly total: number;
  readonly unknown: number;
  readonly counts: readonly ImageCount[];
  readonly elements: readonly ImageElement[];
  readonly curve: readonly { label: string; count: number }[];
  readonly average: number | null;
}

export interface DeckImageInput {
  readonly title: string;
  /** Champion de destaque e classe (ex.: "Silvie, Slime Sovereign · Tamer"). */
  readonly subtitle: string | null;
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

/** Cores por elemento (só visual; valores de `/option/search` → `element`). */
const ELEMENT_COLORS: Readonly<Record<string, string>> = {
  NORM: '#a3adb8',
  FIRE: '#e5583f',
  WATER: '#3f8fe0',
  WIND: '#46c27f',
  ARCANE: '#b36ad8',
  LUXEM: '#e9c44c',
  UMBRA: '#7b55c0',
  CRUX: '#c96a3c',
  EXALTED: '#f1e3b8',
  NEOS: '#4fd1d1',
  TERA: '#a88054',
  ASTRA: '#7084e0',
  EXIA: '#d86ea0',
};
const elementColor = (id: string) => ELEMENT_COLORS[id] ?? '#8090a0';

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
  const blockH = (input.subtitle ? 210 : 170) * u;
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
  if (input.subtitle) {
    ctx.fillStyle = COLORS.text;
    ctx.fillText(fitText(ctx, input.subtitle, textMax, 28 * u, 600, family), textX, ty);
    ty += 40 * u;
  }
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

  const headerBottom = headerY + Math.max(heroH, ty + (wide ? 84 : 40) * u - headerY);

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
    const statsH = Math.round((wide ? 380 : 226) * u);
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
    ctx.fillText(
      section.detail ? `${section.count} · ${section.detail}` : String(section.count),
      x0 + lw + 12 * u,
      y + layout.labelH / 2,
    );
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

  const inner = 22 * u;
  const left = x + inner;
  const right = x + w - inner;
  const top = y + inner;

  // Título: escopo à esquerda; curva de custo compacta (secundária) à direita.
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${18 * u}px ${family}`;
  ctx.fillStyle = COLORS.accent;
  const scope = `${stats.scope.toUpperCase()} · ${stats.total} CARTAS`;
  ctx.fillText(scope, left, top + 12 * u);
  const scopeW = ctx.measureText(scope).width;
  const curveInTitle = drawMiniCurve(
    ctx,
    stats,
    left + scopeW + 24 * u,
    top,
    right,
    26 * u,
    u,
    family,
  );

  const bodyTop = top + 42 * u;
  const bodyBottom = y + h - inner;
  // Sem espaço no título (16:9), a curva vai para a base do painel.
  const curveBelow = !curveInTitle && stacked;
  const legendBottom = curveBelow ? bodyBottom - 40 * u : bodyBottom;
  if (curveBelow) drawMiniCurve(ctx, stats, left, bodyBottom - 26 * u, right, 26 * u, u, family);

  // Contagens (Floating Memory + tipos): blocos de largura variável
  // ("37 Ally"), quebrando linha; o que não couber vira um bloco "+N".
  const countsW = stacked ? right - left : (right - left) * 0.5;
  const gap = 8 * u;
  const tileH = 48 * u;
  const tilePad = 12 * u;
  const maxRows = Math.max(
    1,
    Math.floor((bodyBottom - bodyTop - (stacked ? 100 * u : 0) + gap) / (tileH + gap)),
  );
  const rowsAvail = stacked ? Math.min(3, maxRows) : maxRows;
  const numberFont = `800 ${26 * u}px ${family}`;
  const labelFont = `500 ${15 * u}px ${family}`;
  const noteFont = `500 ${13 * u}px ${family}`;
  const measure = (item: ImageCount) => {
    ctx.font = numberFont;
    const numberW = ctx.measureText(String(item.count)).width;
    ctx.font = labelFont;
    let textW = ctx.measureText(item.label).width;
    if (item.note) {
      ctx.font = noteFont;
      textW = Math.max(textW, ctx.measureText(item.note).width);
    }
    return { numberW, width: Math.min(countsW, tilePad * 2 + numberW + 8 * u + textW) };
  };
  type Placed = { item: ImageCount; x: number; row: number; width: number; numberW: number };
  const layoutTiles = (items: readonly ImageCount[]): Placed[] | null => {
    const out: Placed[] = [];
    let cx = 0;
    let row = 0;
    for (const item of items) {
      const { width, numberW } = measure(item);
      if (cx > 0 && cx + width > countsW) {
        cx = 0;
        row += 1;
      }
      if (row >= rowsAvail) return null;
      out.push({ item, x: cx, row, width, numberW });
      cx += width + gap;
    }
    return out;
  };
  let placed = layoutTiles(stats.counts);
  for (let keep = stats.counts.length - 1; !placed && keep >= 0; keep--) {
    const rest = stats.counts.length - keep;
    placed = layoutTiles([
      ...stats.counts.slice(0, keep),
      {
        label: rest === 1 ? 'tipo não mostrado' : 'tipos não mostrados',
        count: rest,
        note: null,
        highlight: false,
      },
    ]);
  }
  placed ??= [];
  const rows = Math.max(1, (placed.at(-1)?.row ?? 0) + 1);
  for (const { item, x: px, row, width, numberW } of placed) {
    const tx = left + px;
    const ty = bodyTop + row * (tileH + gap);
    roundRect(ctx, tx, ty, width, tileH, 10 * u);
    ctx.fillStyle = item.highlight ? 'rgba(217,178,95,0.14)' : 'rgba(255,255,255,0.05)';
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = numberFont;
    ctx.fillStyle = item.highlight ? COLORS.accent : COLORS.text;
    ctx.fillText(String(item.count), tx + tilePad, ty + tileH / 2 + 1 * u);
    const textX = tx + tilePad + numberW + 8 * u;
    const textMax = tx + width - tilePad - textX;
    ctx.fillStyle = item.highlight ? COLORS.text : COLORS.muted;
    if (item.note) {
      ctx.fillText(fitText(ctx, item.label, textMax, 15 * u, 500, family), textX, ty + 17 * u);
      ctx.fillStyle = COLORS.muted;
      ctx.fillText(fitText(ctx, item.note, textMax, 13 * u, 500, family), textX, ty + 34 * u);
    } else {
      ctx.fillText(
        fitText(ctx, item.label, textMax, 15 * u, 500, family),
        textX,
        ty + tileH / 2 + 1 * u,
      );
    }
  }

  // Elementos: barra empilhada + legenda com contagem e %.
  const ex = stacked ? left : left + countsW + 24 * u;
  const ey = stacked ? bodyTop + rows * (tileH + gap) + 6 * u : bodyTop;
  const ew = right - ex;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `600 ${16 * u}px ${family}`;
  ctx.fillStyle = COLORS.text;
  ctx.fillText('Elementos', ex, ey);
  const barY = ey + 26 * u;
  const barH = 12 * u;
  const totalElements = stats.elements.reduce((s, e) => s + e.count, 0);
  if (totalElements > 0) {
    ctx.save();
    roundRect(ctx, ex, barY, ew, barH, barH / 2);
    ctx.clip();
    let bx = ex;
    for (const element of stats.elements) {
      const segment = (ew * element.count) / totalElements;
      ctx.fillStyle = elementColor(element.id);
      ctx.fillRect(bx, barY, segment, barH);
      bx += segment;
    }
    ctx.restore();
  }
  // Legenda: "● Nome  N · %" por elemento, em colunas se faltar altura; o que
  // não couber vira "+N outros".
  const lineH = 24 * u;
  const legendTop = barY + barH + 12 * u;
  const legendRows = Math.max(1, Math.floor((legendBottom - legendTop + 4 * u) / lineH));
  const legendCols = Math.max(1, Math.min(3, Math.ceil(stats.elements.length / legendRows)));
  const capacity = legendRows * legendCols;
  const overflow = stats.elements.length > capacity;
  const legend = overflow ? stats.elements.slice(0, capacity - 1) : stats.elements;
  const colW = ew / legendCols;
  const slot = (i: number) => ({
    lx: ex + Math.floor(i / legendRows) * colW,
    ly: legendTop + (i % legendRows) * lineH,
  });
  legend.forEach((element, i) => {
    const { lx, ly } = slot(i);
    ctx.fillStyle = elementColor(element.id);
    ctx.beginPath();
    ctx.arc(lx + 6 * u, ly + 9 * u, 6 * u, 0, Math.PI * 2);
    ctx.fill();
    const pct = `${element.percent.toFixed(element.percent < 10 ? 1 : 0).replace('.', ',')}%`;
    const numbers = `${element.count} · ${pct}`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.font = `500 ${15 * u}px ${family}`;
    const numbersW = ctx.measureText(numbers).width;
    const labelMax = colW - 18 * u - numbersW - 18 * u;
    ctx.fillStyle = COLORS.text;
    const label = fitText(ctx, element.label, labelMax, 15 * u, 600, family, 12 * u);
    ctx.fillText(label, lx + 18 * u, ly);
    const labelW = ctx.measureText(label).width;
    ctx.font = `500 ${15 * u}px ${family}`;
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(numbers, lx + 18 * u + labelW + 8 * u, ly);
  });
  if (overflow) {
    const { lx, ly } = slot(capacity - 1);
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.font = `500 ${15 * u}px ${family}`;
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(`+${stats.elements.length - legend.length} outros`, lx + 18 * u, ly);
  }
}

/** Curva de custo compacta (secundária): mini barras com rótulos e a média. */
function drawMiniCurve(
  ctx: CanvasRenderingContext2D,
  stats: ImageStats,
  minX: number,
  top: number,
  right: number,
  h: number,
  u: number,
  family: string,
): boolean {
  ctx.font = `500 ${15 * u}px ${family}`;
  const avg =
    stats.average === null ? 'Custo' : `Custo médio ${stats.average.toFixed(1).replace('.', ',')}`;
  const avgW = ctx.measureText(avg).width;
  const slot = 22 * u;
  const startX = right - stats.curve.length * slot;
  if (startX - avgW - 12 * u < minX) return false; // sem espaço aqui
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(avg, startX - 12 * u, top + h * 0.4);
  const max = Math.max(1, ...stats.curve.map((b) => b.count));
  const baseline = top + h * 0.62;
  stats.curve.forEach((b, i) => {
    const bx = startX + i * slot + slot * 0.2;
    const bw = slot * 0.6;
    const bh = b.count === 0 ? 1.5 * u : Math.max(3 * u, (h * 0.62 * b.count) / max);
    ctx.fillStyle = b.count === 0 ? 'rgba(255,255,255,0.15)' : COLORS.bar;
    ctx.fillRect(bx, baseline - bh, bw, bh);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `500 ${10 * u}px ${family}`;
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(b.label, bx + bw / 2, baseline + 2 * u);
  });
  return true;
}
