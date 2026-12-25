// SDW-1828 Drag-to-Pan Parallax — ported faithfully from DokiWorlds-Mobile-Pan (pan.js)
// Extended to harmonize 3DGS constrained camera orbit (yaw/pitch) with foreground actor parallax.
const views = new Map<string, number>();
const clamp = (x: number, limit: number) => Math.max(-limit, Math.min(limit, x));

export interface StagePanOptions {
  /** Full-screen stage container (width W, height H). */
  stage: HTMLElement;
  /** Invisible interactive pan handle covering the stage behind UI controls. */
  handle: HTMLElement;
  /** Background media elements (still img and/or loop video) to translate horizontally. */
  getBackgrounds: () => Array<HTMLImageElement | HTMLVideoElement | null>;
  /** Actor elements (still img and/or SBS canvas) to translate horizontally. */
  getActors: () => Array<HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | null>;
  /** Storage key per game + location so camera fraction persists per room. */
  roomKey: string;
  /** When true (e.g. 3DGS scene active), allow dragging anywhere in the upper stage even if 2D bg has no overflow. */
  allowOrbit?: boolean;
  /** Optional callback receiving normalized orbit target yaw in [-1, 1], pitch in [-1, 1]. */
  onOrbit?: (yawNorm: number, pitchNorm: number) => void;
}

export interface StagePanController {
  resize: () => void;
  dispose: () => void;
}

export function mountStagePan(opts: StagePanOptions): StagePanController {
  const { stage, handle, getBackgrounds, getActors, roomKey, allowOrbit = false, onOrbit } = opts;
  const storageKey = 'c2g1828:pan:' + roomKey;
  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  if (!views.has(roomKey)) {
    try {
      const saved = Number(sessionStorage.getItem(storageKey));
      if (Number.isFinite(saved)) views.set(roomKey, clamp(saved, 1));
    } catch {
      /* In-memory map still works when sessionStorage is unavailable. */
    }
  }

  const view = { x: 0, background: 0 };
  const orbit = { yaw: views.get(roomKey) || 0, pitch: 0 };
  let width = 0;
  let height = 0;
  let limit = 0;
  let pointer: { id: number; x: number; y: number; drag?: boolean } | null = null;
  let animation = 0;
  let draw = 0;

  const listeners = new AbortController();
  const on = (
    target: EventTarget,
    name: string,
    fn: (e: Event) => void,
    capture = true
  ) => target.addEventListener(name, fn, { signal: listeners.signal, capture });

  function paint() {
    const actors = getActors();
    for (const el of actors) {
      if (el) el.style.translate = `${view.x}px 0`;
    }
    const bgs = getBackgrounds();
    for (const bg of bgs) {
      if (bg) bg.style.translate = `${view.background}px 0`;
    }
    if (onOrbit) {
      onOrbit(orbit.yaw, orbit.pitch);
    }
  }

  function measureSpan(h: number): number {
    const bgs = getBackgrounds();
    for (const bg of bgs) {
      if (!bg) continue;
      if (bg instanceof HTMLVideoElement && bg.videoWidth > 0 && bg.videoHeight > 0) {
        return (bg.videoWidth * h) / bg.videoHeight;
      }
      if (bg instanceof HTMLImageElement && bg.naturalWidth > 0 && bg.naturalHeight > 0) {
        return (bg.naturalWidth * h) / bg.naturalHeight;
      }
    }
    return 0;
  }

  function size() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    const span = measureSpan(h);
    if (!w || !h) return;
    if (pointer && width !== w) finish();
    width = w;
    height = h;
    limit = Number.isFinite(span) && span > w ? Math.max(0, (span - w) / 2 - 1) : 0;
    view.background = (views.get(roomKey) || 0) * limit;
    orbit.yaw = views.get(roomKey) || 0;
    paint();
  }

  function shift(dx: number, dy = 0) {
    if (limit > 0) {
      view.background = clamp(view.background + dx * 5.5, limit);
      views.set(roomKey, view.background / limit);
      orbit.yaw = view.background / limit;
    } else if (allowOrbit && width > 0) {
      orbit.yaw = clamp(orbit.yaw + (dx / (width * 0.35)), 1);
      views.set(roomKey, orbit.yaw);
    }
    if (allowOrbit && height > 0 && dy !== 0) {
      orbit.pitch = clamp(orbit.pitch + (dy / (height * 0.35)), 1);
    }
  }

  function persist() {
    try {
      sessionStorage.setItem(storageKey, String(views.get(roomKey) || 0));
    } catch {
      /* ignore */
    }
  }

  function finish() {
    const active = pointer;
    pointer = null;
    if (active && handle.hasPointerCapture(active.id)) {
      try {
        handle.releasePointerCapture(active.id);
      } catch {
        /* ignore */
      }
    }
    if (active?.drag) persist();
    handle.classList.remove('dragging');
    cancelAnimationFrame(draw);
    cancelAnimationFrame(animation);

    const start = performance.now();
    const from = view.x;
    const step = (now: number) => {
      const left =
        reduced || document.hidden || !from
          ? 0
          : Math.max(0, 1 - Math.max(0, now - start) / 240);
      view.x = from * left ** 3;
      paint();
      if (left > 0) animation = requestAnimationFrame(step);
    };
    step(start);
  }

  // 1x1 alpha hit sample on press so transparent background areas don't steal gestures
  const sample = document.createElement('canvas');
  sample.width = 1;
  sample.height = 1;
  const pixel = sample.getContext('2d', { willReadFrequently: true });

  function hit(e: PointerEvent): boolean {
    const box = stage.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    // Leave 22px on both screen edges for OS gestures (SDW-1828)
    if (x < 22 || box.width - x < 22) return false;
    // Don't start pan inside the lower reading zone if user is trying to scroll speech
    if (y > box.height * 0.62) return false;
    if (allowOrbit) return true;
    if (!pixel) return true;

    const actors = getActors();
    for (const el of actors) {
      if (!el) continue;
      const style = window.getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      const r = el.getBoundingClientRect();
      const sx = (e.clientX - r.left) / r.width;
      const sy = (e.clientY - r.top) / r.height;
      if (!(sx >= 0 && sx < 1 && sy >= 0 && sy < 1)) continue;

      try {
        pixel.clearRect(0, 0, 1, 1);
        if (el instanceof HTMLCanvasElement && el.width > 0 && el.height > 0) {
          pixel.drawImage(
            el,
            Math.floor(sx * el.width),
            Math.floor(sy * el.height),
            1,
            1,
            0,
            0,
            1,
            1
          );
          if (pixel.getImageData(0, 0, 1, 1).data[3] > 32) return true;
        } else if (
          el instanceof HTMLImageElement &&
          el.naturalWidth > 0 &&
          el.naturalHeight > 0
        ) {
          pixel.drawImage(
            el,
            Math.floor(sx * el.naturalWidth),
            Math.floor(sy * el.naturalHeight),
            1,
            1,
            0,
            0,
            1,
            1
          );
          if (pixel.getImageData(0, 0, 1, 1).data[3] > 32) return true;
        } else {
          return true;
        }
      } catch {
        return true;
      }
    }
    return limit > 0;
  }

  on(document, 'pointerdown', (ev) => {
    const e = ev as PointerEvent;
    if (pointer) {
      finish();
      return;
    }
    if (e.target !== handle || !width || !e.isPrimary || e.button !== 0 || !hit(e)) {
      return;
    }
    cancelAnimationFrame(animation);
    pointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  });

  on(handle, 'pointermove', (ev) => {
    const e = ev as PointerEvent;
    if (pointer?.id !== e.pointerId) return;
    const dx = e.clientX - pointer.x;
    const dy = e.clientY - pointer.y;
    if (!pointer.drag) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 5) return;
      if (!allowOrbit && Math.abs(dx) <= Math.abs(dy) * 1.15) return finish();
      pointer.drag = true;
      handle.classList.add('dragging');
    }
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    const next = clamp(view.x + dx, width * 0.1);
    shift(dx, allowOrbit ? dy : 0);
    view.x = next;
    cancelAnimationFrame(draw);
    draw = requestAnimationFrame(paint);
  });

  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    on(handle, name, (ev) => {
      const e = ev as PointerEvent;
      if (pointer?.id === e.pointerId) finish();
    });
  }

  for (const name of ['blur', 'pagehide']) {
    window.addEventListener(name, finish, { signal: listeners.signal });
  }
  on(document, 'visibilitychange', finish);

  on(handle, 'keydown', (ev) => {
    const e = ev as KeyboardEvent;
    if (!width || pointer || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    shift((e.key === 'ArrowLeft' ? -1 : 1) * width * 0.05, 0);
    paint();
    persist();
  });

  const observer = new ResizeObserver(size);
  observer.observe(stage);
  for (const bg of getBackgrounds()) {
    if (!bg) continue;
    on(bg, 'load', size, false);
    on(bg, 'loadedmetadata', size, false);
  }
  size();

  return {
    resize: size,
    dispose: () => {
      listeners.abort();
      observer.disconnect();
      cancelAnimationFrame(draw);
      cancelAnimationFrame(animation);
      handle.classList.remove('dragging');
    },
  };
}
