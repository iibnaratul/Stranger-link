/**
 * "গল্প বানানো" (Story Builder) helpers & shareable PNG card exporter.
 * Zero usernames, zero IDs, zero timestamps — purely the anonymous story card.
 */

export const STORY_LINE_MAX_LEN = 140;

export const STORY_STARTERS_BN: readonly string[] = [
  'রাত ২:১৪ মিনিটে শেষ ফেরির হুইসেল নদীর ওপার থেকে ভেসে এলো।',
  'বৃষ্টির মধ্যে ছাদের কোণে একটা অচেনা কাগজের নৌকা এসে আটকে গেল।',
  'চা-এর দোকানে একজন অপরিচিত লোক আমার টেবিলে একটা পুরোনো চাবি রেখে গেল।',
  'সকালে উঠে দেখি শহরের সব ঘড়ি ঠিক ১০ মিনিট পেছনে চলছে।',
];

export function sanitizeStoryLine(raw: string): string {
  return (raw || '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, STORY_LINE_MAX_LEN);
}

export interface StoryLineEntry {
  text: string;
  by: 'self' | 'peer';
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [text];
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Renders the finished collaborative story onto a Warm Dark shareable PNG card.
 * Strictly NO usernames, IDs, or personal metadata anywhere on the image.
 */
export function renderStoryCardPngDataUrl(
  entries: StoryLineEntry[],
  subtitle = 'দুজন অচেনা মানুষের গল্প',
): string | null {
  if (typeof document === 'undefined') return null;
  const cleanEntries = entries
    .map((e) => ({ text: sanitizeStoryLine(e.text), by: e.by }))
    .filter((e) => e.text.length > 0);
  if (cleanEntries.length === 0) return null;

  const width = 1080;
  const padX = 72;
  const innerWidth = width - padX * 2;
  const bubbleMaxWidth = innerWidth * 0.78;
  const bubblePadX = 28;
  const bubblePadY = 20;
  const lineHeight = 42;
  const bubbleGap = 20;

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) return null;

  mctx.font = '500 28px "Hind Siliguri", system-ui, sans-serif';
  const measuredBlocks = cleanEntries.map((entry) => {
    const wrapped = wrapText(mctx, entry.text, bubbleMaxWidth - bubblePadX * 2);
    const height = wrapped.length * lineHeight + bubblePadY * 2;
    return { entry, wrapped, height };
  });

  const headerHeight = 164;
  const footerHeight = 128;
  const bodyHeight = measuredBlocks.reduce((acc, b) => acc + b.height + bubbleGap, 0);
  const totalHeight = Math.max(760, headerHeight + bodyHeight + footerHeight + 32);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Background (Warm Dark)
  const bg = ctx.createLinearGradient(0, 0, width, totalHeight);
  bg.addColorStop(0, '#12100E');
  bg.addColorStop(0.55, '#1B1815');
  bg.addColorStop(1, '#12100E');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, totalHeight);

  // Subtle amber outer border
  ctx.strokeStyle = 'rgba(245, 181, 68, 0.35)';
  ctx.lineWidth = 4;
  roundRectPath(ctx, 28, 28, width - 56, totalHeight - 56, 36);
  ctx.stroke();

  // Header
  ctx.fillStyle = '#F5B544';
  ctx.font = '700 40px "Hind Siliguri", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('গল্প বানানো', padX, 102);

  ctx.fillStyle = '#B8AEA2';
  ctx.font = '500 24px "Hind Siliguri", system-ui, sans-serif';
  ctx.fillText(subtitle, padX, 140);

  // Subtle divider
  ctx.strokeStyle = 'rgba(255, 245, 232, 0.08)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, headerHeight);
  ctx.lineTo(width - padX, headerHeight);
  ctx.stroke();

  // Story bubbles (anonymous alternating Voice A / Voice B)
  let y = headerHeight + 34;
  ctx.font = '500 28px "Hind Siliguri", system-ui, sans-serif';
  for (let i = 0; i < measuredBlocks.length; i++) {
    const block = measuredBlocks[i];
    const isRight = block.entry.by === 'self';
    const maxLineW = Math.max(...block.wrapped.map((ln) => ctx.measureText(ln).width), 120);
    const bubbleW = Math.min(bubbleMaxWidth, maxLineW + bubblePadX * 2);
    const bubbleX = isRight ? width - padX - bubbleW : padX;

    roundRectPath(ctx, bubbleX, y, bubbleW, block.height, 24);
    ctx.fillStyle = isRight ? 'rgba(245, 181, 68, 0.14)' : '#24201C';
    ctx.fill();
    ctx.strokeStyle = isRight ? 'rgba(245, 181, 68, 0.4)' : 'rgba(255, 245, 232, 0.1)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = isRight ? '#FFF3DE' : '#EFE8DF';
    for (let li = 0; li < block.wrapped.length; li++) {
      ctx.fillText(
        block.wrapped[li],
        bubbleX + bubblePadX,
        y + bubblePadY + 28 + li * lineHeight,
      );
    }

    y += block.height + bubbleGap;
  }

  // Footer branding (strictly no usernames or chat metadata)
  const footerY = totalHeight - 80;
  ctx.strokeStyle = 'rgba(255, 245, 232, 0.08)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, footerY - 36);
  ctx.lineTo(width - padX, footerY - 36);
  ctx.stroke();

  ctx.fillStyle = '#F5B544';
  ctx.font = '700 26px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('STRANGER//LINK', padX, footerY + 4);

  ctx.fillStyle = '#9D9388';
  ctx.font = '500 22px "Hind Siliguri", system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('কোনো নাম নেই · কোনো অ্যাকাউন্ট নেই', width - padX, footerY + 4);

  return canvas.toDataURL('image/png');
}

export function downloadStoryCardPng(dataUrl: string): void {
  if (typeof document === 'undefined' || !dataUrl) return;
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = 'stranger-link-story.png';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
