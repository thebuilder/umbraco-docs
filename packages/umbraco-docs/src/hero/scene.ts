// The GPU half of the particle hero, shared by the page (browser.ts) and anything that renders it
// offscreen, such as an Open Graph backdrop. Each frame runs simulate (compute) → particles
// (additive points into an HDR target) → bloom (half and quarter resolution) → composite into the
// output. The shaders ship prepared, so this needs no WGSL loader.

import { compute, draw, effect, sampler, storage, target } from "vgpu";
import type { Frame, Gpu, Target } from "vgpu";

import { SPRITE_FLOATS, type ParticleField } from "./field.js";
import * as shaders from "./shaders.generated.js";

/** Per-frame inputs of simulate.wgsl. Pointer and pan are in view space: y up, x scaled by aspect. */
export interface HeroMotion {
  time?: number;
  dt?: number;
  intro?: number;
  pointer?: [number, number];
  pointerActive?: number;
  /** How far the logo turns, in radians: sideways, then up and down. Any angle works. */
  tilt?: [number, number];
  /** How far the galaxy has turned, and how its disc leans, in radians. */
  galaxyTurn?: number;
  lean?: [number, number];
  /** A tap's shock wave: where it started, how many seconds ago, and how strong it is. */
  pulse?: [number, number, number, number];
  /** Where the eye moves to; the star field slides past the logo in depth. */
  pan?: [number, number];
}

export interface HeroLook {
  /** 0 light, 1 dark, or anything between while the theme changes. */
  dark?: number;
  /** Where the text sits, in uv; the particles step back behind it. */
  text?: { min: [number, number]; max: [number, number] };
  /** Fades the particles out toward the bottom edge, into the page below. */
  fadeBottom?: boolean;
  /** How far the particles step back behind the text, from 0 to 1. */
  textDim?: number;
}

export interface HeroLayout {
  /** Mark height as a share of the output height. */
  height: number;
  /** Mark center in view units: x from -aspect to aspect, y from -1 to 1, up. */
  offset: [number, number];
  /** Widest the mark gets, as a share of the output width. 0.875 by default. */
  width?: number;
}

/** The page hero's layout: the mark fills most of the height, centered. */
export const CENTERED: HeroLayout = { height: 0.84, offset: [0, -0.02] };

// The logo's larger side, in screen pixels, at which it draws all its particles. A smaller logo draws
// fewer, in proportion to its area, down to MIN_KEEP, so it keeps the same density on screen. A
// larger one brightens them instead, up to MAX_GAIN, and one below MIN_KEEP dims them.
const FULL_DENSITY_SIZE = 400;
const MIN_KEEP = 0.2;
const MAX_GAIN = 1.4;
// The galaxy's radius, in logo sizes.
const GALAXY_SIZE = 1.5;
// The logo covers what is behind it with one in this many of its particles, drawn this much larger.
const COVER_STEP = 3;
const COVER_SCALE = 4;

const HDR = "rgba16float" as const;
const CLEAR = [0, 0, 0, 0] as const;
const WORKGROUP = 64;

export type HeroScene = ReturnType<typeof createHeroScene>;

/** `output` is a canvas surface, or an offscreen target for a still. */
export function createHeroScene(gpu: Gpu, output: Target, field: ParticleField, layout: HeroLayout = CENTERED) {
  const particles = storage(gpu, field.particles.byteLength, "read");
  particles.write(field.particles);
  const motion = storage(gpu, field.count * 16, "read-write");
  motion.write(new Float32Array(field.count * 4));
  const sprites = storage(gpu, field.count * SPRITE_FLOATS * 4, "read-write");

  const scaled = (divisor: number): [number, number] => [
    Math.max(1, Math.round(output.size[0] / divisor)),
    Math.max(1, Math.round(output.size[1] / divisor)),
  ];
  const scene = target(gpu, { size: output.size, format: HDR, label: "hero-scene" });
  const near = [target(gpu, { size: scaled(2), format: HDR }), target(gpu, { size: scaled(2), format: HDR })] as const;
  const far = [target(gpu, { size: scaled(4), format: HDR }), target(gpu, { size: scaled(4), format: HDR })] as const;

  const samp = sampler(gpu, { minFilter: "linear", magFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" });
  const simulate = compute(gpu, shaders.simulate, {
    label: "hero-simulate",
    set: {
      particles,
      motion,
      sprites,
      params: {
        markCenter: field.center, markOffset: layout.offset, pointer: [0, 0], tilt: [0, 0], lean: [0, 0], pan: [0, 0],
        aspect: 1, markScale: 1, galaxyRadius: 1, galaxyTurn: 0, pulse: [0, 0, 0, 0], time: 0, dt: 0, intro: 1, dark: 1, pointerActive: 0,
        pixelRatio: 1, viewHeight: 1, count: field.count, keep: 1, gain: 1,
      },
    },
  });
  // Back to front: the sky and the galaxy, then the logo, which covers what is behind it, then the
  // galaxy's near stars.
  const add = { src: "one", dst: "one" } as const;
  const cover = { src: "zero", dst: "one-minus-src-alpha" } as const;
  const around = { first: field.logoCount, step: 1, front: 0, scale: 1 };
  const layers = [
    { label: "sky", instances: field.count - field.logoCount, blend: add, view: around },
    { label: "cover", instances: Math.floor(field.logoCount / COVER_STEP), blend: cover, view: { first: 0, step: COVER_STEP, front: 0, scale: COVER_SCALE } },
    { label: "logo", instances: field.logoCount, blend: add, view: { ...around, first: 0 } },
    { label: "near", instances: field.count - field.logoCount, blend: add, view: { ...around, front: 1 } },
  ].map(({ label, instances, blend, view }) => draw(gpu, {
    shader: shaders.particles,
    vertices: 6,
    instances,
    blend: { color: blend, alpha: blend },
    label: `hero-${label}`,
    set: { sprites, view: { resolution: [1, 1], ...view } },
  }));
  const bright = effect(gpu, shaders.bright, { label: "hero-bright", set: { samp, bright: { threshold: 0.06, knee: 0.4 } } });
  const blurs = [
    { src: near[0], dst: near[1], direction: [1, 0], spread: 1.3 },
    { src: near[1], dst: near[0], direction: [0, 1], spread: 1.3 },
    { src: near[0], dst: far[0], direction: [1, 0], spread: 2.2 },
    // Its source has half the pixels of the pass before, so half the spread reaches as far.
    { src: far[0], dst: far[1], direction: [0, 1], spread: 1.1 },
  ].map((pass, i) => ({
    ...pass,
    effect: effect(gpu, shaders.blur, {
      label: `hero-blur-${i}`,
      set: { samp, blur: { texel: [1, 1], direction: pass.direction, spread: pass.spread } },
    }),
  }));
  const composite = effect(gpu, shaders.composite, {
    label: "hero-composite",
    set: {
      samp,
      // Dim enough that the hero's secondary text, brightened over the particles in
      // landing.css, keeps 4.5:1 even against the brightest particles behind it.
      params: { textMin: [0, 0], textMax: [0, 0], dark: 1, exposure: 2.4, bloom: 1.6, textDim: 0.65, fade: 1 },
    },
  });

  let aspect = 1;
  let pixelRatio = 1;
  // The mark keeps its share of the height, narrowed on portrait screens so it still fits.
  const fit = () => {
    const { size } = field;
    const markScale = Math.min((2 * layout.height) / size[1], (2 * aspect * (layout.width ?? 0.875)) / size[0]);
    const across = markScale * Math.max(...size);
    // How full the logo's own density is at its size here, by its larger side, so a wide logo
    // counts for as much as a tall one.
    const share = ((across * output.size[1]) / 2 / pixelRatio / FULL_DENSITY_SIZE) ** 2;
    const keep = Math.min(1, Math.max(MIN_KEEP, share));
    simulate.set({
      params: {
        aspect, markScale, markOffset: layout.offset, galaxyRadius: across * GALAXY_SIZE,
        keep, gain: Math.min(MAX_GAIN, share / keep),
      },
    });
  };

  return {
    get aspect() {
      return aspect;
    },

    /** Matches the internal targets to the output; call after the output changes size. */
    resize(ratio: number) {
      pixelRatio = ratio;
      const [width, height] = output.size;
      aspect = width / Math.max(height, 1);
      scene.resize([width, height]);
      for (const half of near) half.resize(scaled(2));
      for (const quarter of far) quarter.resize(scaled(4));
      simulate.set({ params: { pixelRatio, viewHeight: height } });
      fit();
      for (const layer of layers) layer.set({ view: { resolution: [width, height] } });
      bright.set({ src: scene });
      for (const pass of blurs) pass.effect.set({ src: pass.src, blur: { texel: pass.src.texelSize } });
      composite.set({ scene, bloomNear: near[0], bloomFar: far[1] });
    },

    /** Moves or resizes the mark within the output. */
    place(value: HeroLayout) {
      layout = value;
      fit();
    },

    /** Builds every pipeline up front, so the first frame does not hitch. */
    async compile() {
      await Promise.all([
        simulate.compile(),
        ...layers.map((layer) => layer.compile(scene)),
        bright.compile(near[0]),
        ...blurs.map((pass) => pass.effect.compile(pass.dst)),
        composite.compile(output),
      ]);
    },

    move(values: HeroMotion) {
      simulate.set({ params: { ...values } });
    },

    look({ dark, text, fadeBottom, textDim }: HeroLook) {
      if (dark !== undefined) simulate.set({ params: { dark } });
      composite.set({
        params: {
          ...(dark === undefined ? {} : { dark }),
          ...(text === undefined ? {} : { textMin: text.min, textMax: text.max }),
          ...(fadeBottom === undefined ? {} : { fade: fadeBottom ? 1 : 0 }),
          ...(textDim === undefined ? {} : { textDim }),
        },
      });
    },

    render(currentFrame: Frame) {
      currentFrame.computePass((pass) => pass.dispatch(simulate, Math.ceil(field.count / WORKGROUP)));
      currentFrame.pass({ target: scene, clear: CLEAR }, (pass) => {
        for (const layer of layers) pass.draw(layer);
      });
      currentFrame.pass({ target: near[0], clear: CLEAR }, (pass) => pass.draw(bright));
      for (const blur of blurs) currentFrame.pass({ target: blur.dst, clear: CLEAR }, (pass) => pass.draw(blur.effect));
      currentFrame.pass({ target: output, clear: CLEAR }, (pass) => pass.draw(composite));
    },
  };
}
