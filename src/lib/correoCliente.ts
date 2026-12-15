import "server-only";
import { and, eq, gt, inArray } from "drizzle-orm";
import { leerConfig, notaCorreo, SALUDO_CORREO } from "./agenda";
import { db, schema } from "./db";
import { fechaLarga, fechaLocal, horaCorta } from "./fechas";
import { formatoDinero } from "./money";
import { ubicacionFija } from "@/app/reservar/[slug]/resenasGoogle";

// Comprobante por correo al cliente que dejó su correo al reservar (diseño B: claro, tarjeta blanca y la hora en grande).
// El correo del cliente viaja en la cola de avisos (notificaciones_cita, tipo comprobante_correo, destino = correo):
// así no hace falta una columna nueva. Con pago en línea espera a que el pago entre.

export const TIPO_CORREO_CLIENTE = "comprobante_correo";
/** Al cambiar la cita de día u hora (desde la app o por el cliente) y al cancelarla, se le avisa por correo si dejó su correo. */
export const TIPO_CORREO_CAMBIO = "correo_cambio";
export const TIPO_CORREO_CANCELADA = "correo_cancelada";
export const TIPOS_CORREO = [TIPO_CORREO_CLIENTE, TIPO_CORREO_CAMBIO, TIPO_CORREO_CANCELADA];

type Conn = Pick<typeof db, "select" | "insert">;

/**
 * Deja en la cola el correo de cambio o de cancelación, solo si el cliente dejó su correo al reservar y el negocio tiene activo
 * el comprobante por correo. En el de cambio se guarda cómo estaba antes para mostrarlo tachado. Si ya hay un aviso de cambio
 * sin mandar, no se repite: al salir toma la cita como esté y conserva lo de antes del primer cambio.
 */
export async function encolarCorreoCambio(conn: Conn, b: { id: string; citasConfig: unknown; zonaHoraria: string }, c: { id: string; inicio: Date }, tipo: typeof TIPO_CORREO_CAMBIO | typeof TIPO_CORREO_CANCELADA) {
  if (!process.env.RESEND_API_KEY || !leerConfig(b.citasConfig).correoCliente.activo) return;
  const n = schema.notificacionesCita;
  const [x] = await conn.select({ destino: n.destino }).from(n).where(and(eq(n.citaId, c.id), eq(n.tipo, TIPO_CORREO_CLIENTE))).limit(1);
  if (!x?.destino) return;
  if (tipo === TIPO_CORREO_CAMBIO) {
    const [ya] = await conn.select({ id: n.id }).from(n).where(and(eq(n.citaId, c.id), eq(n.tipo, TIPO_CORREO_CAMBIO), eq(n.estado, "pendiente"))).limit(1);
    if (ya) return;
  }
  const antes = `${fechaLarga(fechaLocal(c.inicio, b.zonaHoraria))}, ${horaCorta(c.inicio, b.zonaHoraria)}`;
  await conn.insert(n).values({ barberiaId: b.id, citaId: c.id, tipo, para: "cliente", destino: x.destino, mensaje: antes });
}

export type DatosCorreoCliente = {
  sitio: string; negocio: string; cliente: string; saludo: string; nota: string;
  fecha: string; hora: string; hasta: string; atiende: string;
  servicios: { nombre: string; precio: number }[]; total: number; pagado: number; transferencia: number;
  folio: string; enlace: string; reservar: string; direccion: string; mapa: string;
  redes: { instagram: string; facebook: string; tiktok: string; whatsapp: string };
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const primerNombre = (s: string) => s.trim().split(/\s+/)[0] ?? "";

/** Las filas de dinero: lo que cuesta y cómo queda el pago. */
function filasPago(d: DatosCorreoCliente): { etiqueta: string; valor: string; grande?: boolean }[] {
  if (d.pagado >= d.total && d.total > 0) return [{ etiqueta: "Total, ya pagado", valor: formatoDinero(d.total), grande: true }];
  if (d.pagado > 0) return [
    { etiqueta: "Total", valor: formatoDinero(d.total), grande: true },
    { etiqueta: "Pagado en línea", valor: formatoDinero(d.pagado) },
    { etiqueta: "Pagas en el local", valor: formatoDinero(d.total - d.pagado) },
  ];
  if (d.transferencia > 0) return [
    { etiqueta: "Total", valor: formatoDinero(d.total), grande: true },
    { etiqueta: "Por transferencia", valor: formatoDinero(d.transferencia) },
    ...(d.transferencia < d.total ? [{ etiqueta: "Pagas en el local", valor: formatoDinero(d.total - d.transferencia) }] : []),
  ];
  return [{ etiqueta: "Total, pagas en el local", valor: formatoDinero(d.total), grande: true }];
}

function enlacesRedes(d: DatosCorreoCliente) {
  const wa = d.redes.whatsapp.replace(/\D/g, "");
  return [
    (d.mapa || d.direccion) && { n: "Cómo llegar", h: d.mapa || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(d.direccion)}`, i: "mapa" },
    d.redes.instagram && { n: "Instagram", h: `https://instagram.com/${d.redes.instagram}`, i: "instagram" },
    d.redes.facebook && { n: "Facebook", h: `https://facebook.com/${d.redes.facebook}`, i: "facebook" },
    d.redes.tiktok && { n: "TikTok", h: `https://www.tiktok.com/@${d.redes.tiktok}`, i: "tiktok" },
    wa && { n: "WhatsApp", h: `https://wa.me/${wa.length === 10 ? `52${wa}` : wa}`, i: "whatsapp" },
  ].filter(Boolean) as { n: string; h: string; i: string }[];
}

/** Asunto, HTML (tablas y estilos en línea, como lo piden las apps de correo) y texto simple del comprobante. */
export function correoComprobante(d: DatosCorreoCliente, aviso?: { tipo: "cambio" | "cancelada"; antes: string }) {
  const nombre = primerNombre(d.cliente);
  const cambio = aviso?.tipo === "cambio", cancelada = aviso?.tipo === "cancelada";
  const titulo = cambio ? `Hola ${nombre}, tu cita cambió` : cancelada ? `Hola ${nombre}, tu cita se canceló` : `Hola ${nombre}, ${d.saludo || SALUDO_CORREO}`;
  const cuando = `${d.fecha.charAt(0).toLowerCase()}${d.fecha.slice(1)}, ${d.hora}`;
  const asunto = cambio ? `Tu cita en ${d.negocio} cambió: ${cuando}` : cancelada ? `Tu cita en ${d.negocio} se canceló` : `Tu cita en ${d.negocio}: ${cuando}`;
  const pagos = cancelada ? [] : filasPago(d);
  const redes = enlacesRedes(d);
  const nota = cancelada ? `Si quieres, puedes reservar otra vez. Folio ${d.folio}.` : `${d.nota} Folio ${d.folio}.`;
  const etiqueta = cambio ? "Cita cambiada" : cancelada ? "Cita cancelada" : "Cita agendada";
  const boton = cancelada ? { t: "Reservar otra vez", h: d.reservar } : { t: d.transferencia > 0 && d.pagado === 0 ? "Ver mi cita o mandar comprobante" : "Ver o cambiar mi cita", h: d.enlace };
  const letra = "font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;";
  const fila = (a: string, b: string, grande = false, ultima = false) =>
    `<tr><td style="${letra}padding:11px 0;font-size:14px;color:#6b7682;${ultima ? "" : "border-bottom:1px solid #e8ecf0;"}">${a}</td>` +
    `<td align="right" style="${letra}padding:11px 0;font-size:${grande ? 18 : 14}px;font-weight:${grande ? 700 : 600};color:#13171c;white-space:nowrap;${ultima ? "" : "border-bottom:1px solid #e8ecf0;"}">${b}</td></tr>`;
  const filas = [
    fila("Te atiende", esc(d.atiende)),
    ...d.servicios.map((s) => fila(esc(s.nombre), formatoDinero(s.precio))),
    ...pagos.map((p, i) => fila(esc(p.etiqueta), p.valor, p.grande, i === pagos.length - 1)),
  ].join("");
  const iconos = redes.map((r) => `<a href="${esc(r.h)}" style="display:inline-block;margin:0 4px;text-decoration:none"><img src="${d.sitio}/correo/${r.i}.png" width="32" height="32" alt="${r.n}" style="display:block;border:0"></a>`).join("");
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${esc(asunto)}</title></head>
<body style="margin:0;padding:0;background:#e4e9ee">
<div style="display:none;max-height:0;overflow:hidden">${esc(cancelada ? `Se canceló tu cita del ${cuando}. Folio ${d.folio}.` : `${cambio ? "Ahora: " : ""}${d.fecha}, ${d.hora}. ${d.atiende === "Cualquiera disponible" ? "" : `Con ${d.atiende}. `}Folio ${d.folio}.`)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#e4e9ee"><tr><td align="center" style="padding:26px 14px 30px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px">
<tr><td align="center" style="padding-bottom:20px"><img src="${d.sitio}/logo-crabs.png" width="130" alt="${esc(d.negocio)}" style="display:block;border:0;width:130px;height:auto"></td></tr>
<tr><td style="background:#ffffff;border-radius:18px;padding:24px 20px">
<div style="${letra}font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#6b7682">${etiqueta}</div>
<div style="${letra}font-size:22px;font-weight:700;color:#13171c;margin-top:6px;line-height:1.25">${esc(titulo)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px"><tr><td style="background:#eef2f5;border-radius:14px;padding:16px">
<div style="${letra}font-size:30px;font-weight:700;color:${cancelada ? "#8a949e" : "#13171c"};letter-spacing:-.02em;line-height:1.1${cancelada ? ";text-decoration:line-through" : ""}">${esc(d.hora)}</div>
<div style="${letra}font-size:14px;color:#56616c;margin-top:4px">${esc(d.fecha)}${cancelada ? "" : `, hasta las ${esc(d.hasta)}`}</div>
${cambio ? `<div style="${letra}font-size:13px;color:#6b7682;margin-top:10px;padding-top:10px;border-top:1px solid #dde3e8">Antes: <s>${esc(aviso!.antes)}</s></div>` : ""}
</td></tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px">${filas}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px"><tr><td align="center" style="background:#13171c;border-radius:12px">
<a href="${esc(boton.h)}" style="${letra}display:block;padding:14px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none">${boton.t}</a>
</td></tr></table>
<div style="${letra}font-size:13px;color:#6b7682;line-height:1.5;margin-top:14px">${esc(nota)}</div>
</td></tr>
<tr><td align="center" style="${letra}padding-top:20px;font-size:12.5px;color:#56616c;line-height:1.6"><b style="color:#13171c">${esc(d.negocio)}</b>${d.direccion ? `<br>${esc(d.direccion)}` : ""}</td></tr>
${iconos ? `<tr><td align="center" style="padding-top:10px">${iconos}</td></tr>` : ""}
</table>
</td></tr></table>
</body></html>`;
  const texto = [
    titulo, "", cancelada ? `Cancelada: ${d.fecha}, ${d.hora}` : `${d.fecha}, ${d.hora} a ${d.hasta}`, cambio ? `Antes: ${aviso!.antes}` : "", `Te atiende: ${d.atiende}`,
    ...d.servicios.map((s) => `${s.nombre}: ${formatoDinero(s.precio)}`),
    ...pagos.map((p) => `${p.etiqueta}: ${p.valor}`), "",
    cancelada ? `Reservar otra vez: ${d.reservar}` : `Ver o cambiar tu cita: ${d.enlace}`, nota, "", d.negocio, d.direccion,
  ].filter((x, i, xs) => !(x === "" && xs[i - 1] === "")).join("\n").trim();
  return { asunto, html, texto };
}

/** Remitente con el nombre del negocio y la dirección de avisos configurada en el servidor. */
export function remitente(negocio: string) {
  const de = process.env.AVISOS_CORREO_DE || "onboarding@resend.dev";
  const correo = /<([^>]+)>/.exec(de)?.[1] ?? de;
  return `${negocio.replace(/[<>"]/g, "")} <${correo}>`;
}

export async function mandarCorreoCliente(para: string, negocio: string, responderA: string, c: { asunto: string; html: string; texto: string }): Promise<boolean> {
  const clave = process.env.RESEND_API_KEY;
  if (!clave || !para) return false;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${clave}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: remitente(negocio), to: [para], subject: c.asunto, html: c.html, text: c.texto, ...(responderA ? { reply_to: responderA } : {}) }),
      signal: AbortSignal.timeout(15000), cache: "no-store",
    });
    if (!r.ok) console.error("correo_cliente", r.status, (await r.text()).slice(0, 160));
    return r.ok;
  } catch (err) {
    console.error("correo_cliente", (err as Error).name);
    return false;
  }
}

export const sitioPublico = () => (process.env.NEXT_PUBLIC_SITE_URL || "https://www.crabsbarber.shop").replace(/\/$/, "");

type Barberia = typeof schema.barberias.$inferSelect;
type Cita = typeof schema.citas.$inferSelect;

/** Arma los datos del correo con la cita tal como quedó guardada. */
export async function datosDeCita(b: Barberia, c: Cita): Promise<DatosCorreoCliente> {
  const config = leerConfig(b.citasConfig);
  const z = b.zonaHoraria;
  let atiende = "Cualquiera disponible";
  if (!c.indiferente) {
    const [u] = await db.select({ nombre: schema.usuarios.nombre }).from(schema.usuarios).where(eq(schema.usuarios.id, c.barberoId)).limit(1);
    atiende = primerNombre(u?.nombre ?? "") || atiende;
  }
  const fija = ubicacionFija(b.slug ?? "");
  const sitio = sitioPublico();
  return {
    sitio, negocio: b.nombre, cliente: c.clienteNombre,
    saludo: config.correoCliente.saludo, nota: config.correoCliente.nota || notaCorreo(config.cancelarHorasAntes),
    fecha: fechaLarga(fechaLocal(c.inicio, z)), hora: horaCorta(c.inicio, z), hasta: horaCorta(c.fin, z), atiende,
    servicios: c.servicios.map((s) => ({ nombre: s.nombre, precio: s.precio - s.descuento })), total: c.total, pagado: c.pagado,
    transferencia: c.estadoPago === "transferencia" ? c.transferenciaMonto : 0,
    folio: c.folio, enlace: `${sitio}/reservar/${b.slug}/cita/${c.token}`, reservar: `${sitio}/reservar/${b.slug}`,
    direccion: config.direccion || fija.direccion, mapa: config.direccion ? "" : fija.mapa,
    redes: { instagram: config.instagram, facebook: config.facebook, tiktok: config.tiktok || fija.tiktok, whatsapp: b.whatsapp ?? "" },
  };
}

/** Una cita de ejemplo para que el negocio vea cómo le llega el correo al cliente (mañana a las 11:30). */
export async function datosEjemplo(b: Barberia): Promise<DatosCorreoCliente> {
  const [svc] = await db.select({ nombre: schema.servicios.nombre, precio: schema.servicios.precio }).from(schema.servicios)
    .where(and(eq(schema.servicios.barberiaId, b.id), eq(schema.servicios.activo, true))).limit(1);
  const s = svc ?? { nombre: "Corte clásico", precio: 15000 };
  const manana = new Date(Date.now() + 24 * 3600e3);
  const fecha = fechaLocal(manana, b.zonaHoraria);
  const base = await datosDeCita(b, {
    clienteNombre: "Mariana", indiferente: true, barberoId: "", inicio: manana, fin: manana, servicios: [{ nombre: s.nombre, precio: s.precio, descuento: 0 }],
    total: s.precio, pagado: 0, estadoPago: "sin_pago", transferenciaMonto: 0, folio: "CIT-EJEMPLO", token: "",
  } as unknown as Cita);
  return { ...base, fecha: fechaLarga(fecha), hora: "11:30", hasta: "12:10", enlace: `${base.sitio}/reservar/${b.slug}` };
}

/**
 * Manda los comprobantes por correo pendientes (de las últimas 2 horas). Una cita apartada mientras se paga espera;
 * si ya no está activa (venció, se canceló), el correo se omite. Si no sale, vuelve a pendiente y se reintenta después.
 */
export async function enviarCorreosCliente(barberiaId: string) {
  if (!process.env.RESEND_API_KEY) return;
  const n = schema.notificacionesCita;
  const pendientes = await db.select({ id: n.id, tipo: n.tipo, destino: n.destino, mensaje: n.mensaje, cita: schema.citas }).from(n)
    .innerJoin(schema.citas, eq(schema.citas.id, n.citaId))
    .where(and(eq(n.barberiaId, barberiaId), eq(n.para, "cliente"), inArray(n.tipo, TIPOS_CORREO), eq(n.estado, "pendiente"), gt(n.creadoEn, new Date(Date.now() - 2 * 3600e3))))
    .orderBy(n.creadoEn).limit(10);
  if (!pendientes.length) return;
  const [b] = await db.select().from(schema.barberias).where(eq(schema.barberias.id, barberiaId)).limit(1);
  if (!b) return;
  const config = leerConfig(b.citasConfig);
  for (const p of pendientes) {
    if (p.cita.estado === "apartada") continue;
    const cancelada = p.tipo === TIPO_CORREO_CANCELADA;
    // El de cancelación sale solo si sigue cancelada; los demás, solo si la cita sigue activa.
    if (!config.correoCliente.activo || (cancelada ? p.cita.estado !== "cancelada" : !["en_espera", "llego"].includes(p.cita.estado))) {
      await db.update(n).set({ estado: "omitida" }).where(and(eq(n.id, p.id), eq(n.estado, "pendiente")));
      continue;
    }
    const [tomado] = await db.update(n).set({ estado: "enviada", enviadaEn: new Date() }).where(and(eq(n.id, p.id), eq(n.estado, "pendiente"))).returning({ id: n.id });
    if (!tomado) continue;
    const ok = await mandarCorreoCliente(p.destino, b.nombre, config.avisos.correo, correoComprobante(await datosDeCita(b, p.cita), p.tipo === TIPO_CORREO_CLIENTE ? undefined : { tipo: cancelada ? "cancelada" : "cambio", antes: p.mensaje }));
    if (!ok) await db.update(n).set({ estado: "pendiente", enviadaEn: null }).where(eq(n.id, p.id));
  }
}
