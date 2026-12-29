import "server-only";
import { and, eq, like, not, sql } from "drizzle-orm";
import { elegirRegla } from "./comisiones";
import { copiaRegla, reglasDe } from "./datos";
import { db, schema as s } from "./db";
import { POR_ENTREGAR } from "./pagosAuto";

// Las finanzas de una sola persona: lo que vendió, lo que ganó y lo que ya le pagaron (o, si renta silla, lo que cobró y lo que pagó de renta).
// Todo se busca con su id: aquí nunca se lee lo de otra persona ni lo del negocio.

export type ServicioMio = { nombre: string; precio: number; comision: number };
export type PagoMio = { id: string; monto: number; renta: boolean; forma: string };
export type DiaMio = { fecha: string; vendido: number; comision: number; servicios: ServicioMio[]; pagos: PagoMio[] };

export async function finanzasPersona(barberiaId: string, persona: string, desde: string, hasta: string, zona: string) {
  const fv = sql<string>`to_char(${s.ventas.creadoEn} at time zone ${zona}, 'YYYY-MM-DD')`;
  const fp = sql<string>`to_char(${s.pagosComision.creadoEn} at time zone ${zona}, 'YYYY-MM-DD')`;
  const [conceptos, propinas, pagos, reglas] = await Promise.all([
    db.select({ f: fv, venta: s.ventas.id, nombre: s.conceptos.nombreServicio, precio: s.conceptos.precioCobrado, comision: s.conceptos.comision })
      .from(s.conceptos).innerJoin(s.ventas, eq(s.ventas.id, s.conceptos.ventaId))
      .where(and(eq(s.ventas.barberiaId, barberiaId), eq(s.conceptos.barberoId, persona), eq(s.ventas.estado, "pagada"), sql`${fv} between ${desde} and ${hasta}`)).orderBy(s.ventas.creadoEn),
    db.select({ f: fv, monto: s.propinas.monto }).from(s.propinas).innerJoin(s.ventas, eq(s.ventas.id, s.propinas.ventaId))
      .where(and(eq(s.ventas.barberiaId, barberiaId), eq(s.propinas.barberoId, persona), eq(s.ventas.estado, "pagada"), sql`${fv} between ${desde} and ${hasta}`)),
    // Lo que todavía espera el corte no lo ha recibido: sale en lo que le falta recibir, no como pago. Los anulados quedan en cero.
    db.select({ id: s.pagosComision.id, f: fp, tipo: s.pagosComision.tipo, monto: s.pagosComision.monto, nota: s.pagosComision.nota }).from(s.pagosComision)
      .where(and(eq(s.pagosComision.barberiaId, barberiaId), eq(s.pagosComision.barberoId, persona), sql`${s.pagosComision.monto} <> 0`,
        not(like(s.pagosComision.nota, `${POR_ENTREGAR}:%`)), sql`${fp} between ${desde} and ${hasta}`)).orderBy(s.pagosComision.creadoEn),
    reglasDe(barberiaId),
  ]);
  const regla = copiaRegla(elegirRegla(reglas, persona, null, new Date()));
  const renta = regla?.tipo === "renta";
  const dias = new Map<string, DiaMio>();
  const dia = (f: string) => { const d = dias.get(f) ?? { fecha: f, vendido: 0, comision: 0, servicios: [], pagos: [] }; dias.set(f, d); return d; };
  for (const c of conceptos) {
    const d = dia(c.f), comision = renta ? 0 : c.comision;
    d.vendido += c.precio; d.comision += comision; d.servicios.push({ nombre: c.nombre, precio: c.precio, comision });
  }
  for (const p of pagos) {
    const i = p.nota.indexOf(": ");
    dia(p.f).pagos.push({ id: p.id, monto: p.monto, renta: p.tipo === "renta", forma: i > 0 && i < 30 ? p.nota.slice(0, i) : "" });
  }
  const lista = [...dias.values()].sort((a, b) => b.fecha.localeCompare(a.fecha));

  /** Lo sumado entre dos fechas (dentro de lo leído). */
  const entre = (a: string, b: string) => {
    const ds = lista.filter((d) => d.fecha >= a && d.fecha <= b);
    const vendido = ds.reduce((n, d) => n + d.vendido, 0), comision = ds.reduce((n, d) => n + d.comision, 0);
    const pagado = ds.flatMap((d) => d.pagos).filter((p) => p.renta === renta).reduce((n, p) => n + p.monto, 0);
    const servicios = ds.reduce((n, d) => n + d.servicios.length, 0);
    return { dias: ds, vendido, comision, pagado, servicios, clientes: new Set(conceptos.filter((c) => c.f >= a && c.f <= b).map((c) => c.venta)).size,
      propinas: propinas.filter((p) => p.f >= a && p.f <= b).reduce((n, p) => n + p.monto, 0), conDatos: ds.length > 0 };
  };
  return { regla, renta, dias: lista, entre };
}

/** Los meses (AAAA-MM) en los que esa persona tiene ventas. */
export async function mesesPersona(barberiaId: string, persona: string, zona: string) {
  const m = sql<string>`to_char(${s.ventas.creadoEn} at time zone ${zona}, 'YYYY-MM')`;
  const filas = await db.selectDistinct({ m }).from(s.conceptos).innerJoin(s.ventas, eq(s.ventas.id, s.conceptos.ventaId))
    .where(and(eq(s.ventas.barberiaId, barberiaId), eq(s.conceptos.barberoId, persona), eq(s.ventas.estado, "pagada")));
  return filas.map((x) => x.m).sort();
}
