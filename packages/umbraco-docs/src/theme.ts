/**
 * The plum every TheBuilder Umbraco docs site shares, from the middle of the family's
 * indigo-violet-magenta gradient. Each shade meets WCAG AA (4.5:1) as link text on its mode's
 * background and with its button label: white on the light shade (5.6:1), dark on the dark shade
 * (9.1:1), which Blume picks automatically.
 */
export const DOCS_ACCENT = { light: "#9a3fb8", dark: "#d794ee" } as const;

/**
 * The shared Blume theme for package docs sites, so they look like one family. Spread it into
 * `theme` in `blume.config.ts`, before any site-specific settings. Needs Blume 2, which takes an
 * accent per color mode.
 */
export const docsTheme = {
  accent: DOCS_ACCENT,
  fonts: { display: "inter-tight" },
} as const;
