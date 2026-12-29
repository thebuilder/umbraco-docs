// The page side of the particle hero: draws the logo into pixels, then runs the scene with the
// pointer, the theme, visibility and the frame loop. scene.ts owns the GPU work.

import { clock, frame, frameLoop, init, surface } from "vgpu";
import type { Frame, FrameLoopHandle } from "vgpu";

import { particleFieldSteps, type LogoPixels, type ParticleField } from "./field.js";
import { CENTERED, createHeroScene, type HeroLayout } from "./scene.js";

const INTRO_SECONDS = 3.4;
// How far the logo turns toward the pointer at most, in radians: sideways, then up and down.
const MAX_TILT = [0.42, 0.24] as const;
// How long one logo takes to turn into the next, and how much faster when another is waiting.
const MORPH_SECONDS = 1.5;
const MORPH_HURRY = 2.5;
// How far the eye moves with the pointer at most, in view units: sideways, then up and down. The
// logo holds still while the star field slides past it, nearer stars further than distant ones.
const MAX_PAN = [0.32, 0.18] as const;
const CLEAR = [0, 0, 0, 0] as const;
// The logo is drawn into a square this many pixels wide before particles are placed on it.
const RASTER = 384;
// How long building the particles holds the page at a time, in milliseconds.
const STEP_BUDGET = 6;
// How much of an anchor's box the logo fills, leaving room for the particles' glow.
const ANCHOR_FILL = 0.9;
export interface HeroParticlesOptions {
  /** URL of the logo to draw; SVG or any image the browser can decode. Cross-origin images need CORS. */
  logo: string;
  /** The hero's text; the particles step back behind it. */
  text?: HTMLElement;
  /**
   * Where the logo forms, such as a column beside the text. The logo centers on this element's
   * box and fits inside it. Without one, it centers on the canvas.
   */
  anchor?: HTMLElement;
  /** Where the pointer is followed; defaults to the canvas's parent. */
  pointerArea?: HTMLElement;
  /**
   * Pixels at the top of the canvas that sit behind something, such as a sticky header. The
   * particles still drift there, but the logo centers on the rest.
   */
  coveredTop?: () => number;
  /** Called when the particles can't run here (no WebGPU, an unreadable logo, a lost device), so the page can show a still logo instead. */
  onFallback?: () => void;
}

export interface HeroParticles {
  /** Turns the logo into another one. Shown again later, a logo comes back without loading. */
  show(logo: string): void;
  stop(): void;
}

/**
 * Starts the particle hero on `canvas`. `canvas.dataset.ready` is
 * set once a frame is on screen; when the particles can't run, `onFallback` is called instead.
 */
export function startHeroParticles(canvas: HTMLCanvasElement, options: HeroParticlesOptions): HeroParticles {
  let disposed = false;
  const fallBack = () => {
    if (!disposed) options.onFallback?.();
  };
  if (!("gpu" in navigator)) {
    fallBack();
    return { show() {}, stop() {} };
  }

  const area = options.pointerArea ?? canvas.parentElement ?? canvas;
  const { text, anchor } = options;
  const root = document.documentElement;
  const systemDark = matchMedia("(prefers-color-scheme: dark)");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Blume and the hub both pin a chosen theme in data-theme; without one, follow the system.
  const isDark = () => (root.dataset.theme ? root.dataset.theme === "dark" : systemDark.matches);

  // Run newest first, so the gpu that everything else belongs to goes last.
  const cleanups: Array<() => void> = [];
  const onCleanup = (cleanup: () => void) => cleanups.unshift(cleanup);

  // Each logo's particles, built once. The page asks for logos by URL, and only the latest counts.
  const fields = new Map<string, Promise<ParticleField>>();
  const fieldFor = (url: string) => {
    let field = fields.get(url);
    if (!field) {
      field = loadField(url);
      fields.set(url, field);
    }
    return field;
  };
  let wanted = options.logo;
  let waiting: ParticleField | undefined;
  // Reads the logo while the scene starts, and hands it over once there is a scene.
  let changed = () => {};
  const show = (url: string) => {
    if (url === wanted) return;
    wanted = url;
    fieldFor(url).then((field) => {
      if (disposed || wanted !== url) return;
      waiting = field;
      changed();
    // A logo that can't be read leaves the current one in place.
    }, () => {});
  };

  void (async () => {
    // The hero is decoration: let the page load, paint and settle first, and keep each step of the
    // setup short, so starting the particles never holds up scrolling or the first frames.
    await whenIdle();
    if (disposed) return;
    const field = await fieldFor(options.logo).catch(() => undefined);
    if (!field) return fallBack();
    if (disposed) return;

    await nextTask();
    if (disposed) return;
    // The particle draw reads the simulation output from a vertex-stage storage buffer. Browsers
    // that don't know this limit reject it, but they allow vertex storage anyway, so retry without.
    const gpu = await init({ requiredLimits: { maxStorageBuffersInVertexStage: 1 } })
      .catch(() => init())
      .catch(() => undefined);
    if (!gpu) return fallBack();
    if (disposed) return gpu.dispose();
    onCleanup(() => gpu.dispose());
    let lost = false;
    void gpu.lost.then(() => {
      lost = true;
      delete canvas.dataset.ready;
      fallBack();
    });

    const output = surface(gpu, canvas, { dpr: [1, 1.5], clearColor: CLEAR });
    const scene = createHeroScene(gpu, output, field);
    await nextTask();
    if (disposed) return;
    const dark = { value: isDark() ? 1 : 0, target: isDark() ? 1 : 0 };
    scene.look({ dark: dark.value });
    scene.move({ intro: reducedMotion ? 1 : 0 });
    // Where the logo is, in view units, so the tilt can follow the pointer from there.
    let mark: HeroLayout = CENTERED;
    // Redraws a still frame after the layout changes, with reduced motion.
    let redraw = () => {};
    // Fit the logo into its anchor, or center it on the part of the canvas that isn't covered.
    // Measure where the text sits too, so the composite can step back behind it.
    const measure = () => {
      const box = canvas.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return;
      const uv = (x: number, y: number) => [(x - box.left) / box.width, (y - box.top) / box.height] as [number, number];
      if (anchor) {
        const rect = anchor.getBoundingClientRect();
        const [x, y] = uv((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2);
        const aspect = box.width / box.height;
        mark = {
          height: (rect.height / box.height) * ANCHOR_FILL,
          width: (rect.width / box.width) * ANCHOR_FILL,
          offset: [(x * 2 - 1) * aspect, 1 - y * 2],
        };
      } else {
        const covered = Math.min(Math.max(options.coveredTop?.() ?? 0, 0), box.height / 2) / box.height;
        mark = { height: CENTERED.height * (1 - covered), offset: [0, CENTERED.offset[1] * (1 - covered) - covered] };
      }
      scene.place(mark);
      if (text) {
        const rect = text.getBoundingClientRect();
        scene.look({ text: { min: uv(rect.left, rect.top), max: uv(rect.right, rect.bottom) } });
      }
      redraw();
    };
    onCleanup(output.onResize(() => {
      scene.resize(output.dpr);
      measure();
    }));
    const layout = new ResizeObserver(measure);
    layout.observe(canvas);
    for (const element of [text, anchor]) if (element) layout.observe(element);
    onCleanup(() => layout.disconnect());
    measure();

    const compiled = await scene.compile().then(() => true, () => false);
    if (!compiled) return fallBack();
    if (disposed) return;

    const render = (currentFrame: Frame) => {
      scene.render(currentFrame);
      canvas.dataset.ready = "true";
    };

    if (reducedMotion) {
      // The settled logo, redrawn only when the size or theme changes.
      const still = () => frame(gpu, render);
      redraw = still;
      changed = () => {
        if (!waiting) return;
        scene.next(waiting);
        scene.settle();
        waiting = undefined;
        still();
      };
      changed();
      const resizeObserver = new ResizeObserver(still);
      resizeObserver.observe(canvas);
      onCleanup(() => resizeObserver.disconnect());
      onCleanup(watchTheme(() => {
        scene.look({ dark: isDark() ? 1 : 0 });
        still();
      }));
      return;
    }

    onCleanup(watchTheme(() => { dark.target = isDark() ? 1 : 0; }));

    // Pointer in view space (y up, x scaled by aspect), eased in the loop so nothing snaps.
    const pointer = { x: 0, y: 0, active: 0, targetX: 0, targetY: 0, targetActive: 0 };
    const onPointerMove = (event: PointerEvent) => {
      // A finger has no hover, and a touch that scrolls the page should not leave a hole behind.
      if (event.pointerType === "touch") return;
      const rect = canvas.getBoundingClientRect();
      pointer.targetX = (((event.clientX - rect.left) / rect.width) * 2 - 1) * scene.aspect;
      pointer.targetY = 1 - ((event.clientY - rect.top) / rect.height) * 2;
      pointer.targetActive = 1;
    };
    const onPointerLeave = () => { pointer.targetActive = 0; };
    area.addEventListener("pointermove", onPointerMove);
    area.addEventListener("pointerleave", onPointerLeave);
    area.addEventListener("pointercancel", onPointerLeave);
    onCleanup(() => {
      area.removeEventListener("pointermove", onPointerMove);
      area.removeEventListener("pointerleave", onPointerLeave);
      area.removeEventListener("pointercancel", onPointerLeave);
    });

    const time = clock(gpu);
    let elapsed = 0;
    // The logo on screen, and the one it's turning into.
    let current = field;
    let turning: ParticleField | undefined;
    let morph = 0;
    const tilt = { x: 0, y: 0 };
    const pan = { x: 0, y: 0 };
    const start = () => frameLoop(gpu, (currentFrame) => {
      // Clamp the step, so returning to the tab does not fling the springs.
      const dt = Math.min(time.deltaTime, 1 / 20);
      elapsed += dt;
      const follow = (rate: number) => 1 - Math.exp(-dt * rate);
      pointer.x += (pointer.targetX - pointer.x) * follow(10);
      pointer.y += (pointer.targetY - pointer.y) * follow(10);
      pointer.active += (pointer.targetActive - pointer.active) * follow(4);
      // The eye follows the pointer, so the star field slides by in depth, and drifts on its own
      // when left alone. The logo only turns slightly toward the pointer. Both follow how far the
      // pointer is from the logo as a share of the hero's width, not its distance, so a wide hero
      // moves no further than a narrow one.
      const clamp = (value: number) => Math.max(-1, Math.min(1, value));
      const across = clamp((pointer.x - mark.offset[0]) / scene.aspect);
      const up = clamp(pointer.y - mark.offset[1]);
      const idle = 1 - pointer.active;
      const swayX = Math.sin(elapsed * 0.23);
      const swayY = Math.sin(elapsed * 0.17);
      if (!turning && waiting) {
        if (waiting !== current) {
          turning = waiting;
          scene.next(turning);
        }
        waiting = undefined;
      }
      if (turning) {
        morph += (dt / MORPH_SECONDS) * (waiting ? MORPH_HURRY : 1);
        if (morph >= 1) {
          scene.settle();
          current = turning;
          turning = undefined;
          morph = 0;
        }
      }
      const tiltX = (across * pointer.active + swayX * 0.5 * idle) * MAX_TILT[0];
      const tiltY = (-up * pointer.active + swayY * 0.5 * idle) * MAX_TILT[1];
      tilt.x += (tiltX - tilt.x) * follow(2);
      tilt.y += (tiltY - tilt.y) * follow(2);
      // Slower than the pointer, so the stars glide on and settle rather than snap.
      const panX = (across * pointer.active + swayX * 0.4 * idle) * MAX_PAN[0];
      const panY = (up * pointer.active + swayY * 0.4 * idle) * MAX_PAN[1];
      pan.x += (panX - pan.x) * follow(1.6);
      pan.y += (panY - pan.y) * follow(1.6);
      dark.value += (dark.target - dark.value) * follow(6);
      scene.look({ dark: dark.value });
      scene.move({
        time: elapsed,
        morph,
        dt,
        intro: Math.min(elapsed / INTRO_SECONDS, 1),
        pointer: [pointer.x, pointer.y],
        pointerActive: pointer.active,
        tilt: [tilt.x, tilt.y],
        pan: [pan.x, pan.y],
      });
      render(currentFrame);
    });

    // Only animate while the hero is on screen.
    let loop: FrameLoopHandle | undefined;
    const visibility = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        // A lost device stops the loop for good; the fallback is back by then.
        if (!lost) loop ??= start();
      } else {
        loop?.stop();
        loop = undefined;
      }
    });
    visibility.observe(canvas);
    onCleanup(() => {
      visibility.disconnect();
      loop?.stop();
    });
  })();

  function watchTheme(onChange: () => void): () => void {
    const observer = new MutationObserver(onChange);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    systemDark.addEventListener("change", onChange);
    return () => {
      observer.disconnect();
      systemDark.removeEventListener("change", onChange);
    };
  }

  return {
    show,
    stop() {
      disposed = true;
      for (const cleanup of cleanups.splice(0)) cleanup();
      delete canvas.dataset.ready;
    },
  };
}

/** Resolves once the page has a quiet moment, or after a second at the latest. */
function whenIdle(): Promise<void> {
  return new Promise((resolve) => {
    if ("requestIdleCallback" in window) requestIdleCallback(() => resolve(), { timeout: 1000 });
    else setTimeout(resolve, 200);
  });
}

/** Lets the page handle input and paint before the next step of the setup. */
function nextTask(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  return scheduler?.yield ? scheduler.yield() : new Promise((resolve) => setTimeout(resolve, 0));
}

/** Draws the logo into pixels, then places the particles. */
async function loadField(logo: string): Promise<ParticleField> {
  const { image, viewBox } = await loadLogo(logo);
  await nextTask();

  // Fit the logo into the square, keeping its shape.
  const box = viewBox ?? [image.naturalWidth || 1, image.naturalHeight || 1];
  const scale = RASTER / Math.max(box[0], box[1]);
  const offset = [(RASTER - box[0] * scale) / 2, (RASTER - box[1] * scale) / 2] as const;
  const raster = document.createElement("canvas");
  raster.width = RASTER;
  raster.height = RASTER;
  const context = raster.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("No 2D canvas");
  context.drawImage(image, offset[0], offset[1], box[0] * scale, box[1] * scale);
  // Throws for a cross-origin logo without CORS; the caller leaves the fallback in place.
  const pixels: LogoPixels = context.getImageData(0, 0, RASTER, RASTER);
  await nextTask();

  const steps = particleFieldSteps(pixels);
  for (;;) {
    const until = performance.now() + STEP_BUDGET;
    do {
      const step = steps.next();
      if (step.done) return step.value;
    } while (performance.now() < until);
    await nextTask();
  }
}

/**
 * Loads the logo once. An SVG with only a viewBox has no natural size of its own (browsers report
 * 0, or a default box that would squash it), so an SVG is read as text for its viewBox and drawn
 * from that same text.
 */
async function loadLogo(url: string): Promise<{ image: HTMLImageElement; viewBox?: readonly [number, number] }> {
  const image = new Image();
  image.crossOrigin = "anonymous";
  if (!/\.svg(?:[?#]|$)/i.test(url)) {
    image.src = url;
    await image.decode();
    return { image };
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Logo request failed: ${response.status}`);
  const source = await response.text();
  const objectUrl = URL.createObjectURL(new Blob([source], { type: "image/svg+xml" }));
  try {
    image.src = objectUrl;
    await image.decode();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
  const attribute = new DOMParser().parseFromString(source, "image/svg+xml").documentElement.getAttribute("viewBox");
  const [, , width, height] = attribute?.trim().split(/[\s,]+/).map(Number) ?? [];
  return width && height ? { image, viewBox: [width, height] } : { image };
}
