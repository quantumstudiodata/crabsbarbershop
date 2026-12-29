import { and, asc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { db, schema as s } from "./db";
import { columnasDeBarberos, sustituyeDe } from "./columnasBarbero";
import { diaDeSemana, fechaLocal, finDeMes, lunesDe, sumarDias } from "./fechas";
import { cuentaGanancia } from "./ganancia";
import { MESES } from "./periodo";

// La "libreta" lleva lo mismo que la contadora llevaba en Excel: por día y por barbero, lo que cada quien le dejó al negocio
// (lo que cobró menos su comisión). Los pagos al equipo no son un egreso aquí: la comisión ya se quitó de cada monto.

export type Columna = { clave: string; nombre: string; sueldo: boolean };
/** `valores` solo trae a quien cobró algo ese día. */
export type DiaLibreta = { fecha: string; etiqueta: string; valores: Record<string, number>; total: number };
export type SemanaLibreta = { numero: number; dias: DiaLibreta[]; valores: Record<string, number>; total: number };
export type MesLibreta = {
  mes: string; titulo: string; hoy: string; columnas: Columna[]; semanas: SemanaLibreta[];
  egresos: { concepto: string; monto: number }[]; egresosTotal: number;
  /** Lo que dejaron todos al negocio. */ total: number;
  rentas: number; sueldos: number; descontado: number; utilidad: number;
  /** Lo que se le pagó al equipo en el mes: informativo, no se resta. */ pagosEquipo: number;
  historico: boolean;
};
export type FilaAnio = { mes: string; nombre: string; subtotal: number; total: number; rentas: number; descontado: number; sueldos: number; egresos: number; utilidad: number; origen: "historico" | "sistema" | "vacio" };

const DIA_NOMBRE = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const MES_CORTO = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const suma = (o: Record<string, number>) => Object.values(o).reduce((a, x) => a + x, 0);

/** Cómo se le paga a cada quien hoy (sueldo, renta, porcentaje...). */
async function formasDePago(barberiaId: string) {
  const reglas = await db.select({ id: s.reglasComision.barberoId, tipo: s.reglasComision.tipo }).from(s.reglasComision)
    .where(and(eq(s.reglasComision.barberiaId, barberiaId), isNull(s.reglasComision.vigenteHasta), isNull(s.reglasComision.servicioId)));
  return new Map(reglas.map((r) => [r.id, r.tipo as string]));
}

/** Quiénes salen en el mes: quienes cobraron algo y los barberos activos. Quien renta silla no: paga su renta aparte. */
async function columnas(barberiaId: string, conVentas: string[], formas: Map<string, string>): Promise<Columna[]> {
  const gente = await db.select({ id: s.usuarios.id, nombre: s.usuarios.nombre, activo: s.usuarios.activo, rol: s.usuarios.rol })
    .from(s.usuarios).where(eq(s.usuarios.barberiaId, barberiaId)).orderBy(asc(s.usuarios.nombre));
  const cols = gente
    .filter((g) => formas.get(g.id) !== "renta" && (conVentas.includes(g.id) || (g.activo && g.rol === "barbera")))
    .map((g) => ({ clave: g.id, nombre: g.nombre.split(" ")[0], sueldo: ["sueldo", "mixto"].includes(formas.get(g.id) ?? "") }));
  // Si dos se llaman igual, se agrega la inicial del apellido.
  for (const c of cols) if (cols.filter((x) => x.nombre === c.nombre).length > 1) {
    const g = gente.find((x) => x.id === c.clave)!;
    c.nombre = `${c.nombre} ${g.nombre.split(" ")[1]?.[0] ?? ""}`.trim();
  }
  return [...cols.filter((c) => !c.sueldo), ...cols.filter((c) => c.sueldo)];
}

/** Los gastos del negocio por categoría, sin los pagos al equipo. */
async function egresosDelMes(barberiaId: string, desde: string, hasta: string) {
  const gastos = await db.select({ categoria: s.gastos.categoria, monto: sql<number>`sum(${s.gastos.monto})::int` }).from(s.gastos)
    .where(and(eq(s.gastos.barberiaId, barberiaId), gte(s.gastos.fecha, desde), lte(s.gastos.fecha, hasta), isNull(s.gastos.canceladoEn)))
    .groupBy(s.gastos.categoria);
  const cats = await db.select({ nombre: s.categoriasGasto.nombre, orden: s.categoriasGasto.orden }).from(s.categoriasGasto).where(eq(s.categoriasGasto.barberiaId, barberiaId));
  const orden = (n: string) => cats.find((c) => c.nombre === n)?.orden ?? 98;
  return gastos.sort((a, b) => orden(a.categoria) - orden(b.categoria)).map((g) => ({ concepto: g.categoria, monto: g.monto }));
}

const etiquetaDia = (f: string) => `${DIA_NOMBRE[diaDeSemana(f)]} ${Number(f.slice(8))}-${MES_CORTO[Number(f.slice(5, 7)) - 1]}`;

export async function libretaMes(barberiaId: string, ym: string, zona: string): Promise<MesLibreta> {
  const desde = `${ym}-01`;
  const hasta = finDeMes(desde);
  const [cuenta, egresos, formas, [hist], [pagos]] = await Promise.all([
    cuentaGanancia(barberiaId, desde, hasta, zona),
    egresosDelMes(barberiaId, desde, hasta),
    formasDePago(barberiaId),
    db.select().from(s.historicoMensual).where(and(eq(s.historicoMensual.barberiaId, barberiaId), eq(s.historicoMensual.mes, ym))),
    db.select({ monto: sql<number>`coalesce(sum(${s.pagosComision.monto}),0)::int` }).from(s.pagosComision)
      .where(and(eq(s.pagosComision.barberiaId, barberiaId), eq(s.pagosComision.tipo, "pago"),
        sql`(${s.pagosComision.creadoEn} at time zone ${zona})::date between ${desde}::date and ${hasta}::date`)),
  ]);
  const g = cuenta(desde, hasta);
  const cols = await columnas(barberiaId, [...g.dejo.keys()], formas);
  const todas = new Set(cols.map((c) => c.clave));
  const semanas: SemanaLibreta[] = [];
  for (let l = lunesDe(desde), n = 1; l <= hasta; l = sumarDias(l, 7), n++) {
    const dias: DiaLibreta[] = [];
    for (let i = 0; i < 7; i++) {
      const f = sumarDias(l, i);
      if (f < desde || f > hasta) continue;
      const valores = Object.fromEntries([...cuenta(f, f).dejo].filter(([k]) => todas.has(k)));
      // El domingo solo aparece si hubo cobros.
      if (i === 6 && !Object.keys(valores).length) continue;
      dias.push({ fecha: f, etiqueta: etiquetaDia(f), valores, total: suma(valores) });
    }
    if (!dias.length) { n--; continue; }
    const valores: Record<string, number> = {};
    for (const d of dias) for (const [k, v] of Object.entries(d.valores)) valores[k] = (valores[k] ?? 0) + v;
    semanas.push({ numero: n, dias, valores, total: suma(valores) });
  }
  const base = { mes: ym, titulo: `${MESES[Number(ym.slice(5, 7)) - 1].toUpperCase()} ${ym.slice(0, 4)}`, hoy: fechaLocal(new Date(), zona), columnas: cols, semanas };
  if (hist) {
    const delExcel = !egresos.length;
    const egresosTotal = delExcel ? hist.egresos : g.egresos;
    return { ...base, historico: true, egresos: delExcel ? [{ concepto: "Egresos del mes", monto: hist.egresos }] : egresos, egresosTotal,
      total: hist.total, rentas: 0, sueldos: 0, descontado: 0, utilidad: hist.total - egresosTotal, pagosEquipo: 0 };
  }
  return { ...base, historico: false, egresos, egresosTotal: g.egresos, total: semanas.reduce((a, x) => a + x.total, 0),
    rentas: g.rentas, sueldos: g.sueldos, descontado: g.descontado, utilidad: g.resultado, pagosEquipo: pagos.monto };
}

/** Los 12 meses del año. Los meses que se llevaron en Excel salen de ahí; los demás, del sistema. */
export async function libretaAnio(barberiaId: string, y: string, zona: string): Promise<FilaAnio[]> {
  const [hist, cuenta, formas] = await Promise.all([
    db.select().from(s.historicoMensual).where(and(eq(s.historicoMensual.barberiaId, barberiaId), sql`${s.historicoMensual.mes} like ${`${y}-%`}`)),
    cuentaGanancia(barberiaId, `${y}-01-01`, `${y}-12-31`, zona),
    formasDePago(barberiaId),
  ]);
  return MESES.map((m, i) => {
    const ym = `${y}-${String(i + 1).padStart(2, "0")}`;
    const nombre = m.toUpperCase();
    const h = hist.find((x) => x.mes === ym);
    if (h) return { mes: ym, nombre, subtotal: h.subtotal, total: h.total, rentas: 0, descontado: 0, sueldos: 0, egresos: h.egresos, utilidad: h.total - h.egresos, origen: "historico" };
    const g = cuenta(`${ym}-01`, finDeMes(`${ym}-01`));
    const dejo = [...g.dejo];
    const total = dejo.reduce((a, [, v]) => a + v, 0);
    // El Subtotal del Excel de antes es lo de quienes van a comisión, sin quien tiene sueldo.
    const subtotal = dejo.filter(([id]) => !["sueldo", "mixto"].includes(formas.get(id) ?? "")).reduce((a, [, v]) => a + v, 0);
    return { mes: ym, nombre, subtotal, total, rentas: g.rentas, descontado: g.descontado, sueldos: g.sueldos, egresos: g.egresos, utilidad: g.resultado, origen: g.conDatos ? "sistema" : "vacio" };
  });
}

export type ColumnaAnual = { clave: string; nombre: string; /** Quién está hoy en esa columna. */ hoy: string; /** Cómo se armó, para explicarlo. */ nota: string };

/** Lo que cada barbero le dejó al negocio por mes en un año. Quien sustituye a alguien sigue en su misma columna. */
export async function libretaBarberos(barberiaId: string, y: string, zona: string) {
  const mes1 = sql<string>`to_char(min(${s.ventas.creadoEn}) at time zone ${zona}, 'YYYY-MM')`;
  const [todoHist, cuenta, formas, primeras, [negocio]] = await Promise.all([
    db.select().from(s.historicoMensual).where(eq(s.historicoMensual.barberiaId, barberiaId)),
    cuentaGanancia(barberiaId, `${y}-01-01`, `${y}-12-31`, zona),
    formasDePago(barberiaId),
    db.select({ id: s.conceptos.barberoId, nombre: s.usuarios.nombre, activo: s.usuarios.activo, desde: mes1 }).from(s.conceptos)
      .innerJoin(s.ventas, eq(s.ventas.id, s.conceptos.ventaId)).innerJoin(s.usuarios, eq(s.usuarios.id, s.conceptos.barberoId))
      .where(and(eq(s.ventas.barberiaId, barberiaId), eq(s.ventas.estado, "pagada"))).groupBy(s.conceptos.barberoId, s.usuarios.nombre, s.usuarios.activo),
    db.select({ slug: s.barberias.slug }).from(s.barberias).where(eq(s.barberias.id, barberiaId)),
  ]);
  const hist = todoHist.filter((h) => h.mes.startsWith(`${y}-`));
  const letras = [...new Set(todoHist.flatMap((h) => Object.keys(h.porColumna as Record<string, number>)))];
  const cols = columnasDeBarberos(letras, primeras.filter((p) => formas.get(p.id) !== "renta"), sustituyeDe(negocio?.slug));
  const de = new Map(cols.flatMap((c) => c.personas.map((p) => [p.id, String(c.numero)] as const)));
  const meses = MESES.map((m, i) => {
    const ym = `${y}-${String(i + 1).padStart(2, "0")}`;
    const valores: Record<string, number> = {};
    const h = hist.find((x) => x.mes === ym);
    if (h) for (const [k, v] of Object.entries(h.porColumna as Record<string, number>)) valores[String(cols.find((c) => c.letra === k)!.numero)] = v;
    else for (const [id, v] of cuenta(`${ym}-01`, finDeMes(`${ym}-01`)).dejo) { const k = de.get(id); if (k) valores[k] = (valores[k] ?? 0) + v; }
    return { mes: ym, nombre: `${m.toUpperCase()} ${y.slice(2)}`, valores, total: suma(valores) };
  });
  const enUso = cols.filter((c) => meses.some((m) => m.valores[c.numero] !== undefined));
  const mesTexto = (ym: string) => `${MESES[Number(ym.slice(5)) - 1].toLowerCase()} de ${ym.slice(0, 4)}`;
  const columnasAnio: ColumnaAnual[] = enUso.map((c) => {
    const ps = c.personas.filter((p) => p.desde <= `${y}-12`);
    const partes = [...(c.letra ? [`el barbero ${c.letra} del Excel anterior`] : []), ...ps.map((p) => `${p.nombre.split(" ")[0]} desde ${mesTexto(p.desde)}`)];
    return { clave: String(c.numero), nombre: `Barbero ${c.numero}`, hoy: ps[ps.length - 1]?.nombre.split(" ")[0] ?? "", nota: partes.join("; después, ") };
  });
  return { columnas: columnasAnio, meses };
}

/** Años con datos, del más reciente al más viejo, para los selectores. */
export async function aniosConDatos(barberiaId: string, hoy: string) {
  const h = await db.select({ mes: s.historicoMensual.mes }).from(s.historicoMensual).where(eq(s.historicoMensual.barberiaId, barberiaId));
  const anios = new Set([hoy.slice(0, 4), ...h.map((x) => x.mes.slice(0, 4))]);
  return [...anios].sort().reverse();
}


/** Meses (AAAA-MM) con algo que mostrar, y cuáles de ellos solo tienen los totales del Excel de antes, sin registros en la app. */
export async function mesesDeDescarga(barberiaId: string, zona: string) {
  const [h, v, g] = await Promise.all([
    db.select({ m: s.historicoMensual.mes }).from(s.historicoMensual).where(eq(s.historicoMensual.barberiaId, barberiaId)),
    db.selectDistinct({ m: sql<string>`to_char(${s.ventas.creadoEn} at time zone ${zona}, 'YYYY-MM')` }).from(s.ventas).where(eq(s.ventas.barberiaId, barberiaId)),
    db.selectDistinct({ m: sql<string>`to_char(${s.gastos.fecha}, 'YYYY-MM')` }).from(s.gastos).where(eq(s.gastos.barberiaId, barberiaId)),
  ]);
  const registros = new Set([...v, ...g].map((x) => x.m));
  return { conDatos: [...new Set([...h.map((x) => x.m), ...registros])].sort(), soloTotales: h.map((x) => x.m).filter((m) => !registros.has(m)) };
}

/** Meses (AAAA-MM) que tienen algo que mostrar: ventas, egresos o meses capturados del Excel. */
export const mesesConDatos = async (barberiaId: string, zona: string) => (await mesesDeDescarga(barberiaId, zona)).conDatos;
