import "server-only";
import { and, eq, gt, inArray } from "drizzle-orm";
import { after } from "next/server";
import { leerConfig, type AvisosNegocio } from "./agenda";
import { enviarCorreosCliente } from "./correoCliente";
import { db, schema } from "./db";

// Avisos al negocio cuando un cliente reserva en línea, cambia su cita o la cancela. Llegan al WhatsApp del negocio por CallMeBot (gratis: el número
// se da de alta una vez y CallMeBot da una clave) y al correo por Resend (clave RESEND_API_KEY en el servidor).
// Son solo avisos: no se contestan desde ahí.

/** El teléfono como lo pide CallMeBot: con + y lada de país (México por defecto). */
export const telefonoInternacional = (tel: string) => (tel.length === 10 ? `+52${tel}` : `+${tel}`);

export function urlWhatsApp(a: Pick<AvisosNegocio, "whatsapp" | "clave">, texto: string) {
  const q = new URLSearchParams({ phone: telefonoInternacional(a.whatsapp), text: texto, apikey: a.clave });
  return `https://api.callmebot.com/whatsapp.php?${q}`;
}

export async function mandarWhatsApp(a: AvisosNegocio, texto: string): Promise<boolean> {
  if (!a.whatsapp || !a.clave) return false;
  try {
    const r = await fetch(urlWhatsApp(a, texto), { signal: AbortSignal.timeout(15000), cache: "no-store" });
    const cuerpo = await r.text();
    // CallMeBot responde 200 aun con la clave mal: se revisa el texto.
    const ok = r.ok && !/error|invalid|not (allowed|registered)/i.test(cuerpo);
    if (!ok) console.error("aviso_whatsapp", r.status, cuerpo.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 160));
    return ok;
  } catch (err) {
    console.error("aviso_whatsapp", (err as Error).name);
    return false;
  }
}

export function cuerpoCorreo(para: string, asunto: string, texto: string) {
  return { from: process.env.AVISOS_CORREO_DE || "Avisos de reservaciones <onboarding@resend.dev>", to: [para], subject: asunto, text: texto };
}

export async function mandarCorreo(a: AvisosNegocio, asunto: string, texto: string): Promise<boolean> {
  const clave = process.env.RESEND_API_KEY;
  if (!a.correo || !clave) return false;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${clave}`, "Content-Type": "application/json" },
      body: JSON.stringify(cuerpoCorreo(a.correo, asunto, texto)), signal: AbortSignal.timeout(15000), cache: "no-store",
    });
    if (!r.ok) console.error("aviso_correo", r.status, (await r.text()).slice(0, 160));
    return r.ok;
  } catch (err) {
    console.error("aviso_correo", (err as Error).name);
    return false;
  }
}

/**
 * Manda los avisos de reservaciones nuevas que estén pendientes (de las últimas 2 horas, para no mandar avisos viejos).
 * Cada aviso se toma una sola vez; si no salió por ningún medio, vuelve a quedar pendiente y se reintenta con la siguiente reservación.
 */
export async function enviarAvisosNegocio(barberiaId: string) {
  const [b] = await db.select({ config: schema.barberias.citasConfig }).from(schema.barberias).where(eq(schema.barberias.id, barberiaId)).limit(1);
  if (!b) return;
  const a = leerConfig(b.config).avisos;
  const conWhatsApp = !!(a.whatsapp && a.clave), conCorreo = !!(a.correo && process.env.RESEND_API_KEY);
  if (!conWhatsApp && !conCorreo) return;
  const n = schema.notificacionesCita;
  const pendientes = await db.select({ id: n.id, mensaje: n.mensaje }).from(n)
    .where(and(eq(n.barberiaId, barberiaId), eq(n.para, "negocio"), inArray(n.tipo, ["nueva_reserva", "cita_modificada", "cita_cancelada"]), eq(n.estado, "pendiente"), gt(n.creadoEn, new Date(Date.now() - 2 * 3600e3))))
    .limit(10);
  const sitio = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.crabsbarber.shop").replace(/\/$/, "");
  for (const p of pendientes) {
    const [tomado] = await db.update(n).set({ estado: "enviada", enviadaEn: new Date() }).where(and(eq(n.id, p.id), eq(n.estado, "pendiente"))).returning({ id: n.id });
    if (!tomado) continue;
    const texto = `${p.mensaje}\n\nVer en la agenda: ${sitio}/citas`;
    const asunto = p.mensaje.replace(/:.*$/, "").replace(/\.$/, "");
    const [wa, correo] = await Promise.all([conWhatsApp ? mandarWhatsApp(a, texto) : false, conCorreo ? mandarCorreo(a, asunto, texto) : false]);
    if (!wa && !correo) await db.update(n).set({ estado: "pendiente", enviadaEn: null }).where(eq(n.id, p.id));
  }
}

/** Manda los avisos (al negocio y el comprobante por correo al cliente) sin hacer esperar a quien reservó: salen justo después de responder. */
export function avisarAlNegocio(barberiaId: string) {
  const mandar = () => Promise.all([
    enviarAvisosNegocio(barberiaId).catch((err) => console.error("avisos_negocio", (err as Error).message)),
    enviarCorreosCliente(barberiaId).catch((err) => console.error("correo_cliente", (err as Error).message)),
  ]);
  try { after(mandar); } catch { void mandar(); }
}
