import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, schema as s } from "./db";
import { finDeMes, lunesDe, sumarDias } from "./fechas";
import { cuentaGanancia } from "./ganancia";

// Finanzas de un mes o un año, con lo mismo que la semana: lo que entró, lo que se fue al equipo y a gastos, lo que quedó,
// lo más destacado, los servicios y el historial por grupos (semanas del mes o meses del año).
// Todo se suma en la base: un año entero no se trae venta por venta.

export type Agrupar = "semana" | "mes";
export type ServicioGrupo = { nombre: string; veces: number; monto: number };
export type PersonaGrupo = { id: string; nombre: string; avatar: string; servicios: number; vendido: number; comision: number; lista: ServicioGrupo[] };
export type PagoGrupo = { persona: string; nombre: string; avatar: string; tipo: "pago" | "renta"; monto: number; veces: number };
export type GrupoFinanzas = { clave: string; servicios: number; personas: PersonaGrupo[]; pagos: PagoGrupo[] };

/** Comisión de lo que cada quien vendió después de una fecha: lo que se debe hoy cubre primero lo más reciente. */
export async function comisionesDespues(barberiaId: string, fecha: string, zona: string) {
  const filas = await db.select({ id: s.conceptos.barberoId, m: sql<number>`sum(${s.conceptos.comision})::int` }).from(s.conceptos)
    .innerJoin(s.ventas, eq(s.ventas.id, s.conceptos.ventaId))
    .where(and(eq(s.ventas.barberiaId, barberiaId), eq(s.ventas.estado, "pagada"), sql`(${s.ventas.creadoEn} at time zone ${zona})::date > ${fecha}::date`)).groupBy(s.conceptos.barberoId);
  return new Map(filas.map((x) => [x.id, x.m]));
}

export async function finanzasPeriodo(barberiaId: string, desde: string, hasta: string, zona: string, agrupar: Agrupar) {
  const dia = sql`(${s.ventas.creadoEn} at time zone ${zona})::date`;
  const diaPago = sql`(${s.pagosComision.creadoEn} at time zone ${zona})::date`;
  const clave = (d: typeof dia) => (agrupar === "semana" ? sql<string>`to_char(date_trunc('week', ${d}), 'YYYY-MM-DD')` : sql<string>`to_char(${d}, 'YYYY-MM')`);
  const pagada = and(eq(s.ventas.barberiaId, barberiaId), eq(s.ventas.estado, "pagada"), sql`${dia} between ${desde}::date and ${hasta}::date`);

  const [servPersona, [vn], porDia, pagos, gente, cuenta] = await Promise.all([
    db.select({ k: clave(dia), id: s.conceptos.barberoId, nombre: s.conceptos.nombreServicio, veces: sql<number>`count(*)::int`, monto: sql<number>`sum(${s.conceptos.precioCobrado})::int`, comision: sql<number>`sum(${s.conceptos.comision})::int` })
      .from(s.conceptos).innerJoin(s.ventas, eq(s.ventas.id, s.conceptos.ventaId)).where(pagada).groupBy(sql`1`, s.conceptos.barberoId, s.conceptos.nombreServicio),
    db.select({ n: sql<number>`count(*)::int` }).from(s.ventas).where(pagada),
    db.select({ f: sql<string>`to_char(${dia}, 'YYYY-MM-DD')`, n: sql<number>`count(*)::int` })
      .from(s.conceptos).innerJoin(s.ventas, eq(s.ventas.id, s.conceptos.ventaId)).where(pagada).groupBy(sql`1`).orderBy(sql`2 desc`).limit(1),
    db.select({ k: clave(diaPago), persona: s.pagosComision.barberoId, tipo: s.pagosComision.tipo, monto: sql<number>`sum(${s.pagosComision.monto})::int`, veces: sql<number>`count(*)::int` })
      .from(s.pagosComision).where(and(eq(s.pagosComision.barberiaId, barberiaId), sql`${s.pagosComision.monto} <> 0`, sql`${diaPago} between ${desde}::date and ${hasta}::date`))
      .groupBy(sql`1`, s.pagosComision.barberoId, s.pagosComision.tipo),
    db.select({ id: s.usuarios.id, nombre: s.usuarios.nombre, avatar: s.usuarios.avatar }).from(s.usuarios).where(eq(s.usuarios.barberiaId, barberiaId)),
    cuentaGanancia(barberiaId, desde, hasta, zona),
  ]);
  const quien = (id: string) => gente.find((x) => x.id === id) ?? { id, nombre: "Sin nombre", avatar: "" };
  const corto = (n: string) => n.split(" ")[0];

  // Lo más destacado.
  const porPersona = new Map<string, { vendido: number; servicios: number }>();
  const serv = new Map<string, { nombre: string; veces: number; monto: number; quien: Map<string, number> }>();
  for (const x of servPersona) {
    const p = porPersona.get(x.id) ?? { vendido: 0, servicios: 0 };
    p.vendido += x.monto; p.servicios += x.veces; porPersona.set(x.id, p);
    const v = serv.get(x.nombre) ?? { nombre: x.nombre, veces: 0, monto: 0, quien: new Map() };
    v.veces += x.veces; v.monto += x.monto; v.quien.set(x.id, (v.quien.get(x.id) ?? 0) + x.veces); serv.set(x.nombre, v);
  }
  const ranking = [...porPersona.entries()].map(([id, x]) => ({ id, nombre: corto(quien(id).nombre), ...x }));
  const mejor = [...ranking].sort((a, b) => b.vendido - a.vendido)[0] ?? null;
  const masServicios = [...ranking].sort((a, b) => b.servicios - a.servicios)[0] ?? null;
  const vendido = ranking.reduce((a, x) => a + x.vendido, 0), ventas = vn?.n ?? 0;
  const servicios = [...serv.values()].sort((a, b) => b.veces - a.veces || b.monto - a.monto)
    .map((x) => ({ nombre: x.nombre, veces: x.veces, monto: x.monto, quien: corto(quien([...x.quien.entries()].sort((a, b) => b[1] - a[1])[0][0]).nombre) }));

  // El historial: cada grupo, del más reciente al más viejo, con lo de cada persona y los pagos.
  const claves = [...new Set([...servPersona.map((x) => x.k), ...pagos.map((x) => x.k)])].sort().reverse();
  const grupos: GrupoFinanzas[] = claves.map((k) => {
    const suyos = servPersona.filter((x) => x.k === k);
    const personas: PersonaGrupo[] = [...new Set(suyos.map((x) => x.id))].map((id) => {
      const p = quien(id), xs = suyos.filter((x) => x.id === id);
      const suma = (f: (x: (typeof xs)[number]) => number) => xs.reduce((a, x) => a + f(x), 0);
      return { id, nombre: p.nombre, avatar: p.avatar, servicios: suma((x) => x.veces), vendido: suma((x) => x.monto), comision: suma((x) => x.comision),
        lista: xs.map((x) => ({ nombre: x.nombre, veces: x.veces, monto: x.monto })).sort((a, b) => b.veces - a.veces || b.monto - a.monto) };
    }).sort((a, b) => b.vendido - a.vendido);
    return { clave: k, servicios: personas.reduce((a, p) => a + p.servicios, 0), personas,
      pagos: pagos.filter((x) => x.k === k).map((x) => { const q = quien(x.persona); return { persona: x.persona, nombre: q.nombre, avatar: q.avatar, tipo: x.tipo as "pago" | "renta", monto: x.monto, veces: x.veces }; }) };
  });

  // La gráfica de un mes: lo que quedó cada semana, solo con los días de ese mes.
  const semanas: { clave: string; quedo: number }[] = [];
  if (agrupar === "semana") for (let f = desde; f <= hasta;) {
    const lunes = lunesDe(f), fin = sumarDias(lunes, 6) < hasta ? sumarDias(lunes, 6) : hasta;
    const x = cuenta(f, fin);
    if (x.conDatos) semanas.push({ clave: lunes, quedo: x.resultado });
    f = sumarDias(fin, 1);
  }
  return {
    ganancia: cuenta(desde, hasta), semanas, vendido, servicios, grupos,
    destacados: { mejor, masServicios, ticket: ventas ? Math.round(vendido / ventas / 100) * 100 : 0, ventas, servicios: ranking.reduce((a, x) => a + x.servicios, 0), top: servicios[0] ?? null, diaTop: porDia[0]?.n ? { fecha: porDia[0].f, servicios: porDia[0].n } : null },
  };
}
export const hastaDe = (v: { mes: string } | { anio: string }, hoy: string) => { const fin = "mes" in v ? finDeMes(`${v.mes}-01`) : `${v.anio}-12-31`; return fin > hoy ? hoy : fin; };
