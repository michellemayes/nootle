import type { YearInReview } from "@/types";

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;

const MONTH_INITIALS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const MONTH_NAMES = new Intl.DateTimeFormat("en-US", { month: "long" });
const FONT = `-apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, system-ui, sans-serif`;
const VIOLET = "#a78bfa";
const WHITE = "#ffffff";
const MUTED = "rgba(237, 233, 254, 0.72)";

export interface CardStat {
  value: string;
  label: string;
}

/** The four numbers under the headline, skipping ones that would read as zero. */
export function cardStats(review: YearInReview): CardStat[] {
  const hours = Math.round(review.minutes / 60);
  const stats: CardStat[] = [
    hours >= 1
      ? { value: hours.toLocaleString("en-US"), label: hours === 1 ? "hour in meetings" : "hours in meetings" }
      : { value: String(review.minutes), label: "minutes in meetings" },
    { value: String(review.active_days), label: review.active_days === 1 ? "day with meetings" : "days with meetings" },
  ];
  if (review.action_items_done > 0) {
    stats.push({ value: review.action_items_done.toLocaleString("en-US"), label: "action items done" });
  }
  if (review.decisions > 0) {
    stats.push({ value: review.decisions.toLocaleString("en-US"), label: review.decisions === 1 ? "decision made" : "decisions made" });
  }
  return stats.slice(0, 4);
}

/** The short text posted with the card: the headline numbers and the link. */
export function shareCaption(review: YearInReview, link: string): string {
  const hours = Math.round(review.minutes / 60);
  const meetings = `${review.meetings.toLocaleString("en-US")} ${review.meetings === 1 ? "meeting" : "meetings"}`;
  const time = hours >= 1 ? `, ${hours.toLocaleString("en-US")} ${hours === 1 ? "hour" : "hours"}` : "";
  return `My ${review.year} in meetings: ${meetings}${time}. Notes by Nootle, no bot in the call. ${link}`;
}

/** The link printed on the card: the user's invite link when they have one, without the scheme. */
export function displayLink(url: string): string {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function sparkle(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -size);
  ctx.quadraticCurveTo(0, 0, size, 0);
  ctx.quadraticCurveTo(0, 0, 0, size);
  ctx.quadraticCurveTo(0, 0, -size, 0);
  ctx.quadraticCurveTo(0, 0, 0, -size);
  ctx.fill();
  ctx.restore();
}

function squiggle(ctx: CanvasRenderingContext2D, x: number, y: number, width: number) {
  ctx.save();
  ctx.strokeStyle = VIOLET;
  ctx.lineWidth = 10;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x, y);
  const step = 36;
  for (let i = 0; x + (i + 1) * step <= x + width; i++) {
    ctx.quadraticCurveTo(x + i * step + step / 2, y + (i % 2 ? 14 : -14), x + (i + 1) * step, y);
  }
  ctx.stroke();
  ctx.restore();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, maxWidth: number) {
  let s = size;
  ctx.font = `${weight} ${s}px ${FONT}`;
  while (ctx.measureText(text).width > maxWidth && s > 24) {
    s -= 4;
    ctx.font = `${weight} ${s}px ${FONT}`;
  }
  return s;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Draws the shareable "my year in meetings" card. Only totals go on it: no
 * meeting titles, people or labels, since the user's colleagues never agreed
 * to be posted.
 */
export async function drawYearCard(canvas: HTMLCanvasElement, review: YearInReview, link: string) {
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const W = CARD_WIDTH;
  const H = CARD_HEIGHT;
  const pad = 88;

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#1a0b33");
  bg.addColorStop(0.55, "#2e1065");
  bg.addColorStop(1, "#5b21b6");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  for (const [x, y, r, a] of [
    [W * 0.85, H * 0.12, 420, 0.45],
    [W * 0.1, H * 0.78, 380, 0.3],
  ] as const) {
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, `rgba(167, 139, 250, ${a})`);
    glow.addColorStop(1, "rgba(167, 139, 250, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  }

  sparkle(ctx, W - 150, 250, 26, "rgba(255,255,255,0.9)");
  sparkle(ctx, W - 100, 320, 12, VIOLET);
  sparkle(ctx, W - 210, 340, 9, "rgba(255,255,255,0.6)");

  const icon = await loadImage("/nootle-icon.svg");
  const iconSize = 64;
  if (icon) ctx.drawImage(icon, pad, pad, iconSize, iconSize);
  ctx.fillStyle = WHITE;
  ctx.textBaseline = "middle";
  ctx.font = `700 40px ${FONT}`;
  ctx.fillText("Nootle", pad + (icon ? iconSize + 20 : 0), pad + iconSize / 2 + 2);

  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = MUTED;
  ctx.font = `600 44px ${FONT}`;
  ctx.fillText(`My ${review.year} in meetings`, pad, 250);

  const big = review.meetings.toLocaleString("en-US");
  const bigSize = fitText(ctx, big, 800, 240, W - pad * 2 - 260);
  ctx.fillStyle = WHITE;
  ctx.font = `800 ${bigSize}px ${FONT}`;
  const baseline = 250 + bigSize * 0.92;
  ctx.fillText(big, pad - 8, baseline);
  const bigWidth = ctx.measureText(big).width;
  ctx.font = `700 56px ${FONT}`;
  ctx.fillText(review.meetings === 1 ? "meeting" : "meetings", pad + bigWidth + 18, baseline);
  squiggle(ctx, pad, baseline + 44, Math.min(bigWidth, 400));

  const stats = cardStats(review);
  const gridTop = 590;
  const gap = 20;
  const cellW = (W - pad * 2 - gap) / 2;
  const cellH = 132;
  stats.forEach((s, i) => {
    const x = pad + (i % 2) * (cellW + gap);
    const y = gridTop + Math.floor(i / 2) * (cellH + gap);
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    roundRect(ctx, x, y, cellW, cellH, 28);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = WHITE;
    fitText(ctx, s.value, 800, 64, cellW - 64);
    ctx.fillText(s.value, x + 32, y + 70);
    ctx.fillStyle = MUTED;
    ctx.font = `500 28px ${FONT}`;
    ctx.fillText(s.label, x + 32, y + 108);
  });

  const rows = Math.ceil(stats.length / 2);
  const barsTop = gridTop + rows * (cellH + gap) + 56;
  const max = Math.max(...review.months, 1);
  const busiest = review.months.indexOf(max);
  ctx.fillStyle = MUTED;
  ctx.font = `600 28px ${FONT}`;
  ctx.fillText(`Busiest: ${MONTH_NAMES.format(new Date(2000, busiest, 1))}`, pad, barsTop);
  const chartTop = barsTop + 28;
  const chartH = H - 210 - chartTop;
  const barGap = 14;
  const barW = (W - pad * 2 - barGap * 11) / 12;
  review.months.forEach((n, i) => {
    const x = pad + i * (barW + barGap);
    const h = Math.max(6, (n / max) * chartH);
    ctx.fillStyle = i === busiest ? VIOLET : "rgba(167, 139, 250, 0.35)";
    roundRect(ctx, x, chartTop + chartH - h, barW, h, 8);
    ctx.fill();
    ctx.fillStyle = "rgba(237, 233, 254, 0.55)";
    ctx.font = `600 22px ${FONT}`;
    ctx.textAlign = "center";
    ctx.fillText(MONTH_INITIALS[i], x + barW / 2, chartTop + chartH + 34);
    ctx.textAlign = "left";
  });

  ctx.fillStyle = "rgba(255,255,255,0.12)";
  ctx.fillRect(pad, H - 150, W - pad * 2, 2);
  ctx.fillStyle = WHITE;
  ctx.font = `700 34px ${FONT}`;
  fitText(ctx, displayLink(link), 700, 34, W / 2);
  ctx.fillText(displayLink(link), pad, H - 84);
  ctx.fillStyle = MUTED;
  ctx.font = `500 28px ${FONT}`;
  ctx.textAlign = "right";
  ctx.fillText("Free, open-source AI notes for Mac", W - pad, H - 86);
  ctx.textAlign = "left";
}

export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't draw the card"))), "image/png"),
  );
}
