import { and, desc, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db, schema } from "./db";

/** Lo que el cierre cambió (se guarda en el historial del corte, `detalle.cierre`). */
export type Cierre = { turnoId: string; pagos: { id: string; monto: number; nota: string; montoD: number; notaD: string }[]; nuevos: string[]; movs: string[] };

/** El registro del último cierre de un corte, si se guardó lo que cambió (cortes cerrados desde que existe Reabrir). */
export async function cierreDe(barberiaId: string, turnoId: string) {
  const [h] = await db.select({ creadoEn: schema.historial.creadoEn, detalle: schema.historial.detalle }).from(schema.historial)
    .where(and(eq(schema.historial.barberiaId, barberiaId), eq(schema.historial.tipo, "caja"), sql`${schema.historial.detalle}->'cierre'->>'turnoId' = ${turnoId}`))
    .orderBy(desc(schema.historial.creadoEn)).limit(1);
  return h ? (h.detalle as { cierre: Cierre }).cierre : null;
}

/**
 * Por qué no se puede reabrir un corte (o null si se puede). Solo el último corte, y solo si después no pasó nada:
 * ni otra caja, ni depósitos, ni pagos, ni movimientos, ni correcciones. Así al reabrirlo todo regresa a su lugar sin mover otros días.
 */
export async function porQueNoReabrir(barberiaId: string, turnoId: string): Promise<string | null> {
  const [t] = await db.select().from(schema.turnosCaja)
    .where(and(eq(schema.turnosCaja.id, turnoId), eq(schema.turnosCaja.barberiaId, barberiaId), eq(schema.turnosCaja.estado, "cerrado"))).limit(1);
  if (!t?.cerradoEn) return "No se encontró ese corte.";
  const [otra] = await db.select({ id: schema.turnosCaja.id, estado: schema.turnosCaja.estado }).from(schema.turnosCaja)
    .where(and(eq(schema.turnosCaja.barberiaId, barberiaId), ne(schema.turnosCaja.id, turnoId), sql`${schema.turnosCaja.responsableId} is not distinct from ${t.responsableId}`,
      or(gt(schema.turnosCaja.abiertoEn, t.abiertoEn), eq(schema.turnosCaja.estado, "abierto")))).limit(1);
  if (otra) return otra.estado === "abierto" ? "Ya hay una caja abierta. Solo se reabre el último corte, antes de abrir otra caja." : "Solo se puede reabrir el último corte.";
  const [anulado] = await db.select({ id: schema.historial.id }).from(schema.historial)
    .where(and(eq(schema.historial.barberiaId, barberiaId), sql`${schema.historial.detalle}->'corteAnulado'->>'turnoId' = ${turnoId}`)).limit(1);
  if (anulado) return "Este corte está anulado.";
  const cierre = await cierreDe(barberiaId, turnoId);
  if (!cierre) return "Este corte se cerró antes de que existiera esta opción.";
  const [{ corr }] = await db.select({ corr: sql<boolean>`exists (select 1 from ${schema.ajustesCierre} where ${schema.ajustesCierre.turnoId} = ${turnoId})
    or exists (select 1 from ${schema.faltantesCaja} where ${schema.faltantesCaja.turnoId} = ${turnoId})` }).from(sql`(select 1) as x`);
  if (corr) return "Este corte ya tiene correcciones. Para cambiarlo, usa las otras opciones.";
  // Cualquier registro de alguien después del corte (ventas, pagos, depósitos, gastos, correcciones). Lo automático no cuenta.
  const [despues] = await db.select({ accion: schema.historial.accion }).from(schema.historial)
    .where(and(eq(schema.historial.barberiaId, barberiaId), gt(schema.historial.creadoEn, t.cerradoEn), sql`${schema.historial.usuarioId} is not null`,
      sql`${schema.historial.tipo} in ('venta', 'caja', 'gasto', 'equipo')`,
      sql`not (${schema.historial.detalle} ? 'cierre' or (${schema.historial.detalle} ? 'propinaTransferencia' and ${schema.historial.detalle}->>'turnoId' = ${turnoId}))`))
    .orderBy(schema.historial.creadoEn).limit(1);
  if (despues) return `Después del corte ya se registró algo: "${despues.accion}". Para no descuadrar otros movimientos, usa las otras opciones.`;
  const [dep] = await db.select({ id: schema.negocioDuena.id }).from(schema.negocioDuena)
    .where(and(eq(schema.negocioDuena.barberiaId, barberiaId), gt(schema.negocioDuena.creadoEn, t.cerradoEn), sql`${schema.negocioDuena.turnoId} is distinct from ${turnoId}`)).limit(1);
  if (dep) return "Después del corte ya se registró un depósito al negocio.";
  const [pend] = await db.select({ id: schema.movimientosPendientes.id }).from(schema.movimientosPendientes)
    .where(and(eq(schema.movimientosPendientes.barberiaId, barberiaId), isNull(schema.movimientosPendientes.aplicadoTurnoId), gt(schema.movimientosPendientes.creadoEn, t.cerradoEn))).limit(1);
  if (pend) return "Después del corte se registró un movimiento con la caja cerrada.";
  // Lo que se pagó en el corte tiene que seguir igual (que nadie lo haya entregado o cambiado desde Equipo).
  const ids = [...cierre.pagos.map((p) => p.id), ...cierre.nuevos];
  if (ids.length) {
    const filas = await db.select({ id: schema.pagosComision.id, monto: schema.pagosComision.monto, nota: schema.pagosComision.nota }).from(schema.pagosComision)
      .where(and(eq(schema.pagosComision.barberiaId, barberiaId), inArray(schema.pagosComision.id, ids)));
    const igual = cierre.pagos.every((p) => filas.some((f) => f.id === p.id && f.monto === p.montoD && f.nota === p.notaD)) && cierre.nuevos.every((id) => filas.some((f) => f.id === id));
    if (!igual) return "Algo de lo que se pagó en este corte ya se entregó o se cambió en Equipo.";
  }
  return null;
}

/** Último corte de cada caja (compartida: uno; individual: uno por persona). Solo esos pueden reabrirse. */
export async function ultimosCortes(barberiaId: string) {
  const filas = await db.execute<{ id: string }>(sql`select distinct on (responsable_id) id from turnos_caja where barberia_id = ${barberiaId} and estado = 'cerrado'
    and not exists (select 1 from turnos_caja o where o.barberia_id = ${barberiaId} and o.responsable_id is not distinct from turnos_caja.responsable_id and o.estado = 'abierto')
    order by responsable_id, abierto_en desc`);
  return new Set([...filas].map((f) => f.id));
}
