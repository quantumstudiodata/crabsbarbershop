// Fotos de trabajos de Crabs, fijas en el código (en public/galeria, ya reducidas a webp).
// No se suben desde Ajustes: para agregar una, se pone el archivo en public/galeria y se agrega aquí.

export type Foto = { src: string; w: number; h: number };

const CRABS: Foto[] = [
  [1080, 1350], [901, 1350], [526, 658], [876, 876], [684, 782], [1080, 1349], [1080, 1350],
  [380, 476], [1080, 1350], [633, 791], [642, 803], [770, 1026], [1080, 1349], [1080, 1009],
].map(([w, h], i) => ({ src: `/galeria/crabs-${String(i + 1).padStart(2, "0")}.webp`, w, h }));

/** Fotos del negocio, si las tiene. "crabs" es la dirección real; "crabs-barberia" la de prueba. */
export function galeria(slug: string): Foto[] {
  return slug === "crabs" || slug === "crabs-barberia" ? CRABS : [];
}
