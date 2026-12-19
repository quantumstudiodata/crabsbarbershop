import "server-only";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { desdeElDia, diaCortoDe, fechaLocal, horaCorta } from "./fechas";
import { db, schema as s } from "./db";
import { comisionesDeTurno } from "./comisionesCorte";
import { foliosCorte, movimientosDeTurno } from "./datos";
import { esDepositoCajaAnulado, esLlevoDuena, esPropinaEntregada, type MovimientosTurno } from "./caja";

/**
 * Lo que le toca al negocio en un turno: lo cobrado de servicios y productos menos lo del equipo,
 * menos lo que ya le llegó a la dueña sin pasar por la caja (transferencia, tarjeta, QR),
 * menos los gastos pagados con la caja y lo que la dueña ya se llevó de la caja.
 */
export async function leTocaAlNegocio(barberiaId: string, turnoId: string, d: { otrosCobros: number; m: MovimientosTurno; movimientos: { tipo: string; monto: number; concepto: string }[] },
  /** Propinas con tarjeta o transferencia que se le dieron a la persona con efectivo de la caja (se decide en el corte). */
  propinasDeCaja?: number,
  /** Sin el tope en cero: para saber si un cambio de efectivo después del corte se le puede sumar o restar tal cual. */
  sinTope = false) {
  const [ventas, comisiones] = await Promise.all([
    db.select({ total: sql<number>`coalesce(sum(${s.ventas.total}),0)::int` }).from(s.ventas)
      .where(and(eq(s.ventas.barberiaId, barberiaId), eq(s.ventas.turnoId, turnoId), eq(s.ventas.estado, "pagada"))),
    comisionesDeTurno(barberiaId, turnoId),
  ]);
  const equipo = comisiones.reduce((a, x) => a + x.monto, 0);
  // Los pagos no llevan la propina (va aparte), así que lo cobrado por otras formas de pago ya es todo de servicios.
  // Un depósito de la caja que se anuló con la caja abierta regresó a ella: deja de contar como lo del negocio.
  const llevo = d.movimientos.filter((x) => x.tipo === "retiro" && esLlevoDuena(x.concepto)).reduce((a, x) => a + x.monto, 0)
    - d.movimientos.filter((x) => x.tipo === "entrada" && esDepositoCajaAnulado(x.concepto)).reduce((a, x) => a + x.monto, 0);
  // Una propina con tarjeta o transferencia llega a la cuenta de la dueña; si a la persona se le dio con efectivo de la caja,
  // ese efectivo ya es de la dueña (lo suyo ya le llegó al banco), así que no se le vuelve a contar.
  // Ya cerrado el corte se saca de lo que salió por propinas menos las propinas en efectivo del turno.
  const entregadas = d.movimientos.filter((x) => x.tipo === "retiro" && esPropinaEntregada(x.concepto)).reduce((a, x) => a + x.monto, 0);
  const deCaja = propinasDeCaja ?? Math.max(0, entregadas - d.m.propinasEfectivo);
  const neto = (ventas[0]?.total ?? 0) - equipo - d.otrosCobros - d.m.gastosDeCaja - llevo - deCaja;
  return sinTope ? neto : Math.max(0, neto);
}

/**
 * Lo que baja lo pendiente de depositar: "deposito" (llegó al banco), "pago_equipo" (con ese dinero se le pagó una comisión pendiente
 * a alguien del equipo) y "saldado" (Titular lo dio por saldado, con su motivo en el historial).
 */
export const BAJAS_NEGOCIO = ["deposito", "pago_equipo", "saldado"] as const;
export type TipoBaja = (typeof BAJAS_NEGOCIO)[number];
export type ParteDuena = { id: string; turnoId: string | null; monto: number; queda: number; creadoEn: Date; depositos: { id: string; monto: number; creadoEn: Date; tipo: TipoBaja }[] };
export type DepositoDuena = { id: string; tipo: TipoBaja; monto: number; creadoEn: Date; usuarioId: string | null; comprobanteNombre: string | null; cubre: { parteId: string; turnoId: string | null; monto: number }[] };

/**
 * Lo que se le debe a la dueña: lo acumulado en cada corte menos lo depositado. Cada depósito cubre primero lo más viejo,
 * así se sabe de qué cortes es cada depósito y desde cuándo está pendiente lo que falta.
 */
export async function cuentaDuena(barberiaId: string) {
  const filas = await db.select({ id: s.negocioDuena.id, tipo: s.negocioDuena.tipo, turnoId: s.negocioDuena.turnoId, monto: s.negocioDuena.monto, creadoEn: s.negocioDuena.creadoEn,
    usuarioId: s.negocioDuena.usuarioId, comprobanteNombre: s.negocioDuena.comprobanteNombre, anuladoEn: s.negocioDuena.anuladoEn, anuladoPor: s.negocioDuena.anuladoPor, enCaja: s.negocioDuena.enCaja })
    .from(s.negocioDuena).where(eq(s.negocioDuena.barberiaId, barberiaId))
    .orderBy(asc(s.negocioDuena.creadoEn));
  // Los depósitos anulados no cuentan, pero se siguen viendo en Movimientos.
  const anulados = filas.filter((x) => (x.tipo === "deposito" || x.tipo === "saldado") && x.anuladoEn);
  const partes: ParteDuena[] = filas.filter((x) => x.tipo === "acumulado" && !x.anuladoEn && x.monto > 0).map((x) => ({ id: x.id, turnoId: x.turnoId, monto: x.monto, queda: x.monto, creadoEn: x.creadoEn, depositos: [] }));
  const depositos: DepositoDuena[] = [];
  for (const d of filas.filter((x) => (BAJAS_NEGOCIO as readonly string[]).includes(x.tipo) && !x.anuladoEn)) {
    const dep: DepositoDuena = { id: d.id, tipo: d.tipo as TipoBaja, monto: d.monto, creadoEn: d.creadoEn, usuarioId: d.usuarioId, comprobanteNombre: d.comprobanteNombre, cubre: [] };
    // La parte de un depósito que salió de la caja abierta ya se le descontó a ese corte (como lo que se lleva Titular): aquí no se vuelve a contar.
    let falta = d.monto - (d.tipo === "deposito" ? d.enCaja : 0);
    for (const p of partes) {
      if (falta <= 0) break;
      if (p.queda <= 0) continue;
      const usa = Math.min(p.queda, falta);
      p.queda -= usa; falta -= usa;
      p.depositos.push({ id: d.id, monto: usa, creadoEn: d.creadoEn, tipo: dep.tipo });
      dep.cubre.push({ parteId: p.id, turnoId: p.turnoId, monto: usa });
    }
    depositos.push(dep);
  }
  const pendientes = partes.filter((p) => p.queda > 0);
  return { saldo: pendientes.reduce((a, p) => a + p.queda, 0), partes, pendientes, depositos, anulados };
}

/** Lo que se le debe a la dueña con el corte de donde viene cada parte ("Lun 16 nov, corte 21:49"), para mostrarlo en la caja. */
export async function datosDuena(barberiaId: string, zona: string) {
  const c = await cuentaDuena(barberiaId);
  const hoy = fechaLocal(new Date(), zona);
  const ids = c.pendientes.map((p) => p.turnoId).filter((x): x is string => !!x);
  const [turnos, folios] = await Promise.all([ids.length ? db.select({ id: s.turnosCaja.id, fecha: s.turnosCaja.fechaOperativa, cerradoEn: s.turnosCaja.cerradoEn }).from(s.turnosCaja).where(inArray(s.turnosCaja.id, ids)) : Promise.resolve([]), foliosCorte(barberiaId)]);
  const partes = c.pendientes.map((p) => {
    const t = turnos.find((x) => x.id === p.turnoId);
    return { texto: t ? `${diaCortoDe(t.fecha, hoy)}, corte ${folios.get(t.id) ?? (t.cerradoEn ? horaCorta(t.cerradoEn, zona) : "")}` : diaCortoDe(fechaLocal(p.creadoEn, zona), hoy), monto: p.queda };
  });
  const primero = c.pendientes[0];
  const diaPrimero = primero ? turnos.find((x) => x.id === primero.turnoId)?.fecha ?? fechaLocal(primero.creadoEn, zona) : hoy;
  return { saldo: c.saldo, desde: c.saldo > 0 ? desdeElDia(diaPrimero, hoy) : "", partes };
}

/**
 * Si una venta de un corte ya cerrado cambia su efectivo (por ejemplo, era efectivo y se anotó como transferencia), ese efectivo
 * se apartó con lo del negocio: lo pendiente de depositar de ese corte sube o baja lo mismo y la caja sigue cuadrando.
 * Devuelve el error si no se puede: el corte no lleva la cuenta del negocio, quedaría en negativo o ya se depositó.
 */
export async function puedeCambiarEfectivo(barberiaId: string, turnoId: string, cambio: number): Promise<{ error?: string; antes?: number; filaId?: string }> {
  if (!cambio) return {};
  const [t] = await db.select({ fondo: s.turnosCaja.fondoInicial }).from(s.turnosCaja).where(and(eq(s.turnosCaja.id, turnoId), eq(s.turnosCaja.barberiaId, barberiaId))).limit(1);
  const [fila] = await db.select({ id: s.negocioDuena.id, monto: s.negocioDuena.monto, enCaja: s.negocioDuena.enCaja }).from(s.negocioDuena)
    .where(and(eq(s.negocioDuena.turnoId, turnoId), eq(s.negocioDuena.tipo, "acumulado"), isNull(s.negocioDuena.anuladoEn))).limit(1);
  if (!t || !fila) return { error: "Ese corte es de antes de que la app llevara la cuenta del negocio, así que el efectivo no puede cambiar. Registra la diferencia como ajuste al corte." };
  const neto = await leTocaAlNegocio(barberiaId, turnoId, await movimientosDeTurno(barberiaId, turnoId, t.fondo), undefined, true);
  if (neto !== fila.monto) return { error: "Lo del negocio de ese corte no se puede recalcular tal cual, así que el efectivo no puede cambiar. Registra la diferencia como ajuste al corte." };
  if (cambio < 0) {
    if (fila.enCaja < -cambio) return { error: "En ese corte no se apartó tanto efectivo para el negocio, así que la caja ya no cuadraría. Registra la diferencia como ajuste al corte." };
    const c = await cuentaDuena(barberiaId);
    const queda = c.partes.filter((x) => x.turnoId === turnoId).reduce((a, x) => a + x.queda, 0);
    if (queda < -cambio) return { error: `De ese corte solo quedan ${(queda / 100).toLocaleString("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 })} sin depositar al negocio y el efectivo bajaría más. Si ya se depositó, primero anula o corrige ese depósito.` };
  }
  return { antes: fila.monto, filaId: fila.id };
}

/**
 * Vuelve a calcular lo que le toca al negocio de un corte ya cerrado (por ejemplo, si después se canceló o se modificó una venta).
 * Lo que se apartó en efectivo no cambia; solo lo que se le debe a la dueña.
 */
export async function recalcularNegocio(barberiaId: string, turnoId: string) {
  const [t] = await db.select({ estado: s.turnosCaja.estado, fondo: s.turnosCaja.fondoInicial, cerradoEn: s.turnosCaja.cerradoEn, cerradoPor: s.turnosCaja.cerradoPor })
    .from(s.turnosCaja).where(and(eq(s.turnosCaja.id, turnoId), eq(s.turnosCaja.barberiaId, barberiaId))).limit(1);
  if (!t || t.estado !== "cerrado") return;
  const datos = await movimientosDeTurno(barberiaId, turnoId, t.fondo);
  const leToca = await leTocaAlNegocio(barberiaId, turnoId, datos);
  const [fila] = await db.select({ id: s.negocioDuena.id, monto: s.negocioDuena.monto }).from(s.negocioDuena)
    .where(and(eq(s.negocioDuena.turnoId, turnoId), eq(s.negocioDuena.tipo, "acumulado"), isNull(s.negocioDuena.anuladoEn))).limit(1);
  if (fila) { if (fila.monto !== leToca) await db.update(s.negocioDuena).set({ monto: leToca }).where(eq(s.negocioDuena.id, fila.id)); }
  else if (leToca > 0) await db.insert(s.negocioDuena).values({ barberiaId, tipo: "acumulado", turnoId, monto: leToca, enCaja: 0, usuarioId: t.cerradoPor, creadoEn: t.cerradoEn ?? new Date() });
}
