"use server";

import { and, asc, eq, like, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requerirSesion } from "@/lib/auth";
import { cajaDe, movimientosDeTurno } from "@/lib/datos";
import { db, schema } from "@/lib/db";
import { POR_ENTREGAR } from "@/lib/pagosAuto";
import { efectivoUsable } from "@/lib/caja";
import { cuentaDuena } from "@/lib/duena";
import { DINERO_NEGOCIO } from "@/lib/equipo";
import { registrar } from "@/lib/historial";
import { formatoDinero, leerPesos } from "@/lib/money";
import { texto, volver } from "@/lib/volver";

/** Autoriza o descarta un faltante en revisión. Solo lo autorizado se resta del pago de la persona. */
export async function decidirFaltante(form: FormData) {
  const s = await requerirSesion("equipo.autorizar");
  if (s.vista) volver("/equipo/pagos", { error: "En la vista previa no se guardan cambios." });
  const id = texto(form, "id", 40);
  const decision = texto(form, "decision") === "autorizar" ? "autorizado" : "descartado";
  const nota = texto(form, "nota", 200);
  const [f] = await db.select({ id: schema.faltantesCaja.id, monto: schema.faltantesCaja.monto, estado: schema.faltantesCaja.estado, nombre: schema.usuarios.nombre })
    .from(schema.faltantesCaja).innerJoin(schema.usuarios, eq(schema.usuarios.id, schema.faltantesCaja.usuarioId))
    .where(and(eq(schema.faltantesCaja.id, id), eq(schema.faltantesCaja.barberiaId, s.barberia.id))).limit(1);
  if (!f || f.estado !== "revision") volver("/equipo/pagos", { error: "Ese faltante ya se revisó." });
  await db.transaction(async (tx) => {
    await tx.update(schema.faltantesCaja).set({ estado: decision, autorizadoPor: s.usuario.id, autorizadoEn: new Date(), nota })
      .where(and(eq(schema.faltantesCaja.id, f.id), eq(schema.faltantesCaja.estado, "revision")));
    await registrar(tx, {
      barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "equipo",
      accion: decision === "autorizado"
        ? `${s.usuario.nombre} autorizó descontar a ${f.nombre} un faltante de ${formatoDinero(f.monto)}`
        : `${s.usuario.nombre} descartó el faltante de ${formatoDinero(f.monto)} asignado a ${f.nombre}`,
      detalle: { nota: nota || undefined },
    });
  });
  revalidatePath("/", "layout");
  volver("/equipo/pagos", { aviso: "guardado" });
}

/** Responde una reseña. La respuesta queda visible para el equipo. */
export async function responderResena(form: FormData) {
  const s = await requerirSesion("resenas.responder");
  const regreso = texto(form, "regreso", 200).startsWith("/clientes/resenas") ? texto(form, "regreso", 200) : "/clientes/resenas";
  if (s.vista) volver(regreso, { error: "En la vista previa no se guardan cambios." });
  const id = texto(form, "id", 40);
  const respuesta = texto(form, "respuesta", 600);
  if (!respuesta) volver(regreso, { error: "Escribe la respuesta." });
  const r = await db.update(schema.resenas).set({ respuesta, respondidaPor: s.usuario.id, respondidaEn: new Date() })
    .where(and(eq(schema.resenas.id, id), eq(schema.resenas.barberiaId, s.barberia.id))).returning({ id: schema.resenas.id });
  if (!r.length) volver(regreso, { error: "No se encontró esa reseña." });
  revalidatePath("/clientes/resenas");
  volver(regreso, { aviso: "guardado" });
}

/** Publica u oculta una reseña que dejaron en la página de reservaciones. Nada se borra: oculta deja de verse en la página. */
export async function revisarResenaPagina(form: FormData) {
  const s = await requerirSesion("resenas.responder");
  const regreso = "/clientes/resenas";
  if (s.vista) volver(regreso, { error: "En la vista previa no se guardan cambios." });
  const id = texto(form, "id", 40);
  const estado = texto(form, "estado", 20);
  if (estado !== "publicada" && estado !== "oculta") volver(regreso, { error: "Elige publicar u ocultar." });
  const r = await db.update(schema.resenasPagina).set({ estado, revisadaPor: s.usuario.id, revisadaEn: new Date() })
    .where(and(eq(schema.resenasPagina.id, id), eq(schema.resenasPagina.barberiaId, s.barberia.id))).returning({ nombre: schema.resenasPagina.nombre });
  if (!r.length) volver(regreso, { error: "No se encontró esa reseña." });
  await registrar(db, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "ajuste", accion: `${s.usuario.nombre} ${estado === "publicada" ? "publicó" : "ocultó"} la reseña de ${r[0].nombre} en la página de reservaciones` });
  revalidatePath("/clientes/resenas");
  revalidatePath("/reservar/[slug]", "page");
  volver(regreso, { aviso: "guardado" });
}

/**
 * Con pagos automáticos: marca como pagada una comisión pendiente de entregar sin esperar al corte.
 * Por transferencia no toca la caja; en efectivo sale de la caja abierta y queda como salida del turno.
 * Se cubre primero lo más viejo; si se paga solo una parte, lo demás sigue pendiente.
 */
export async function entregarPendiente(_: { error?: string; ok?: number; mensaje?: string } | null, form: FormData): Promise<{ error?: string; ok?: number; mensaje?: string }> {
  // Lo registra quien paga al equipo o quien mueve la caja (Movimientos): no depende del puesto.
  const s = await requerirSesion();
  if (!s.puede("equipo.pagar") && !s.puede("caja.retiros") && !s.puede("caja.operar")) return { error: "No tienes permiso para registrar pagos al equipo." };
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  const barberoId = texto(form, "barberoId", 40);
  // efectivo (de la caja), transferencia (desde la cuenta) o negocio (lo tomó del dinero pendiente de depositar al negocio).
  const formaTxt = texto(form, "forma");
  const forma = formaTxt === "efectivo" ? "efectivo" : formaTxt === "negocio" ? "negocio" : "transferencia";
  const monto = leerPesos(texto(form, "monto"));
  if (!monto || monto <= 0) return { error: "Escribe el monto." };
  const [u] = await db.select({ id: schema.usuarios.id, nombre: schema.usuarios.nombre }).from(schema.usuarios)
    .where(and(eq(schema.usuarios.id, barberoId), eq(schema.usuarios.barberiaId, s.barberia.id))).limit(1);
  if (!u) return { error: "No se encontró a esa persona." };
  // Si se presiona varias veces, el pago se guarda una sola vez.
  const [ya] = await db.select({ suma: sql<number>`coalesce(sum(${schema.pagosComision.monto}), 0)::int` }).from(schema.pagosComision).where(and(eq(schema.pagosComision.barberiaId, s.barberia.id), eq(schema.pagosComision.barberoId, u.id),
    eq(schema.pagosComision.usuarioId, s.usuario.id), eq(schema.pagosComision.tipo, "pago"), sql`${schema.pagosComision.nota} not like ${`${POR_ENTREGAR}:%`}`,
    sql`${schema.pagosComision.creadoEn} > now() - interval '30 seconds'`));
  if (ya && ya.suma === monto) return { ok: Date.now(), mensaje: "El pago ya se había guardado." };
  const filas = await db.select({ id: schema.pagosComision.id, monto: schema.pagosComision.monto, nota: schema.pagosComision.nota, semana: schema.pagosComision.semana, creadoEn: schema.pagosComision.creadoEn })
    .from(schema.pagosComision).where(and(eq(schema.pagosComision.barberiaId, s.barberia.id), eq(schema.pagosComision.barberoId, u.id), eq(schema.pagosComision.tipo, "pago"),
      like(schema.pagosComision.nota, `${POR_ENTREGAR}:%`), sql`${schema.pagosComision.monto} > 0`)).orderBy(asc(schema.pagosComision.creadoEn));
  const total = filas.reduce((a, x) => a + x.monto, 0);
  if (!total) return { error: "Ya no tiene pagos pendientes." };
  if (monto > total) return { error: `Solo tiene ${formatoDinero(total)} pendientes.` };
  // Del dinero del negocio: hasta lo que esté pendiente de depositar, y ese pendiente baja lo mismo.
  const negocio = forma === "negocio" ? (await cuentaDuena(s.barberia.id)).saldo : 0;
  if (forma === "negocio" && monto > negocio) return { error: negocio > 0 ? `Del dinero del fondo solo hay ${formatoDinero(negocio)} pendientes de depositar al negocio.` : "No hay dinero pendiente de depositar al negocio." };
  // Por transferencia se registra cuando sea y hasta lo que se debe: no toca la caja.
  // En efectivo sale de la caja abierta (sin tocar propinas); con la caja cerrada se guarda y se descuenta del fondo al abrirla.
  const caja = forma === "efectivo" ? await cajaDe(s) : null;
  if (caja) {
    const usable = efectivoUsable(await movimientosDeTurno(s.barberia.id, caja.id, caja.fondoInicial));
    if (monto > usable) return { error: `En la caja hay ${formatoDinero(usable)} que se pueden usar (las propinas no se tocan). Lo demás puede ir por transferencia.` };
  }
  const cerrada = forma === "efectivo" && !caja;
  const turno = forma === "efectivo" ? caja : null;
  const nombre = u.nombre.split(" ")[0];
  const ahora = new Date();
  const hechos: string[] = [];
  const res = await db.transaction(async (tx) => {
    let falta = monto;
    for (const f of filas) {
      if (falta <= 0) break;
      const usa = Math.min(f.monto, falta);
      falta -= usa;
      const de = f.nota.slice(POR_ENTREGAR.length + 2);
      const nota = `${forma === "efectivo" ? "Efectivo de caja" : forma === "negocio" ? DINERO_NEGOCIO : "Transferencia"}: ${de}`.slice(0, 200);
      // Se cambia solo si sigue pendiente (por si dos personas lo registran a la vez).
      const r = usa === f.monto
        ? await tx.update(schema.pagosComision).set({ nota, usuarioId: s.usuario.id, creadoEn: ahora })
          .where(and(eq(schema.pagosComision.id, f.id), like(schema.pagosComision.nota, `${POR_ENTREGAR}:%`), eq(schema.pagosComision.monto, f.monto))).returning({ id: schema.pagosComision.id })
        : await tx.update(schema.pagosComision).set({ monto: f.monto - usa })
          .where(and(eq(schema.pagosComision.id, f.id), like(schema.pagosComision.nota, `${POR_ENTREGAR}:%`), eq(schema.pagosComision.monto, f.monto))).returning({ id: schema.pagosComision.id });
      if (!r.length) throw new Error("cambio");
      if (usa < f.monto) await tx.insert(schema.pagosComision).values({ barberiaId: s.barberia.id, barberoId: u.id, tipo: "pago", monto: usa, semana: f.semana, nota, usuarioId: s.usuario.id, creadoEn: ahora });
      // Con el dinero del negocio: lo pendiente de depositar baja lo mismo. Uno por pago, con la misma hora, para poder anularlo junto con el pago.
      if (forma === "negocio") await tx.insert(schema.negocioDuena).values({ barberiaId: s.barberia.id, tipo: "pago_equipo", monto: usa, usuarioId: s.usuario.id, creadoEn: ahora });
      // Una salida por pago, con el mismo monto: así Movimientos encuentra cada pago en su turno.
      if (turno) await tx.insert(schema.movimientosCaja).values({ barberiaId: s.barberia.id, turnoId: turno.id, tipo: "retiro", monto: usa, concepto: `Pago de comisiones a ${nombre}`, usuarioId: s.usuario.id, creadoEn: ahora });
      // Con la caja cerrada, la salida queda pendiente y se descuenta del fondo cuando alguien abra la caja.
      if (cerrada) await tx.insert(schema.movimientosPendientes).values({ barberiaId: s.barberia.id, tipo: "retiro", monto: usa, concepto: `Pago de comisiones a ${nombre}`, usuarioId: s.usuario.id,
        responsableId: s.barberia.modeloCaja === "individual" ? s.usuario.id : null, creadoEn: ahora });
      hechos.push(`${formatoDinero(usa)} ${de}`);
    }
    await registrar(tx, {
      barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "equipo",
      accion: `${s.usuario.nombre} registró el pago de ${formatoDinero(monto)} a ${u.nombre} ${forma === "efectivo" ? (cerrada ? "en efectivo, con la caja cerrada (se descuenta al abrirla)" : "en efectivo, de la caja") : forma === "negocio" ? "con dinero del fondo (se descuenta de lo pendiente de depositar al negocio)" : "por transferencia"}`,
      detalle: { comisiones: hechos.join(", "), quedaPendiente: total - monto || undefined, ...(forma === "negocio" ? { negocioPagoEquipo: { monto, nombre: u.nombre, quedaNegocio: negocio - monto } } : {}) },
    });
  }).catch((e) => { if (e instanceof Error && e.message === "cambio") return "cambio" as const; throw e; });
  if (res === "cambio") return { error: "Ese pago ya cambió. Vuelve a abrir la ventana." };
  revalidatePath("/", "layout");
  return { ok: Date.now(), mensaje: `Pago de ${formatoDinero(monto)} a ${nombre} guardado${cerrada ? ". Se descuenta de la caja al abrirla" : ""}${forma === "negocio" ? `. Pendiente de depositar al negocio: ${formatoDinero(negocio - monto)}` : ""}${total - monto > 0 ? `. Quedan ${formatoDinero(total - monto)} pendientes` : ""}.` };
}
