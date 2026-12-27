import { formatIsraelShortDate } from '../../shared/israelTime';
import { getDailyRank } from '../../shared/gameLogic';

export interface StoryImageParams {
  appName: string;
  gameDate: string;
  score: number;
  correctCount: number;
  results: Array<{ isCorrect?: boolean; hint?: string }>;
  lang?: 'he' | 'en';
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
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Generates a 1080x1920 (9:16) Instagram Story PNG containing the full
 * 4x5 (20-cell) emoji-equivalent grid without exposing any questions or answers.
 */
export async function generateStoryImageBlob(params: StoryImageParams): Promise<Blob> {
  const { appName, gameDate, score, correctCount, results, lang = 'he' } = params;
  const isEn = lang === 'en';
  const usedHints = results.filter((q) => Boolean(q.hint)).length;
  const width = 1080;
  const height = 1920;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  // Background gradient matching brand identity
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#0E6BA8');
  bg.addColorStop(0.55, '#0B5384');
  bg.addColorStop(1, '#083B5E');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle decorative circles
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.beginPath();
  ctx.arc(160, 260, 260, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(940, 1660, 320, 0, Math.PI * 2);
  ctx.fill();

  // Central card
  const cardX = 86;
  const cardY = 230;
  const cardW = width - cardX * 2;
  const cardH = 1440;
  ctx.fillStyle = '#FAF8F3';
  roundRect(ctx, cardX, cardY, cardW, cardH, 54);
  ctx.fill();

  ctx.direction = isEn ? 'ltr' : 'rtl';
  ctx.textAlign = 'center';

  // Badge pill
  const pillW = 300;
  const pillH = 68;
  ctx.fillStyle = '#E6F2FA';
  roundRect(ctx, (width - pillW) / 2, cardY + 72, pillW, pillH, 34);
  ctx.fill();
  ctx.fillStyle = '#0E6BA8';
  ctx.font = '700 32px -apple-system, "Segoe UI", Arial, sans-serif';
  ctx.fillText(isEn ? 'DAILY TRIVIA' : 'טריוויה יומית', width / 2, cardY + 118);

  // Title
  ctx.fillStyle = '#182433';
  ctx.font = '900 92px -apple-system, "Segoe UI", Arial, sans-serif';
  ctx.fillText(isEn ? '100 a Day' : appName, width / 2, cardY + 250);

  // Date
  ctx.fillStyle = '#526275';
  ctx.font = '600 42px -apple-system, "Segoe UI", Arial, sans-serif';
  ctx.fillText(formatIsraelShortDate(gameDate), width / 2, cardY + 320);

  // 4x5 Result grid (20 cells)
  const cols = 5;
  const rows = 4;
  const cellSize = 118;
  const gap = 24;
  const gridW = cols * cellSize + (cols - 1) * gap;
  const gridStartX = (width - gridW) / 2;
  const gridStartY = cardY + 410;

  for (let i = 0; i < 20; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const x = gridStartX + col * (cellSize + gap);
    const y = gridStartY + row * (cellSize + gap);
    const item = results[i];
    const color = !item?.isCorrect ? '#E03131' : item?.hint ? '#F08C00' : '#2F9E44';
    ctx.fillStyle = color;
    roundRect(ctx, x, y, cellSize, cellSize, 24);
    ctx.fill();

    // Inner subtle highlight
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    roundRect(ctx, x + 10, y + 10, cellSize - 20, 26, 12);
    ctx.fill();
  }

  // Score & daily rank
  const rank = getDailyRank(score, usedHints, lang);
  const scoreY = gridStartY + rows * cellSize + (rows - 1) * gap + 128;
  ctx.fillStyle = '#0E6BA8';
  ctx.font = '900 108px -apple-system, "Segoe UI", Arial, sans-serif';
  ctx.fillText(`${score}/100`, width / 2, scoreY);

  ctx.fillStyle = '#182433';
  ctx.font = '800 44px -apple-system, "Segoe UI", Arial, sans-serif';
  ctx.fillText(rank.title, width / 2, scoreY + 58);

  // Sub-stats
  ctx.fillStyle = '#526275';
  ctx.font = '700 34px -apple-system, "Segoe UI", Arial, sans-serif';
  ctx.fillText(
    isEn
      ? `${correctCount}/20 correct  |  ${usedHints} hints`
      : `${correctCount}/20 נכונות  |  ${usedHints} רמזים`,
    width / 2,
    scoreY + 114,
  );

  // CTA pill
  const ctaY = scoreY + 162;
  ctx.fillStyle = '#0E6BA8';
  roundRect(ctx, width / 2 - 250, ctaY, 500, 92, 46);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 44px -apple-system, "Segoe UI", Arial, sans-serif';
  ctx.fillText(isEn ? 'Who can beat me?' : 'מי מנצח אותי?', width / 2, ctaY + 61);

  // Domain footer
  ctx.direction = 'ltr';
  ctx.fillStyle = '#526275';
  ctx.font = '600 28px -apple-system, "Segoe UI", Arial, sans-serif';
  ctx.fillText('meah-bayom.connection-lab-il.workers.dev', width / 2, cardY + cardH - 58);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to render PNG'));
    }, 'image/png');
  });
}

export async function shareOrDownloadStoryImage(blob: Blob, filename: string, title: string): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], filename, { type: 'image/png' });
  if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return 'shared';
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return 'shared';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
}
