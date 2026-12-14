import { and, desc, eq, gte, ne, sql } from "drizzle-orm";
import { cobraEnLinea, registrarDominioPago } from "@/lib/stripe";
import { notFound } from "next/navigation";
import { leerConfig, montoAPagar } from "@/lib/agenda";
import { equipoAgenda } from "@/lib/citas";
import { db, schema } from "@/lib/db";
import { fechaLocal } from "@/lib/fechas";
import { cargarCarta, cargarNegocio as cargar } from "./datos";
import { PixelMeta } from "./Pixel";
import { Reservar } from "./Reservar";
import { resenasGoogle, ubicacionFija } from "./resenasGoogle";
import { galeria } from "./galeria";

/** La página de reservas. Con abrirCarta, se abre con la carta de servicios a la vista (enlace de "Servicios y precios"). */
export async function VistaReservar({ slug, desde, servicio, abrirCarta = false }: { slug: string; desde?: string; servicio?: string; abrirCarta?: boolean }) {
  const b = await cargar(slug);
  const regreso = desde === "ajustes" ? { href: "/ajustes/citas?tab=reservaciones", texto: "Regresar a Ajustes" } : desde === "agenda" ? { href: "/citas", texto: "Regresar a la agenda" } : null;
  if (!b) notFound();
  const config = leerConfig(b.citasConfig);
  if (!b.usaCitas || !config.enLinea || b.estadoCuenta !== "activa") {
    return (
      <main className="reserva">
        {regreso && <a href={regreso.href} className="rv-regreso">{regreso.texto}</a>}
        <header className="rv-cab"><b>{b.nombre}</b></header>
        <section className="rv-tarjeta"><h1>Las reservaciones en línea no están disponibles</h1><p className="muted">Comunícate directamente con el negocio para agendar tu cita.</p></section>
      </main>
    );
  }
  const [carta, equipo, [cal], [buena], propias] = await Promise.all([
    cargarCarta(b),
    equipoAgenda(b.id),
    // Para el inicio: calificación de los clientes y una reseña reciente buena, sin el nombre de quien la escribió.
    db.select({ n: sql<number>`count(*)::int`, prom: sql<number>`coalesce(avg(${schema.resenas.calificacion}), 0)::float` }).from(schema.resenas).where(eq(schema.resenas.barberiaId, b.id)),
    db.select({ c: schema.resenas.comentario }).from(schema.resenas).where(and(eq(schema.resenas.barberiaId, b.id), gte(schema.resenas.calificacion, 4), ne(schema.resenas.comentario, ""))).orderBy(desc(schema.resenas.creadoEn)).limit(1),
    // Reseñas dejadas en esta página que el negocio ya publicó.
    db.select({ id: schema.resenasPagina.id, nombre: schema.resenasPagina.nombre, texto: schema.resenasPagina.comentario, estrellas: schema.resenasPagina.calificacion, creadoEn: schema.resenasPagina.creadoEn }).from(schema.resenasPagina)
      .where(and(eq(schema.resenasPagina.barberiaId, b.id), eq(schema.resenasPagina.estado, "publicada"))).orderBy(desc(schema.resenasPagina.creadoEn)).limit(30)
      // Si la base todavía no tiene la tabla al día, la página carga igual, sin estas reseñas.
      .catch((e) => { console.error("resenas_pagina", e); return []; }),
  ]);
  const elegido = carta.servicios.some((s) => s.id === servicio) ? servicio : undefined;
  // Para que Apple Pay y Google Pay aparezcan en el formulario de pago.
  if (cobraEnLinea(b)) await registrarDominioPago(b.stripeCuenta!);
  return (
    <>
    <PixelMeta slug={b.slug!} />
    <Reservar
      slug={b.slug!} negocio={b.nombre} hoy={fechaLocal(new Date(), b.zonaHoraria)}
      servicios={carta.servicios} servicioInicial={elegido} abrirCarta={abrirCarta && !elegido}
      equipo={equipo.map((e) => ({ id: e.id, nombre: e.nombre.split(" ")[0], avatar: e.avatar }))}
      opciones={{ elegir: config.elegirBarbero, cualquiera: config.cualquierBarbero, varios: config.variosServicios, maxDias: config.anticipacionMaxDias }}
      pago={{ modo: config.pago.modo, ejemplo: montoAPagar(10000, config.pago), politica: config.politicaCancelacion, reembolso: config.politicaReembolso, regla: config.pago, apartarMin: config.apartarMin }}
      cuenta={b.transferenciaClabe ? { banco: b.transferenciaBanco, clabe: b.transferenciaClabe, titular: b.transferenciaTitular } : null}
      enLinea={cobraEnLinea(b) ? { llave: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY!, cuenta: b.stripeCuenta! } : null}
      regreso={regreso}
      correo={config.correoCliente.activo && !!process.env.RESEND_API_KEY}
      inicio={{ horario: b.horario, cerrados: b.diasCerrados ?? [], zona: b.zonaHoraria, whatsapp: b.whatsapp, resenas: cal?.n ? { promedio: cal.prom, n: cal.n, comentario: (buena?.c ?? "").slice(0, 160) } : null,
        secciones: carta.secciones, populares: carta.populares, instagram: config.instagram, facebook: config.facebook, tiktok: config.tiktok || ubicacionFija(b.slug!).tiktok, google: resenasGoogle(b.slug!), propias: propias.map((r) => ({ id: r.id, nombre: r.nombre, texto: r.texto, estrellas: r.estrellas, fecha: fechaCorta(r.creadoEn, b.zonaHoraria) })), fotos: galeria(b.slug!),
        direccion: config.direccion || ubicacionFija(b.slug!).direccion, mapa: config.direccion ? "" : ubicacionFija(b.slug!).mapa }}
    />
    </>
  );
}

/** "12 dic 2026", en la hora del negocio. */
function fechaCorta(d: Date, zona: string) {
  return new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: zona }).format(d).replace(/\./g, "");
}
