'use client';

import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import horizon from '../../public/images/horizon.jpg';
import HorizonSky from '@/components/HorizonSky';
import { moveTo, RISE_MS } from '@/lib/horizon';
import { clamp, drawMeteor, makeMeteor, meteorGap, meteorHead, rand, smooth, type GameSettings, type Meteor, type SkySettings } from '@/lib/sky';
import { onRocksChange, readyRocks, rockProgress, warmAsteroids, type Rock } from '@/lib/asteroids/pool';
import styles from './AsteroidField.module.css';

/** Smaller rocks are worth more: they are harder to hit and don't stay as long. */
const TIERS = {
  small: { r: [13, 18], pts: 100, life: [2.4, 3.4], speed: [22, 40] },
  medium: { r: [24, 32], pts: 50, life: [3.6, 4.8], speed: [14, 26] },
  large: { r: [40, 54], pts: 20, life: [5, 6.5], speed: [7, 16] },
} as const;
type Tier = keyof typeof TIERS;
const BEST_KEY = 'asteroid-field-best';
const COMBO_WINDOW = 1.5;
const MAX_COMBO = 4;

interface Asteroid {
  tier: Tier;
  r: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  life: number;
  pts: number;
  rock: Rock;
  phase: number;
  dir: number;
  spin: number;
}

interface Props {
  sky: SkySettings;
  game: GameSettings;
}

export default function AsteroidField({ sky, game }: Props) {
  const router = useRouter();
  const rootRef = useRef<HTMLDivElement>(null);
  const horizonRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLCanvasElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const scoreRef = useRef<HTMLSpanElement>(null);
  const bestRef = useRef<HTMLSpanElement>(null);
  const msgRef = useRef<HTMLSpanElement>(null);
  const comboRef = useRef<HTMLSpanElement>(null);
  const playRef = useRef<HTMLButtonElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const resultScoreRef = useRef<HTMLSpanElement>(null);
  const resultBestRef = useRef<HTMLParagraphElement>(null);
  const leavingRef = useRef(false);
  const { maxAsteroids, roundSeconds, splitLarge } = game;
  const { shootingStarEvery, shootingStarSpeed, fireballShare } = sky;

  /** The rise in reverse: the horizon slides back up to where Home shows it, then Home loads. */
  const leave = () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    const root = rootRef.current;
    const hz = horizonRef.current;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!root || !hz || reduce) {
      router.push('/');
      return;
    }
    const cw = document.documentElement.clientWidth;
    hz.style.transform = moveTo(hz.getBoundingClientRect(), cw, 0, cw / 2);
    root.dataset.leaving = '';
    document.documentElement.dataset.rise = 'down';
    window.setTimeout(() => router.push('/'), RISE_MS);
  };

  useEffect(() => {
    router.prefetch('/');
  }, [router]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') leave();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // leave only reads refs and the router.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const field = fieldRef.current;
    const fx = field?.getContext('2d');
    if (!field || !fx) return;
    warmAsteroids();

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    let FW = 0;
    let FH = 0;
    let dpr = 1;
    let top = 100; // rocks stay below the score bar
    let stars: { x: number; y: number; r: number; a: number; w: number; p: number; c: string }[] = [];
    let rocks: Asteroid[] = [];
    let chips: { x: number; y: number; vx: number; vy: number; rot: number; vr: number; pts: number[][]; born: number; life: number; color: string }[] = [];
    let dust: { x: number; y: number; vx: number; vy: number; r0: number; grow: number; born: number; life: number }[] = [];
    let sparks: { x: number; y: number; vx: number; vy: number; born: number; life: number }[] = [];
    let flashes: { x: number; y: number; r: number; born: number }[] = [];
    let taps: { x: number; y: number; born: number }[] = [];
    let pops: { x: number; y: number; text: string; mult: number; born: number; small: boolean }[] = [];
    let meteors: Meteor[] = [];
    let state: 'idle' | 'playing' | 'over' = 'idle';
    let score = 0;
    let timeLeft = 0;
    let combo = 0;
    let lastHitAt = -9;
    let clock = 0;
    let nextRockAt = 0;
    let nextMeteorAt = 0;
    let best = 0;
    let optIn = false;
    let onScreen = true;
    let raf = 0;
    let last = 0;
    try {
      best = Number(localStorage.getItem(BEST_KEY)) || 0;
    } catch {}

    const fmt = (n: number) => n.toLocaleString('en');
    const hud = () => {
      if (scoreRef.current) scoreRef.current.textContent = fmt(score);
      if (bestRef.current) bestRef.current.textContent = fmt(best);
      const still = reduce.matches && !optIn;
      if (playRef.current) playRef.current.hidden = !still;
      const msg = msgRef.current;
      if (msg) {
        let text = state === 'over' ? 'Round over' : `Tap an asteroid to start a ${roundSeconds}-second round`;
        let timer = false;
        if (!readyRocks().length) text = `Rendering asteroids… ${Math.round(rockProgress() * 100)}%`;
        else if (still) text = 'Motion is reduced, so the game is paused.';
        else if (state === 'playing') {
          const s = Math.max(0, Math.ceil(timeLeft));
          text = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
          timer = true;
          msg.dataset.low = s <= 10 ? 'true' : 'false';
        }
        msg.textContent = text;
        msg.dataset.timer = String(timer);
      }
      if (comboRef.current) comboRef.current.textContent = state === 'playing' && combo > 1 ? `Combo ×${combo}` : '';
    };

    const addRock = (tier: Tier, x: number, y: number, vx: number, vy: number, life?: number, rock?: Rock) => {
      const pool = readyRocks();
      if (!pool.length) return;
      const T = TIERS[tier];
      rocks.push({
        tier,
        r: rand(T.r[0], T.r[1]),
        x,
        y,
        vx,
        vy,
        born: clock,
        life: life ?? rand(T.life[0], T.life[1]),
        pts: T.pts,
        rock: rock ?? pool[(Math.random() * pool.length) | 0],
        phase: rand(0, 11),
        dir: Math.random() < 0.5 ? 1 : -1,
        spin: rand(1.4, 3),
      });
    };

    const spawnRock = () => {
      const roll = Math.random();
      const tier: Tier = roll < 0.3 ? 'small' : roll < 0.7 ? 'medium' : 'large';
      const T = TIERS[tier];
      const rMax = T.r[1];
      let x = 0;
      let y = 0;
      let ok = false;
      for (let tries = 0; tries < 10 && !ok; tries++) {
        x = rand(rMax + 12, FW - rMax - 12);
        y = rand(top + 10 + rMax, FH * 0.76 - rMax);
        ok = rocks.every((o) => Math.hypot(o.x - x, o.y - y) > o.r + rMax + 14);
      }
      if (!ok) return;
      const sp = rand(T.speed[0], T.speed[1]);
      const a = rand(0, Math.PI * 2);
      addRock(tier, x, y, Math.cos(a) * sp, Math.sin(a) * sp);
    };

    const startRound = () => {
      state = 'playing';
      score = 0;
      combo = 0;
      timeLeft = roundSeconds;
      if (resultRef.current) resultRef.current.hidden = true;
    };

    const endRound = () => {
      state = 'over';
      combo = 0;
      const newBest = score > best;
      if (newBest) {
        best = score;
        try {
          localStorage.setItem(BEST_KEY, String(best));
        } catch {}
      }
      if (resultScoreRef.current) resultScoreRef.current.textContent = fmt(score);
      if (resultBestRef.current) {
        resultBestRef.current.textContent = newBest ? 'New best score' : `Best so far: ${fmt(best)}`;
        resultBestRef.current.dataset.best = String(newBest);
      }
      if (resultRef.current) resultRef.current.hidden = false;
      hud();
    };

    const blast = (a: Asteroid) => {
      if (state !== 'playing') startRound();
      combo = clock - lastHitAt < COMBO_WINDOW ? Math.min(MAX_COMBO, combo + 1) : 1;
      lastHitAt = clock;
      const gained = a.pts * combo;
      score += gained;
      pops.push({ x: a.x, y: a.y - a.r * 0.5, text: `+${gained}`, mult: combo, born: clock, small: a.tier === 'small' });
      flashes.push({ x: a.x, y: a.y, r: a.r * 1.6, born: clock });
      const n = 12 + Math.round(a.r * 0.6);
      for (let i = 0; i < n; i++) {
        const ang = rand(0, Math.PI * 2);
        const sp = rand(20, 120) * (a.tier === 'small' ? 1.2 : 1);
        const d = rand(0, a.r * 0.6);
        const sz = rand(1.2, 1 + a.r * 0.12);
        const corners = 3 + ((Math.random() * 3) | 0);
        const pts = Array.from({ length: corners }, (_, j) => {
          const t = (j / corners) * Math.PI * 2 + rand(-0.4, 0.4);
          return [Math.cos(t) * sz * rand(0.6, 1.1), Math.sin(t) * sz * rand(0.6, 1.1)];
        });
        // No drag on the chips: there is no air in space.
        chips.push({ x: a.x + Math.cos(ang) * d, y: a.y + Math.sin(ang) * d, vx: Math.cos(ang) * sp + a.vx, vy: Math.sin(ang) * sp + a.vy, rot: rand(0, 6.28), vr: rand(-5, 5), pts, born: clock, life: rand(0.9, 1.6), color: a.rock.chip });
      }
      for (let i = 0; i < 7; i++) {
        const ang = rand(0, Math.PI * 2);
        const sp = rand(8, 30);
        dust.push({ x: a.x + Math.cos(ang) * a.r * 0.3, y: a.y + Math.sin(ang) * a.r * 0.3, vx: Math.cos(ang) * sp + a.vx, vy: Math.sin(ang) * sp + a.vy, r0: a.r * rand(0.35, 0.6), grow: a.r * rand(0.8, 1.4), born: clock, life: rand(1.1, 1.8) });
      }
      for (let i = 0; i < 6 + a.r / 6; i++) {
        const ang = rand(0, Math.PI * 2);
        const sp = rand(80, 220);
        sparks.push({ x: a.x, y: a.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, born: clock, life: rand(0.25, 0.55) });
      }
      if (splitLarge && a.tier === 'large') {
        const ang = rand(0, Math.PI);
        for (const s of [1, -1]) {
          addRock('small', a.x + Math.cos(ang) * s * a.r * 0.45, a.y + Math.sin(ang) * s * a.r * 0.45, Math.cos(ang) * s * 50 + a.vx, Math.sin(ang) * s * 50 + a.vy, 3, a.rock);
        }
      }
      rocks.splice(rocks.indexOf(a), 1);
      hud();
    };

    const running = () => onScreen && !document.hidden && !leavingRef.current && (!reduce.matches || optIn);

    const onClick = (e: MouseEvent) => {
      if (!running()) return;
      const rect = field.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      for (let i = rocks.length - 1; i >= 0; i--) {
        const a = rocks[i];
        // Tap targets reach 10 px past the rock, for fingers.
        if (Math.hypot(a.x - x, a.y - y) < a.r + 10) {
          blast(a);
          return;
        }
      }
      combo = 0;
      hud();
      taps.push({ x, y, born: clock });
    };

    const tick = (dt: number) => {
      clock += dt;
      if (state === 'playing') {
        const before = Math.ceil(timeLeft);
        timeLeft -= dt;
        if (timeLeft <= 0) endRound();
        else if (Math.ceil(timeLeft) !== before) hud();
      }
      if (combo > 1 && clock - lastHitAt > COMBO_WINDOW) {
        combo = 1;
        hud();
      }
      if (clock >= nextRockAt) {
        if (rocks.length < maxAsteroids) spawnRock();
        nextRockAt = clock + rand(0.45, 1.2);
      }
      if (shootingStarEvery > 0) {
        if (!nextMeteorAt) nextMeteorAt = clock + 0.8;
        if (clock >= nextMeteorAt) {
          meteors.push(makeMeteor(FW, FH, clock, shootingStarSpeed, fireballShare, 0.02, 0.42));
          nextMeteorAt = clock + meteorGap(shootingStarEvery);
        }
      }
      const floor = FH * 0.8;
      for (const a of rocks) {
        a.x += a.vx * dt;
        a.y += a.vy * dt;
        a.phase += a.dir * a.spin * dt;
        const lastFrame = a.rock.frames.length - 1;
        if (a.phase > lastFrame) {
          a.phase = lastFrame;
          a.dir = -1;
        } else if (a.phase < 0) {
          a.phase = 0;
          a.dir = 1;
        }
        if (a.x < a.r || a.x > FW - a.r) {
          a.vx *= -1;
          a.x = clamp(a.x, a.r, FW - a.r);
        }
        if (a.y < top + a.r || a.y > floor - a.r) {
          a.vy *= -1;
          a.y = clamp(a.y, top + a.r, floor - a.r);
        }
      }
      const age = (o: { born: number }) => clock - o.born;
      rocks = rocks.filter((a) => age(a) < a.life);
      for (const c of chips) {
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.rot += c.vr * dt;
      }
      for (const p of dust) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      for (const s of sparks) {
        s.x += s.vx * dt;
        s.y += s.vy * dt;
      }
      chips = chips.filter((c) => age(c) < c.life);
      dust = dust.filter((p) => age(p) < p.life);
      sparks = sparks.filter((s) => age(s) < s.life);
      flashes = flashes.filter((f) => age(f) < 0.18);
      taps = taps.filter((t) => age(t) < 0.35);
      pops = pops.filter((p) => age(p) < 0.9);
      meteors = meteors.filter((m) => age(m) < m.dur);
    };

    const draw = (nowS: number) => {
      fx.setTransform(dpr, 0, 0, dpr, 0, 0);
      fx.clearRect(0, 0, FW, FH);
      for (const s of stars) {
        fx.fillStyle = `rgba(${s.c},${s.a * (0.65 + 0.35 * Math.sin(nowS * s.w + s.p))})`;
        fx.fillRect(s.x, s.y, s.r, s.r);
      }
      // Shooting stars behind everything else; they fade out above the glowing band.
      fx.globalCompositeOperation = 'lighter';
      for (const m of meteors) {
        const { p, x, y } = meteorHead(m, clock);
        drawMeteor(fx, m, x, y, p, 1 - smooth(0.6, 0.78, y / FH));
      }
      fx.globalCompositeOperation = 'source-over';
      for (const p of dust) {
        const k = (clock - p.born) / p.life;
        const r = p.r0 + p.grow * (1 - Math.pow(1 - k, 2));
        const g = fx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        g.addColorStop(0, `rgba(132,116,102,${0.32 * (1 - k)})`);
        g.addColorStop(1, 'rgba(132,116,102,0)');
        fx.fillStyle = g;
        fx.beginPath();
        fx.arc(p.x, p.y, r, 0, Math.PI * 2);
        fx.fill();
      }
      for (const a of rocks) {
        const t = clock - a.born;
        const inK = smooth(0, 0.3, t);
        const outK = smooth(a.life - 0.5, a.life, t);
        const D = a.r * 2.25 * (0.85 + 0.15 * inK) * (1 - 0.15 * outK);
        const frame = a.rock.frames[clamp(Math.round(a.phase), 0, a.rock.frames.length - 1)];
        fx.globalAlpha = inK * (1 - outK);
        fx.drawImage(frame, a.x - D / 2, a.y - D / 2, D, D);
      }
      fx.globalAlpha = 1;
      for (const c of chips) {
        const k = (clock - c.born) / c.life;
        fx.save();
        fx.globalAlpha = 1 - k * k;
        fx.translate(c.x, c.y);
        fx.rotate(c.rot);
        fx.fillStyle = c.color;
        fx.beginPath();
        c.pts.forEach(([px, py], i) => (i ? fx.lineTo(px, py) : fx.moveTo(px, py)));
        fx.closePath();
        fx.fill();
        fx.restore();
      }
      fx.globalCompositeOperation = 'lighter';
      for (const f of flashes) {
        const k = (clock - f.born) / 0.18;
        const g = fx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
        g.addColorStop(0, `rgba(255,244,220,${0.9 * (1 - k)})`);
        g.addColorStop(0.4, `rgba(255,170,90,${0.45 * (1 - k)})`);
        g.addColorStop(1, 'rgba(255,120,60,0)');
        fx.fillStyle = g;
        fx.beginPath();
        fx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        fx.fill();
      }
      for (const s of sparks) {
        const k = (clock - s.born) / s.life;
        fx.strokeStyle = `rgba(255,${Math.round(220 - k * 140)},${Math.round(120 - k * 90)},${1 - k})`;
        fx.lineWidth = 1.2;
        fx.beginPath();
        fx.moveTo(s.x, s.y);
        fx.lineTo(s.x - s.vx * 0.025, s.y - s.vy * 0.025);
        fx.stroke();
      }
      for (const t of taps) {
        const k = (clock - t.born) / 0.35;
        fx.strokeStyle = `rgba(201,191,178,${0.4 * (1 - k)})`;
        fx.lineWidth = 1;
        fx.beginPath();
        fx.arc(t.x, t.y, 3 + k * 14, 0, Math.PI * 2);
        fx.stroke();
      }
      fx.globalCompositeOperation = 'source-over';
      fx.textAlign = 'center';
      const mono = getComputedStyle(field).fontFamily;
      for (const p of pops) {
        const k = (clock - p.born) / 0.9;
        fx.globalAlpha = 1 - smooth(0.5, 1, k);
        fx.font = `500 ${p.small ? 17 : 14}px ${mono}`;
        fx.fillStyle = '#ede6da';
        fx.fillText(p.text, p.x, p.y - k * 34);
        if (p.mult > 1) {
          fx.font = `500 11px ${mono}`;
          fx.fillStyle = '#f2c230';
          fx.fillText(`×${p.mult}`, p.x, p.y - k * 34 + 15);
        }
      }
      fx.globalAlpha = 1;
    };

    const loop = (ts: number) => {
      raf = 0;
      const dt = Math.min(0.05, Math.max(0, (ts - last) / 1000));
      last = ts;
      tick(dt);
      draw(ts / 1000);
      if (running()) raf = requestAnimationFrame(loop);
    };
    const update = () => {
      if (running()) {
        if (!raf) {
          last = performance.now();
          raf = requestAnimationFrame(loop);
        }
      } else {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        draw(performance.now() / 1000);
      }
      hud();
    };

    const resize = () => {
      FW = Math.max(1, field.clientWidth);
      FH = Math.max(1, field.clientHeight);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      top = (hudRef.current?.offsetHeight ?? 92) + 8;
      field.width = Math.round(FW * dpr);
      field.height = Math.round(FH * dpr);
      stars = [];
      const n = Math.round((FW * FH) / 3600);
      for (let i = 0; i < n; i++) {
        const y = Math.pow(Math.random(), 1.3) * FH * 0.7;
        stars.push({ x: rand(0, FW), y, r: Math.random() < 0.07 ? 1.6 : rand(0.6, 1.1), a: rand(0.2, 0.7) * (1 - y / (FH * 0.75)), w: rand(0.5, 2), p: rand(0, 6.28), c: Math.random() < 0.3 ? '210,225,255' : '255,248,236' });
      }
      rocks = rocks.filter((a) => a.x < FW && a.y < FH);
      draw(performance.now() / 1000);
    };

    const ro = new ResizeObserver(resize);
    ro.observe(field);
    const io = new IntersectionObserver(([e]) => {
      onScreen = e.isIntersecting;
      update();
    });
    io.observe(field);
    const play = () => {
      optIn = true;
      update();
    };
    const playBtn = playRef.current;
    playBtn?.addEventListener('click', play);
    field.addEventListener('click', onClick);
    document.addEventListener('visibilitychange', update);
    reduce.addEventListener('change', update);
    const stopRocks = onRocksChange(hud);
    resize();
    update();

    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      playBtn?.removeEventListener('click', play);
      field.removeEventListener('click', onClick);
      document.removeEventListener('visibilitychange', update);
      reduce.removeEventListener('change', update);
      stopRocks();
    };
  }, [maxAsteroids, roundSeconds, splitLarge, shootingStarEvery, shootingStarSpeed, fireballShare]);

  return (
    <div className={styles.page} ref={rootRef}>
      <div className={styles.horizon} ref={horizonRef}>
        <Image src={horizon} alt="" priority sizes="max(100vw, 101svh)" />
        {sky.enabled && <HorizonSky settings={sky} shootingStars={false} />}
        <div className={styles.fade} aria-hidden="true" />
      </div>
      <div className={styles.night} aria-hidden="true" />

      <main id="main" className={styles.game}>
        <canvas ref={fieldRef} className={styles.field} aria-label="Asteroid field. Click or tap the asteroids." />
        <div className={styles.hud} ref={hudRef}>
          <div className={styles.side}>
            <button type="button" className={`mono ${styles.back}`} onClick={leave}>
              ← Home
            </button>
            <span className={`mono ${styles.label}`}>Score</span>
            <span className={styles.num} ref={scoreRef} aria-live="polite">
              0
            </span>
          </div>
          <div className={styles.mid}>
            <h1 className={styles.title}>Asteroid Field</h1>
            <span className={styles.msg} ref={msgRef}>
              Rendering asteroids…
            </span>
            <span className={`mono ${styles.combo}`} ref={comboRef} />
            <button type="button" className={`mono ${styles.play}`} ref={playRef} hidden>
              Play anyway
            </button>
          </div>
          <div className={`${styles.side} ${styles.right}`}>
            <span className={`mono ${styles.label}`}>Best</span>
            <span className={styles.num} ref={bestRef}>
              0
            </span>
          </div>
        </div>
        <div className={styles.result} ref={resultRef} hidden>
          <span className={`mono ${styles.label}`}>Round over</span>
          <span className={styles.big} ref={resultScoreRef}>
            0
          </span>
          <p ref={resultBestRef} />
          <p>Tap any asteroid to play again.</p>
        </div>
        <p className={`mono ${styles.legend}`}>
          <span>Small 100</span>
          <span>Medium 50</span>
          <span>Large 20, splits in two</span>
          <span>Quick hits multiply, up to ×{MAX_COMBO}</span>
        </p>
      </main>
    </div>
  );
}
