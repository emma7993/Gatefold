// Share cards (web): draws a 1080×1350 image (Instagram 4:5) on a <canvas>
// for a collection, a Top 4 or a review. Covers go through the cover-image
// Edge Function so the canvas is not tainted by cross-origin images.
import { colors } from '@/theme';

export const CARD_W = 1080;
export const CARD_H = 1350;
const PAD = 72;
export const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

export type CardCover = { url: string | null; title?: string; artist?: string };

export type CardSpec =
  | { kind: 'collection'; kicker: string; title: string; subtitle: string; covers: CardCover[]; ranked: boolean; footer: string }
  | { kind: 'top4'; kicker: string; title: string; subtitle: string; covers: CardCover[]; footer: string }
  | { kind: 'review'; kicker: string; title: string; subtitle: string; cover: CardCover; rating: number | null; body: string; footer: string; byline?: string };

/** Size of a card: reviews are stories (9:16), the rest 4:5 posts. */
export function cardSize(kind: CardSpec['kind'], format: CardFormat = 'post') {
  return kind === 'review' || format === 'story' ? { w: STORY_W, h: STORY_H } : { w: CARD_W, h: CARD_H };
}

/** Post (4:5, feed) or story (9:16): in a story the background fills the whole screen. */
export type CardFormat = 'story' | 'post';
export const STORY_W = 1080;
export const STORY_H = 1920;

export function proxied(url: string | null) {
  if (!url) return null;
  const base = process.env.EXPO_PUBLIC_SUPABASE_URL;
  return base ? `${base}/functions/v1/cover-image?u=${encodeURIComponent(url)}` : url;
}

export function loadImage(src: string | null): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 8000);
    img.onload = () => (clearTimeout(timer), resolve(img));
    img.onerror = () => (clearTimeout(timer), resolve(null));
    img.src = src;
  });
}

/** Splits text into at most `max` lines that fit `width`; the last one gets "…". */
export function wrapLines(measure: (s: string) => number, text: string, width: number, max: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (measure(next) <= width || !line) {
      line = next;
      continue;
    }
    lines.push(line);
    line = words[i];
    if (lines.length === max) {
      line = '';
      // Text left over: ellipsize the last line.
      let last = lines[max - 1];
      while (last && measure(`${last}…`) > width) last = last.slice(0, -1).trimEnd();
      lines[max - 1] = `${last}…`;
      return lines;
    }
  }
  if (line) lines.push(line);
  // A single word wider than the line is cut.
  return lines.map((l) => {
    if (measure(l) <= width) return l;
    let s = l;
    while (s && measure(`${s}…`) > width) s = s.slice(0, -1);
    return `${s}…`;
  });
}

/** "★★★½" for a 1–10 rating. */
export function starText(value: number | null) {
  if (!value) return '';
  return '★'.repeat(Math.floor(value / 2)) + (value % 2 ? '½' : '');
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement | null, x: number, y: number, s: number) {
  ctx.save();
  roundRect(ctx, x, y, s, s, Math.max(6, s * 0.02));
  ctx.clip();
  if (img) {
    ctx.drawImage(img, x, y, s, s);
  } else {
    // Placeholder: a record.
    ctx.fillStyle = colors.surfaceAlt;
    ctx.fillRect(x, y, s, s);
    ctx.fillStyle = colors.vinyl;
    ctx.beginPath();
    ctx.arc(x + s / 2, y + s / 2, s * 0.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = colors.accent;
    ctx.beginPath();
    ctx.arc(x + s / 2, y + s / 2, s * 0.12, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 2;
  roundRect(ctx, x + 1, y + 1, s - 2, s - 2, Math.max(6, s * 0.02));
  ctx.stroke();
}

export function badge(ctx: CanvasRenderingContext2D, n: number, x: number, y: number, size: number) {
  const r = size * 0.11;
  ctx.fillStyle = colors.accent;
  ctx.beginPath();
  ctx.arc(x + r + 12, y + r + 12, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = colors.accentText;
  ctx.font = `800 ${Math.round(r * 1.1)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(n), x + r + 12, y + r + 13);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

/** Gatefold mark: a sleeve opening on a record. */
export function logo(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.fillStyle = colors.vinyl;
  ctx.beginPath();
  ctx.arc(x + s * 0.62, y + s / 2, s / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = colors.accent;
  ctx.beginPath();
  ctx.arc(x + s * 0.62, y + s / 2, s * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = colors.accent;
  roundRect(ctx, x, y, s * 0.62, s, 6);
  ctx.fill();
}

/** How a collection card looks: the full-bleed original, or the framed card with up to 9 or 4 covers. */
export type CardLayout = 'classic' | 'grid9' | 'grid4';
export const CARD_LAYOUTS: CardLayout[] = ['grid9', 'grid4', 'classic'];

export async function renderCard(spec: CardSpec, layout: CardLayout = 'grid9', format: CardFormat = 'post'): Promise<HTMLCanvasElement> {
  if (spec.kind === 'review') return renderReviewStory(spec);
  if (layout === 'classic') return format === 'story' ? renderPost(spec, { h: STORY_H, center: true }) : renderPost(spec);
  if (layout === 'grid4') return renderFramed({ ...spec, covers: spec.covers.slice(0, 4) }, format);
  return renderFramed(spec, format);
}

/**
 * Collections and Top 4: the card floats on a black-to-orange Gatefold
 * gradient, with rounded corners, and the brand sits outside it.
 */
async function renderFramed(spec: CardSpec, format: CardFormat = 'post'): Promise<HTMLCanvasElement> {
  const m = 36;
  const footerH = 120;
  const cw = CARD_W - m * 2;
  const ch = CARD_H - m - footerH;
  const H = format === 'story' ? STORY_H : CARD_H;
  // In a story the card and the brand under it sit in the middle of one
  // continuous gradient (no second background around the image).
  const top = format === 'story' ? Math.round((H - ch - footerH) / 2) : m;
  const inner = await renderPost(spec, { w: cw, h: ch, footer: false });
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  // Soft Gatefold glow: warm orange fading slowly into black.
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, CARD_W, H);
  const glow = ctx.createRadialGradient(CARD_W * 0.2, -H * 0.05, 0, CARD_W * 0.2, -H * 0.05, H * 1.05);
  glow.addColorStop(0, 'rgba(240,96,60,0.95)');
  glow.addColorStop(0.25, 'rgba(190,70,40,0.7)');
  glow.addColorStop(0.5, 'rgba(110,38,22,0.42)');
  glow.addColorStop(0.75, 'rgba(45,16,10,0.2)');
  glow.addColorStop(1, 'rgba(11,11,12,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_W, H);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = colors.bg;
  roundRect(ctx, m, top, cw, ch, 48);
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, m, top, cw, ch, 48);
  ctx.clip();
  ctx.drawImage(inner, m, top);
  ctx.restore();
  // Brand, outside the card.
  const fy = top + ch + 30;
  logo(ctx, m + 16, fy, 50);
  ctx.font = `800 38px ${FONT}`;
  ctx.fillStyle = colors.text;
  ctx.fillText('Gatefold', m + 84, fy + 40);
  ctx.font = `500 28px ${FONT}`;
  ctx.fillStyle = 'rgba(244,239,230,0.75)';
  ctx.textAlign = 'right';
  ctx.fillText(spec.footer, CARD_W - m - 16, fy + 38);
  ctx.textAlign = 'left';
  return canvas;
}

/** The post-size card (4:5): collections, Top 4 and the review card inside the story. */
async function renderPost(spec: CardSpec, opts: { w?: number; h?: number; footer?: boolean; center?: boolean } = {}): Promise<HTMLCanvasElement> {
  const CW = opts.w ?? CARD_W;
  const CH = opts.h ?? CARD_H;
  const withFooter = opts.footer ?? true;
  const canvas = document.createElement('canvas');
  canvas.width = CW;
  canvas.height = CH;
  const ctx = canvas.getContext('2d')!;
  await (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready;

  const covers = spec.kind === 'review' ? [spec.cover] : spec.covers;
  const images = await Promise.all(covers.map((c) => loadImage(proxied(c.url))));

  // Background with a warm glow from the first cover's corner.
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, CW, CH);
  const glow = ctx.createRadialGradient(CW, 0, 0, CW, 0, CW * 0.9);
  glow.addColorStop(0, 'rgba(255,90,54,0.22)');
  glow.addColorStop(1, 'rgba(255,90,54,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CW, CH);

  const inner = CW - PAD * 2;
  const measureAt = (font: string) => (s: string) => ((ctx.font = font), ctx.measureText(s).width);

  // Header.
  let y = PAD + 30;
  ctx.fillStyle = colors.accent;
  ctx.font = `800 30px ${FONT}`;
  ctx.fillText(spec.kicker.toUpperCase(), PAD, y);
  y += 24;
  const titleFont = `800 ${spec.kind === 'review' ? 64 : 76}px ${FONT}`;
  const titleLines = wrapLines(measureAt(titleFont), spec.title, inner, 2);
  ctx.font = titleFont;
  ctx.fillStyle = colors.text;
  for (const l of titleLines) {
    y += spec.kind === 'review' ? 72 : 84;
    ctx.fillText(l, PAD, y);
  }
  y += 52;
  ctx.font = `500 34px ${FONT}`;
  ctx.fillStyle = colors.textMuted;
  ctx.fillText(wrapLines(measureAt(ctx.font), spec.subtitle, inner, 1)[0] ?? '', PAD, y);
  y += 48;

  const footerTop = withFooter ? CH - PAD - 64 : CH - PAD + 30;
  const area = footerTop - 40 - y;

  if (spec.kind === 'review') {
    const s = Math.min(460, area - 330);
    drawCover(ctx, images[0], PAD, y, s);
    let ty = y + s + 70;
    if (spec.rating) {
      ctx.font = `700 56px ${FONT}`;
      ctx.fillStyle = colors.star;
      ctx.fillText(starText(spec.rating), PAD, ty);
      ty += 30;
    }
    const bodyFont = `400 38px ${FONT}`;
    const maxLines = Math.max(2, Math.floor((footerTop - 40 - ty) / 54));
    const lines = wrapLines(measureAt(bodyFont), `“${spec.body}”`, inner, maxLines);
    ctx.font = bodyFont;
    ctx.fillStyle = colors.text;
    for (const l of lines) {
      ty += 54;
      ctx.fillText(l, PAD, ty);
    }
  } else {
    const n = Math.max(1, images.length);
    const cols = n === 1 ? 1 : n <= 4 ? 2 : 3;
    const rows = Math.ceil(Math.min(n, cols * cols) / cols);
    const gap = 18;
    const s = Math.min((inner - gap * (cols - 1)) / cols, (area - gap * (rows - 1)) / rows);
    const gridW = s * cols + gap * (cols - 1);
    const x0 = PAD + (inner - gridW) / 2;
    const gridH = s * rows + gap * (rows - 1);
    const y0 = opts.center ? y + Math.max(0, (area - gridH) / 2) : y;
    images.slice(0, cols * cols).forEach((img, i) => {
      const cx = x0 + (i % cols) * (s + gap);
      const cy = y0 + Math.floor(i / cols) * (s + gap);
      drawCover(ctx, img, cx, cy, s);
      if (spec.kind === 'top4' || (spec.kind === 'collection' && spec.ranked)) badge(ctx, i + 1, cx, cy, s);
    });
  }

  // Footer.
  if (!withFooter) return canvas;
  logo(ctx, PAD, footerTop + 6, 52);
  ctx.font = `800 40px ${FONT}`;
  ctx.fillStyle = colors.text;
  ctx.fillText('Gatefold', PAD + 70, footerTop + 46);
  ctx.font = `500 28px ${FONT}`;
  ctx.fillStyle = colors.textMuted;
  ctx.textAlign = 'right';
  ctx.fillText(spec.footer, CW - PAD, footerTop + 44);
  ctx.textAlign = 'left';
  return canvas;
}

/** Cover stretched over the whole canvas and blurred (scaled down and back up: works in every browser). */
function blurredBackground(ctx: CanvasRenderingContext2D, img: HTMLImageElement | null, w: number, h: number) {
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, w, h);
  if (img) {
    // Like TIDAL: the whole cover fills the story (cropped at the sides) and
    // stays recognisable, only slightly softened. Going through a quarter-size
    // copy blurs it a little without the blocky look of a tiny thumbnail.
    const side = Math.min(img.width, img.height);
    const sw = side * (w / h);
    const soft = document.createElement('canvas');
    soft.width = Math.round(w / 4);
    soft.height = Math.round(h / 4);
    const sctx = soft.getContext('2d')!;
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(img, (img.width - sw) / 2, (img.height - side) / 2, sw, side, 0, 0, soft.width, soft.height);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(soft, 0, 0, w, h);
    ctx.restore();
  }
  // A light grey veil on top, darker towards the bottom (where the footer sits).
  const shade = ctx.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, 'rgba(20,20,22,0.28)');
  shade.addColorStop(0.5, 'rgba(10,10,12,0.38)');
  shade.addColorStop(0.8, 'rgba(0,0,0,0.62)');
  shade.addColorStop(1, 'rgba(0,0,0,0.82)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Review as an Instagram story: the cover fills the background (like TIDAL)
 * and the original review card floats in the middle.
 */
async function renderReviewStory(spec: Extract<CardSpec, { kind: 'review' }>): Promise<HTMLCanvasElement> {
  const W = STORY_W;
  const H = STORY_H;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const [img, card] = await Promise.all([loadImage(proxied(spec.cover.url)), renderPost(spec)]);
  blurredBackground(ctx, img, W, H);

  const cw = 900;
  const ch = Math.round((cw * CARD_H) / CARD_W);
  const cx = (W - cw) / 2;
  const cy = Math.round((H - ch) / 2);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 24;
  ctx.fillStyle = colors.bg;
  roundRect(ctx, cx, cy, cw, ch, 36);
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, cx, cy, cw, ch, 36);
  ctx.clip();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(card, cx, cy, cw, ch);
  ctx.restore();
  return canvas;
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/png'));
}

/** Native share sheet with the image when the browser allows it; otherwise download. */
export async function shareOrDownload(blob: Blob, filename: string, text: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], filename, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], text });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
    }
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}

export function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/** Public address of a page, for sharing. */
export function publicUrl(path: string) {
  // Shared links always point at the public domain (local dev keeps its own).
  const local = typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(window.location?.hostname ?? '');
  const origin = local ? window.location.origin : process.env.EXPO_PUBLIC_SITE_URL || 'https://gatefoldapp.app';
  return `${origin}${path}`;
}
