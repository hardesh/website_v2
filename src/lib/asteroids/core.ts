/**
 * Asteroid renderer for Asteroid Field.
 *
 * Each rock is a lumpy, cratered 3D body: a stretched sphere roughened with value noise, with a few large shallow
 * craters and many small sharp ones (sunken bowl, raised rim). It is ray-marched into a small sprite, lit by a sun
 * from the upper left (Lommel–Seeliger reflectance, the law used for airless bodies, blended with Lambert so craters
 * read clearly) plus a warm rim light from the sunset horizon below. Each rock is rendered at FRAMES angles across a
 * short turn, so on screen it turns in 3D under a fixed light.
 *
 * IMPORTANT: `asteroidCore` must stay completely self-contained (no imports, no references to anything outside its
 * body). pool.ts turns its source text into a Web Worker with `asteroidCore.toString()`.
 */

export interface RockShape {
  R: Float32Array;
  A: Float32Array;
  ax: number[];
  minAx: number;
  maxR: number;
  base: number[];
  Q: number[];
  spin: number[];
  /** CSS colour for the chips thrown off when this rock is blasted. */
  chip: string;
}

export interface AsteroidCore {
  /** Sprite size in px (square). */
  size: number;
  /** Angles rendered per rock. */
  frames: number;
  /** Number of different rocks. */
  models: number;
  makeModel(index: number): RockShape;
  /** RGBA pixels (size × size × 4) of rock `m` at angle `f`. */
  renderFrame(m: RockShape, f: number): Uint8ClampedArray;
}

export function asteroidCore(): AsteroidCore {
  const GW = 256;
  const GH = 128;
  const SPR = 160;
  const FRAMES = 12;
  const ARC = 0.75; // radians turned from the first angle to the last
  const MODELS = 8;

  const rand = (a: number, b: number) => a + Math.random() * (b - a);
  const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
  const norm3 = (v: number[]) => {
    const l = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const LIGHT = norm3([-0.62, -0.55, 0.56]); // sun from the upper left (screen y points down, z toward the viewer)
  const RIM = norm3([0.15, 0.8, -0.58]); // sunset glow from the horizon below and behind
  const SUN = [1.0, 0.94, 0.86];
  const RIMC = [1.0, 0.5, 0.22];
  const FILL = [0.07, 0.085, 0.12];

  const PERM = new Uint8Array(512);
  {
    const a = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    for (let i = 0; i < 512; i++) PERM[i] = a[i & 255];
  }

  function vnoise(x: number, y: number, z: number) {
    const X = Math.floor(x);
    const Y = Math.floor(y);
    const Z = Math.floor(z);
    const fx = x - X;
    const fy = y - Y;
    const fz = z - Z;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const w = fz * fz * (3 - 2 * fz);
    const xi = X & 255;
    const yi = Y & 255;
    const zi = Z & 255;
    const P = PERM;
    const a0 = P[xi] + yi;
    const a1 = P[xi + 1] + yi;
    const b00 = P[a0] + zi;
    const b01 = P[a0 + 1] + zi;
    const b10 = P[a1] + zi;
    const b11 = P[a1 + 1] + zi;
    const x00 = P[b00] + (P[b10] - P[b00]) * u;
    const x10 = P[b01] + (P[b11] - P[b01]) * u;
    const x01 = P[b00 + 1] + (P[b10 + 1] - P[b00 + 1]) * u;
    const x11 = P[b01 + 1] + (P[b11 + 1] - P[b01 + 1]) * u;
    const y0 = x00 + (x10 - x00) * v;
    const y1 = x01 + (x11 - x01) * v;
    return (y0 + (y1 - y0) * w) / 255;
  }

  function fbm(x: number, y: number, z: number, oct: number) {
    let s = 0;
    let a = 0.5;
    let f = 1;
    let n = 0;
    for (let i = 0; i < oct; i++) {
      s += a * vnoise(x * f, y * f, z * f);
      n += a;
      f *= 2.03;
      a *= 0.5;
    }
    return s / n;
  }

  function unit() {
    const z = rand(-1, 1);
    const t = rand(0, Math.PI * 2);
    const r = Math.sqrt(1 - z * z);
    return [r * Math.cos(t), z, r * Math.sin(t)];
  }

  function axisAngle(ax: number[], a: number) {
    const x = ax[0];
    const y = ax[1];
    const z = ax[2];
    const c = Math.cos(a);
    const s = Math.sin(a);
    const t = 1 - c;
    return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
  }

  function mul(a: number[], b: number[]) {
    const o = new Array<number>(9);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
    return o;
  }

  function makeModel(index: number): RockShape {
    const R = new Float32Array(GW * GH);
    const A = new Float32Array(GW * GH);
    const o1 = [rand(0, 99), rand(0, 99), rand(0, 99)];
    const o2 = [rand(0, 99), rand(0, 99), rand(0, 99)];
    const o3 = [rand(0, 99), rand(0, 99), rand(0, 99)];
    const rough = rand(0.14, 0.24);
    const craters: { d: number[]; a: number; depth: number }[] = [];
    const big = rand(2, 4) | 0;
    for (let i = 0; i < big; i++) {
      const a = rand(0.28, 0.45);
      craters.push({ d: unit(), a, depth: a * rand(0.14, 0.22) });
    }
    const small = rand(10, 20) | 0;
    for (let i = 0; i < small; i++) {
      const a = rand(0.06, 0.16);
      craters.push({ d: unit(), a, depth: a * rand(0.25, 0.4) });
    }
    let maxR = 0;
    for (let j = 0; j < GH; j++) {
      const lat = ((j + 0.5) / GH) * Math.PI - Math.PI / 2;
      const cl = Math.cos(lat);
      const sl = Math.sin(lat);
      for (let i = 0; i < GW; i++) {
        const lon = (i / GW) * Math.PI * 2 - Math.PI;
        const x = cl * Math.cos(lon);
        const y = sl;
        const z = cl * Math.sin(lon);
        let r = 1 + rough * (fbm(x * 1.2 + o1[0], y * 1.2 + o1[1], z * 1.2 + o1[2], 4) - 0.5) * 2.2 + 0.06 * (fbm(x * 4 + o2[0], y * 4 + o2[1], z * 4 + o2[2], 3) - 0.5) * 2;
        let alb = 0.62 + 0.7 * fbm(x * 5 + o3[0], y * 5 + o3[1], z * 5 + o3[2], 3);
        for (const c of craters) {
          const q = Math.acos(clamp(x * c.d[0] + y * c.d[1] + z * c.d[2], -1, 1)) / c.a;
          if (q < 1) {
            r -= c.depth * (1 - q * q);
            alb *= 0.93 + 0.07 * q;
          }
          if (q < 1.6) {
            const k = (q - 1) / 0.2;
            r += c.depth * 0.32 * Math.exp(-k * k);
          }
        }
        R[j * GW + i] = r;
        A[j * GW + i] = alb;
        if (r > maxR) maxR = r;
      }
    }
    const ax = [1, rand(0.62, 0.85), rand(0.52, 0.75)].sort(() => Math.random() - 0.5);
    // Alternate dark carbon-rich rocks (like C-type asteroids) and lighter, browner stony ones (like S-type).
    const base = index % 2 === 1 ? [rand(0.4, 0.44), rand(0.34, 0.37), rand(0.28, 0.31)] : [rand(0.25, 0.28), rand(0.24, 0.26), rand(0.23, 0.25)];
    const s0 = unit();
    const spin = norm3([s0[0], s0[1], s0[2] * 0.35]); // mostly turning in view, not toward the viewer
    const ch = (c: number, k: number) => Math.round(Math.sqrt(base[c] * k) * 255);
    return {
      R,
      A,
      ax,
      minAx: Math.min(ax[0], ax[1], ax[2]),
      maxR: maxR * Math.max(ax[0], ax[1], ax[2]),
      base,
      Q: axisAngle(unit(), rand(0, Math.PI * 2)),
      spin,
      chip: `rgb(${ch(0, 0.9)},${ch(1, 0.85)},${ch(2, 0.8)})`,
    };
  }

  function lookup(G: Float32Array, x: number, y: number, z: number) {
    const len = Math.sqrt(x * x + y * y + z * z) || 1e-6;
    const u = ((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * GW;
    const v = clamp(((Math.asin(clamp(y / len, -1, 1)) + Math.PI / 2) / Math.PI) * GH - 0.5, 0, GH - 1.001);
    const i0 = Math.floor(u);
    const fu = u - i0;
    const j0 = Math.floor(v);
    const fv = v - j0;
    const a = ((i0 % GW) + GW) % GW;
    const b = (a + 1) % GW;
    const r0 = j0 * GW;
    const r1 = r0 + GW;
    return (G[r0 + a] * (1 - fu) + G[r0 + b] * fu) * (1 - fv) + (G[r1 + a] * (1 - fu) + G[r1 + b] * fu) * fv;
  }

  function sdf(m: RockShape, x: number, y: number, z: number) {
    const qx = x / m.ax[0];
    const qy = y / m.ax[1];
    const qz = z / m.ax[2];
    return (Math.sqrt(qx * qx + qy * qy + qz * qz) - lookup(m.R, qx, qy, qz)) * m.minAx;
  }

  function renderFrame(m: RockShape, f: number) {
    const M = mul(axisAngle(m.spin, (f / (FRAMES - 1)) * ARC), m.Q); // object → view
    const Rb = m.maxR * 1.03;
    const k = Rb / (SPR * 0.48);
    const half = SPR / 2;
    const d = new Uint8ClampedArray(SPR * SPR * 4);
    const toObj = (x: number, y: number, z: number) => [M[0] * x + M[3] * y + M[6] * z, M[1] * x + M[4] * y + M[7] * z, M[2] * x + M[5] * y + M[8] * z];

    const shade = (o: number[], alpha: number, idx: number) => {
      const e = 0.012;
      let nx = sdf(m, o[0] + e, o[1], o[2]) - sdf(m, o[0] - e, o[1], o[2]);
      let ny = sdf(m, o[0], o[1] + e, o[2]) - sdf(m, o[0], o[1] - e, o[2]);
      let nz = sdf(m, o[0], o[1], o[2] + e) - sdf(m, o[0], o[1], o[2] - e);
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      // Normal in view space.
      const vx = M[0] * nx + M[1] * ny + M[2] * nz;
      const vy = M[3] * nx + M[4] * ny + M[5] * nz;
      const vz = M[6] * nx + M[7] * ny + M[8] * nz;
      const ci = vx * LIGHT[0] + vy * LIGHT[1] + vz * LIGHT[2];
      const ce = Math.max(0.04, vz);
      const ls = ci > 0 ? (ci / (ci + ce)) * 0.4 + ci * 0.95 : 0; // Lommel–Seeliger + Lambert
      const cr = Math.max(0, vx * RIM[0] + vy * RIM[1] + vz * RIM[2]);
      const rimK = cr * Math.pow(1 - ce, 1.5) * 0.9; // warm edge light from the horizon
      const qx = o[0] / m.ax[0];
      const qy = o[1] / m.ax[1];
      const qz = o[2] / m.ax[2];
      const grit = 0.88 + 0.24 * vnoise(qx * 30 + 50, qy * 30 + 50, qz * 30 + 50); // fine regolith texture
      const alb = lookup(m.A, qx, qy, qz) * grit;
      const sky = 0.5 - 0.5 * vy; // faint cool fill, stronger on top
      for (let c = 0; c < 3; c++) {
        let v = m.base[c] * alb * (SUN[c] * ls + FILL[c] * sky * 1.4) + m.base[c] * RIMC[c] * rimK * 1.4;
        v = 1 - Math.exp(-v * 1.5); // soft tone curve
        d[idx + c] = Math.round(Math.pow(v, 1 / 2.2) * 255);
      }
      d[idx + 3] = Math.round(alpha * 255);
    };

    for (let py = 0; py < SPR; py++) {
      const y = (py + 0.5 - half) * k;
      for (let px = 0; px < SPR; px++) {
        const x = (px + 0.5 - half) * k;
        const rr = x * x + y * y;
        if (rr >= Rb * Rb) continue;
        let z = Math.sqrt(Rb * Rb - rr);
        const zEnd = -z;
        let minF = 1e9;
        let minZ = z;
        let hit = false;
        let prevZ = z;
        for (let it = 0; it < 40 && z > zEnd; it++) {
          const o = toObj(x, y, z);
          const fd = sdf(m, o[0], o[1], o[2]);
          if (fd < minF) {
            minF = fd;
            minZ = z;
          }
          if (fd < 0.002) {
            // Overshot into the rock: bisect back to the surface so no cracks show.
            if (fd < -0.002) {
              let lo = z;
              let hi = prevZ;
              for (let b = 0; b < 6; b++) {
                const mid = (lo + hi) / 2;
                const om = toObj(x, y, mid);
                if (sdf(m, om[0], om[1], om[2]) < 0) lo = mid;
                else hi = mid;
              }
              z = hi;
            }
            hit = true;
            break;
          }
          prevZ = z;
          z -= Math.max(fd * 0.9, k * 0.35);
        }
        const idx = (py * SPR + px) * 4;
        if (hit) shade(toObj(x, y, z), 1, idx);
        else if (minF < k * 1.2) shade(toObj(x, y, minZ), clamp(1 - minF / (k * 1.2), 0, 1), idx); // soft silhouette edge
      }
    }
    return d;
  }

  return { size: SPR, frames: FRAMES, models: MODELS, makeModel, renderFrame };
}
