// Emojis en estilo pixel, blanco con negro, para las reseñas de la página de reservaciones.
// Se guardan como el emoji normal (por ejemplo "😀") y al mostrarse se cambian por su dibujo en pixeles.
// Cada dibujo es de 12 x 12: "k" negro, "w" blanco, "." transparente.

const CARA = [
  "....kkkk....",
  "..kkwwwwkk..",
  ".kwwwwwwwwk.",
  ".kwwwwwwwwk.",
  "kwwwwwwwwwwk",
  "kwwwwwwwwwwk",
  "kwwwwwwwwwwk",
  "kwwwwwwwwwwk",
  ".kwwwwwwwwk.",
  ".kwwwwwwwwk.",
  "..kkwwwwkk..",
  "....kkkk....",
];

/** Encima de la cara pone los rasgos: cada renglón es [fila, columna, "kkw..."]. */
function cara(rasgos: [number, number, string][]): string[] {
  const g = CARA.map((r) => r.split(""));
  for (const [f, c, t] of rasgos) t.split("").forEach((ch, i) => { if (ch !== ".") g[f][c + i] = ch; });
  return g.map((r) => r.join(""));
}

const OJOS: [number, number, string][] = [[4, 3, "k....k"], [5, 3, "k....k"]];

const DIBUJOS: { ch: string; nombre: string; px: string[] }[] = [
  { ch: "😀", nombre: "Sonrisa", px: cara([...OJOS, [7, 3, "k....k"], [8, 4, "kkkk"]]) },
  { ch: "😁", nombre: "Sonrisa grande", px: cara([...OJOS, [7, 3, "kkkkkk"], [8, 3, "kwwwwk"], [9, 4, "kkkk"]]) },
  { ch: "😆", nombre: "Risa", px: cara([[4, 3, "k....k"], [5, 4, "k..k"], [6, 3, "k....k"], [7, 3, "kkkkkk"], [8, 4, "kkkk"]]) },
  { ch: "😍", nombre: "Enamorado", px: cara([[3, 2, "k.k..k.k"], [4, 2, "kkk..kkk"], [5, 3, "k....k"], [7, 3, "k....k"], [8, 4, "kkkk"]]) },
  { ch: "😎", nombre: "Lentes", px: cara([[4, 1, "kkkkkkkkkk"], [5, 1, "kkkk..kkkk"], [6, 2, "kk....kk"], [8, 4, "kkkk"], [7, 8, "k"]]) },
  { ch: "😉", nombre: "Guiño", px: cara([[5, 2, "kkk"], [4, 8, "k"], [5, 8, "k"], [7, 3, "k....k"], [8, 4, "kkkk"]]) },
  { ch: "😛", nombre: "Lengua", px: cara([...OJOS, [7, 3, "kkkkkk"], [8, 5, "kk"], [9, 5, "kk"]]) },
  { ch: "😮", nombre: "Sorpresa", px: cara([...OJOS, [7, 4, "kkkk"], [8, 4, "kwwk"], [9, 4, "kkkk"]]) },
  {
    ch: "❤️", nombre: "Corazón", px: [
      "............",
      "..kkk..kkk..",
      ".kwwwkkwwwk.",
      "kwwwwwwwwwwk",
      "kwwwwwwwwwwk",
      "kwwwwwwwwwwk",
      ".kwwwwwwwwk.",
      "..kwwwwwwk..",
      "...kwwwwk...",
      "....kwwk....",
      ".....kk.....",
      "............",
    ],
  },
  {
    ch: "🔥", nombre: "Fuego", px: [
      ".....k......",
      "....kwk.....",
      "....kwwk..k.",
      "...kwwwk.kwk",
      "..kwwwwwkwwk",
      "..kwwkwwwwwk",
      ".kwwkkwwwwk.",
      ".kwkkkkwwwk.",
      ".kwkkkkkwwk.",
      "..kwkkkkwk..",
      "...kwwwwk...",
      "....kkkk....",
    ],
  },
  {
    ch: "👍", nombre: "Bien", px: [
      "....kk......",
      "...kwk......",
      "...kwk......",
      "..kwwk......",
      "kkkwwkkkkkk.",
      "kwkwwwwwwwwk",
      "kwkwwwwkkkk.",
      "kwkwwwwwwwwk",
      "kwkwwwwkkkk.",
      "kwkwwwwwwwk.",
      "kkkkkkkkkk..",
      "............",
    ],
  },
  {
    ch: "💈", nombre: "Barbería", px: [
      "....kkkk....",
      "...kwwwwk...",
      "..kkkkkkkk..",
      "...kwwkkk...",
      "...kwkkwk...",
      "...kkkwwk...",
      "...kkwwkk...",
      "...kwwkkk...",
      "...kwkkwk...",
      "..kkkkkkkk..",
      "...kwwwwk...",
      "....kkkk....",
    ],
  },
];

/** Dibujo en SVG: un rectángulo por cada tramo seguido del mismo color. */
function svg(px: string[]): string {
  let r = "";
  px.forEach((fila, y) => {
    let x = 0;
    while (x < fila.length) {
      const c = fila[x];
      let n = 1;
      while (x + n < fila.length && fila[x + n] === c) n++;
      if (c !== ".") r += `<rect x="${x}" y="${y}" width="${n}" height="1" fill="${c === "k" ? "#0c0d0f" : "#f4f6f8"}"/>`;
      x += n;
    }
  });
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12" shape-rendering="crispEdges">${r}</svg>`)}`;
}

export type EmojiPixel = { ch: string; nombre: string; src: string };
export const EMOJIS: EmojiPixel[] = DIBUJOS.map((d) => ({ ch: d.ch, nombre: d.nombre, src: svg(d.px) }));

// Busca los emojis del juego en un texto (con o sin el selector de variante U+FE0F).
const base = (ch: string) => ch.replace(/️/g, "");
const PATRON = new RegExp(`(${EMOJIS.map((e) => base(e.ch).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\uFE0F?").join("|")})`, "gu");

/** Parte un texto en pedazos: texto normal o emoji pixel. */
export function partes(texto: string): ({ t: string } | { e: EmojiPixel })[] {
  const xs: ({ t: string } | { e: EmojiPixel })[] = [];
  for (const p of texto.split(PATRON)) {
    if (!p) continue;
    const e = EMOJIS.find((x) => base(x.ch) === base(p));
    xs.push(e ? { e } : { t: p });
  }
  return xs;
}
