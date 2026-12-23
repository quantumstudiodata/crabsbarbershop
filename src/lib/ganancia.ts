import "server-only";
import { and, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { resumenPeriodo } from "./datos";
import { db, schema as t } from "./db";
import { faltantesDe } from "./faltantes";

const SUELDO = new Set(["sueldo", "mixto"]);

/**
 * La ganancia de unas fechas, con la misma cuenta que Movimientos:
 * lo vendido más las rentas de silla, menos los egresos y menos lo que le toca al equipo
 * (la comisión de lo vendido en esas fechas, menos faltantes autorizados, más los sueldos pagados en esas fechas).
 */
export async function gananciaEntre(bId: string, desde: string, hasta: string, zona: string) {
  const enP = (col: unknown) => sql`(${col} at time zone ${zona})::date between ${desde}::date and ${hasta}::date`;
  const [rp, pagosP, [g], reglas, generadas, falt] = await Promise.all([
    resumenPeriodo(bId, desde, hasta, zona),
    db.select({ id: t.pagosComision.barberoId, tipo: t.pagosComision.tipo, monto: sql<number>`sum(${t.pagosComision.monto})::int` }).from(t.pagosComision)
      .where(and(eq(t.pagosComision.barberiaId, bId), enP(t.pagosComision.creadoEn))).groupBy(t.pagosComision.barberoId, t.pagosComision.tipo),
    db.select({ m: sql<number>`coalesce(sum(${t.gastos.monto}), 0)::int` }).from(t.gastos)
      .where(and(eq(t.gastos.barberiaId, bId), gte(t.gastos.fecha, desde), lte(t.gastos.fecha, hasta), isNull(t.gastos.canceladoEn))),
    db.select({ id: t.reglasComision.barberoId, tipo: t.reglasComision.tipo }).from(t.reglasComision)
      .where(and(eq(t.reglasComision.barberiaId, bId), isNull(t.reglasComision.vigenteHasta), isNull(t.reglasComision.servicioId))),
    db.select({ id: t.conceptos.barberoId, comision: sql<number>`coalesce(sum(${t.conceptos.comision}), 0)::int` })
      .from(t.conceptos).innerJoin(t.ventas, eq(t.ventas.id, t.conceptos.ventaId))
      .where(and(eq(t.ventas.barberiaId, bId), eq(t.ventas.estado, "pagada"), enP(t.ventas.creadoEn))).groupBy(t.conceptos.barberoId),
    faltantesDe(bId, desde, hasta),
  ]);
  const ventas = rp.netas;
  const rentas = pagosP.filter((x) => x.tipo === "renta").reduce((a, x) => a + x.monto, 0);
  const egresos = g?.m ?? 0;
  const esSueldo = (id: string) => SUELDO.has(reglas.find((x) => x.id === id)?.tipo ?? "");
  const comisiones = generadas.filter((x) => !esSueldo(x.id))
    .reduce((a, x) => a + Math.max(x.comision - (falt.find((f) => f.usuarioId === x.id)?.monto ?? 0), 0), 0);
  const sueldos = pagosP.filter((x) => x.tipo === "pago" && esSueldo(x.id)).reduce((a, x) => a + x.monto, 0);
  const alEquipo = comisiones + sueldos;
  return { ventas, rentas, egresos, comisiones, sueldos, alEquipo, entro: ventas + rentas, resultado: ventas + rentas - egresos - alEquipo };
}
