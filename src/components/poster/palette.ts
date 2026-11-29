/**
 * Poster colour schemes, chosen per place from its id so a place keeps the
 * same look on its card, status page and viewer intro.
 */
export type PosterPalette = {
  /** Background (CSS). */
  background: string;
  /** Title colour. */
  title: string;
  /** Small text colour. */
  caption: string;
};

export const PALETTES: PosterPalette[] = [
  { background: "linear-gradient(160deg, #3a2430 0%, #6a3b3f 60%, #a8573a 100%)", title: "#f2d08b", caption: "#f4e6d0" },
  { background: "linear-gradient(160deg, #5e1714 0%, #7c1d1a 100%)", title: "#e8b55c", caption: "#f3dcc6" },
  { background: "radial-gradient(90% 70% at 70% 30%, #33241a 0%, #140e0c 75%)", title: "#e8a25a", caption: "#ead3b0" },
  { background: "linear-gradient(160deg, #1f3b3a 0%, #2d4f47 100%)", title: "#f2d08b", caption: "#e5eee6" },
];

function hash(text: string): number {
  let value = 0;
  for (const char of text) value = (value * 31 + char.charCodeAt(0)) >>> 0;
  return value;
}

export function paletteFor(id: string): PosterPalette {
  return PALETTES[hash(id) % PALETTES.length];
}
