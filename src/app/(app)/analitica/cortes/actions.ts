"use server";

import { and, asc, desc, eq, inArray, isNull, like, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requerirSesion } from "@/lib/auth";
import { foliosCorte, turnosCerrados } from "@/lib/datos";
import { db, schema, type Tx } from "@/lib/db";
import { fechaLocal } from "@/lib/fechas";
import { registrar } from "@/lib/historial";
import { formatoDinero, leerPesos } from "@/lib/money";
import { POR_ENTREGAR } from "@/lib/pagosAuto";
import { cierreDe, porQueNoReabrir } from "@/lib/reabrir";
import { texto } from "@/lib/volver";
import { armarCortes } from "./datos";

/** "$60 de la caja, $40 por transferencia": cómo recibió su parte una persona. */
const como = (x: { caja: number; transf: number; pendiente: number }) => [x.caja ? `${formatoDinero(x.caja)} de la caja` : "", x.transf ? `${formatoDinero(x.transf)} por transferencia` : "",
  x.pendiente ? `${formatoDinero(x.pendiente)} pendiente` : ""].filter(Boolean).join(", ") || "nada";

export type EstadoModificar = { ok?: number; error?: string; mensaje?: string } | null;

const EFECTIVO = "Efectivo de caja", TRANSF = "Transferencia";
/** De qué comisión es un pago, sin la forma ni las notas: "Pago automático 28 nov". */
const deQue = (nota: string) => nota.slice(nota.indexOf(":") + 1).replace(/\s*\((entregado en el corte|modificado[^)]*)\)/g, "").trim();

/** Regresa a pendiente una parte de lo que ya se había dado por pagado (lo más reciente primero). El renglón no se borra: queda con su nota. */
async function regresarAPendiente(tx: Tx, barberiaId: string, barberoId: string, forma: string, monto: number, motivo: string) {
  if (monto <= 0) return;
  const filas = await tx.select().from(schema.pagosComision).where(and(eq(schema.pagosComision.barberiaId, barberiaId), eq(schema.pagosComision.barberoId, barberoId),
    eq(schema.pagosComision.tipo, "pago"), like(schema.pagosComision.nota, `${forma}:%`), sql`${schema.pagosComision.monto} > 0`))
    // Primero lo que se entregó en un corte, y de eso lo más reciente.
    .orderBy(desc(sql`${schema.pagosComision.nota} like '%(entregado en el corte)%'`), desc(schema.pagosComision.creadoEn));
  let falta = monto;
  for (const f of filas) {
    if (falta <= 0) break;
    const usa = Math.min(f.monto, falta);
    falta -= usa;
    await tx.update(schema.pagosComision).set({ monto: f.monto - usa, nota: `${f.nota} (modificado: ${motivo}; era ${formatoDinero(f.monto)})`.slice(0, 200) }).where(eq(schema.pagosComision.id, f.id));
    await tx.insert(schema.pagosComision).values({ barberiaId, barberoId, tipo: "pago", monto: usa, semana: f.semana, nota: `${POR_ENTREGAR}: ${deQue(f.nota)}`.slice(0, 200), usuarioId: f.usuarioId, creadoEn: f.creadoEn });
  }
  if (falta > 0) throw new Error("cambio");
}

/** Da por pagado lo pendiente, lo más viejo primero, igual que en el corte. */
async function darPorPagado(tx: Tx, barberiaId: string, barberoId: string, forma: string, monto: number) {
  if (monto <= 0) return;
  const filas = await tx.select().from(schema.pagosComision).where(and(eq(schema.pagosComision.barberiaId, barberiaId), eq(schema.pagosComision.barberoId, barberoId),
    eq(schema.pagosComision.tipo, "pago"), like(schema.pagosComision.nota, `${POR_ENTREGAR}:%`), sql`${schema.pagosComision.monto} > 0`)).orderBy(asc(schema.pagosComision.creadoEn));
  let falta = monto;
  for (const f of filas) {
    if (falta <= 0) break;
    const usa = Math.min(f.monto, falta);
    falta -= usa;
    const nota = `${forma}: ${deQue(f.nota)}${forma === EFECTIVO ? " (entregado en el corte)" : ""}`.slice(0, 200);
    if (usa === f.monto) await tx.update(schema.pagosComision).set({ nota }).where(eq(schema.pagosComision.id, f.id));
    else {
      await tx.update(schema.pagosComision).set({ monto: f.monto - usa }).where(eq(schema.pagosComision.id, f.id));
      await tx.insert(schema.pagosComision).values({ barberiaId, barberoId, tipo: "pago", monto: usa, semana: f.semana, nota, usuarioId: f.usuarioId, creadoEn: f.creadoEn });
    }
  }
  if (falta > 0) throw new Error("cambio");
}

/**
 * Modificar pagos de un corte ya cerrado: lo que de verdad se le dio a cada quien (de la caja o por transferencia).
 * Lo registrado no se borra: los pagos quedan con su nota, lo que falta vuelve a pendiente, y si cambia el efectivo
 * que salió de la caja, la diferencia se guarda como ajuste del corte.
 */
export async function modificarPagos(_: EstadoModificar, form: FormData): Promise<EstadoModificar> {
  const s = await requerirSesion();
  if (!s.puede("caja.corregir") && !s.puede("equipo.pagar")) return { error: "No tienes permiso para modificar los pagos de un corte." };
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  const bId = s.barberia.id, zona = s.barberia.zonaHoraria;
  const turnoId = texto(form, "turnoId", 40);
  const motivo = texto(form, "motivo", 160);
  if (!motivo) return { error: "Escribe qué pasó." };
  const [t] = await db.select({ fecha: schema.turnosCaja.fechaOperativa }).from(schema.turnosCaja)
    .where(and(eq(schema.turnosCaja.id, turnoId), eq(schema.turnosCaja.barberiaId, bId), eq(schema.turnosCaja.estado, "cerrado"))).limit(1);
  if (!t) return { error: "No se encontró ese corte." };
  const [turnos, gente, folios] = await Promise.all([
    turnosCerrados(bId, 100, { desde: t.fecha, hasta: t.fecha }),
    db.select({ id: schema.usuarios.id, nombre: schema.usuarios.nombre, avatar: schema.usuarios.avatar, activo: schema.usuarios.activo }).from(schema.usuarios).where(eq(schema.usuarios.barberiaId, bId)),
    foliosCorte(bId),
  ]);
  const turno = turnos.find((x) => x.id === turnoId);
  if (!turno) return { error: "No se encontró ese corte." };
  // Lo que hoy dice el corte (con los cambios anteriores, si los hubo).
  const [c] = await armarCortes(bId, [turno], { zona, hoy: fechaLocal(new Date(), zona), gente, folios, verEgresos: false, todos: turnos });
  const pendientes = await db.select({ id: schema.pagosComision.barberoId, monto: sql<number>`sum(${schema.pagosComision.monto})::int` }).from(schema.pagosComision)
    .where(and(eq(schema.pagosComision.barberiaId, bId), eq(schema.pagosComision.tipo, "pago"), like(schema.pagosComision.nota, `${POR_ENTREGAR}:%`), sql`${schema.pagosComision.monto} > 0`))
    .groupBy(schema.pagosComision.barberoId);
  const cambios: { nombre: string; id: string; caja: number; transf: number; pendiente: number; antes: { caja: number; transf: number; pendiente: number } }[] = [];
  for (const p of c?.reparto?.personas ?? []) {
    const crudoCaja = form.get(`caja:${p.nombre}`), crudoTransf = form.get(`transf:${p.nombre}`);
    if (crudoCaja === null && crudoTransf === null) continue;
    const leer = (x: FormDataEntryValue | null) => (x === null || String(x).trim() === "" ? 0 : leerPesos(String(x)));
    const caja = leer(crudoCaja), transf = leer(crudoTransf);
    if (caja === null || transf === null || caja < 0 || transf < 0) return { error: `Revisa los montos de ${p.nombre}.` };
    const debe = p.caja + p.transf + p.pendiente;
    if (caja + transf > debe) return { error: `A ${p.nombre} le tocaban ${formatoDinero(debe)} en este corte: no se puede registrar más.` };
    if (caja === p.caja && transf === p.transf) continue;
    // En el corte se nombra a cada quien por su primer nombre.
    const mismos = gente.filter((g) => g.nombre.split(" ")[0] === p.nombre);
    const g = mismos.find((x) => pendientes.some((y) => y.id === x.id)) ?? mismos.find((x) => x.activo) ?? mismos[0];
    if (!g) return { error: `No se encontró a ${p.nombre}.` };
    const sube = Math.max(0, caja - p.caja) + Math.max(0, transf - p.transf);
    const baja = Math.max(0, p.caja - caja) + Math.max(0, p.transf - transf);
    const pend = pendientes.find((y) => y.id === g.id)?.monto ?? 0;
    if (sube > pend + baja) return { error: `A ${p.nombre} ya se le pagó lo pendiente en otro momento. Revisa su historial en Equipo.` };
    cambios.push({ nombre: p.nombre, id: g.id, caja, transf, pendiente: debe - caja - transf, antes: { caja: p.caja, transf: p.transf, pendiente: p.pendiente } });
  }
  if (!cambios.length) return { error: "No cambió nada." };
  const folio = folios.get(turnoId) ?? "";
  // Si de la caja salió menos de lo registrado, en la caja debió quedar más (y al revés).
  const deltaCaja = cambios.reduce((a, x) => a + x.caja - x.antes.caja, 0);
  try {
    await db.transaction(async (tx) => {
      for (const x of cambios) {
        await regresarAPendiente(tx, bId, x.id, EFECTIVO, x.antes.caja - x.caja, motivo);
        await regresarAPendiente(tx, bId, x.id, TRANSF, x.antes.transf - x.transf, motivo);
        await darPorPagado(tx, bId, x.id, EFECTIVO, x.caja - x.antes.caja);
        await darPorPagado(tx, bId, x.id, TRANSF, x.transf - x.antes.transf);
      }
      if (deltaCaja) await tx.insert(schema.ajustesCierre).values({ barberiaId: bId, turnoId, monto: deltaCaja, motivo: "Por los pagos modificados", usuarioId: s.usuario.id });
      await registrar(tx, {
        barberiaId: bId, usuarioId: s.usuario.id, tipo: "caja",
        accion: `${s.usuario.nombre} modificó los pagos del corte ${folio}: ${cambios.map((x) => `${x.nombre} ${[x.caja ? `${formatoDinero(x.caja)} de la caja` : "", x.transf ? `${formatoDinero(x.transf)} por transferencia` : "", x.pendiente ? `${formatoDinero(x.pendiente)} pendiente` : ""].filter(Boolean).join(", ") || "sin pago"}`).join("; ")}`,
        detalle: { pagosModificados: { turnoId, folio, motivo, deltaCaja, personas: cambios.map(({ id: _id, ...x }) => x) }, folio, motivo,
          antes: cambios.map((x) => `${x.nombre}: ${como(x.antes)}`).join("; "), ahora: cambios.map((x) => `${x.nombre}: ${como(x)}`).join("; ") },
      });
    });
  } catch (e) {
    if (e instanceof Error && e.message === "cambio") return { error: "Los pagos cambiaron mientras tanto. Cierra y vuelve a abrir el corte." };
    throw e;
  }
  revalidatePath("/", "layout");
  return { ok: Date.now(), mensaje: `Pagos del corte ${folio} modificados${deltaCaja ? `. En la caja debieron quedar ${formatoDinero(Math.abs(deltaCaja))} ${deltaCaja < 0 ? "más" : "menos"}` : ""}.` };
}

/**
 * Corregir el fondo con el que abrió un corte ya cerrado. No se cambia el corte: se guarda la corrección con motivo,
 * y la diferencia que resulta (lo que debía quedar cambia) queda como ajuste del corte.
 */
export async function corregirFondo(_: EstadoModificar, form: FormData): Promise<EstadoModificar> {
  const s = await requerirSesion();
  if (!s.puede("caja.corregir")) return { error: "No tienes permiso para corregir un corte." };
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  const bId = s.barberia.id;
  const turnoId = texto(form, "turnoId", 40);
  const motivo = texto(form, "motivo", 160);
  const ahora = leerPesos(texto(form, "fondo"));
  if (ahora === null || ahora < 0) return { error: "Escribe con cuánto abrió la caja. Si no había, escribe 0." };
  if (!motivo) return { error: "Escribe qué pasó." };
  const [t] = await db.select({ fondo: schema.turnosCaja.fondoInicial }).from(schema.turnosCaja)
    .where(and(eq(schema.turnosCaja.id, turnoId), eq(schema.turnosCaja.barberiaId, bId), eq(schema.turnosCaja.estado, "cerrado"))).limit(1);
  if (!t) return { error: "No se encontró ese corte." };
  // El fondo que hoy dice el corte: el registrado o la última corrección.
  const [ult] = await db.select({ detalle: schema.historial.detalle }).from(schema.historial)
    .where(and(eq(schema.historial.barberiaId, bId), sql`${schema.historial.detalle}->'fondoCorregido'->>'turnoId' = ${turnoId}`)).orderBy(desc(schema.historial.creadoEn)).limit(1);
  const antes = (ult?.detalle as { fondoCorregido?: { ahora: number } } | undefined)?.fondoCorregido?.ahora ?? t.fondo;
  if (ahora === antes) return { error: `El fondo ya es de ${formatoDinero(antes)}.` };
  const folio = (await foliosCorte(bId)).get(turnoId) ?? "";
  // Si abrió con menos, debía quedar menos: lo contado alcanza mejor (y al revés).
  const ajuste = antes - ahora;
  await db.transaction(async (tx) => {
    await tx.insert(schema.ajustesCierre).values({ barberiaId: bId, turnoId, monto: ajuste, motivo: "Por el fondo corregido", usuarioId: s.usuario.id });
    await registrar(tx, {
      barberiaId: bId, usuarioId: s.usuario.id, tipo: "caja",
      accion: `${s.usuario.nombre} corrigió el fondo del corte ${folio}: de ${formatoDinero(antes)} a ${formatoDinero(ahora)}`,
      detalle: { fondoCorregido: { turnoId, folio, motivo, antes, ahora }, folio, motivo, antes: `Fondo ${formatoDinero(antes)}`, ahora: `Fondo ${formatoDinero(ahora)}` },
    });
  });
  revalidatePath("/", "layout");
  return { ok: Date.now(), mensaje: `Fondo del corte ${folio} corregido a ${formatoDinero(ahora)}.` };
}

/**
 * Anular un corte vacío: sin ventas (ni canceladas), sin movimientos, sin gastos, sin depósitos, sin correcciones y sin diferencia.
 * Pasa cuando se abre la caja por error y luego se cierra sin usarla. No se borra nada: queda en el historial con motivo,
 * se ve tachado en Cortes y ya no sale en Movimientos. No cambia ninguna cuenta (no movió dinero).
 */
export async function anularCorte(_: EstadoModificar, form: FormData): Promise<EstadoModificar> {
  const s = await requerirSesion();
  if (!s.puede("caja.corregir")) return { error: "No tienes permiso para anular un corte." };
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  const bId = s.barberia.id;
  const turnoId = texto(form, "turnoId", 40);
  const motivo = texto(form, "motivo", 160);
  if (!motivo) return { error: "Escribe por qué se anula." };
  const [t] = await db.select({ id: schema.turnosCaja.id, diferencia: schema.turnosCaja.diferencia }).from(schema.turnosCaja)
    .where(and(eq(schema.turnosCaja.id, turnoId), eq(schema.turnosCaja.barberiaId, bId), eq(schema.turnosCaja.estado, "cerrado"))).limit(1);
  if (!t) return { error: "No se encontró ese corte." };
  const [u] = await db.select({ usado: sql<boolean>`exists (select 1 from ${schema.ventas} where ${schema.ventas.turnoId} = ${turnoId})
    or exists (select 1 from ${schema.movimientosCaja} where ${schema.movimientosCaja.turnoId} = ${turnoId})
    or exists (select 1 from ${schema.gastos} where ${schema.gastos.turnoId} = ${turnoId})
    or exists (select 1 from ${schema.negocioDuena} where ${schema.negocioDuena.turnoId} = ${turnoId})
    or exists (select 1 from ${schema.ajustesCierre} where ${schema.ajustesCierre.turnoId} = ${turnoId})
    or exists (select 1 from ${schema.faltantesCaja} where ${schema.faltantesCaja.turnoId} = ${turnoId})` }).from(sql`(select 1) as x`);
  const usado = !!u?.usado;
  if (usado || (t.diferencia ?? 0) !== 0) return { error: "Solo se puede anular un corte sin ventas, sin movimientos y sin diferencia. Para corregir este, usa las otras opciones." };
  const folio = (await foliosCorte(bId)).get(turnoId) ?? "";
  const anulado = await db.transaction(async (tx) => {
    // Dos toques o dos personas a la vez: se anula una sola vez.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`anular-${turnoId}`}))`);
    const [ya] = await tx.select({ id: schema.historial.id }).from(schema.historial)
      .where(and(eq(schema.historial.barberiaId, bId), sql`${schema.historial.detalle}->'corteAnulado'->>'turnoId' = ${turnoId}`)).limit(1);
    if (ya) return false;
    await registrar(tx, {
      barberiaId: bId, usuarioId: s.usuario.id, tipo: "caja",
      accion: `${s.usuario.nombre} anuló el corte ${folio}, que no tuvo ventas ni movimientos`,
      detalle: { corteAnulado: { turnoId, folio, motivo }, folio, motivo },
    });
    return true;
  });
  if (!anulado) return { error: `El corte ${folio} ya estaba anulado.` };
  revalidatePath("/", "layout");
  return { ok: Date.now(), mensaje: `Corte ${folio} anulado.` };
}

/**
 * Reabrir el último corte cuando después no pasó nada. La caja vuelve a quedar abierta con sus ventas, como antes de cerrar:
 * lo que se pagó en el corte vuelve a quedar pendiente, las salidas del corte se quitan y lo del Negocio de ese corte se anula.
 * Todo lo que se quita queda copiado en el historial (detalle.corteReabierto). Al volver a cerrar se reparte otra vez.
 */
export async function reabrirCorte(_: EstadoModificar, form: FormData): Promise<EstadoModificar> {
  const s = await requerirSesion();
  if (!s.puede("caja.corregir")) return { error: "No tienes permiso para reabrir un corte." };
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  const bId = s.barberia.id;
  const turnoId = texto(form, "turnoId", 40);
  const motivo = texto(form, "motivo", 160);
  if (!motivo) return { error: "Escribe por qué se reabre." };
  const no = await porQueNoReabrir(bId, turnoId);
  if (no) return { error: no };
  const cierre = (await cierreDe(bId, turnoId))!;
  const folio = (await foliosCorte(bId)).get(turnoId) ?? "";
  const r = await db.transaction(async (tx) => {
    // Una sola vez, aunque se toque dos veces o lo intenten dos personas.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`reabrir-${bId}`}))`);
    const [t] = await tx.select().from(schema.turnosCaja).where(and(eq(schema.turnosCaja.id, turnoId), eq(schema.turnosCaja.estado, "cerrado"))).limit(1);
    if (!t) return { error: `El corte ${folio} ya estaba reabierto.` };
    // Copia de todo lo que se quita, para que quede en el historial.
    const movs = cierre.movs.length ? await tx.select().from(schema.movimientosCaja).where(and(eq(schema.movimientosCaja.turnoId, turnoId), inArray(schema.movimientosCaja.id, cierre.movs))) : [];
    const nuevos = cierre.nuevos.length ? await tx.select().from(schema.pagosComision).where(and(eq(schema.pagosComision.barberiaId, bId), inArray(schema.pagosComision.id, cierre.nuevos))) : [];
    for (const p of cierre.pagos) await tx.update(schema.pagosComision).set({ monto: p.monto, nota: p.nota })
      .where(and(eq(schema.pagosComision.id, p.id), eq(schema.pagosComision.monto, p.montoD), eq(schema.pagosComision.nota, p.notaD)));
    if (nuevos.length) await tx.delete(schema.pagosComision).where(inArray(schema.pagosComision.id, nuevos.map((x) => x.id)));
    if (movs.length) await tx.delete(schema.movimientosCaja).where(inArray(schema.movimientosCaja.id, movs.map((x) => x.id)));
    await tx.update(schema.negocioDuena).set({ anuladoEn: new Date(), anuladoPor: s.usuario.id })
      .where(and(eq(schema.negocioDuena.turnoId, turnoId), eq(schema.negocioDuena.tipo, "acumulado"), isNull(schema.negocioDuena.anuladoEn)));
    await tx.update(schema.turnosCaja).set({ estado: "abierto", cerradoPor: null, cerradoEn: null, efectivoEsperado: null, efectivoContado: null, diferencia: null, notasCierre: null,
      verificacion: {}, revisadoPor: null, revisadoEn: null }).where(and(eq(schema.turnosCaja.id, turnoId), eq(schema.turnosCaja.estado, "cerrado")));
    await registrar(tx, {
      barberiaId: bId, usuarioId: s.usuario.id, tipo: "caja",
      accion: `${s.usuario.nombre} reabrió el corte ${folio}: la caja volvió a quedar abierta`,
      detalle: {
        corteReabierto: { turnoId, folio, motivo, cerradoEn: t.cerradoEn, cerradoPor: t.cerradoPor, esperado: t.efectivoEsperado, contado: t.efectivoContado, diferencia: t.diferencia, notas: t.notasCierre,
          pagos: cierre.pagos, pagosQuitados: nuevos.map((x) => ({ id: x.id, barberoId: x.barberoId, monto: x.monto, nota: x.nota })), movimientosQuitados: movs.map((x) => ({ id: x.id, monto: x.monto, concepto: x.concepto })) },
        folio, motivo,
      },
    });
    return { ok: true as const };
  });
  if ("error" in r) return { error: r.error };
  revalidatePath("/", "layout");
  // El corte ya no está en la lista (la caja quedó abierta): se va a Cobro, donde se vuelve a hacer el corte.
  redirect("/cobrar?aviso=reabierto");
}
