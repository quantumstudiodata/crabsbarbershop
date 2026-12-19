import { and, desc, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import type { requerirSesion } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { fechaLocal, horaCorta } from "@/lib/fechas";
import { formatoDinero } from "@/lib/money";
import { DIAS_TRANSFERENCIA, autoconfirmarTransferencias } from "@/lib/transferencias";
import { esAdministra } from "@/lib/peticiones";

type Sesion = Awaited<ReturnType<typeof requerirSesion>>;
export type Pendiente = { id: string; tipo: "llegar" | "cobrar" | "pago" | "transferencia" | "recordar" | "config" | "peticion"; titulo: string; detalle: string; citaId: string; dia: string; tel?: string; enlace?: string; cliente?: string; hora?: string; comprobante?: boolean;
  /** Cita sin cobrar: ventas de ese día de la misma persona que no tienen cita, por si se cobró aparte. */
  ventas?: { id: string; folio: string; hora: string; texto: string; total: number }[];
  /** Citas de mañana para recordar por WhatsApp. */
  lista?: { id: string; cliente: string; hora: string; tel: string; enlace: string; con: string }[] };

const primer = (n: string) => n.trim().split(" ")[0];

/**
 * Lo que falta registrar hoy: citas que ya debían llegar, citas atendidas sin cobrar y pagos en línea recientes.
 * Nada cambia solo: cada pendiente lleva a confirmar con un toque. El barbero ve solo lo suyo.
 */
export async function pendientesDe(s: Sesion, hoy: string, zona: string, persona?: string): Promise<Pendiente[]> {
  if (!s.barberia.usaCitas || !s.puede("citas.ver")) return [];
  const ahora = Date.now();
  const cobra = s.puede("ventas.registrar") || s.puede("ventas.registrar_otros");
  // Una cita nunca desaparece sin registrarse: se revisan los últimos 7 días, no solo hoy.
  const base = [eq(schema.citas.barberiaId, s.barberia.id), gt(schema.citas.inicio, new Date(ahora - 7 * 86400000)), ...(persona ? [eq(schema.citas.barberoId, persona)] : [])];
  const TOLERANCIA = 10 * 60000;
  const campos = { token: schema.citas.token, tel: schema.citas.clienteTelefono, id: schema.citas.id, inicio: schema.citas.inicio, fin: schema.citas.fin, estado: schema.citas.estado, cliente: schema.citas.clienteNombre, total: schema.citas.total, pagado: schema.citas.pagado, servicios: schema.citas.servicios, barbero: schema.usuarios.nombre, barberoId: schema.citas.barberoId, indiferente: schema.citas.indiferente };
  await autoconfirmarTransferencias(s.barberia.id).catch(() => {});
  const transf = s.puede("citas.modificar") ? await db.select({ creado: schema.citas.creadoEn, id: schema.citas.id, cliente: schema.citas.clienteNombre, monto: schema.citas.transferenciaMonto, inicio: schema.citas.inicio, folio: schema.citas.folio, comp: schema.citas.transferenciaComprobanteEn })
    .from(schema.citas).where(and(eq(schema.citas.barberiaId, s.barberia.id), eq(schema.citas.estadoPago, "transferencia"), inArray(schema.citas.estado, ["en_espera", "llego", "en_atencion"]),
      gt(schema.citas.inicio, new Date(ahora - 24 * 3600000)), ...(persona ? [eq(schema.citas.barberoId, persona)] : []))).orderBy(schema.citas.inicio).limit(10) : [];
  const [tarde, sinCobrar, pagos] = await Promise.all([
    s.puede("citas.modificar") ? db.select(campos).from(schema.citas).innerJoin(schema.usuarios, eq(schema.usuarios.id, schema.citas.barberoId))
      .where(and(...base, eq(schema.citas.estado, "en_espera"), lt(schema.citas.inicio, new Date(ahora - TOLERANCIA))))
      .orderBy(schema.citas.inicio) : [],
    cobra ? db.select(campos).from(schema.citas).innerJoin(schema.usuarios, eq(schema.usuarios.id, schema.citas.barberoId))
      .where(and(...base, isNull(schema.citas.ventaId), inArray(schema.citas.estado, ["llego", "en_atencion", "completada"]), sql`(${schema.citas.estado} = 'completada' or ${schema.citas.fin} < now())`))
      .orderBy(schema.citas.inicio) : [],
    db.select({ id: schema.pagosLinea.id, citaId: schema.pagosLinea.citaId, monto: schema.pagosLinea.monto, tarjeta: schema.pagosLinea.tarjeta, cliente: schema.citas.clienteNombre, inicio: schema.citas.inicio })
      .from(schema.pagosLinea).innerJoin(schema.citas, eq(schema.citas.id, schema.pagosLinea.citaId))
      .where(and(eq(schema.pagosLinea.barberiaId, s.barberia.id), eq(schema.pagosLinea.tipo, "cita"), eq(schema.pagosLinea.estado, "pagado"), gt(schema.pagosLinea.pagadoEn, new Date(ahora - 12 * 3600000)),
        inArray(schema.citas.estado, ["en_espera", "apartada"]), ...(persona ? [eq(schema.citas.barberoId, persona)] : [])))
      .orderBy(desc(schema.pagosLinea.pagadoEn)).limit(5),
  ]);
  // Si el cliente eligió "Cualquiera disponible" no se dice a quién se le asignó, para no confundir.
  const quien = (c: { barbero: string; indiferente: boolean }) => (c.indiferente ? "quien esté disponible" : primer(c.barbero));
  const { cobradasAparte, candidatas } = await cobradasAparteDe(s.barberia.id, zona, sinCobrar);
  // Citas de mañana: se les recuerda por WhatsApp con su enlace para cambiarla si lo necesitan.
  const manana = new Date(new Date(`${hoy}T12:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10);
  // Si ya marcó "Listo" en los recordatorios de mañana, no vuelve a salir (se guarda en su usuario).
  const [yo] = await db.select({ v: schema.usuarios.consejosVistos }).from(schema.usuarios).where(eq(schema.usuarios.id, s.usuario.id)).limit(1);
  const yaRecordo = (yo?.v ?? []).includes(`rec-${manana}`);
  const deManana = s.puede("citas.modificar") && !yaRecordo ? await db.select({ id: schema.citas.id, cliente: schema.citas.clienteNombre, tel: schema.citas.clienteTelefono, inicio: schema.citas.inicio, token: schema.citas.token, barbero: schema.usuarios.nombre, indiferente: schema.citas.indiferente })
    .from(schema.citas).innerJoin(schema.usuarios, eq(schema.usuarios.id, schema.citas.barberoId))
    .where(and(eq(schema.citas.barberiaId, s.barberia.id), eq(schema.citas.estado, "en_espera"), sql`(${schema.citas.inicio} at time zone ${zona})::date = ${manana}::date`, ...(persona ? [eq(schema.citas.barberoId, persona)] : [])))
    .orderBy(schema.citas.inicio) : [];
  const hace = (d: Date) => { const m = Math.round((ahora - d.getTime()) / 60000); return m < 60 ? `hace ${m} min` : `hace ${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim(); };
  const dia = (d: Date) => fechaLocal(d, zona) === hoy ? "hoy" : new Intl.DateTimeFormat("es-MX", { timeZone: zona, weekday: "short", day: "numeric" }).format(d).replace(".", "");
  return [
    ...transf.map((c) => ({ id: `t-${c.id}`, citaId: c.id, tipo: "transferencia" as const, dia: fechaLocal(c.inicio, zona), comprobante: !!c.comp, titulo: c.comp ? `${primer(c.cliente)} mandó su comprobante` : `¿Llegó la transferencia de ${primer(c.cliente)}?`, detalle: `${formatoDinero(c.monto)}, cita ${dia(c.inicio)} ${horaCorta(c.inicio, zona)}, concepto ${c.folio}. Si nadie la cambia, se confirma sola el ${new Intl.DateTimeFormat("es-MX", { timeZone: zona, weekday: "long", day: "numeric" }).format(new Date((c.comp ?? c.creado).getTime() + DIAS_TRANSFERENCIA * 86400000))}` })),
    ...tarde.map((c) => { const otroDia = fechaLocal(c.inicio, zona) !== hoy; return { id: `l-${c.id}`, citaId: c.id, tipo: "llegar" as const, dia: fechaLocal(c.inicio, zona), tel: c.tel, cliente: primer(c.cliente), hora: horaCorta(c.inicio, zona), enlace: s.barberia.slug ? `/reservar/${s.barberia.slug}/cita/${c.token}` : "",
      titulo: otroDia ? `Sin registrar: ${primer(c.cliente)}` : `¿Llegó ${primer(c.cliente)}?`,
      detalle: otroDia ? `Cita del ${dia(c.inicio)} a las ${horaCorta(c.inicio, zona)} con ${quien(c)}. Marca si llegó o no vino` : `Cita de las ${horaCorta(c.inicio, zona)} con ${quien(c)}, ${hace(c.inicio)}` }; }),
    ...sinCobrar.filter((c) => !cobradasAparte.has(c.id)).map((c) => ({ id: `c-${c.id}`, citaId: c.id, tipo: "cobrar" as const, dia: fechaLocal(c.inicio, zona),
      ventas: candidatas(c).sort((a, b) => a.creadoEn.getTime() - b.creadoEn.getTime()).map((v) => ({ id: v.id, folio: v.folio, hora: horaCorta(v.creadoEn, zona), texto: v.servicios.join(" y "), total: v.total })), titulo: `Falta cobrar a ${primer(c.cliente)}`, detalle: `${c.servicios.map((x) => x.nombre).join(" y ")} con ${quien(c)}${fechaLocal(c.inicio, zona) !== hoy ? `, cita del ${dia(c.inicio)}` : ""}, ${formatoDinero(Math.max(c.total - c.pagado, 0))}` })),
    ...pagos.map((p) => ({ id: `p-${p.id}`, citaId: p.citaId!, tipo: "pago" as const, dia: fechaLocal(p.inicio, zona), titulo: `${primer(p.cliente)} pagó en línea`, detalle: `${formatoDinero(p.monto)}${p.tarjeta ? ` con ${p.tarjeta}` : ""}, cita ${fechaLocal(p.inicio, zona) === hoy ? "hoy" : new Intl.DateTimeFormat("es-MX", { timeZone: zona, weekday: "short", day: "numeric" }).format(p.inicio).replace(".", "")} ${horaCorta(p.inicio, zona)}` })),
    ...(deManana.length ? [{ id: `r-${manana}`, citaId: "", tipo: "recordar" as const, dia: manana, titulo: deManana.length === 1 ? "Recuerda la cita de mañana" : `Recuerda las ${deManana.length} citas de mañana`,
      detalle: "Un mensaje por WhatsApp con su hora y su enlace baja las inasistencias",
      lista: deManana.map((c) => ({ id: c.id, cliente: primer(c.cliente), hora: horaCorta(c.inicio, zona), tel: c.tel, con: c.indiferente ? "" : primer(c.barbero), enlace: s.barberia.slug ? `/reservar/${s.barberia.slug}/cita/${c.token}` : "" })) }] : []),
  ];
}

/**
 * Lo que falta configurar para que el negocio funcione sin tropiezos (solo para quien configura).
 * Se descubre aquí antes de que falle: persona sin forma de pago, transferencia sin cuenta y reservas sin horario.
 */
export async function pendientesConfig(s: Sesion): Promise<Pendiente[]> {
  const configura = s.usuario.rol === "duena" || s.puede("configuracion.cobros") || s.puede("usuarios.editar");
  if (!configura || s.vista) return [];
  const b = s.barberia;
  const [gente, reglas, metodos] = await Promise.all([
    db.select({ id: schema.usuarios.id, nombre: schema.usuarios.nombre }).from(schema.usuarios)
      .where(and(eq(schema.usuarios.barberiaId, b.id), eq(schema.usuarios.activo, true), inArray(schema.usuarios.rol, ["barbera", "encargada"]))),
    db.select({ id: schema.reglasComision.barberoId }).from(schema.reglasComision)
      .where(and(eq(schema.reglasComision.barberiaId, b.id), isNull(schema.reglasComision.vigenteHasta))),
    db.select({ nombre: schema.metodosPago.nombre }).from(schema.metodosPago).where(and(eq(schema.metodosPago.barberiaId, b.id), eq(schema.metodosPago.activo, true))),
  ]);
  const conRegla = new Set(reglas.map((r) => r.id));
  const sinRegla = gente.filter((g) => !conRegla.has(g.id));
  const fila = (id: string, titulo: string, detalle: string, enlace: string): Pendiente => ({ id: `cfg-${id}`, tipo: "config", titulo, detalle, enlace, citaId: "", dia: "" });
  const out: Pendiente[] = [];
  // Lo que pide el equipo a quien administra (si la tabla todavía no existe en la base, simplemente no sale).
  if (esAdministra(s)) {
    const pedidas = await db.select({ id: schema.peticionesInternas.id, texto: schema.peticionesInternas.texto, quien: schema.usuarios.nombre }).from(schema.peticionesInternas)
      .innerJoin(schema.usuarios, eq(schema.usuarios.id, schema.peticionesInternas.usuarioId))
      .where(and(eq(schema.peticionesInternas.barberiaId, b.id), eq(schema.peticionesInternas.estado, "abierta"))).limit(5).catch(() => []);
    if (pedidas.length) out.push({ id: "cfg-peticiones", tipo: "peticion", citaId: "", dia: "",
      titulo: pedidas.length === 1 ? `${primer(pedidas[0].quien)} te pide algo` : `Tu equipo te pide ${pedidas.length} cosas`,
      detalle: pedidas.length === 1 ? pedidas[0].texto.slice(0, 90) : "Permisos, correcciones o contraseñas. Respóndelas desde la ayuda." });
  }
  if (sinRegla.length) out.push(fila("regla", sinRegla.length === 1 ? `Falta decir cómo se le paga a ${primer(sinRegla[0].nombre)}` : `Falta decir cómo se les paga a ${sinRegla.length} personas`,
    "Sin esto no se calculan sus comisiones ni lo que se le debe.", sinRegla.length === 1 ? `/ajustes?editar=${sinRegla[0].id}` : "/ajustes"));
  const conTransferencia = metodos.some((m) => /transfer/i.test(m.nombre));
  if (conTransferencia && !(b.transferenciaClabe ?? "").trim()) out.push(fila("clabe", "Falta la cuenta para transferencias",
    "Los clientes que pagan por transferencia no tienen a dónde mandar el dinero.", "/ajustes/cobro"));
  const horario = (b.horario ?? {}) as Record<string, unknown>;
  if (b.usaCitas && Object.keys(horario).length === 0) out.push(fila("horario", "Las reservas en línea no tienen horario",
    "Sin horario, los clientes no ven horas disponibles para reservar.", "/ajustes/citas?tab=horarios"));
  return out;
}

/**
 * Una cita atendida que se cobró aparte (desde Cobro, sin abrir la cita) no es un pendiente: se busca su venta.
 * Una venta de ese día, de la misma persona, por el mismo total y sin cita ligada cuenta como su cobro; si no coincide, se puede ligar a mano.
 * Lo usan Inicio (Falta cobrar) y el corte (Hay una cita atendida sin cobrar), para que digan lo mismo.
 */
export async function cobradasAparteDe(barberiaId: string, zona: string, sinCobrar: { id: string; barberoId: string; inicio: Date; total: number }[]) {
  const ahora = Date.now();
  const sueltas = sinCobrar.length ? await db.select({ id: schema.ventas.id, folio: schema.ventas.folio, total: schema.ventas.total, creadoEn: schema.ventas.creadoEn, barberoId: schema.conceptos.barberoId, servicio: schema.conceptos.nombreServicio })
    .from(schema.ventas).innerJoin(schema.conceptos, eq(schema.conceptos.ventaId, schema.ventas.id))
    .where(and(eq(schema.ventas.barberiaId, barberiaId), eq(schema.ventas.estado, "pagada"), gt(schema.ventas.creadoEn, new Date(ahora - 8 * 86400000)),
      sql`not exists (select 1 from ${schema.citas} where ${schema.citas.ventaId} = ${schema.ventas.id})`)) : [];
  const porVenta = new Map<string, { id: string; folio: string; total: number; creadoEn: Date; barberos: Set<string>; servicios: string[] }>();
  for (const x of sueltas) {
    const v = porVenta.get(x.id) ?? { id: x.id, folio: x.folio, total: x.total, creadoEn: x.creadoEn, barberos: new Set<string>(), servicios: [] };
    if (x.barberoId) v.barberos.add(x.barberoId);
    v.servicios.push(x.servicio);
    porVenta.set(x.id, v);
  }
  const usadas = new Set<string>();
  const candidatas = (c: { barberoId: string; inicio: Date }) => [...porVenta.values()].filter((v) => !usadas.has(v.id) && v.barberos.has(c.barberoId) && fechaLocal(v.creadoEn, zona) === fechaLocal(c.inicio, zona));
  const cobradasAparte = new Set<string>();
  for (const c of sinCobrar) {
    const v = candidatas(c).find((x) => x.total === c.total);
    if (v) { usadas.add(v.id); cobradasAparte.add(c.id); }
  }
  return { cobradasAparte, candidatas };
}
