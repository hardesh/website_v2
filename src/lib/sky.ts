/** Small helpers shared by Home's moving sky and Asteroid Field. */

export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Settings for the moving sky; `sky` in site.config.ts. */
export interface SkySettings {
  enabled: boolean;
  starDensity: number;
  shootingStarEvery: number;
  shootingStarSpeed: number;
  fireballShare: number;
  glow: number;
  cityLights: boolean;
}

/** Settings for Asteroid Field; `game` in site.config.ts. */
export interface GameSettings {
  enabled: boolean;
  maxAsteroids: number;
  roundSeconds: number;
  splitLarge: boolean;
}

export interface Meteor {
  x0: number;
  y0: number;
  dx: number;
  dy: number;
  travel: number;
  dur: number;
  tail: number;
  width: number;
  big: boolean;
  born: number;
  lastX?: number;
  lastY?: number;
  lastA?: number;
}

/** Seconds until the next shooting star: random, but never much shorter or longer than the average. */
export const meteorGap = (every: number) => clamp(-Math.log(1 - Math.random()) * every, every * 0.6, every * 1.5);

/** A new shooting star in a w × h box, starting between `yFrom` and `yTo` (fractions of h). */
export function makeMeteor(w: number, h: number, now: number, speed: number, fireballShare: number, yFrom: number, yTo: number, forceBig?: boolean): Meteor {
  const big = forceBig ?? Math.random() < fireballShare;
  const dir = Math.random() < 0.5 ? 1 : -1;
  const ang = (rand(12, 36) * Math.PI) / 180;
  const u0 = dir > 0 ? rand(-0.05, 0.62) : rand(0.38, 1.05);
  return {
    x0: u0 * w,
    y0: rand(yFrom, yTo) * h,
    dx: Math.cos(ang) * dir,
    dy: Math.sin(ang),
    travel: rand(0.2, 0.4) * w * (big ? 1.4 : 1),
    dur: (rand(0.55, 1.05) * (big ? 1.35 : 1)) / Math.max(0.1, speed),
    tail: rand(80, 160) * (big ? 1.7 : 1) * Math.min(1.4, w / 1100 + 0.3),
    width: big ? 2 : rand(1, 1.4),
    big,
    born: now,
  };
}

/** Head position of a meteor at time `now`, and its progress p (0..1). */
export function meteorHead(m: Meteor, now: number) {
  const p = (now - m.born) / m.dur;
  const e = 1 - Math.pow(1 - clamp(p, 0, 1), 1.35);
  return { p, x: m.x0 + m.dx * m.travel * e, y: m.y0 + m.dy * m.travel * e };
}

/** Draws one meteor with its head at (hx, hy). `fade` (0..1) scales its brightness. Expects 'lighter' compositing. */
export function drawMeteor(ctx: CanvasRenderingContext2D, m: Meteor, hx: number, hy: number, p: number, fade: number) {
  const a = smooth(0, 0.12, p) * (1 - smooth(0.55, 1, p)) * fade * (m.big ? 1 : 0.85);
  if (a <= 0.002) return 0;
  const tl = m.tail * Math.min(1, 0.25 + p * 3);
  const tx = hx - m.dx * tl;
  const ty = hy - m.dy * tl;
  const grad = ctx.createLinearGradient(hx, hy, tx, ty);
  if (m.big) {
    grad.addColorStop(0, `rgba(255,246,225,${a})`);
    grad.addColorStop(0.25, `rgba(255,190,120,${a * 0.6})`);
    grad.addColorStop(1, 'rgba(255,140,80,0)');
  } else {
    grad.addColorStop(0, `rgba(255,250,238,${a})`);
    grad.addColorStop(0.3, `rgba(200,220,255,${a * 0.45})`);
    grad.addColorStop(1, 'rgba(160,200,255,0)');
  }
  ctx.strokeStyle = grad;
  ctx.lineWidth = m.width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(hx, hy);
  ctx.stroke();
  const hr = m.big ? 7 : 4;
  const hg = ctx.createRadialGradient(hx, hy, 0, hx, hy, hr);
  hg.addColorStop(0, `rgba(255,252,240,${a})`);
  hg.addColorStop(1, 'rgba(255,240,220,0)');
  ctx.fillStyle = hg;
  ctx.beginPath();
  ctx.arc(hx, hy, hr, 0, Math.PI * 2);
  ctx.fill();
  return a;
}
