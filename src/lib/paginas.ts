/** Páginas por grupos completos (días, semanas, meses o personas): cada página lleva al menos dos y se le suman más mientras quepan en `limite` renglones. */
export function paginasDeGrupos<T>(grupos: T[], renglones: (g: T) => number, pagina: number, limite: number) {
  const paginas: { grupos: T[]; n: number }[] = [];
  for (const g of grupos) {
    const n = renglones(g), u = paginas[paginas.length - 1];
    if (u && (u.grupos.length < 2 || u.n + n <= limite)) { u.grupos.push(g); u.n += n; } else paginas.push({ grupos: [g], n });
  }
  const total = Math.max(1, paginas.length), actual = Math.min(Math.max(1, pagina), total);
  return { pagina: actual, paginas: total, grupos: paginas[actual - 1]?.grupos ?? [] };
}
