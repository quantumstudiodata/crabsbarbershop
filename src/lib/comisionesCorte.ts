import "server-only";
import { and, asc, eq, like, sql } from "drizzle-orm";
import { elegirRegla } from "./comisiones";
import { reglasDe, ventasEntre } from "./datos";
import { db, schema as s } from "./db";
import { cuentaDe, periodoDePago } from "./equipo";
import { fechaCorta, fechaLocal } from "./fechas";
import { POR_ENTREGAR } from "./pagosAuto";

export type ComisionCorte = { id: string; nombre: string; avatar: string; servicios: number; monto: number };
export type EntregaCorte = { id: string; nombre: string; avatar: string; monto: number; detalle: string };

/** Lo que generó cada persona con las ventas de un turno de caja: servicios y comisión. */
export async function comisionesDeTurno(barberiaId: string, turnoId: string): Promise<ComisionCorte[]> {
  const filas = await db
    .select({ id: s.conceptos.barberoId, nombre: s.usuarios.nombre, avatar: s.usuarios.avatar, servicios: sql<number>`count(*)::int`, monto: sql<number>`coalesce(sum(${s.conceptos.comision}), 0)::int` })
    .from(s.conceptos)
    .innerJoin(s.ventas, eq(s.ventas.id, s.conceptos.ventaId))
    .innerJoin(s.usuarios, eq(s.usuarios.id, s.conceptos.barberoId))
    .where(and(eq(s.ventas.barberiaId, barberiaId), eq(s.ventas.turnoId, turnoId), eq(s.ventas.estado, "pagada")))
    .groupBy(s.conceptos.barberoId, s.usuarios.nombre, s.usuarios.avatar)
    .orderBy(asc(s.usuarios.nombre));
  return filas.filter((x): x is ComisionCorte => !!x.id);
}

export type PropinaCorte = { id: string; nombre: string; avatar: string; efectivo: number; otro: number };

/**
 * Propinas de las ventas de un turno, por persona: las de efectivo ya están en la caja y se entregan de ella;
 * las de tarjeta o transferencia llegaron al banco y se entregan de la caja o por transferencia. Se reparten una sola vez, al cerrar ese turno.
 */
export async function propinasDeTurno(barberiaId: string, turnoId: string): Promise<PropinaCorte[]> {
  const filas = await db
    .select({ id: s.propinas.barberoId, nombre: s.usuarios.nombre, avatar: s.usuarios.avatar,
      efectivo: sql<number>`coalesce(sum(case when ${s.propinas.esEfectivo} then ${s.propinas.monto} else 0 end), 0)::int`,
      otro: sql<number>`coalesce(sum(case when ${s.propinas.esEfectivo} then 0 else ${s.propinas.monto} end), 0)::int` })
    .from(s.propinas).innerJoin(s.ventas, eq(s.ventas.id, s.propinas.ventaId)).innerJoin(s.usuarios, eq(s.usuarios.id, s.propinas.barberoId))
    .where(and(eq(s.ventas.barberiaId, barberiaId), eq(s.ventas.turnoId, turnoId), eq(s.ventas.estado, "pagada")))
    .groupBy(s.propinas.barberoId, s.usuarios.nombre, s.usuarios.avatar).orderBy(asc(s.usuarios.nombre));
  return filas.filter((x) => x.efectivo + x.otro > 0);
}

/** "13 de noviembre" pasa a "del 13 de noviembre"; lo que ya empieza con "de" o "del" se deja igual. */
const conFecha = (t: string, hoy?: string) => {
  const x = t.trim();
  if (!x) return "de días anteriores";
  // Lo liquidado hoy mismo se llama "de hoy", para no leer "del 16 de noviembre y de hoy" el mismo día.
  if (hoy && (x === hoy || x === `del ${hoy}` || x === `de ${hoy}`)) return "de hoy";
  return /^(de|del)\s/i.test(x) ? x : `del ${x}`;
};

/** Comisiones ya liquidadas que esperan entregarse en efectivo, más las que se liquidan hoy al hacer el corte. */
export async function entregasDeCorte(barberiaId: string, zona: string, desdePago: string | null): Promise<EntregaCorte[]> {
  const hoy = fechaLocal(new Date(), zona);
  const pendientes = await db
    .select({ id: s.pagosComision.barberoId, monto: s.pagosComision.monto, nota: s.pagosComision.nota, nombre: s.usuarios.nombre, avatar: s.usuarios.avatar })
    .from(s.pagosComision).innerJoin(s.usuarios, eq(s.usuarios.id, s.pagosComision.barberoId))
    .where(and(eq(s.pagosComision.barberiaId, barberiaId), eq(s.pagosComision.tipo, "pago"), like(s.pagosComision.nota, `${POR_ENTREGAR}:%`), sql`${s.pagosComision.monto} > 0`))
    // Lo más viejo primero: así las fechas se leen en orden ("10 al 15 nov y 16 al 22 nov").
    .orderBy(s.pagosComision.semana, s.pagosComision.creadoEn);
  const mapa = new Map<string, EntregaCorte>();
  const sumar = (id: string, nombre: string, avatar: string, monto: number, detalle: string) => {
    const x = mapa.get(id) ?? { id, nombre, avatar, monto: 0, detalle: "" };
    x.monto += monto; x.detalle = [...new Set([...x.detalle.split(" y "), detalle].filter(Boolean))].join(" y ");
    mapa.set(id, x);
  };
  for (const p of pendientes) sumar(p.id, p.nombre, p.avatar, p.monto, conFecha(p.nota.slice(POR_ENTREGAR.length + 2).replace(/^Pago automático\s*/, ""), fechaCorta(hoy)));
  // Periodos que se pagan hoy y terminan hoy: se liquidan al cerrar la caja con lo vendido en el día.
  if (desdePago) {
    const reglas = await reglasDe(barberiaId);
    const gente = await db.select({ id: s.usuarios.id, nombre: s.usuarios.nombre, avatar: s.usuarios.avatar, rol: s.usuarios.rol }).from(s.usuarios)
      .where(and(eq(s.usuarios.barberiaId, barberiaId), eq(s.usuarios.activo, true)));
    for (const g of gente.filter((x) => x.rol === "barbera" || x.rol === "encargada")) {
      const r = elegirRegla(reglas, g.id, null, new Date());
      if (!r || r.tipo === "renta" || (r.formaPago ?? "efectivo") !== "efectivo") continue;
      const per = periodoDePago(r, hoy);
      if (per.hasta !== hoy || per.pago !== hoy) continue;
      const desde = per.desde < desdePago ? desdePago : per.desde;
      const { ventas } = await ventasEntre(barberiaId, desde, hoy, { zona, barberoId: g.id });
      const c = await cuentaDe(barberiaId, g.id, desde, hoy, ventas.filter((v) => v.estado === "pagada"));
      const monto = Math.round(c.saldo / 100) * 100;
      if (monto > 0) sumar(g.id, g.nombre, g.avatar, monto, desde === hoy ? "de hoy" : `del ${fechaCorta(desde)} al ${fechaCorta(hoy)}`);
    }
  }
  return [...mapa.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
}
