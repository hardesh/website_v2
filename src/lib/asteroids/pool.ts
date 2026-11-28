import { asteroidCore } from './core';

/** One rendered rock: its sprite at each angle, and the colour of its chips. */
export interface Rock {
  frames: HTMLCanvasElement[];
  chip: string;
}

/*
 * Rendering all rocks takes 1–3 s of CPU, so it runs once per visit in a Web Worker built from asteroidCore's own
 * source, and the results stay here across client-side navigation. RiseLink starts it when someone points at the
 * Play link; Asteroid Field starts it on load. Without workers, it renders on the page in small slices instead.
 */
const rocks: Rock[] = [];
const listeners = new Set<() => void>();
let started = false;
let total = 8;

export const readyRocks = (): readonly Rock[] => rocks;
/** 0..1 */
export const rockProgress = () => rocks.length / total;
export function onRocksChange(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
const emit = () => listeners.forEach((fn) => fn());

function toCanvas(px: Uint8ClampedArray, size: number) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(px), size, size), 0, 0);
  return c;
}

function renderOnPage() {
  const core = asteroidCore();
  total = core.models;
  let i = rocks.length;
  let f = 0;
  let shape = i < core.models ? core.makeModel(i) : null;
  let frames: HTMLCanvasElement[] = [];
  const step = () => {
    const t0 = performance.now();
    while (shape && performance.now() - t0 < 12) {
      frames.push(toCanvas(core.renderFrame(shape, f), core.size));
      if (++f === core.frames) {
        rocks.push({ frames, chip: shape.chip });
        emit();
        i++;
        f = 0;
        frames = [];
        shape = i < core.models ? core.makeModel(i) : null;
      }
    }
    if (shape) setTimeout(step, 0);
  };
  setTimeout(step, 0);
}

export function warmAsteroids() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const source = `const core = (${asteroidCore.toString()})();
self.onmessage = () => {
  for (let i = 0; i < core.models; i++) {
    const shape = core.makeModel(i);
    const frames = [];
    for (let f = 0; f < core.frames; f++) frames.push(core.renderFrame(shape, f));
    self.postMessage({ chip: shape.chip, size: core.size, total: core.models, frames }, frames.map((px) => px.buffer));
  }
};`;
  let url = '';
  try {
    url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const worker = new Worker(url);
    const done = () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    };
    worker.onmessage = (e: MessageEvent<{ chip: string; size: number; total: number; frames: Uint8ClampedArray[] }>) => {
      const { chip, size, frames } = e.data;
      total = e.data.total;
      rocks.push({ chip, frames: frames.map((px) => toCanvas(px, size)) });
      if (rocks.length >= total) done();
      emit();
    };
    worker.onerror = () => {
      done();
      renderOnPage();
    };
    worker.postMessage(null);
  } catch {
    if (url) URL.revokeObjectURL(url);
    renderOnPage();
  }
}
