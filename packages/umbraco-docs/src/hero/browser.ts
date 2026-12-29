// The page side of the particle hero: draws the logo into pixels, then runs the scene with the
// pointer, the theme, visibility and the frame loop. scene.ts owns the GPU work.

import { clock, frame, frameLoop, init, surface } from "vgpu";
import type { Frame, FrameLoopHandle } from "vgpu";

import { particleFieldSteps, type LogoPixels, type ParticleField } from "./field.js";
import { CENTERED, createHeroScene, type HeroLayout } from "./scene.js";

const INTRO_SECONDS = 3.4;
// How far the logo turns toward the pointer at most, in radians: sideways, then up and down.
const MAX_TILT = [0.42, 0.24] as const;
// Dragging across the logo's own width turns it by this many radians. Let go, it keeps spinning up to
// MAX_SPIN radians a second, then settles facing the reader.
const DRAG_TURN = 3.4;
const MAX_SPIN = 16;
// The furthest a drag tips the logo up or down, in radians.
const MAX_TIP = 0.9;
// How fast the logo turns for each pixel the page scrolls.
const SCROLL_SPIN = 0.0035;
// A press that moves less than this many pixels is a tap, which sends out a shock wave.
const TAP_DISTANCE = 8;
// Radians a second the galaxy turns by itself, and the share of the logo's own turn it follows.
const GALAXY_SPEED = 0.03;
const GALAXY_DRAG = 0.22;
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

/**
 * Starts the particle hero on `canvas`. `canvas.dataset.ready` is
 * set once a frame is on screen; when the particles can't run, `onFallback` is called instead.
 */
export function startHeroParticles(canvas: HTMLCanvasElement, options: HeroParticlesOptions): () => void {
  let disposed = false;
  const fallBack = () => {
    if (!disposed) options.onFallback?.();
  };
  if (!("gpu" in navigator)) {
    fallBack();
    return () => {};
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

  void (async () => {
    // The hero is decoration: let the page load, paint and settle first, and keep each step of the
    // setup short, so starting the particles never holds up scrolling or the first frames.
    await whenIdle();
    if (disposed) return;
    const field = await loadField(options.logo).catch(() => undefined);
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
    // How far the logo has been turned by hand, and how fast it still turns: sideways, then up and down.
    const spin = { x: 0, y: 0, speedX: 0, speedY: 0 };
    const pulse = { x: 0, y: 0, age: 10, strength: 0 };
    const toView = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return [
        (((event.clientX - rect.left) / rect.width) * 2 - 1) * scene.aspect,
        1 - ((event.clientY - rect.top) / rect.height) * 2,
      ] as const;
    };
    let loop: FrameLoopHandle | undefined;
    let press: { id: number; startX: number; startY: number; x: number; y: number; at: number; turns: number } | undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (press || !event.isPrimary || event.button !== 0) return;
      // Links, buttons and text keep their own clicks and selection.
      if ((event.target as Element).closest("a, button, input, code") || text?.contains(event.target as Node)) return;
      const grabbed = anchor?.contains(event.target as Node) ?? false;
      press = {
        id: event.pointerId, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, at: event.timeStamp,
        turns: grabbed ? DRAG_TURN / Math.max(anchor!.getBoundingClientRect().width * ANCHOR_FILL, 1) : 0,
      };
      // Keep a drag that leaves the logo, and don't select the text it passes.
      if (grabbed && event.pointerType !== "touch") {
        event.preventDefault();
        anchor!.setPointerCapture(event.pointerId);
      }
    };
    const onPointerMove = (event: PointerEvent) => {
      if (press?.id === event.pointerId && press.turns > 0) {
        const seconds = Math.max((event.timeStamp - press.at) / 1000, 1 / 240);
        const turnX = (event.clientX - press.x) * press.turns;
        const turnY = event.pointerType === "touch" ? 0 : (event.clientY - press.y) * press.turns * 0.5;
        const tipped = Math.max(-MAX_TIP, Math.min(MAX_TIP, spin.y + turnY));
        spin.x += turnX;
        // Averaged over the last few moves, so a flick keeps its speed.
        spin.speedX += (Math.max(-MAX_SPIN, Math.min(MAX_SPIN, turnX / seconds)) - spin.speedX) * 0.4;
        spin.y = tipped;
        spin.speedY = 0;
        Object.assign(press, { x: event.clientX, y: event.clientY, at: event.timeStamp });
      }
      // A finger has no hover, and a touch that scrolls the page should not leave a hole behind.
      if (event.pointerType === "touch") return;
      [pointer.targetX, pointer.targetY] = toView(event);
      pointer.targetActive = 1;
    };
    const onPointerUp = (event: PointerEvent) => {
      if (press?.id !== event.pointerId) return;
      if (Math.hypot(event.clientX - press.startX, event.clientY - press.startY) < TAP_DISTANCE) {
        const [x, y] = toView(event);
        Object.assign(pulse, { x, y, age: 0, strength: 1 });
      } else if (event.timeStamp - press.at > 80) {
        // Held still before letting go: no flick.
        spin.speedX = 0;
      }
      press = undefined;
    };
    const onPointerLeave = () => { pointer.targetActive = 0; };
    const onPointerCancel = () => {
      press = undefined;
      onPointerLeave();
    };
    let scrolled = window.scrollY;
    const onScroll = () => {
      const by = window.scrollY - scrolled;
      scrolled = window.scrollY;
      if (!loop || press) return;
      spin.speedX = Math.max(-MAX_SPIN / 3, Math.min(MAX_SPIN / 3, spin.speedX + by * SCROLL_SPIN));
    };
    area.addEventListener("pointerdown", onPointerDown);
    area.addEventListener("pointermove", onPointerMove);
    area.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("scroll", onScroll, { passive: true });
    if (anchor) anchor.dataset.grab = "";
    onCleanup(() => {
      area.removeEventListener("pointerdown", onPointerDown);
      area.removeEventListener("pointermove", onPointerMove);
      area.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("scroll", onScroll);
      if (anchor) delete anchor.dataset.grab;
    });

    const time = clock(gpu);
    let elapsed = 0;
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
      if (!press?.turns) {
        // Friction slows a spin; once it's slow, the logo swings round to face the reader again.
        const home = Math.round(spin.x / (Math.PI * 2)) * Math.PI * 2;
        const pull = Math.max(0, 1 - Math.abs(spin.speedX) / 5);
        spin.speedX += ((home - spin.x) * 9 * pull - spin.speedX * (1.1 + 2.2 * pull)) * dt;
        spin.speedY += (-spin.y * 22 - spin.speedY * 5) * dt;
        spin.x += spin.speedX * dt;
        spin.y += spin.speedY * dt;
      }
      pulse.age += dt;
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
        dt,
        intro: Math.min(elapsed / INTRO_SECONDS, 1),
        pointer: [pointer.x, pointer.y],
        pointerActive: pointer.active,
        tilt: [tilt.x + spin.x, tilt.y + spin.y],
        galaxyTurn: elapsed * GALAXY_SPEED + spin.x * GALAXY_DRAG,
        lean: [tilt.x * 0.18, tilt.y * 0.4 + spin.y * 0.3],
        pulse: [pulse.x, pulse.y, pulse.age, pulse.strength],
        pan: [pan.x, pan.y],
      });
      render(currentFrame);
    });

    // Only animate while the hero is on screen.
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

  return () => {
    disposed = true;
    for (const cleanup of cleanups.splice(0)) cleanup();
    delete canvas.dataset.ready;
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
