import type { Metadata } from "next";
import { formatoDinero } from "@/lib/money";
import { cargarCarta, cargarNegocio } from "../datos";
import { VistaReservar } from "../vista";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const b = await cargarNegocio((await params).slug);
  if (!b || b.estadoCuenta !== "activa") return { title: "Servicios" };
  const carta = await cargarCarta(b);
  // Lo que se ve al compartir por WhatsApp: el nombre y los primeros precios.
  const resumen = carta.servicios.slice(0, 4).map((s) => `${s.nombre} ${formatoDinero(s.promo ? s.promo.precio : s.precio)}`).join(", ");
  const titulo = `Servicios y precios de ${b.nombre}`;
  return { title: titulo, description: resumen, openGraph: { title: titulo, description: resumen } };
}

/** Enlace de "Servicios y precios": abre la página de reservas con la carta de servicios ya abierta. */
export default async function PaginaServicios({ params }: { params: Promise<{ slug: string }> }) {
  return <VistaReservar slug={(await params).slug} abrirCarta />;
}
