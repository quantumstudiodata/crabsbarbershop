"use server";

import { avisarAlNegocio } from "@/lib/avisosNegocio";
import { encolarCorreoCambio, TIPO_CORREO_CAMBIO, TIPO_CORREO_CANCELADA } from "@/lib/correoCliente";
import { and, eq, isNull, sql } from "drizzle-orm";
import { formatoDinero } from "@/lib/money";
import { reembolsarCita } from "@/lib/pagos";
import { revalidatePath } from "next/cache";
import { darPorRecibida } from "@/lib/transferencias";
import { requerirSesion } from "@/lib/auth";
import { aMin, instante, leerAvisos, leerConfig, leerCorreoCliente, notaCorreo, SALUDO_CORREO, type Horario, type ModoPago } from "@/lib/agenda";
import { correoComprobante, datosEjemplo, mandarCorreoCliente } from "@/lib/correoCliente";
import { mandarCorreo, mandarWhatsApp } from "@/lib/avisosNegocio";
import { crearCita, disponibilidadDia, encolarAviso, equipoAgenda, serviciosDeCita, telefonoValido, textoCita } from "@/lib/citas";
import { db, schema } from "@/lib/db";
import { registrar } from "@/lib/historial";
import { leerPesos } from "@/lib/money";

export type Res = { error?: string; mensaje?: string; id?: string };
export type CitaLista = Res & { folio?: string; enlace?: string; con?: string; total?: number; negocio?: string };
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Horarios libres para agendar desde el negocio (sin la anticipación mínima del público). */
export async function horariosAgenda(fecha: string, servicioIds: string[], persona: string | null) {
  const s = await requerirSesion("citas.ver");
  if (!FECHA.test(fecha)) return [];
  const svc = await serviciosDeCita(s.barberia, servicioIds.slice(0, 6), "cobro", fecha, 600);
  if (!svc) return [];
  return disponibilidadDia(s.barberia, fecha, svc.duracion, persona, db, { sinAnticipacion: true });
}

/** Horarios libres para mover una cita (no choca consigo misma). */
export async function horariosCita(id: string, fecha: string, persona: string) {
  const s = await requerirSesion("citas.modificar");
  if (!FECHA.test(fecha)) return [];
  const [c] = await db.select({ duracion: schema.citas.duracionMin }).from(schema.citas).where(and(eq(schema.citas.id, id), eq(schema.citas.barberiaId, s.barberia.id))).limit(1);
  if (!c) return [];
  return disponibilidadDia(s.barberia, fecha, c.duracion, persona || null, db, { ignorarCita: id, sinAnticipacion: true });
}

export async function agendarCita(d: { servicioIds: string[]; persona: string | null; fecha: string; minuto: number; nombre: string; telefono: string; observaciones: string }): Promise<CitaLista> {
  const s = await requerirSesion("citas.modificar");
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  const nombre = String(d.nombre ?? "").trim().slice(0, 80);
  const tel = telefonoValido(String(d.telefono ?? ""));
  if (!nombre) return { error: "Escribe el nombre del cliente." };
  if (!tel) return { error: "Escribe un teléfono de 10 dígitos." };
  if (!d.servicioIds?.length) return { error: "Elige al menos un servicio." };
  if (!FECHA.test(d.fecha) || !Number.isInteger(d.minuto)) return { error: "Elige el día y la hora." };
  const r = await crearCita(s.barberia, { ...d, nombre, telefono: tel, origen: "negocio", creadoPor: s.usuario.id, servicioIds: d.servicioIds.slice(0, 6) });
  if ("error" in r) return { error: r.error };
  await registrar(db, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "venta", accion: `${s.usuario.nombre} agendó la cita ${r.cita.folio} de ${nombre}` });
  revalidatePath("/citas");
  const [con] = await db.select({ nombre: schema.usuarios.nombre }).from(schema.usuarios).where(eq(schema.usuarios.id, r.cita.barberoId)).limit(1);
  return { mensaje: "Cita agendada.", id: r.cita.id, folio: r.cita.folio, enlace: s.barberia.slug ? `/reservar/${s.barberia.slug}/cita/${r.cita.token}` : "", con: con?.nombre.split(" ")[0] ?? "", total: r.cita.total, negocio: s.barberia.nombre };
}

const SIGUIENTE: Record<string, string[]> = {
  en_espera: ["llego", "en_atencion", "completada", "no_asistio"],
  llego: ["en_atencion", "completada", "en_espera"],
  en_atencion: ["completada", "llego"],
  completada: ["en_atencion"],
  no_asistio: ["en_espera"],
};

export async function cambiarEstadoCita(id: string, estado: string): Promise<Res> {
  const s = await requerirSesion("citas.modificar");
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  const [c] = await db.select().from(schema.citas).where(and(eq(schema.citas.id, id), eq(schema.citas.barberiaId, s.barberia.id))).limit(1);
  if (!c) return { error: "No se encontró la cita." };
  if (!SIGUIENTE[c.estado]?.includes(estado)) return { error: "Ese cambio no se puede hacer." };
  await db.update(schema.citas).set({ estado, actualizadoEn: new Date() }).where(eq(schema.citas.id, id));
  if (estado === "no_asistio") await db.update(schema.notificacionesCita).set({ estado: "omitida" }).where(and(eq(schema.notificacionesCita.citaId, id), eq(schema.notificacionesCita.estado, "pendiente")));
  revalidatePath("/citas");
  return {};
}

/**
 * Una cita atendida que se cobró aparte (desde Cobro, sin abrir la cita): se liga con su venta y deja de salir "Falta cobrar".
 * No cambia la venta ni el dinero; solo dice qué venta fue el cobro de esa cita.
 */
export async function ligarVentaCita(citaId: string, ventaId: string): Promise<Res> {
  const s = await requerirSesion();
  if (!s.puede("ventas.registrar") && !s.puede("ventas.registrar_otros")) return { error: "No tienes permiso para registrar cobros." };
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  const [c] = await db.select().from(schema.citas).where(and(eq(schema.citas.id, citaId), eq(schema.citas.barberiaId, s.barberia.id))).limit(1);
  if (!c) return { error: "No se encontró la cita." };
  if (c.ventaId) return { error: "Esa cita ya tiene su cobro." };
  const [v] = await db.select({ id: schema.ventas.id, folio: schema.ventas.folio, estado: schema.ventas.estado }).from(schema.ventas)
    .where(and(eq(schema.ventas.id, ventaId), eq(schema.ventas.barberiaId, s.barberia.id))).limit(1);
  if (!v || v.estado !== "pagada") return { error: "No se encontró esa venta." };
  const [otra] = await db.select({ id: schema.citas.id }).from(schema.citas).where(eq(schema.citas.ventaId, ventaId)).limit(1);
  if (otra) return { error: "Esa venta ya es el cobro de otra cita." };
  await db.transaction(async (tx) => {
    await tx.update(schema.citas).set({ ventaId, estado: "completada", actualizadoEn: new Date() }).where(and(eq(schema.citas.id, citaId), isNull(schema.citas.ventaId)));
    await registrar(tx, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "venta", accion: `${s.usuario.nombre} marcó la cita ${c.folio} de ${c.clienteNombre} como cobrada con la venta ${v.folio}`, detalle: { folio: v.folio, cita: c.folio } });
  });
  revalidatePath("/", "layout");
  return {};
}

export async function cancelarCita(id: string, motivo: string): Promise<Res> {
  const s = await requerirSesion("citas.cancelar");
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  const [c] = await db.select().from(schema.citas).where(and(eq(schema.citas.id, id), eq(schema.citas.barberiaId, s.barberia.id))).limit(1);
  if (!c || ["cancelada", "completada", "expirada"].includes(c.estado)) return { error: "Esa cita ya no se puede cancelar." };
  // Lo pagado no se reembolsa salvo que el negocio lo acepte o la titular haga una excepción: entonces se devuelve en Stripe desde aquí.
  let nota = "";
  if (c.pagado > 0) {
    const titular = s.usuario.rol === "duena" || s.usuario.rol === "admin";
    if (!s.barberia.aceptaReembolsos && !titular) return { error: "Esta cita ya está pagada y el pago no es reembolsable. Cámbiala a otro día u hora en lugar de cancelarla." };
    const r = await reembolsarCita(c.id, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, nombre: s.usuario.nombre }).catch((e) => ({ monto: 0, error: e instanceof Error ? e.message : "No se pudo devolver el pago." }));
    if (r.error) return { error: r.error };
    nota = r.monto ? ` Se devolvieron ${formatoDinero(r.monto)} al cliente.` : " Lo pagado por transferencia se devuelve desde tu banco.";
  }
  await db.transaction(async (tx) => {
    await tx.update(schema.citas).set({ estado: "cancelada", motivoCancelacion: String(motivo ?? "").slice(0, 200) || "Cancelada por el negocio", actualizadoEn: new Date() }).where(eq(schema.citas.id, id));
    await tx.update(schema.notificacionesCita).set({ estado: "omitida" }).where(and(eq(schema.notificacionesCita.citaId, id), eq(schema.notificacionesCita.estado, "pendiente")));
    await encolarAviso(tx, { barberiaId: s.barberia.id, citaId: id, tipo: "cita_cancelada", para: "cliente", destino: c.clienteTelefono, mensaje: `Tu cita ${c.folio} en ${s.barberia.nombre} fue cancelada.` });
    await encolarCorreoCambio(tx, s.barberia, c, TIPO_CORREO_CANCELADA);
    await registrar(tx, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "venta", accion: `${s.usuario.nombre} canceló la cita ${c.folio} de ${c.clienteNombre}`, detalle: { motivo } });
  });
  avisarAlNegocio(s.barberia.id);
  revalidatePath("/citas");
  return { mensaje: `Cita cancelada.${nota}` };
}

/** Cambia el día, la hora o la persona de una cita, revisando que el nuevo horario esté libre. */
export async function reprogramarCita(id: string, fecha: string, minuto: number, persona: string): Promise<Res> {
  const s = await requerirSesion("citas.modificar");
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  const b = s.barberia;
  const [c] = await db.select().from(schema.citas).where(and(eq(schema.citas.id, id), eq(schema.citas.barberiaId, b.id))).limit(1);
  if (!c || !["en_espera", "llego"].includes(c.estado)) return { error: "Esa cita ya no se puede cambiar." };
  if (!FECHA.test(fecha) || !Number.isInteger(minuto)) return { error: "Elige el día y la hora." };
  const equipo = await equipoAgenda(b.id);
  if (!equipo.some((e) => e.id === persona)) return { error: "Elige quién atiende." };
  const inicio = new Date(instante(fecha, minuto, b.zonaHoraria));
  const ok = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`citas:${b.id}`}))`);
    const libres = await disponibilidadDia(b, fecha, c.duracionMin, persona, tx, { ignorarCita: id, sinAnticipacion: true });
    if (!libres.some((x) => x.minuto === minuto)) return false;
    // Si el cliente eligió "Cualquiera disponible" y sigue con la misma persona, se queda así.
    await tx.update(schema.citas).set({ inicio, fin: new Date(inicio.getTime() + c.duracionMin * 60000), barberoId: persona, indiferente: c.indiferente && persona === c.barberoId, actualizadoEn: new Date() }).where(eq(schema.citas.id, id));
    if (inicio.getTime() !== c.inicio.getTime()) await encolarCorreoCambio(tx, b, c, TIPO_CORREO_CAMBIO);
    await tx.update(schema.notificacionesCita).set({ estado: "omitida" }).where(and(eq(schema.notificacionesCita.citaId, id), eq(schema.notificacionesCita.estado, "pendiente"), eq(schema.notificacionesCita.tipo, "recordatorio")));
    const quien = c.indiferente && persona === c.barberoId ? "quien esté disponible" : equipo.find((e) => e.id === persona)!.nombre.split(" ")[0];
    const txt = textoCita(b, { inicio, folio: c.folio }, quien, c.servicios.map((x) => x.nombre).join(", "));
    await encolarAviso(tx, { barberiaId: b.id, citaId: id, tipo: "cita_modificada", para: "cliente", destino: c.clienteTelefono, mensaje: `Tu cita en ${b.nombre} cambió: ${txt}` });
    const antes = inicio.getTime() - Date.now() > 26 * 3600e3 ? 24 * 3600e3 : 2 * 3600e3;
    if (inicio.getTime() - antes > Date.now()) await encolarAviso(tx, { barberiaId: b.id, citaId: id, tipo: "recordatorio", para: "cliente", destino: c.clienteTelefono, mensaje: `Te recordamos tu cita en ${b.nombre}: ${txt}`, programadaPara: new Date(inicio.getTime() - antes) });
    await registrar(tx, { barberiaId: b.id, usuarioId: s.usuario.id, tipo: "venta", accion: `${s.usuario.nombre} cambió la cita ${c.folio} de ${c.clienteNombre}` });
    return true;
  });
  if (!ok) return { error: "Ese horario no está libre. Elige otro." };
  avisarAlNegocio(b.id);
  revalidatePath("/citas");
  return { mensaje: "Cita cambiada." };
}

// ---------- Horarios y disponibilidad ----------

function leerHorario(h: unknown): Horario | null {
  if (!h || typeof h !== "object") return null;
  const r: Horario = {};
  for (const [d, v] of Object.entries(h as Record<string, unknown>)) {
    if (!/^[0-6]$/.test(d) || !Array.isArray(v) || v.length !== 2) continue;
    const [a, b] = v.map(String);
    if (!HORA.test(a) || !HORA.test(b) || aMin(a) >= aMin(b)) return null;
    r[d] = [a, b];
  }
  return r;
}

export async function guardarHorarioPersona(usuarioId: string, horario: Record<string, [string, string]> | null, atiende: boolean): Promise<Res> {
  const s = await requerirSesion("citas.horarios");
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  const h = horario === null ? null : leerHorario(horario);
  if (horario !== null && !h) return { error: "Revisa los horarios: la hora de entrada va antes que la de salida." };
  const r = await db.update(schema.usuarios).set({ horario: h, atiendeCitas: !!atiende }).where(and(eq(schema.usuarios.id, usuarioId), eq(schema.usuarios.barberiaId, s.barberia.id))).returning({ nombre: schema.usuarios.nombre });
  if (!r.length) return { error: "No se encontró a esa persona." };
  await registrar(db, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "ajuste", accion: `${s.usuario.nombre} cambió el horario de ${r[0].nombre}` });
  revalidatePath("/citas");
  return { mensaje: "Horario guardado." };
}

/** Descanso rotativo: la semana de inicio la persona 1 descansa el día 1; cada semana se alterna. */
export async function guardarRotacion(d: { persona1: string; persona2: string; dia1: number; dia2: number; semanaInicio: string; activo: boolean }): Promise<Res> {
  const s = await requerirSesion("citas.horarios");
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  if (!d.persona1 || !d.persona2 || d.persona1 === d.persona2) return { error: "Elige dos personas distintas." };
  if (![d.dia1, d.dia2].every((x) => Number.isInteger(x) && x >= 0 && x <= 6) || d.dia1 === d.dia2) return { error: "Elige dos días distintos." };
  if (!FECHA.test(d.semanaInicio)) return { error: "Elige la semana de inicio." };
  const equipo = await equipoAgenda(s.barberia.id);
  if (![d.persona1, d.persona2].every((p) => equipo.some((e) => e.id === p))) return { error: "Elige personas que atiendan citas." };
  // Una persona tiene un solo modo de descanso.
  const fijo = leerConfig(s.barberia.citasConfig).descansosFijos.find((f) => f.persona === d.persona1 || f.persona === d.persona2);
  if (fijo) return { error: `${equipo.find((e) => e.id === fijo.persona)?.nombre.split(" ")[0] ?? "Esa persona"} ya tiene descanso fijo. Quítaselo para incluirla en la rotación.` };
  const x = new Date(`${d.semanaInicio}T12:00:00Z`); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  const lunes = x.toISOString().slice(0, 10);
  await db.transaction(async (tx) => {
    await tx.delete(schema.rotacionesDescanso).where(eq(schema.rotacionesDescanso.barberiaId, s.barberia.id));
    await tx.insert(schema.rotacionesDescanso).values({ barberiaId: s.barberia.id, persona1: d.persona1, persona2: d.persona2, dia1: d.dia1, dia2: d.dia2, semanaInicio: lunes, activo: d.activo });
    await registrar(tx, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "ajuste", accion: `${s.usuario.nombre} configuró el descanso rotativo` });
  });
  revalidatePath("/citas");
  return { mensaje: "Descanso rotativo guardado." };
}

export async function quitarRotacion(): Promise<Res> {
  const s = await requerirSesion("citas.horarios");
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  await db.delete(schema.rotacionesDescanso).where(eq(schema.rotacionesDescanso.barberiaId, s.barberia.id));
  revalidatePath("/citas");
  return { mensaje: "Se quitó el descanso rotativo." };
}

/** Descanso fijo por persona. Quien está en el descanso rotativo no puede tener también descanso fijo. */
export async function guardarDescansosFijos(lista: { persona: string; dias: number[] }[]): Promise<Res> {
  const s = await requerirSesion("citas.horarios");
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  const equipo = await equipoAgenda(s.barberia.id);
  const [rot] = await db.select({ p1: schema.rotacionesDescanso.persona1, p2: schema.rotacionesDescanso.persona2 }).from(schema.rotacionesDescanso).where(eq(schema.rotacionesDescanso.barberiaId, s.barberia.id)).limit(1);
  const limpia: { persona: string; dias: number[] }[] = [];
  for (const x of (Array.isArray(lista) ? lista : []).slice(0, 50)) {
    const e = equipo.find((p) => p.id === x?.persona);
    if (!e) return { error: "Elige personas que atiendan citas." };
    const dias = [...new Set((x.dias ?? []).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
    if (!dias.length) return { error: `Elige al menos un día de descanso para ${e.nombre.split(" ")[0]}.` };
    if (dias.length > 5) return { error: "Deja al menos dos días de trabajo a la semana." };
    if (rot && (rot.p1 === e.id || rot.p2 === e.id)) return { error: `${e.nombre.split(" ")[0]} ya está en el descanso rotativo.` };
    if (limpia.some((y) => y.persona === e.id)) continue;
    limpia.push({ persona: e.id, dias });
  }
  const config = leerConfig({ ...leerConfig(s.barberia.citasConfig), descansosFijos: limpia });
  await db.update(schema.barberias).set({ citasConfig: config }).where(eq(schema.barberias.id, s.barberia.id));
  await registrar(db, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "ajuste", accion: `${s.usuario.nombre} cambió los descansos fijos` });
  revalidatePath("/", "layout");
  return { mensaje: "Descanso fijo guardado." };
}

export async function bloquearHorario(d: { usuarioId: string | null; fecha: string; desde: string; hasta: string; motivo: string }): Promise<Res> {
  const s = await requerirSesion("citas.horarios");
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  if (!FECHA.test(d.fecha) || !HORA.test(d.desde) || !(HORA.test(d.hasta) || d.hasta === "24:00") || aMin(d.desde) >= aMin(d.hasta)) return { error: "Revisa el día y las horas." };
  if (d.usuarioId) {
    const equipo = await equipoAgenda(s.barberia.id);
    if (!equipo.some((e) => e.id === d.usuarioId)) return { error: "Elige a quién se le bloquea." };
  }
  const z = s.barberia.zonaHoraria;
  await db.insert(schema.bloqueosAgenda).values({ barberiaId: s.barberia.id, usuarioId: d.usuarioId, inicio: new Date(instante(d.fecha, aMin(d.desde), z)), fin: new Date(instante(d.fecha, aMin(d.hasta), z)), motivo: String(d.motivo ?? "").slice(0, 120), creadoPor: s.usuario.id });
  revalidatePath("/citas");
  return { mensaje: "Horario bloqueado." };
}

/** Bloqueo rápido de días completos (descanso de hoy, cerrar mañana, vacaciones): un bloqueo por día, de 00:00 a 24:00. */
export async function bloquearDias(d: { usuarioId: string | null; desde: string; hasta: string; motivo: string }): Promise<Res> {
  const s = await requerirSesion("citas.horarios");
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  if (!FECHA.test(d.desde) || !FECHA.test(d.hasta) || d.hasta < d.desde) return { error: "Revisa las fechas." };
  const dias: string[] = [];
  for (let f = d.desde; f <= d.hasta && dias.length <= 62; ) {
    dias.push(f);
    const x = new Date(`${f}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + 1); f = x.toISOString().slice(0, 10);
  }
  if (dias.length > 62) return { error: "Se pueden bloquear hasta 62 días seguidos." };
  if (d.usuarioId) {
    const equipo = await equipoAgenda(s.barberia.id);
    if (!equipo.some((e) => e.id === d.usuarioId)) return { error: "Elige a quién se le bloquea." };
  }
  const z = s.barberia.zonaHoraria;
  const motivo = String(d.motivo ?? "").slice(0, 120);
  await db.insert(schema.bloqueosAgenda).values(dias.map((f) => ({ barberiaId: s.barberia.id, usuarioId: d.usuarioId, inicio: new Date(instante(f, 0, z)), fin: new Date(instante(f, 24 * 60, z)), motivo, creadoPor: s.usuario.id })));
  revalidatePath("/citas");
  return { mensaje: dias.length === 1 ? "Día bloqueado." : `${dias.length} días bloqueados.` };
}

/** Los bloqueos que vienen (de hoy en adelante), para "Ver mis bloqueos". */
export async function misBloqueos(): Promise<{ id: string; personaId: string; fecha: string; desde: string; hasta: string; motivo: string }[]> {
  const s = await requerirSesion("citas.horarios");
  const z = s.barberia.zonaHoraria;
  const filas = await db.select().from(schema.bloqueosAgenda)
    .where(and(eq(schema.bloqueosAgenda.barberiaId, s.barberia.id), sql`${schema.bloqueosAgenda.fin} > now()`)).orderBy(schema.bloqueosAgenda.inicio).limit(120);
  const fmt = (x: Date, t: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-CA", { timeZone: z, ...t }).format(x);
  return filas.map((b) => {
    const hasta = fmt(b.fin, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const finDia = b.fin.getTime() - b.inicio.getTime() >= 23 * 3600000;
    return { id: b.id, personaId: b.usuarioId ?? "", fecha: fmt(b.inicio, { year: "numeric", month: "2-digit", day: "2-digit" }), desde: fmt(b.inicio, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }), hasta: finDia ? "24:00" : hasta, motivo: b.motivo };
  });
}

export async function quitarBloqueo(id: string): Promise<Res> {
  const s = await requerirSesion("citas.horarios");
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  await db.delete(schema.bloqueosAgenda).where(and(eq(schema.bloqueosAgenda.id, id), eq(schema.bloqueosAgenda.barberiaId, s.barberia.id)));
  revalidatePath("/citas");
  return { mensaje: "Bloqueo quitado." };
}

// ---------- Configuración (Configurar negocio, apartado Citas y agenda) ----------

export async function guardarConfigCitas(d: {
  usaCitas: boolean; enLinea: boolean; slug: string; horario: Record<string, [string, string]>; diasCerrados: string[];
  anticipacionMinHoras: string; anticipacionMaxDias: string; margenMin: string; pasoMin?: string; clienteCancela?: boolean; maxCitasCliente?: string;
  elegirBarbero: boolean; cualquierBarbero: boolean; variosServicios: boolean;
  pagoModo: ModoPago; pagoValor: string; cancelarHorasAntes: string; politicaCancelacion: string; politicaReembolso: string;
  instagram?: string; facebook?: string; tiktok?: string; direccion?: string;
  avisoWhatsapp?: string; avisoClave?: string; avisoCorreo?: string;
  correoActivo?: boolean; correoSaludo?: string; correoNota?: string;
}): Promise<Res> {
  const s = await requerirSesion("configuracion.citas");
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  const slug = String(d.slug ?? "").trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug)) return { error: "La dirección lleva de 3 a 40 letras, números o guiones, sin espacios." };
  const [otro] = await db.select({ id: schema.barberias.id }).from(schema.barberias).where(and(eq(schema.barberias.slug, slug), sql`${schema.barberias.id} <> ${s.barberia.id}`)).limit(1);
  if (otro) return { error: "Esa dirección ya la usa otro negocio." };
  const horario = leerHorario(d.horario);
  if (!horario) return { error: "Revisa el horario del negocio: la apertura va antes que el cierre." };
  const cerrados = [...new Set((d.diasCerrados ?? []).filter((x) => FECHA.test(x)))].sort().slice(0, 60);
  const n = (t: string, min: number, max: number) => { const v = Number(String(t).trim()); return Number.isFinite(v) && v >= min && v <= max ? v : null; };
  const antMin = n(d.anticipacionMinHoras, 0, 168), antMax = n(d.anticipacionMaxDias, 1, 180), margen = n(d.margenMin, 0, 180), paso = n(d.pasoMin ?? "15", 5, 120), cancelar = n(d.cancelarHorasAntes, 0, 168);
  if (antMin === null || antMax === null || margen === null || cancelar === null) return { error: "Revisa las cantidades de anticipación, margen y cancelación." };
  let valor = 0;
  if (d.pagoModo === "anticipo_pct") { const v = n(d.pagoValor, 1, 100); if (v === null) return { error: "El porcentaje de anticipo va de 1 a 100." }; valor = Math.round(v * 100); }
  if (d.pagoModo === "anticipo_fijo") { const v = leerPesos(d.pagoValor); if (!v || v <= 0) return { error: "Escribe la cantidad del anticipo." }; valor = v; }
  // Avisos de reservaciones nuevas. La clave de CallMeBot no se muestra: si no se escribe otra, se queda la guardada.
  const antes = leerConfig(s.barberia.citasConfig).avisos;
  const pedidos = { whatsapp: String(d.avisoWhatsapp ?? antes.whatsapp).trim(), clave: String(d.avisoClave ?? "").trim() || antes.clave, correo: String(d.avisoCorreo ?? antes.correo).trim() };
  const avisos = leerAvisos(pedidos);
  if (pedidos.whatsapp && !avisos.whatsapp) return { error: "El WhatsApp de los avisos va a 10 dígitos." };
  if (d.avisoClave?.trim() && !avisos.clave) return { error: "Revisa la clave de CallMeBot: son letras y números, sin espacios." };
  if (pedidos.correo && !avisos.correo) return { error: "Revisa el correo de los avisos." };
  const config = leerConfig({
    ...leerConfig(s.barberia.citasConfig), enLinea: !!d.enLinea,
    anticipacionMinMin: Math.round(antMin * 60), anticipacionMaxDias: antMax, margenMin: margen, pasoMin: paso, clienteCancela: !!d.clienteCancela,
    maxCitasCliente: n(d.maxCitasCliente ?? "3", 0, 20) ?? 3,
    elegirBarbero: !!d.elegirBarbero, cualquierBarbero: !!d.cualquierBarbero, variosServicios: !!d.variosServicios,
    pago: { modo: d.pagoModo, valor }, cancelarHorasAntes: cancelar,
    politicaCancelacion: String(d.politicaCancelacion ?? "").trim(), politicaReembolso: String(d.politicaReembolso ?? "").trim(),
    ...(d.instagram !== undefined ? { instagram: d.instagram } : {}), ...(d.facebook !== undefined ? { facebook: d.facebook } : {}), ...(d.direccion !== undefined ? { direccion: d.direccion } : {}), ...(d.tiktok !== undefined ? { tiktok: d.tiktok } : {}),
    avisos,
    // Si dejan el texto de siempre se guarda vacío: así la nota sigue las horas para cambiar la cita.
    ...(d.correoActivo !== undefined ? { correoCliente: leerCorreoCliente({ activo: !!d.correoActivo,
      saludo: String(d.correoSaludo ?? "").trim() === SALUDO_CORREO ? "" : d.correoSaludo,
      nota: String(d.correoNota ?? "").trim() === notaCorreo(cancelar) ? "" : d.correoNota }) } : {}),
  });
  if (!config.elegirBarbero && !config.cualquierBarbero) return { error: "Deja al menos una forma de elegir quién atiende." };
  await db.update(schema.barberias).set({ usaCitas: !!d.usaCitas, slug, horario, diasCerrados: cerrados, citasConfig: config }).where(eq(schema.barberias.id, s.barberia.id));
  await registrar(db, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "ajuste", accion: `${s.usuario.nombre} cambió la configuración de citas y reservaciones` });
  revalidatePath("/", "layout");
  return { mensaje: "Configuración guardada." };
}

/** Interruptores de Ajustes, Horarios. Apagar uno no borra lo configurado: solo deja de aplicarse en la agenda y en las reservaciones. */
export async function guardarInterruptorHorarios(clave: "usaHorarioPersona" | "usaRotacion" | "usaBloqueos" | "usaDescansoFijo", valor: boolean): Promise<Res> {
  const s = await requerirSesion();
  if (!s.puede("citas.horarios") && !s.puede("configuracion.citas")) return { error: "No tienes permiso para cambiar los horarios." };
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  if (!["usaHorarioPersona", "usaRotacion", "usaBloqueos", "usaDescansoFijo"].includes(clave)) return { error: "Opción no válida." };
  const config = leerConfig({ ...leerConfig(s.barberia.citasConfig), [clave]: !!valor });
  await db.update(schema.barberias).set({ citasConfig: config }).where(eq(schema.barberias.id, s.barberia.id));
  const nombre = { usaHorarioPersona: "los horarios por persona", usaRotacion: "el descanso rotativo", usaBloqueos: "el bloqueo de horarios", usaDescansoFijo: "el descanso fijo por persona" }[clave];
  await registrar(db, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "ajuste", accion: `${s.usuario.nombre} ${valor ? "activó" : "desactivó"} ${nombre}` });
  revalidatePath("/", "layout");
  return { mensaje: valor ? "Activado." : "Desactivado. Lo configurado se conserva." };
}

/** El negocio confirma que llegó la transferencia que el cliente eligió al reservar: cuenta como pagado. */
export async function confirmarTransferencia(id: string): Promise<Res> {
  const s = await requerirSesion("citas.modificar");
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  const [c] = await db.select().from(schema.citas).where(and(eq(schema.citas.id, id), eq(schema.citas.barberiaId, s.barberia.id))).limit(1);
  if (!c || c.estadoPago !== "transferencia") return { error: "Esa transferencia ya se confirmó o ya no aplica." };
  await darPorRecibida(s.barberia.id, c.id, { usuarioId: s.usuario.id, nombre: s.usuario.nombre, motivo: "manual" });
  revalidatePath("/", "layout");
  return { mensaje: "Transferencia confirmada." };
}

/** El cliente mandó su comprobante por WhatsApp: se anota para que el lugar quede asegurado y la titular lo revise. */
export async function comprobantePorWhatsApp(id: string): Promise<Res> {
  const s = await requerirSesion("citas.modificar");
  if (s.vista) return { error: "En la vista previa no se guardan cambios." };
  const [c] = await db.select({ folio: schema.citas.folio, estadoPago: schema.citas.estadoPago }).from(schema.citas).where(and(eq(schema.citas.id, id), eq(schema.citas.barberiaId, s.barberia.id))).limit(1);
  if (!c || c.estadoPago !== "transferencia") return { error: "Esa transferencia ya se confirmó o ya no aplica." };
  await db.update(schema.citas).set({ transferenciaComprobanteEn: new Date(), actualizadoEn: new Date() }).where(and(eq(schema.citas.id, id), isNull(schema.citas.transferenciaComprobanteEn)));
  await registrar(db, { barberiaId: s.barberia.id, usuarioId: s.usuario.id, tipo: "venta", accion: `${s.usuario.nombre} anotó que el cliente de la cita ${c.folio} mandó su comprobante por WhatsApp` });
  revalidatePath("/", "layout");
  return { mensaje: "Anotado." };
}

/** Foto o PDF del comprobante de transferencia que subió el cliente, para revisarlo antes de confirmar. */
export async function verComprobante(citaId: string): Promise<{ error?: string; datos?: string; nombre?: string }> {
  const s = await requerirSesion("citas.ver");
  const [c] = await db.select({ datos: schema.comprobantesCita.datos, nombre: schema.comprobantesCita.nombre }).from(schema.comprobantesCita)
    .where(and(eq(schema.comprobantesCita.citaId, citaId), eq(schema.comprobantesCita.barberiaId, s.barberia.id))).limit(1);
  return c ? { datos: c.datos, nombre: c.nombre } : { error: "El cliente todavía no sube su comprobante." };
}

/** Manda un aviso de prueba al WhatsApp y al correo configurados, para saber si quedó bien. */
export async function probarAvisos(): Promise<Res> {
  const s = await requerirSesion("configuracion.citas");
  if (s.vista) return { error: "En la vista previa no se mandan avisos." };
  const a = leerConfig(s.barberia.citasConfig).avisos;
  const conWa = !!(a.whatsapp && a.clave), conCorreo = !!(a.correo && process.env.RESEND_API_KEY);
  if (!conWa && !conCorreo) return { error: "Primero guarda el WhatsApp con su clave o el correo." };
  const texto = `Prueba de avisos de ${s.barberia.nombre}. Así te llegará cada reservación nueva de tu página.`;
  const [wa, correo] = await Promise.all([conWa ? mandarWhatsApp(a, texto) : false, conCorreo ? mandarCorreo(a, "Prueba de avisos de reservaciones", texto) : false]);
  const partes = [conWa ? (wa ? "WhatsApp enviado" : "el WhatsApp no salió (revisa el número y la clave)") : "", conCorreo ? (correo ? "correo enviado" : "el correo no salió") : ""].filter(Boolean);
  const txt = partes.join(" y ");
  const frase = txt.charAt(0).toUpperCase() + txt.slice(1) + ".";
  return (conWa && !wa) || (conCorreo && !correo) ? { error: frase } : { mensaje: frase };
}

/** Manda al correo de los avisos un ejemplo del comprobante que le llega al cliente, con lo que está guardado. */
export async function probarCorreoCliente(): Promise<Res> {
  const s = await requerirSesion("configuracion.citas");
  if (s.vista) return { error: "En la vista previa no se mandan correos." };
  if (!process.env.RESEND_API_KEY) return { error: "El servicio de correos de la plataforma no está conectado." };
  const a = leerConfig(s.barberia.citasConfig).avisos;
  if (!a.correo) return { error: "Primero guarda tu correo en Avisos de reservaciones nuevas: ahí llega el ejemplo." };
  const ok = await mandarCorreoCliente(a.correo, s.barberia.nombre, "", correoComprobante(await datosEjemplo(s.barberia)));
  return ok ? { mensaje: `Ejemplo enviado a ${a.correo}.` } : { error: "El correo no salió. Intenta otra vez en un momento." };
}

/** Quien ve la agenda abrió una cita nueva: deja de marcarse como NUEVO para esa persona (cada quien tiene las suyas). */
export async function marcarVista(citaId: string): Promise<void> {
  const s = await requerirSesion("citas.ver");
  if (s.vista || !/^[0-9a-f-]{36}$/i.test(citaId)) return;
  const [c] = await db.select({ id: schema.citas.id }).from(schema.citas).where(and(eq(schema.citas.id, citaId), eq(schema.citas.barberiaId, s.barberia.id))).limit(1);
  if (!c) return;
  // Sin el SQL 0037 la tabla no existe: no pasa nada, solo no se recuerda.
  await db.insert(schema.citasVistas).values({ usuarioId: s.usuario.id, citaId }).onConflictDoNothing().catch(() => {});
}
