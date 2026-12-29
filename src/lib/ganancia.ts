import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, schema as t } from "./db";

const SUELDO = new Set(["sueldo", "mixto"]);

export type Ganancia = {
  ventas: number; rentas: number; egresos: number;
  /** Comisiones de lo vendido, ya sin los faltantes que se le descuentan al equipo. */
  comisiones: number; descontado: number; sueldos: number; alEquipo: number;
  entro: number; resultado: number;
  /** Lo que cada persona le dejó al negocio: lo que cobró menos su comisión. */
  dejo: Map<string, number>;
  conDatos: boolean;
};

/**
 * La ganancia, una sola cuenta para Movimientos, Resumen y Finanzas:
 * lo vendido más las rentas de silla, menos los egresos y menos lo que le toca al equipo
 * (la comisión de lo vendido en esas fechas, menos faltantes autorizados, más los sueldos pagados en esas fechas).
 *
 * Trae una vez los movimientos de las fechas pedidas y devuelve la cuenta de cualquier tramo dentro de ellas,
 * para que una gráfica de semanas o meses no repita las consultas.
 */
export async function cuentaGanancia(bId: string, desde: string, hasta: string, zona: string) {
  const diaDe = (col: typeof t.ventas.creadoEn | typeof t.pagosComision.creadoEn) => sql<string>`to_char(${col} at time zone ${zona}, 'YYYY-MM-DD')`;
  const fv = diaDe(t.ventas.creadoEn), fp = diaDe(t.pagosComision.creadoEn);
  const [ventas, personas, pagos, gastos, faltantes, reglas] = await Promise.all([
    db.select({ f: fv, m: sql<number>`sum(${t.ventas.total})::int` }).from(t.ventas)
      .where(and(eq(t.ventas.barberiaId, bId), eq(t.ventas.estado, "pagada"), sql`${fv} between ${desde} and ${hasta}`)).groupBy(sql`1`),
    db.select({ f: fv, id: t.conceptos.barberoId, cobrado: sql<number>`sum(${t.conceptos.precioCobrado})::int`, comision: sql<number>`sum(${t.conceptos.comision})::int` })
      .from(t.conceptos).innerJoin(t.ventas, eq(t.ventas.id, t.conceptos.ventaId))
      .where(and(eq(t.ventas.barberiaId, bId), eq(t.ventas.estado, "pagada"), sql`${fv} between ${desde} and ${hasta}`)).groupBy(sql`1`, t.conceptos.barberoId),
    db.select({ f: fp, id: t.pagosComision.barberoId, tipo: t.pagosComision.tipo, m: sql<number>`sum(${t.pagosComision.monto})::int` }).from(t.pagosComision)
      .where(and(eq(t.pagosComision.barberiaId, bId), sql`${fp} between ${desde} and ${hasta}`)).groupBy(sql`1`, t.pagosComision.barberoId, t.pagosComision.tipo),
    db.select({ f: sql<string>`${t.gastos.fecha}::text`, m: sql<number>`sum(${t.gastos.monto})::int` }).from(t.gastos)
      .where(and(eq(t.gastos.barberiaId, bId), isNull(t.gastos.canceladoEn), sql`${t.gastos.fecha} between ${desde}::date and ${hasta}::date`)).groupBy(t.gastos.fecha),
    db.select({ f: sql<string>`${t.faltantesCaja.fecha}::text`, id: t.faltantesCaja.usuarioId, m: sql<number>`sum(${t.faltantesCaja.monto})::int` }).from(t.faltantesCaja)
      .where(and(eq(t.faltantesCaja.barberiaId, bId), eq(t.faltantesCaja.estado, "autorizado"), sql`${t.faltantesCaja.fecha} between ${desde}::date and ${hasta}::date`))
      .groupBy(t.faltantesCaja.fecha, t.faltantesCaja.usuarioId),
    db.select({ id: t.reglasComision.barberoId, tipo: t.reglasComision.tipo }).from(t.reglasComision)
      .where(and(eq(t.reglasComision.barberiaId, bId), isNull(t.reglasComision.vigenteHasta), isNull(t.reglasComision.servicioId))),
  ]);
  // A quien gana sueldo se le cuenta lo que se le pagó, no la comisión de cada venta.
  const conSueldo = new Set(reglas.filter((r) => SUELDO.has(r.tipo)).map((r) => r.id));
  return (a: string, b: string): Ganancia => {
    const en = <T extends { f: string }>(xs: T[]) => xs.filter((x) => x.f >= a && x.f <= b);
    const suma = (xs: { m: number }[]) => xs.reduce((k, x) => k + x.m, 0);
    const vendido = suma(en(ventas)), egresos = suma(en(gastos)), pagosT = en(pagos);
    const rentas = suma(pagosT.filter((x) => x.tipo === "renta"));
    const generada = new Map<string, number>(), falta = new Map<string, number>(), dejo = new Map<string, number>();
    for (const x of en(personas)) {
      const suya = conSueldo.has(x.id) ? 0 : x.comision;
      generada.set(x.id, (generada.get(x.id) ?? 0) + suya);
      dejo.set(x.id, (dejo.get(x.id) ?? 0) + x.cobrado - suya);
    }
    for (const x of en(faltantes)) falta.set(x.id, (falta.get(x.id) ?? 0) + x.m);
    let comisiones = 0, descontado = 0;
    for (const [id, m] of generada) { const d = Math.min(m, falta.get(id) ?? 0); descontado += d; comisiones += m - d; }
    const sueldos = suma(pagosT.filter((x) => x.tipo === "pago" && conSueldo.has(x.id)));
    const alEquipo = comisiones + sueldos, entro = vendido + rentas;
    return { ventas: vendido, rentas, egresos, comisiones, descontado, sueldos, alEquipo, entro, resultado: entro - egresos - alEquipo, dejo, conDatos: entro + egresos + alEquipo > 0 };
  };
}

export async function gananciaEntre(bId: string, desde: string, hasta: string, zona: string) {
  return (await cuentaGanancia(bId, desde, hasta, zona))(desde, hasta);
}
