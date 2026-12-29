// "Barbero 1", "Barbero 2"...: las columnas del reporte anual por barbero. Quien sustituye a alguien sigue en su misma
// columna, para que el año se lea de corrido aunque cambie la persona.

export type Ocupante = { id: string; nombre: string; activo: boolean; /** Mes (AAAA-MM) de su primera venta. */ desde: string };
export type ColumnaBarbero = { numero: number; /** La letra que tenía en el Excel de antes (A, B...). */ letra?: string; personas: Ocupante[] };

/** En Crabs, a quién sustituyó cada quien: Leonardo entró en noviembre de 2026 en lugar del barbero A, y Berenice es la B. */
const SUSTITUYE: Record<string, Record<string, string>> = {
  crabs: { leonardo: "A", berenice: "B" },
  "crabs-barberia": { leonardo: "A", berenice: "B" },
};
export const sustituyeDe = (slug: string | null | undefined) => SUSTITUYE[slug ?? ""] ?? {};

const llave = (nombre: string) => nombre.trim().split(" ")[0].toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/**
 * Reparte a las personas en columnas: primero las del Excel de antes. Quien está anotado como sustituto va en la suya;
 * quien entra después ocupa la primera columna donde ya no trabaja nadie; si no hay, se abre una nueva (Barbero 3).
 */
export function columnasDeBarberos(letras: string[], personas: Ocupante[], sustituye: Record<string, string>): ColumnaBarbero[] {
  const cols: ColumnaBarbero[] = [...letras].sort().map((letra, i) => ({ numero: i + 1, letra, personas: [] }));
  const orden = [...personas].sort((a, b) => a.desde.localeCompare(b.desde) || a.nombre.localeCompare(b.nombre));
  const anotada = (p: Ocupante) => cols.find((c) => c.letra && c.letra === sustituye[llave(p.nombre)]);
  for (const p of orden) anotada(p)?.personas.push(p);
  for (const p of orden) {
    if (anotada(p)) continue;
    const libre = cols.find((c) => c.personas.every((x) => !x.activo && x.desde < p.desde));
    if (libre) libre.personas.push(p); else cols.push({ numero: cols.length + 1, personas: [p] });
  }
  return cols;
}
