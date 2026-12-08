// Link-preview image for a profile (web): a 1200×630 "opened gatefold" with
// the person on the left and their Top 4 on the right. It's uploaded to
// avatars/{uid}/share-card.jpg and the worker uses it as og:image for /u/:username.
import { Platform } from 'react-native';

import { badge, drawCover, FONT, loadImage, logo, proxied, roundRect, wrapLines } from '@/lib/shareCard';
import { supabase } from '@/lib/supabase';
import { colors } from '@/theme';

const W = 1200;
const H = 630;
export const PROFILE_CARD_FILE = 'share-card.jpg';

export type ProfileCardSpec = {
  name: string;
  username: string;
  avatarUrl: string | null;
  covers: (string | null)[]; // positions 1-4
  label: string; // "Mi Top 4"
};

export async function renderProfileCard(spec: ProfileCardSpec): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  await (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready;
  const [avatar, ...covers] = await Promise.all([loadImage(spec.avatarUrl), ...spec.covers.map((c) => loadImage(proxied(c)))]);

  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, W * 0.7);
  glow.addColorStop(0, 'rgba(255,90,54,0.20)');
  glow.addColorStop(1, 'rgba(255,90,54,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // The sleeve: two panels with a spine crease in the middle.
  const PAD = 48;
  const spine = 520;
  ctx.fillStyle = colors.surface;
  roundRect(ctx, PAD, PAD, W - PAD * 2, H - PAD * 2, 22);
  ctx.fill();
  const crease = ctx.createLinearGradient(spine - 24, 0, spine + 24, 0);
  crease.addColorStop(0, 'rgba(0,0,0,0)');
  crease.addColorStop(0.5, 'rgba(0,0,0,0.45)');
  crease.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = crease;
  ctx.fillRect(spine - 24, PAD, 48, H - PAD * 2);

  // Left panel: the person.
  const lx = PAD + 48;
  const av = 150;
  const ay = PAD + 52;
  ctx.save();
  ctx.beginPath();
  ctx.arc(lx + av / 2, ay + av / 2, av / 2, 0, Math.PI * 2);
  ctx.clip();
  if (avatar) {
    ctx.drawImage(avatar, lx, ay, av, av);
  } else {
    ctx.fillStyle = colors.accent;
    ctx.fillRect(lx, ay, av, av);
    ctx.fillStyle = colors.accentText;
    ctx.font = `800 70px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((spec.name || spec.username).charAt(0).toUpperCase(), lx + av / 2, ay + av / 2 + 4);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
  ctx.restore();

  const textW = spine - 40 - lx;
  const measureAt = (font: string) => (s: string) => ((ctx.font = font), ctx.measureText(s).width);
  let y = ay + av + 62;
  const nameFont = `800 46px ${FONT}`;
  for (const line of wrapLines(measureAt(nameFont), spec.name || spec.username, textW, 2)) {
    ctx.font = nameFont;
    ctx.fillStyle = colors.text;
    ctx.fillText(line, lx, y);
    y += 54;
  }
  ctx.font = `500 30px ${FONT}`;
  ctx.fillStyle = colors.textMuted;
  ctx.fillText(wrapLines(measureAt(ctx.font), `@${spec.username}`, textW, 1)[0] ?? '', lx, y);

  logo(ctx, lx, H - PAD - 90, 42);
  ctx.font = `800 32px ${FONT}`;
  ctx.fillStyle = colors.text;
  ctx.fillText('Gatefold', lx + 58, H - PAD - 58);

  // Right panel: the Top 4 as a 2×2 grid.
  const gap = 14;
  const gridH = H - PAD * 2 - 96 - 36;
  const s = (gridH - gap) / 2;
  const gx = spine + (W - PAD - spine - (s * 2 + gap)) / 2;
  const gy = PAD + 96;
  ctx.font = `800 26px ${FONT}`;
  ctx.fillStyle = colors.accent;
  ctx.fillText(spec.label.toUpperCase(), gx, PAD + 70);
  for (let i = 0; i < 4; i++) {
    const cx = gx + (i % 2) * (s + gap);
    const cy = gy + Math.floor(i / 2) * (s + gap);
    drawCover(ctx, covers[i] ?? null, cx, cy, s);
    if (spec.covers[i]) badge(ctx, i + 1, cx, cy, s);
  }
  return canvas;
}

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/jpeg', 0.86));
}

/**
 * Keeps the owner's preview image in sync. Cheap when nothing changed: the
 * last drawn version is remembered per browser. Private profiles get no
 * image (the file is removed) so their Top 4 doesn't leak through a link.
 */
export async function syncProfileCard(userId: string, isPrivate: boolean, spec: ProfileCardSpec) {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  const path = `${userId}/${PROFILE_CARD_FILE}`;
  const key = `gf_card_${userId}`;
  const sig = JSON.stringify(isPrivate ? 'private' : spec);
  let last: string | null = null;
  try {
    last = localStorage.getItem(key);
  } catch {
    // storage unavailable: just redo it
  }
  if (last === sig) return;
  try {
    if (isPrivate) {
      await supabase.storage.from('avatars').remove([path]);
    } else {
      if (!spec.covers.some(Boolean)) return;
      const blob = await toJpeg(await renderProfileCard(spec));
      const { error } = await supabase.storage.from('avatars').upload(path, blob, { upsert: true, contentType: 'image/jpeg', cacheControl: '300' });
      if (error) return;
    }
    try {
      localStorage.setItem(key, sig);
    } catch {
      // ignore
    }
  } catch {
    // A preview image is a nice-to-have; never bother the person with it.
  }
}
