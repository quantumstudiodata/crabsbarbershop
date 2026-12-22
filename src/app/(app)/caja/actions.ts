"use server";

import { ventasDeCitasPagadas } from "@/lib/pagos";
import { and, eq, gt, isNull, like, sql } from "drizzle-orm";
import { POR_ENTREGAR, liquidarAutomaticos } from "@/lib/pagosAuto";
import { revalidatePath } from "next/cache";
import { requerirSesion } from "@/lib/auth";
import { CONCEPTO_ACUMULADO, CONCEPTO_DEPOSITO_CAJA, CONCEPTO_DEPOSITO_CAJA_ANULADO, CONCEPTO_DUENA, CONCEPTO_PROPINA, compararConteo, efectivoUsable, requiereExplicacion } from "@/lib/caja";
import { cuentaDuena, leTocaAlNegocio } from "@/lib/duena";
import { propinasDeTurno } from "@/lib/comisionesCorte";
import { cajaDe, categoriasGasto, folioCorte, movimientosDeTurno } from "@/lib/datos";
import { db, schema } from "@/lib/db";
import { diasCortos, diasEntre, esFechaValida, fechaLarga, fechaLocal } from "@/lib/fechas";
import { registrar } from "@/lib/historial";
import { formatoDinero, leerPesos } from "@/lib/money";
import { texto, volver } from "@/lib/volver";
import { MAX_ADJUNTO, TIPOS_ADJUNTO } from "@/lib/archivo";
import { aplicarPendientes, efectoPendientes, pendientesCaja } from "@/lib/pendientesCaja";

export type ResumenCorte = {
  folio: string; desde: string; hasta: string; metodos: { metodo: string; total: number }[]; total: number; ventas: number;
  propinas: number; esperado: number; contado: number; diferencia: number;
};
export type EstadoCaja = { ok?: boolean; error?: string; mensaje?: string; n?: number; resumen?: ResumenCorte };

const listo = (mensaje: string): EstadoCaja => {
  revalidatePath("/", "layout");
  return { ok: true, mensaje, n: Date.now() };
};

const EN_LINEA = ["Pago con QR", "Anticipo en línea", "Pago en línea"];

export async function abrirCaja(_: EstadoCaja, form: FormData): Promise<EstadoCaja> {
  const s = await requerirSesion();
  if (!s.puede("caja.abrir")) return { error: "No tienes permiso para abrir la caja." };
  const fondo = leerPesos(texto(form, "fondo"));
  if (fondo === null) return { error: "Escribe con cuánto efectivo se abre la caja. Si no hay, escribe 0." };
  if (await cajaDe(s)) return { error: "La caja ya está abierta." };
  const responsable = s.barberia.modeloCaja === "individual" ? s.usuario.id : null;
  let sumados = 0;
  try {
    await db.transaction(async (tx) => {
      // Lo que se registró con la caja cerrada ya está reflejado en lo que se contó: el fondo es lo que había antes de esos movimientos,
      // y los movimientos se suman al turno. Así el corte termina en lo que de verdad hay.
      const pend = await pendientesCaja(s.barberia.id, responsable, tx);
      const fondoInicial = Math.max(0, fondo + efectoPendientes(pend));
      const [t] = await tx.insert(schema.turnosCaja).values({ barberiaId: s.barberia.id, fondoInicial, abiertoPor: s.usuario.id, responsableId: responsable, fechaOperativa: fechaLocal(new Date(), s.barberia.zonaHoraria) }).returning({ id: schema.turnosCaja.id });
      sumados = (await aplicarPendientes(tx, s.barberia.id, t.id, responsable, s.barberia.zonaHoraria)).length;
      await registrar(tx, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "caja", accion: `${s.usuario.nombre} abrió la caja con ${formatoDinero(fondo)}`,
        detalle: { fondo, pendientes: pend.length ? `Se sumaron ${pend.length} movimientos registrados con la caja cerrada` : undefined } });
    });
  } catch {
    return { error: "La caja ya está abierta." };
  }
  // Citas pagadas en línea mientras la caja estaba cerrada: se registran como venta en esta caja.
  await ventasDeCitasPagadas(s.barberia.id).catch((err) => console.error("venta_cita_linea", err));
  return listo(sumados ? `La caja quedó abierta. ${sumados === 1 ? "Se sumó 1 movimiento" : `Se sumaron ${sumados} movimientos`} de cuando estaba cerrada.` : "La caja quedó abierta.");
}

type SesionCaja = Awaited<ReturnType<typeof requerirSesion>>;

/** El mismo movimiento de la misma persona en los últimos segundos: fue un doble toque, no se guarda otra vez. */
async function repetido(s: SesionCaja, tipo: string, monto: number, concepto: string) {
  const hace = sql`now() - interval '30 seconds'`;
  if (tipo === "gasto") {
    const [g] = await db.select({ id: schema.gastos.id }).from(schema.gastos).where(and(eq(schema.gastos.barberiaId, s.barberia.id), eq(schema.gastos.usuarioId, s.usuario.id),
      eq(schema.gastos.monto, monto), eq(schema.gastos.concepto, concepto), sql`${schema.gastos.creadoEn} > ${hace}`)).limit(1);
    if (g) return true;
  } else {
    const [m] = await db.select({ id: schema.movimientosCaja.id }).from(schema.movimientosCaja).where(and(eq(schema.movimientosCaja.barberiaId, s.barberia.id), eq(schema.movimientosCaja.usuarioId, s.usuario.id),
      eq(schema.movimientosCaja.monto, monto), eq(schema.movimientosCaja.concepto, concepto), sql`${schema.movimientosCaja.creadoEn} > ${hace}`)).limit(1);
    if (m) return true;
  }
  const [p] = await db.select({ id: schema.movimientosPendientes.id }).from(schema.movimientosPendientes).where(and(eq(schema.movimientosPendientes.barberiaId, s.barberia.id),
    eq(schema.movimientosPendientes.usuarioId, s.usuario.id), eq(schema.movimientosPendientes.tipo, tipo), eq(schema.movimientosPendientes.monto, monto), eq(schema.movimientosPendientes.concepto, concepto),
    sql`${schema.movimientosPendientes.creadoEn} > ${hace}`)).limit(1);
  return !!p;
}

/** Con la caja cerrada, el movimiento queda pendiente y se suma cuando alguien abra la caja. */
async function guardarPendiente(s: SesionCaja, tipo: string, monto: number, concepto: string, categoria: string | null): Promise<EstadoCaja> {
  await db.transaction(async (tx) => {
    await tx.insert(schema.movimientosPendientes).values({ barberiaId: s.barberia.id, tipo, monto, concepto, categoria, usuarioId: s.usuario.id,
      responsableId: s.barberia.modeloCaja === "individual" ? s.usuario.id : null });
    await registrar(tx, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: tipo === "gasto" ? "gasto" : "caja",
      accion: `${s.usuario.nombre} registró con la caja cerrada: ${tipo === "gasto" ? "gasto" : tipo === "entrada" ? "entrada" : "efectivo que se llevó"} de ${formatoDinero(monto)}. Se suma al abrir la caja`, detalle: { concepto, categoria: categoria ?? undefined, pendiente: true } });
  });
  return listo(`Guardado. La caja está cerrada: ${formatoDinero(monto)} se suman cuando alguien la abra.`);
}

/** Quita un movimiento pendiente que se registró por error (antes de que se abra la caja). */
export async function quitarPendiente(_: EstadoCaja, form: FormData): Promise<EstadoCaja> {
  const s = await requerirSesion();
  if (!s.puede("caja.retiros")) return { error: "No tienes permiso para registrar movimientos." };
  const id = texto(form, "id", 40);
  if (!/^[0-9a-f-]{36}$/.test(id)) return { error: "No se encontró ese movimiento." };
  // Un pago al equipo no se quita aquí: se anula desde Equipo, y así su pendiente vuelve a quedar por pagar.
  const [pago] = await db.select({ id: schema.movimientosPendientes.id }).from(schema.movimientosPendientes)
    .where(and(eq(schema.movimientosPendientes.id, id), eq(schema.movimientosPendientes.barberiaId, s.barberia.id), like(schema.movimientosPendientes.concepto, "Pago de comisiones a %"))).limit(1);
  if (pago) return { error: "Es un pago al equipo: se anula desde Equipo, en Historial de comisiones." };
  const [x] = await db.update(schema.movimientosPendientes).set({ canceladoEn: new Date(), canceladoPor: s.usuario.id })
    .where(and(eq(schema.movimientosPendientes.id, id), eq(schema.movimientosPendientes.barberiaId, s.barberia.id), isNull(schema.movimientosPendientes.aplicadoTurnoId), isNull(schema.movimientosPendientes.canceladoEn)))
    .returning({ monto: schema.movimientosPendientes.monto, concepto: schema.movimientosPendientes.concepto });
  if (!x) return { error: "Ese movimiento ya se sumó a la caja o ya se quitó." };
  await registrar(db, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "caja", accion: `${s.usuario.nombre} quitó un movimiento pendiente de ${formatoDinero(x.monto)}`, detalle: { concepto: x.concepto } });
  return listo("Se quitó el movimiento pendiente.");
}

export async function registrarMovimiento(_: EstadoCaja, form: FormData): Promise<EstadoCaja> {
  const s = await requerirSesion();
  if (!s.puede("caja.retiros") && !s.puede("caja.ingresos")) return { error: "No tienes permiso para registrar movimientos." };
  const tipo = texto(form, "tipo");
  const monto = leerPesos(texto(form, "monto"));
  // Sacar efectivo sin gastarlo solo lo hace Titular ("Me llevo efectivo"): cuenta como lo del negocio.
  // Lo demás que sale de la caja (la parte de la dueña, los pagos al equipo) se hace en el corte.
  const llevo = tipo === "retiro";
  if (llevo && s.usuario.rol !== "duena") return { error: "Solo Titular puede sacar efectivo de la caja. Lo del negocio se deposita desde Movimientos." };
  const quien = texto(form, "quien", 80).trim();
  const concepto = llevo ? `${CONCEPTO_DUENA}${quien ? `, lo recogió ${quien}` : ""}` : texto(form, "concepto");
  if (tipo !== "entrada" && tipo !== "retiro") return { error: "Elige qué pasó con el dinero." };
  if (tipo === "entrada" && !s.puede("caja.ingresos")) return { error: "No tienes permiso para poner dinero en la caja." };
  if (!monto) return { error: "Escribe el monto." };
  if (!concepto) return { error: "Escribe para qué fue." };
  const turno = await cajaDe(s);
  // Si se presiona varias veces, se guarda una sola.
  if (await repetido(s, tipo, monto, concepto)) return listo(llevo ? `Se registró que te llevaste ${formatoDinero(monto)}.` : `Entrada de ${formatoDinero(monto)} guardada.`);
  if (!turno) return guardarPendiente(s, tipo, monto, concepto, null);
  const d = await movimientosDeTurno(s.barberia.id, turno.id, turno.fondoInicial);
  if (llevo) {
    const usable = efectivoUsable(d);
    if (monto > usable) return { error: `En la caja hay ${formatoDinero(usable)} que se pueden usar (las propinas no se tocan).` };
  }
  const quedan = Math.max(0, d.esperado + (llevo ? -monto : monto));
  await db.transaction(async (tx) => {
    await tx.insert(schema.movimientosCaja).values({ barberiaId: s.barberia.id, turnoId: turno.id, tipo, monto, concepto, usuarioId: s.usuario.id });
    await registrar(tx, {
      barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "caja",
      accion: llevo ? `${s.usuario.nombre} se llevó ${formatoDinero(monto)} de la caja${quien ? ` (lo recogió ${quien})` : ""}` : `${s.usuario.nombre} registró una entrada de ${formatoDinero(monto)}`, detalle: { concepto },
    });
  });
  return listo(`${llevo ? `Se registró que te llevaste ${formatoDinero(monto)}` : `Entrada de ${formatoDinero(monto)} guardada`}. En la caja quedan ${formatoDinero(quedan)}.`);
}

/**
 * Depósito a la dueña de lo acumulado del negocio. Lo puede registrar cualquiera del equipo, con su comprobante.
 * No toca la caja (ese dinero ya salió en los cortes): solo baja lo que se le debe, cubriendo primero lo más viejo.
 */
export async function registrarDeposito(_: EstadoCaja, form: FormData): Promise<EstadoCaja> {
  const s = await requerirSesion();
  const monto = leerPesos(texto(form, "monto"));
  if (!monto) return { error: "Escribe cuánto depositaste." };
  // Día en que se depositó de verdad (si se registra después). Queda con la hora de ahora en ese día; el historial guarda cuándo se registró.
  const hoy = fechaLocal(new Date(), s.barberia.zonaHoraria);
  const fechaTxt = texto(form, "fecha", 10);
  const fecha = esFechaValida(fechaTxt) ? fechaTxt : hoy;
  const atras = diasEntre(fecha, hoy);
  if (atras < 0) return { error: "La fecha del depósito no puede ser después de hoy." };
  if (atras > 30) return { error: "Solo se puede poner una fecha de hasta 30 días atrás." };
  const creadoEn = new Date(Date.now() - atras * 86_400_000);
  const archivo = String(form.get("comprobante") ?? "");
  const nombre = texto(form, "comprobanteNombre", 120) || "comprobante";
  // El comprobante es opcional; si se adjunta, tiene que ser una foto o un PDF.
  if (archivo && (!TIPOS_ADJUNTO.test(archivo) || archivo.length > MAX_ADJUNTO)) return { error: "El comprobante debe ser una foto o un PDF de máximo 1 MB." };
  // Si se presiona varias veces, se guarda una sola.
  const [ya] = await db.select({ id: schema.negocioDuena.id }).from(schema.negocioDuena).where(and(eq(schema.negocioDuena.barberiaId, s.barberia.id), eq(schema.negocioDuena.tipo, "deposito"),
    eq(schema.negocioDuena.monto, monto), eq(schema.negocioDuena.usuarioId, s.usuario.id), isNull(schema.negocioDuena.anuladoEn), gt(schema.negocioDuena.creadoEn, new Date(creadoEn.getTime() - 30_000)))).limit(1);
  if (ya) return listo(`Depósito de ${formatoDinero(monto)} guardado.`);
  const { saldo } = await cuentaDuena(s.barberia.id);
  // Con la caja abierta también se puede depositar lo que va del negocio en ella (sin esperar al corte).
  // Primero se cubre lo pendiente de cortes anteriores; lo demás sale de la caja en ese momento y el corte ya lo toma en cuenta.
  const turno = s.puede("caja.corte") || s.puede("caja.retiros") ? await cajaDe(s) : null;
  const datos = turno ? await movimientosDeTurno(s.barberia.id, turno.id, turno.fondoInicial) : null;
  const vanHoy = turno && datos ? await leTocaAlNegocio(s.barberia.id, turno.id, datos) : 0;
  const deCajaMax = datos ? Math.min(vanHoy, efectivoUsable(datos)) : 0;
  if (saldo + deCajaMax <= 0) return { error: vanHoy > 0 ? "En la caja no hay efectivo para depositar ahora (las propinas no se tocan)." : "No hay nada pendiente de depositar al negocio." };
  const deCaja = Math.max(0, monto - saldo);
  if (deCaja > deCajaMax) return { error: deCajaMax > 0 || saldo > 0
    ? `Se pueden depositar hasta ${formatoDinero(saldo + deCajaMax)}${deCajaMax > 0 ? `: ${saldo > 0 ? `${formatoDinero(saldo)} de cortes anteriores y ` : ""}${formatoDinero(deCajaMax)} de la caja abierta` : ""}. Revisa el monto.`
    : "No hay nada pendiente de depositar al negocio." };
  if (deCaja > 0 && atras > 0) return { error: `Lo de la caja abierta se deposita con fecha de hoy. Para una fecha anterior, el monto puede ser hasta ${formatoDinero(saldo)}.` };
  await db.transaction(async (tx) => {
    await tx.insert(schema.negocioDuena).values({ barberiaId: s.barberia.id, tipo: "deposito", monto, enCaja: deCaja, turnoId: deCaja > 0 ? turno!.id : null, usuarioId: s.usuario.id, creadoEn,
      comprobanteNombre: archivo ? nombre : null, comprobanteTipo: archivo ? archivo.slice(5, archivo.indexOf(";")) : null, comprobanteDatos: archivo || null });
    // Lo que sale de la caja: baja lo que debe haber en ella y lo que le toca al negocio al cerrar.
    if (deCaja > 0) await tx.insert(schema.movimientosCaja).values({ barberiaId: s.barberia.id, turnoId: turno!.id, tipo: "retiro", monto: deCaja, concepto: CONCEPTO_DEPOSITO_CAJA, usuarioId: s.usuario.id });
    await registrar(tx, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "caja",
      accion: `${s.usuario.nombre} registró un depósito al negocio de ${formatoDinero(monto)}${deCaja > 0 ? ` (${formatoDinero(deCaja)} salieron de la caja abierta)` : ""}${atras ? `, hecho el ${fechaLarga(fecha).toLowerCase()}` : ""}`,
      detalle: { depositoDuena: monto, quedan: Math.max(0, saldo - monto), ...(deCaja ? { deCaja } : {}), ...(atras ? { fechaDeposito: fecha } : {}) } });
  });
  revalidatePath("/", "layout");
  if (deCaja > 0) return listo(`Depósito de ${formatoDinero(monto)} guardado. ${formatoDinero(deCaja)} salieron de la caja; en la caja quedan ${formatoDinero(Math.max(0, datos!.esperado - deCaja))}.`);
  return listo(saldo - monto > 0 ? `Depósito de ${formatoDinero(monto)} guardado. Quedan ${formatoDinero(saldo - monto)} pendientes de depositar.` : `Depósito de ${formatoDinero(monto)} guardado. Ya no hay nada pendiente de depositar.`);
}

/**
 * Anula un depósito a la dueña que se registró por error. Lo puede hacer cualquiera del equipo, con el motivo. Lo pendiente vuelve a subir.
 * También anula un "Dado por saldado" (solo Titular, que es quien lo puede hacer).
 */
export async function anularDeposito(_: EstadoCaja, form: FormData): Promise<EstadoCaja> {
  const s = await requerirSesion();
  const id = texto(form, "id", 40);
  const motivo = texto(form, "motivo", 200).trim();
  if (!/^[0-9a-f-]{36}$/.test(id)) return { error: "No se encontró el depósito." };
  if (!motivo) return { error: "Escribe por qué se anula." };
  const [r] = await db.select({ tipo: schema.negocioDuena.tipo }).from(schema.negocioDuena).where(and(eq(schema.negocioDuena.id, id), eq(schema.negocioDuena.barberiaId, s.barberia.id))).limit(1);
  if (!r || (r.tipo !== "deposito" && r.tipo !== "saldado")) return { error: "No se encontró el depósito." };
  const saldado = r.tipo === "saldado";
  if (saldado && s.usuario.rol !== "duena") return { error: "Solo Titular puede anular lo que se dio por saldado." };
  const ok = await db.transaction(async (tx) => {
    const [d] = await tx.update(schema.negocioDuena).set({ anuladoEn: new Date(), anuladoPor: s.usuario.id })
      .where(and(eq(schema.negocioDuena.id, id), eq(schema.negocioDuena.barberiaId, s.barberia.id), eq(schema.negocioDuena.tipo, r.tipo), isNull(schema.negocioDuena.anuladoEn)))
      .returning({ monto: schema.negocioDuena.monto, enCaja: schema.negocioDuena.enCaja, turnoId: schema.negocioDuena.turnoId });
    if (!d) return null;
    // Parte del depósito salió de la caja abierta. Si esa caja sigue abierta, el efectivo regresa a ella (el corte lo vuelve a contar como lo del negocio).
    // Si ya se cerró, ese efectivo no está en la caja ni llegó al banco: vuelve a quedar pendiente de depositar.
    let regreso = 0;
    if (!saldado && d.enCaja > 0) {
      const [t] = d.turnoId ? await tx.select({ estado: schema.turnosCaja.estado }).from(schema.turnosCaja).where(eq(schema.turnosCaja.id, d.turnoId)).limit(1) : [];
      if (t?.estado === "abierto") {
        regreso = d.enCaja;
        await tx.insert(schema.movimientosCaja).values({ barberiaId: s.barberia.id, turnoId: d.turnoId!, tipo: "entrada", monto: d.enCaja, concepto: CONCEPTO_DEPOSITO_CAJA_ANULADO, usuarioId: s.usuario.id });
      } else await tx.insert(schema.negocioDuena).values({ barberiaId: s.barberia.id, tipo: "acumulado", monto: d.enCaja, usuarioId: s.usuario.id });
    }
    await registrar(tx, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "caja",
      accion: saldado ? `${s.usuario.nombre} anuló lo que se dio por saldado al negocio (${formatoDinero(d.monto)})`
        : `${s.usuario.nombre} anuló un depósito al negocio de ${formatoDinero(d.monto)}${regreso ? ` (${formatoDinero(regreso)} regresaron a la caja)` : ""}`,
      detalle: { depositoAnulado: id, monto: d.monto, motivo, ...(regreso ? { regresoACaja: regreso } : {}) } });
    return { regreso };
  });
  if (!ok) return { error: saldado ? "Eso ya estaba anulado." : "Ese depósito ya estaba anulado." };
  revalidatePath("/", "layout");
  if (ok.regreso) return listo(`Depósito anulado. ${formatoDinero(ok.regreso)} regresaron a la caja; el corte los vuelve a contar como lo del negocio.`);
  return listo(`${saldado ? "Anulado" : "Depósito anulado"}. Lo pendiente de depositar volvió a subir.`);
}

/**
 * Vuelve a contar un depósito al negocio que se anuló por error. No se borra ni se cambia nada: el anulado se queda como estaba
 * y se registra uno nuevo con el mismo monto, fecha, hora y persona. Solo si hoy hay al menos ese monto pendiente de depositar.
 */
export async function restaurarDeposito(_: EstadoCaja, form: FormData): Promise<EstadoCaja> {
  const s = await requerirSesion();
  const id = texto(form, "id", 40);
  const motivo = texto(form, "motivo", 200).trim();
  if (!/^[0-9a-f-]{36}$/.test(id)) return { error: "No se encontró el depósito." };
  if (!motivo) return { error: "Escribe por qué se deshace la anulación." };
  const [orig] = await db.select().from(schema.negocioDuena)
    .where(and(eq(schema.negocioDuena.id, id), eq(schema.negocioDuena.barberiaId, s.barberia.id), eq(schema.negocioDuena.tipo, "deposito"))).limit(1);
  if (!orig) return { error: "No se encontró el depósito." };
  if (!orig.anuladoEn) return { error: "Ese depósito no está anulado: ya cuenta." };
  const ya = await db.select({ id: schema.historial.id }).from(schema.historial).where(and(eq(schema.historial.barberiaId, s.barberia.id),
    sql`(${schema.historial.detalle} -> 'depositoRestaurado' ->> 'original' = ${id} or ${schema.historial.detalle} -> 'depositoCorregido' ->> 'original' = ${id})`)).limit(1);
  if (ya.length) return { error: "La anulación de ese depósito ya se deshizo, o se corrigió con otro monto." };
  // La parte que salió de una caja que sigue abierta regresó a ella al anularlo: esa parte se vuelve a depositar desde la caja.
  if (orig.enCaja > 0 && orig.turnoId) {
    const [t] = await db.select({ estado: schema.turnosCaja.estado }).from(schema.turnosCaja).where(eq(schema.turnosCaja.id, orig.turnoId)).limit(1);
    if (t?.estado === "abierto") return { error: `Al anularlo, ${formatoDinero(orig.enCaja)} regresaron a la caja, que sigue abierta. Regístralo otra vez con "Deposité al negocio".` };
  }
  const { saldo } = await cuentaDuena(s.barberia.id);
  if (orig.monto > saldo) return { error: `Hoy hay ${formatoDinero(saldo)} pendientes de depositar y el depósito es de ${formatoDinero(orig.monto)}. Primero corrige lo que falta (por ejemplo, una venta registrada con otra forma de pago) y luego deshaz la anulación.` };
  await db.transaction(async (tx) => {
    // El comprobante no se copia: se sigue viendo desde el registro original.
    const [nuevo] = await tx.insert(schema.negocioDuena).values({ barberiaId: s.barberia.id, tipo: "deposito", monto: orig.monto, usuarioId: orig.usuarioId, creadoEn: orig.creadoEn })
      .returning({ id: schema.negocioDuena.id });
    await registrar(tx, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "caja",
      accion: `${s.usuario.nombre} deshizo la anulación de un depósito al negocio de ${formatoDinero(orig.monto)}`,
      detalle: { depositoRestaurado: { original: id, nuevo: nuevo.id, monto: orig.monto, motivo } } });
  });
  const queda = saldo - orig.monto;
  return listo(`Anulación deshecha: el depósito de ${formatoDinero(orig.monto)} vuelve a contar. ${queda > 0 ? `Quedan ${formatoDinero(queda)} pendientes de depositar.` : "Ya no hay nada pendiente de depositar."}`);
}

/**
 * Corrige el monto de un depósito al negocio que se registró con otra cantidad. No se borra nada: el registro original queda anulado
 * y en su lugar queda uno nuevo con el monto correcto, con la misma fecha, hora y persona que lo registró. Lo pendiente se recalcula solo.
 */
export async function corregirDeposito(_: EstadoCaja, form: FormData): Promise<EstadoCaja> {
  const s = await requerirSesion();
  const id = texto(form, "id", 40);
  const monto = leerPesos(texto(form, "monto"));
  const motivo = texto(form, "motivo", 200).trim();
  if (!/^[0-9a-f-]{36}$/.test(id)) return { error: "No se encontró el depósito." };
  if (!monto) return { error: "Escribe cuánto se depositó de verdad." };
  if (!motivo) return { error: "Escribe por qué se corrige." };
  const [orig] = await db.select().from(schema.negocioDuena)
    .where(and(eq(schema.negocioDuena.id, id), eq(schema.negocioDuena.barberiaId, s.barberia.id), eq(schema.negocioDuena.tipo, "deposito"))).limit(1);
  if (!orig) return { error: "No se encontró el depósito." };
  if (orig.anuladoEn) return { error: "Ese depósito ya se corrigió o se anuló." };
  if (orig.enCaja > 0) return { error: "Parte de este depósito salió de la caja abierta. Para cambiarlo, anúlalo y regístralo otra vez." };
  if (monto === orig.monto) return { error: `El depósito ya es de ${formatoDinero(monto)}.` };
  const { saldo } = await cuentaDuena(s.barberia.id);
  if (monto > saldo + orig.monto) return { error: `Solo hay ${formatoDinero(saldo + orig.monto)} pendientes de depositar contando este depósito. Revisa el monto.` };
  const ok = await db.transaction(async (tx) => {
    const [d] = await tx.update(schema.negocioDuena).set({ anuladoEn: new Date(), anuladoPor: s.usuario.id })
      .where(and(eq(schema.negocioDuena.id, id), isNull(schema.negocioDuena.anuladoEn))).returning({ id: schema.negocioDuena.id });
    if (!d) return false;
    // El comprobante no se copia: se sigue viendo desde el registro original.
    const [nuevo] = await tx.insert(schema.negocioDuena).values({ barberiaId: s.barberia.id, tipo: "deposito", monto, usuarioId: orig.usuarioId, creadoEn: orig.creadoEn })
      .returning({ id: schema.negocioDuena.id });
    await registrar(tx, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "caja",
      accion: `${s.usuario.nombre} corrigió un depósito al negocio de ${formatoDinero(orig.monto)} a ${formatoDinero(monto)}`,
      detalle: { depositoCorregido: { original: id, nuevo: nuevo.id, antes: orig.monto, ahora: monto, motivo } } });
    return true;
  });
  if (!ok) return { error: "Ese depósito ya se corrigió o se anuló." };
  revalidatePath("/", "layout");
  const queda = saldo + orig.monto - monto;
  return listo(`Depósito corregido a ${formatoDinero(monto)}. ${queda > 0 ? `Quedan ${formatoDinero(queda)} pendientes de depositar.` : "Ya no hay nada pendiente de depositar."}`);
}

export async function registrarGasto(_: EstadoCaja, form: FormData): Promise<EstadoCaja> {
  const s = await requerirSesion();
  if (!s.puede("caja.retiros")) return { error: "No tienes permiso para registrar gastos de caja." };
  const monto = leerPesos(texto(form, "monto"));
  const elegida = texto(form, "categoria", 60);
  const cats = await categoriasGasto(s.barberia.id);
  // Sin categorías configuradas, todo va a "Otros".
  const categoria = cats.find((c) => c.nombre === elegida)?.nombre ?? (cats.length ? undefined : "Otros");
  if (!categoria) return { error: "Elige qué se pagó." };
  if (!monto) return { error: "Escribe cuánto costó." };
  // El detalle es opcional: si no se escribe, se usa la categoría ("Agua").
  const concepto = texto(form, "concepto") || categoria;
  const turno = await cajaDe(s);
  if (await repetido(s, "gasto", monto, concepto)) return listo(`Gasto de ${formatoDinero(monto)} guardado.`);
  if (!turno) return guardarPendiente(s, "gasto", monto, concepto, categoria);
  // No puede salir más efectivo del que hay en la caja; lo pagado con transferencia o tarjeta es un egreso.
  const d = await movimientosDeTurno(s.barberia.id, turno.id, turno.fondoInicial);
  const usable = efectivoUsable(d);
  if (monto > usable) return { error: `En la caja hay ${formatoDinero(usable)} que se pueden usar (las propinas no se tocan). Si lo pagaste con transferencia o tarjeta, regístralo como egreso.` };
  await db.transaction(async (tx) => {
    await tx.insert(schema.gastos).values({ barberiaId: s.barberia.id, categoria, concepto, monto, metodo: "efectivo", turnoId: turno.id, usuarioId: s.usuario.id, fecha: fechaLocal(new Date(), s.barberia.zonaHoraria) });
    await registrar(tx, {
      barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "gasto",
      accion: `${s.usuario.nombre} registró un gasto de ${formatoDinero(monto)} pagado con la caja`, detalle: { concepto, categoria, monto, metodo: "efectivo", deCaja: true },
    });
  });
  return listo(`Gasto de ${formatoDinero(monto)} guardado. En la caja quedan ${formatoDinero(Math.max(0, d.esperado - monto))}.`);
}

/**
 * Corte de caja, como en un punto de venta: se suman todos los cobros por método (esa es la venta total)
 * y se concilia solo el efectivo físico contra lo que debería haber.
 */
export async function cerrarCaja(_: EstadoCaja, form: FormData): Promise<EstadoCaja> {
  const s = await requerirSesion();
  if (!s.puede("caja.corte")) return { error: "No tienes permiso para cerrar la caja." };
  const contado = leerPesos(texto(form, "contado"));
  const notas = texto(form, "notas", 500);
  if (contado === null) return { error: "Escribe cuánto efectivo contaste." };
  const turno = await cajaDe(s);
  if (!turno) return { error: "La caja ya está cerrada." };
  // Evidencias opcionales (solo si el negocio las tiene activadas): fotos o PDF de transferencias, tarjetas, etc.
  const evidencias: { etiqueta: string; nombre: string; tipo: string; datos: string }[] = [];
  {
    const datosE = form.getAll("evidencia").map(String), nombres = form.getAll("evidenciaNombre").map(String), etiquetas = form.getAll("evidenciaEtiqueta").map(String);
    if (datosE.length > 6) return { error: "Se pueden adjuntar hasta 6 archivos." };
    for (let i = 0; i < datosE.length; i++) {
      if (!datosE[i]) continue;
      if (!TIPOS_ADJUNTO.test(datosE[i]) || datosE[i].length > MAX_ADJUNTO) return { error: "Cada evidencia debe ser una foto o un PDF de máximo 1 MB." };
      evidencias.push({ etiqueta: (etiquetas[i] ?? "").slice(0, 60), nombre: (nombres[i] ?? "evidencia").slice(0, 120), tipo: datosE[i].slice(5, datosE[i].indexOf(";")), datos: datosE[i] });
    }
  }
  const datos = await movimientosDeTurno(s.barberia.id, turno.id, turno.fondoInicial);
  // Comisiones automáticas: lo que se paga hoy se liquida al cerrar. La pantalla dice cuánto efectivo se le dio a cada quien
  // (lo que alcanzó en la caja); lo que falta queda para el próximo corte o se pasa a transferencia.
  type Pend = { id: string; barberoId: string; monto: number; nota: string; nombre: string; semana: string; usuarioId: string; creadoEn: Date };
  let pend: Pend[] = [];
  // Caja compartida: el corte es uno para todo el equipo, así que se entrega lo de todos, cierre quien cierre.
  const verTodo = s.puede("ventas.ver_todas") || s.puede("equipo.pagar") || s.barberia.modeloCaja !== "individual";
  if (s.barberia.pagosEquipoAuto) {
    await liquidarAutomaticos(s.barberia.id, true);
    pend = (await db.select({ id: schema.pagosComision.id, barberoId: schema.pagosComision.barberoId, monto: schema.pagosComision.monto, nota: schema.pagosComision.nota, nombre: schema.usuarios.nombre,
      semana: schema.pagosComision.semana, usuarioId: schema.pagosComision.usuarioId, creadoEn: schema.pagosComision.creadoEn })
      .from(schema.pagosComision).innerJoin(schema.usuarios, eq(schema.usuarios.id, schema.pagosComision.barberoId))
      .where(and(eq(schema.pagosComision.barberiaId, s.barberia.id), eq(schema.pagosComision.tipo, "pago"), like(schema.pagosComision.nota, `${POR_ENTREGAR}:%`), sql`${schema.pagosComision.monto} > 0`))
      .orderBy(schema.pagosComision.creadoEn))
      // Solo se tocan las que se mostraron en el corte; las demás siguen pendientes.
      .filter((x) => verTodo || x.barberoId === s.usuario.id);
  }
  // Propinas del turno: se calculan aquí con lo guardado, no con lo que mande la pantalla.
  // Solo las propinas que se mostraron: quien no ve al equipo entrega solo las suyas; las demás siguen en la caja.
  const propTurno = (await propinasDeTurno(s.barberia.id, turno.id)).filter((p) => verTodo || p.id === s.usuario.id);
  // Lo que se decidió para cada persona. "efectivo" es lo que se le dio de la caja (en centavos); si falta (pantalla anterior), se usa la decisión vieja.
  type Parte = { fila: Pend; deCaja: number; resto: number; transf: boolean };
  const partes: Parte[] = [];
  const resumenCom: string[] = [];
  const porPersona = new Map<string, { nombre: string; comCaja: number; propCaja: number; propTransf: number; efectivo: number }>();
  for (const id of new Set([...pend.map((x) => x.barberoId), ...propTurno.map((p) => p.id)])) {
    const filas = pend.filter((x) => x.barberoId === id);
    const prop = propTurno.find((p) => p.id === id);
    const otro = prop?.otro ?? 0;
    const totalCom = filas.reduce((a, x) => a + x.monto, 0);
    const crudo = form.get(`efectivo:${id}`);
    const decision = texto(form, `entrega:${id}`);
    const restoTransf = decision === "transferencia";
    let dar: number;
    let propTransf = 0;
    if (crudo === null) {
      // Pantalla vieja: "caja" daba todo de la caja; lo demás no sacaba comisión. Las propinas con tarjeta, según su campo.
      propTransf = texto(form, `propina:${id}`) === "transferencia" ? otro : 0;
      dar = (decision === "caja" ? totalCom : 0) + (otro - propTransf);
    } else {
      dar = Math.max(0, Math.min(Math.round(Number(crudo) || 0), totalCom + otro));
      // La propina con tarjeta se da como se eligió en el corte: en efectivo de la caja o por transferencia.
      propTransf = texto(form, `propina:${id}`) === "transferencia" ? otro : 0;
    }
    // Primero las propinas con tarjeta (salen de la caja), después la comisión más vieja.
    const propCaja = Math.min(otro - propTransf, dar);
    propTransf = otro - propCaja;
    let queda = dar - propCaja;
    let comCaja = 0;
    for (const f of filas) {
      const deCaja = Math.min(f.monto, queda);
      queda -= deCaja; comCaja += deCaja;
      partes.push({ fila: f, deCaja, resto: f.monto - deCaja, transf: restoTransf });
    }
    const nombre = (filas[0]?.nombre ?? prop?.nombre ?? "").split(" ")[0];
    // Un renglón por pago, con sus días: así cada pago se encuentra después en su corte y un pendiente se puede seguir de corte en corte.
    for (const p of partes.filter((x) => x.fila.barberoId === id)) {
      const dias = diasCortos(p.fila.nota.slice(POR_ENTREGAR.length + 2));
      if (p.deCaja) resumenCom.push(`${nombre} ${formatoDinero(p.deCaja)} de la caja`);
      if (p.resto) resumenCom.push(`${nombre} ${formatoDinero(p.resto)} ${restoTransf ? "por transferencia" : "para el próximo corte"}${dias ? ` (${dias})` : ""}`);
    }
    porPersona.set(id, { nombre, comCaja, propCaja, propTransf, efectivo: prop?.efectivo ?? 0 });
  }
  const deCaja = [...porPersona.values()].reduce((a, x) => a + x.comCaja, 0);
  const propinasSalen = [...porPersona.values()].reduce((a, x) => a + x.efectivo + x.propCaja, 0);
  datos.esperado -= deCaja + propinasSalen;
  // Lo del negocio se acumula solo para la dueña: le toca lo cobrado menos lo del equipo, lo que ya le llegó por otras formas de pago,
  // los gastos de caja y lo que ya se llevó. Sale de la caja lo que alcance arriba del fondo; si no alcanza, lo demás se le sigue debiendo.
  // Nunca se da por depositado: el depósito se registra aparte en Movimientos.
  const leToca = await leTocaAlNegocio(s.barberia.id, turno.id, datos, [...porPersona.values()].reduce((a, x) => a + x.propCaja, 0));
  const enCajaNegocio = Math.min(leToca, Math.max(0, datos.esperado - turno.fondoInicial));
  datos.esperado -= enCajaNegocio;
  // Con la función activa, cada forma de pago (que no sea efectivo) con cobros necesita su evidencia.
  if (s.barberia.usaEvidenciaCorte) {
    // Los cobros con QR y los anticipos en línea ya están verificados por Stripe: no piden comprobante.
    // Si el corte se reabrió, las evidencias que ya se habían subido siguen contando.
    const yaSubidas = (await db.select({ etiqueta: schema.evidenciasCorte.etiqueta }).from(schema.evidenciasCorte).where(eq(schema.evidenciasCorte.turnoId, turno.id))).map((e) => e.etiqueta);
    const faltan = datos.otrosPorMetodo.filter((x) => x.total > 0 && !EN_LINEA.includes(x.metodo) && !evidencias.some((e) => e.etiqueta === x.metodo) && !yaSubidas.includes(x.metodo)).map((x) => x.metodo.toLowerCase());
    if (faltan.length) return { error: `Adjunta la evidencia de ${faltan.join(" y ")} para cerrar la caja.` };
  }
  const r = compararConteo(datos.esperado, contado, formatoDinero);
  if (requiereExplicacion(r.diferencia, s.barberia.limiteDiferenciaCaja) && !notas) return { error: `${r.texto} Escribe en observaciones qué pasó.` };
  const metodos = [{ metodo: "Efectivo", total: datos.m.cobrosEfectivo }, ...datos.otrosPorMetodo.map((x) => ({ metodo: x.metodo, total: x.total }))];
  const verificacion = Object.fromEntries(datos.otrosPorMetodo.map((x) => [x.metodo, { total: x.total }]));
  const cerradoEn = new Date();
  // Lo que cambia el cierre, para poder reabrir el corte y dejar todo como estaba (ver reabrirCorte).
  const cierre: { turnoId: string; pagos: { id: string; monto: number; nota: string; montoD: number; notaD: string }[]; nuevos: string[]; movs: string[] } = { turnoId: turno.id, pagos: [], nuevos: [], movs: [] };
  await db.transaction(async (tx) => {
    const filas = await tx.update(schema.turnosCaja)
      .set({ estado: "cerrado", cerradoPor: s.usuario.id, cerradoEn, efectivoEsperado: datos.esperado, efectivoContado: contado, diferencia: r.diferencia, notasCierre: notas || null, verificacion })
      .where(and(eq(schema.turnosCaja.id, turno.id), eq(schema.turnosCaja.estado, "abierto")))
      .returning({ id: schema.turnosCaja.id });
    if (filas.length === 0) return;
    for (const p of partes) {
      const f = p.fila;
      const de = f.nota.slice(POR_ENTREGAR.length + 2);
      if (p.deCaja > 0) {
        // Lo que se dio de la caja queda como entregado; si fue solo una parte, lo que falta sigue como pago aparte.
        const notaD = `Efectivo de caja: ${de} (entregado en el corte)`.slice(0, 200);
        const [u] = await tx.update(schema.pagosComision).set({ monto: p.deCaja, nota: notaD })
          .where(and(eq(schema.pagosComision.id, f.id), like(schema.pagosComision.nota, `${POR_ENTREGAR}:%`))).returning({ id: schema.pagosComision.id });
        if (u) cierre.pagos.push({ id: f.id, monto: f.monto, nota: f.nota, montoD: p.deCaja, notaD });
        if (p.resto > 0) {
          const [n] = await tx.insert(schema.pagosComision).values({ barberiaId: s.barberia.id, barberoId: f.barberoId, tipo: "pago", monto: p.resto, semana: f.semana,
            nota: `${p.transf ? "Transferencia" : POR_ENTREGAR}: ${de}`.slice(0, 200), usuarioId: f.usuarioId, creadoEn: f.creadoEn }).returning({ id: schema.pagosComision.id });
          cierre.nuevos.push(n.id);
        }
      } else if (p.transf) {
        const notaD = `Transferencia: ${de}`.slice(0, 200);
        const [u] = await tx.update(schema.pagosComision).set({ nota: notaD })
          .where(and(eq(schema.pagosComision.id, f.id), like(schema.pagosComision.nota, `${POR_ENTREGAR}:%`))).returning({ id: schema.pagosComision.id });
        if (u) cierre.pagos.push({ id: f.id, monto: f.monto, nota: f.nota, montoD: f.monto, notaD });
      }
    }
    const mov = async (monto: number, concepto: string) => {
      const [m] = await tx.insert(schema.movimientosCaja).values({ barberiaId: s.barberia.id, turnoId: turno.id, tipo: "retiro", monto, concepto, usuarioId: s.usuario.id }).returning({ id: schema.movimientosCaja.id });
      cierre.movs.push(m.id);
    };
    if (enCajaNegocio > 0) await mov(enCajaNegocio, CONCEPTO_ACUMULADO);
    if (leToca > 0) await tx.insert(schema.negocioDuena).values({ barberiaId: s.barberia.id, tipo: "acumulado", turnoId: turno.id, monto: leToca, enCaja: enCajaNegocio, usuarioId: s.usuario.id, creadoEn: cerradoEn });
    for (const [id, x] of porPersona) {
      if (x.comCaja > 0) await mov(x.comCaja, `Pago de comisiones a ${x.nombre}`);
      // La propina con tarjeta que se manda por transferencia no toca la caja, pero queda como movimiento.
      if (x.propTransf > 0) await registrar(tx, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "equipo",
        accion: `Propina por transferencia a ${x.nombre}: ${formatoDinero(x.propTransf)}`, detalle: { propinaTransferencia: x.propTransf, barberoId: id, turnoId: turno.id } });
      if (x.efectivo + x.propCaja > 0) await mov(x.efectivo + x.propCaja, `${CONCEPTO_PROPINA} ${x.nombre}`);
    }
    if (evidencias.length) await tx.insert(schema.evidenciasCorte).values(evidencias.map((e) => ({ ...e, barberiaId: s.barberia.id, turnoId: turno.id, subidoPor: s.usuario.id })));
    await registrar(tx, {
      barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "caja",
      accion: `${s.usuario.nombre} hizo el corte de caja ${await folioCorte(s.barberia.id, turno.abiertoEn)}. ${r.texto}`, detalle: { esperado: datos.esperado, contado, diferencia: r.diferencia, notas, verificacion, evidencias: evidencias.length || undefined,
        propinas: [...porPersona.values()].some((x) => x.efectivo + x.propCaja + x.propTransf) ? [...porPersona.values()].filter((x) => x.efectivo + x.propCaja + x.propTransf)
          .map((x) => `${x.nombre} ${[x.efectivo ? `${formatoDinero(x.efectivo)} en efectivo, aparte` : "", x.propCaja ? `${formatoDinero(x.propCaja)} con tarjeta de la caja` : "", x.propTransf ? `${formatoDinero(x.propTransf)} con tarjeta por transferencia` : ""].filter(Boolean).join(" y ")}`).join(", ") : undefined,
        comisiones: resumenCom.length ? resumenCom.join(", ") : undefined,
        cierre,
        negocio: leToca > 0 ? `Pendiente de depositar al negocio ${formatoDinero(leToca)}${enCajaNegocio < leToca ? `, ${formatoDinero(enCajaNegocio)} salieron de la caja y ${formatoDinero(leToca - enCajaNegocio)} no alcanzaron` : ""}` : undefined },
    });
  });
  const zona = s.barberia.zonaHoraria;
  const hora = (d: Date) => new Intl.DateTimeFormat("es-MX", { timeZone: zona, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  revalidatePath("/", "layout");
  return {
    ok: true, n: Date.now(), mensaje: r.texto,
    resumen: {
      folio: await folioCorte(s.barberia.id, turno.abiertoEn), desde: hora(turno.abiertoEn), hasta: hora(cerradoEn),
      metodos, total: metodos.reduce((a, x) => a + x.total, 0), ventas: datos.ventas, propinas: datos.propinasTotal,
      esperado: datos.esperado, contado, diferencia: r.diferencia,
    },
  };
}

/** Corrección de un cierre ya hecho: no se edita el cierre, se agrega un ajuste con motivo. */
export async function corregirCierre(_: EstadoCaja, form: FormData): Promise<EstadoCaja> {
  const s = await requerirSesion();
  if (!s.puede("caja.corregir")) return { error: "No tienes permiso para corregir un corte." };
  const turnoId = texto(form, "turnoId", 40);
  const signo = texto(form, "signo") === "menos" ? -1 : 1;
  const monto = leerPesos(texto(form, "monto"));
  const motivo = texto(form, "motivo", 300);
  if (!monto || !motivo) return { error: "Escribe el monto y el motivo de la corrección." };
  const [t] = await db.select().from(schema.turnosCaja)
    .where(and(eq(schema.turnosCaja.id, turnoId), eq(schema.turnosCaja.barberiaId, s.barberia.id), eq(schema.turnosCaja.estado, "cerrado"))).limit(1);
  if (!t) return { error: "No se encontró ese corte." };
  const texto2 = `${signo < 0 ? "Faltó" : "Apareció"} ${formatoDinero(monto)}. El corte quedó corregido.`;
  const folio = await folioCorte(s.barberia.id, t.abiertoEn);
  // Un doble toque no registra el mismo ajuste dos veces.
  const [ya] = await db.select({ id: schema.ajustesCierre.id }).from(schema.ajustesCierre).where(and(eq(schema.ajustesCierre.turnoId, t.id), eq(schema.ajustesCierre.monto, signo * monto),
    eq(schema.ajustesCierre.usuarioId, s.usuario.id), sql`${schema.ajustesCierre.creadoEn} > now() - interval '30 seconds'`)).limit(1);
  if (ya) return listo(texto2);
  await db.transaction(async (tx) => {
    await tx.insert(schema.ajustesCierre).values({ barberiaId: s.barberia.id, turnoId: t.id, monto: signo * monto, motivo, usuarioId: s.usuario.id });
    await registrar(tx, {
      barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "caja",
      accion: `${s.usuario.nombre} registró que ${signo < 0 ? "faltó" : "apareció"} ${formatoDinero(monto)} en el corte ${folio}`, detalle: { motivo, folio },
    });
  });
  return listo(texto2);
}

/** Marca como revisado un corte en el que faltó dinero. */
export async function marcarRevisado(form: FormData) {
  const s = await requerirSesion("caja.corregir");
  const R = "/analitica/finanzas?tipo=cortes";
  const turnoId = texto(form, "turnoId", 40);
  const [t] = await db.update(schema.turnosCaja).set({ revisadoPor: s.usuario.id, revisadoEn: new Date() })
    .where(and(eq(schema.turnosCaja.id, turnoId), eq(schema.turnosCaja.barberiaId, s.barberia.id), eq(schema.turnosCaja.estado, "cerrado")))
    .returning({ fecha: schema.turnosCaja.fechaOperativa });
  if (!t) volver(R, { error: "No se encontró ese corte." });
  await registrar(db, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "caja", accion: `${s.usuario.nombre} marcó como revisado el corte del ${fechaLarga(t.fecha).toLowerCase()}` });
  revalidatePath("/analitica/finanzas");
}
