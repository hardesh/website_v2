'use client';

import { useEffect, useRef } from 'react';
import { limb } from '@/lib/horizon';
import { clamp, drawMeteor, makeMeteor, meteorGap, meteorHead, rand, smooth, type Meteor, type SkySettings } from '@/lib/sky';
import styles from './HorizonSky.module.css';

/** Stars live in the top 42% of the photo; below that the sky is too bright for them. */
const STAR_CEIL = 0.42;

interface Props {
  settings: SkySettings;
  /** Off on Asteroid Field, which draws its own shooting stars above the darkened sky. */
  shootingStars?: boolean;
}

/**
 * A transparent canvas over the horizon photo that adds light: twinkling stars, shooting stars, a slow glow
 * along the Earth's edge and city lights on the night side. It fills its parent, which must be the photo's box.
 * Draws a still frame with reduced motion, and stops whenever it is off screen or the tab is hidden.
 */
export default function HorizonSky({ settings, shootingStars = true }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { starDensity, shootingStarEvery, shootingStarSpeed, fireballShare, glow, cityLights } = settings;

  useEffect(() => {
    const canvas = ref.current;
    const box = canvas?.parentElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !box || !ctx) return;

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const meteorsOn = shootingStars && shootingStarEvery > 0;
    let W = 0;
    let H = 0;
    // Where the visible part of the photo starts, as a fraction of its height. 0 on Home; lower in a band that crops it.
    let vTop = 0;
    let vBottom = 1;
    let stars: { x: number; y: number; r: number; a: number; w: number; p: number; c: string }[] = [];
    let lights: { x: number; y: number; r: number; a: number; w: number; p: number; drop: boolean }[] = [];
    let glowCv: HTMLCanvasElement | null = null;
    let glowWork: HTMLCanvasElement | null = null;
    let meteors: Meteor[] = [];
    let trains: { x1: number; y1: number; x2: number; y2: number; a: number; born: number }[] = [];
    let nextMeteorAt = 0;
    let raf = 0;
    let onScreen = true;

    const build = () => {
      // Layout size, so a CSS transform on the photo (the rise) doesn't change the drawing.
      W = Math.max(1, box.offsetWidth);
      H = Math.max(1, box.offsetHeight);
      const clip = box.offsetParent as HTMLElement | null;
      vTop = clip && box.offsetTop < 0 ? clamp(-box.offsetTop / H, 0, 0.3) : 0;
      vBottom = clip ? clamp((clip.clientHeight - box.offsetTop) / H, vTop + 0.1, 1) : 1;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const tints = ['255,250,240', '220,232,255', '255,236,214', '255,255,255'];
      stars = [];
      const n = Math.round((260 * starDensity * (W * H)) / (1600 * 1085));
      for (let i = 0; i < n; i++) {
        const d = Math.pow(Math.random(), 1.5) * STAR_CEIL;
        const v = vTop + d;
        const vis = Math.pow(clamp(1 - d / STAR_CEIL, 0, 1), 1.3) * (1 - smooth(0.36, 0.46, v));
        const big = Math.random() < 0.06;
        stars.push({
          x: Math.random() * W,
          y: v * H,
          r: big ? rand(0.9, 1.5) : rand(0.35, 0.85),
          a: vis * (big ? rand(0.75, 1) : rand(0.3, 0.75)),
          w: rand(0.6, 2.1),
          p: rand(0, Math.PI * 2),
          c: tints[(Math.random() * tints.length) | 0],
        });
      }

      lights = [];
      if (cityLights) {
        const put = (u: number, v: number, base: number) => {
          if (u < 0 || u > 1) return;
          const below = v - limb(u);
          if (below < 0.035) return;
          const persp = smooth(0.03, 0.3, below);
          lights.push({ x: u * W, y: v * H, r: 0.35 + persp * 0.65, a: base * (0.45 + persp * 0.55), w: rand(0.5, 1.6), p: rand(0, 6.28), drop: Math.random() < 0.15 });
        };
        const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
        for (let c = 0; c < 8; c++) {
          const cu = rand(0.05, 0.95);
          const cv = limb(cu) + rand(0.05, 0.26);
          const count = rand(5, 16) | 0;
          for (let i = 0; i < count; i++) put(cu + gauss() * 0.012, cv + gauss() * 0.004 * (1 + (cv - 0.55) * 6), rand(0.35, 0.8));
        }
        for (let i = 0; i < 24; i++) {
          const u = Math.random();
          put(u, limb(u) + rand(0.04, 0.3), rand(0.15, 0.45));
        }
      }

      glowCv = null;
      glowWork = null;
      if (glow > 0) {
        // A warm band hugging the edge, drawn once at half size. Each frame a copy is masked with a moving swell.
        const gw = Math.max(2, Math.round(W / 2));
        const gh = Math.max(2, Math.round(H / 2));
        glowCv = document.createElement('canvas');
        glowCv.width = gw;
        glowCv.height = gh;
        const g = glowCv.getContext('2d');
        if (g) {
          const s = 0.028 * gh;
          for (let x = 0; x < gw; x++) {
            const cy = limb(x / gw) * gh;
            const grad = g.createLinearGradient(0, cy - s * 3.2, 0, cy + s * 0.5);
            grad.addColorStop(0, 'rgba(255,170,90,0)');
            grad.addColorStop(0.45, 'rgba(255,150,80,0.35)');
            grad.addColorStop(0.8, 'rgba(255,95,45,0.85)');
            grad.addColorStop(0.9, 'rgba(255,80,40,0.7)');
            grad.addColorStop(1, 'rgba(255,70,40,0)');
            g.fillStyle = grad;
            g.fillRect(x, cy - s * 3.2, 1, s * 3.7);
          }
        }
        glowWork = document.createElement('canvas');
        glowWork.width = gw;
        glowWork.height = gh;
      }
      meteors = [];
      trains = [];
    };

    const draw = (nowMs: number) => {
      const now = nowMs / 1000;
      const still = reduce.matches;
      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';

      const gw = glowWork?.getContext('2d');
      if (glowCv && glowWork && gw) {
        // Brightens and dims every 16 s, while a swell of light rolls along the band every 25 s.
        const breath = still ? 0.8 : 0.62 + 0.38 * Math.sin((now * 2 * Math.PI) / 16);
        gw.globalCompositeOperation = 'copy';
        gw.drawImage(glowCv, 0, 0);
        gw.globalCompositeOperation = 'destination-in';
        const mask = gw.createLinearGradient(0, 0, glowWork.width, 0);
        for (let i = 0; i <= 16; i++) {
          const u = i / 16;
          const swell = still ? 0.75 : 0.55 + 0.45 * Math.sin(u * Math.PI * 2.2 - (now * 2 * Math.PI) / 25 + Math.sin(now * 0.05) * 1.5);
          mask.addColorStop(u, `rgba(0,0,0,${swell})`);
        }
        gw.fillStyle = mask;
        gw.fillRect(0, 0, glowWork.width, glowWork.height);
        ctx.globalAlpha = clamp(glow * 0.42 * breath, 0, 1);
        ctx.drawImage(glowWork, 0, 0, W, H);
        ctx.globalAlpha = 1;
      }

      for (const s of stars) {
        ctx.fillStyle = `rgba(${s.c},${s.a * (still ? 0.85 : 0.62 + 0.38 * Math.sin(now * s.w + s.p))})`;
        if (s.r < 0.9) ctx.fillRect(s.x - s.r, s.y - s.r, s.r * 2, s.r * 2);
        else {
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      for (const l of lights) {
        let f = still ? 0.8 : 0.7 + 0.3 * Math.sin(now * l.w * 0.6 + l.p);
        if (!still && l.drop && Math.sin(now * 0.31 + l.p * 3) > 0.92) f *= 0.15;
        ctx.fillStyle = `rgba(255,194,122,${l.a * f})`;
        ctx.beginPath();
        ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!still && meteorsOn) {
        if (!nextMeteorAt) nextMeteorAt = now + 0.9;
        if (now >= nextMeteorAt) {
          meteors.push(makeMeteor(W, H, now, shootingStarSpeed, fireballShare, vTop + 0.02, Math.min(vTop + 0.24, vBottom - 0.07)));
          nextMeteorAt = now + meteorGap(shootingStarEvery);
        }
        // Fireballs leave a faint trail that lingers after the head burns out.
        trains = trains.filter((t) => {
          const k = 1 - (now - t.born) / 1.6;
          if (k <= 0) return false;
          const g = ctx.createLinearGradient(t.x1, t.y1, t.x2, t.y2);
          g.addColorStop(0, 'rgba(255,190,140,0)');
          g.addColorStop(0.7, `rgba(255,200,160,${0.2 * k * t.a})`);
          g.addColorStop(1, 'rgba(255,200,160,0)');
          ctx.strokeStyle = g;
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(t.x1, t.y1);
          ctx.lineTo(t.x2, t.y2);
          ctx.stroke();
          return true;
        });
        meteors = meteors.filter((m) => {
          const { p, x, y } = meteorHead(m, now);
          if (p >= 1) {
            if (m.big && m.lastX != null && m.lastY != null) trains.push({ x1: m.x0, y1: m.y0, x2: m.lastX, y2: m.lastY, a: Math.max(0.4, m.lastA ?? 0), born: now });
            return false;
          }
          // Fade out entering the bright sky, and never cross the Earth's edge.
          const v = y / H;
          const u = x / W;
          const fade = (1 - smooth(vTop + 0.26, vTop + 0.44, v)) * (1 - smooth(limb(u) - 0.1, limb(u) - 0.045, v));
          const a = drawMeteor(ctx, m, x, y, p, fade);
          if (a > 0) {
            m.lastX = x;
            m.lastY = y;
            m.lastA = a;
          }
          return true;
        });
      }
      ctx.globalCompositeOperation = 'source-over';
    };

    const running = () => onScreen && !document.hidden && !reduce.matches;
    const loop = (ts: number) => {
      raf = 0;
      draw(ts);
      if (running()) raf = requestAnimationFrame(loop);
    };
    const update = () => {
      if (running()) {
        if (!raf) raf = requestAnimationFrame(loop);
      } else {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        draw(performance.now());
      }
    };

    const resize = new ResizeObserver(() => {
      build();
      draw(performance.now());
    });
    resize.observe(box);
    // In a cropped band the photo can keep its size while the crop moves, so watch the frame as well.
    if (box.offsetParent) resize.observe(box.offsetParent);
    const io = new IntersectionObserver(([e]) => {
      onScreen = e.isIntersecting;
      update();
    });
    io.observe(box);
    document.addEventListener('visibilitychange', update);
    reduce.addEventListener('change', update);
    build();
    update();

    return () => {
      if (raf) cancelAnimationFrame(raf);
      resize.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', update);
      reduce.removeEventListener('change', update);
    };
  }, [starDensity, shootingStarEvery, shootingStarSpeed, fireballShare, glow, cityLights, shootingStars]);

  return <canvas ref={ref} className={styles.sky} aria-hidden="true" />;
}
