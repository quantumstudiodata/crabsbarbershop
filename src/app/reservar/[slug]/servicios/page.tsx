import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { leerConfig } from "@/lib/agenda";
import { formatoDinero } from "@/lib/money";
import { CartaPagina } from "../Carta";
import { cargarCarta, cargarNegocio } from "../datos";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const b = await cargarNegocio((await params).slug);
  if (!b || b.estadoCuenta !== "activa") return { title: "Servicios" };
  const carta = await cargarCarta(b);
  // Lo que se ve al compartir por WhatsApp: el nombre y los primeros precios.
  const resumen = carta.servicios.slice(0, 4).map((s) => `${s.nombre} ${formatoDinero(s.promo ? s.promo.precio : s.precio)}`).join(", ");
  const titulo = `Servicios y precios de ${b.nombre}`;
  return { title: titulo, description: resumen, openGraph: { title: titulo, description: resumen } };
}

/** La carta de servicios como página propia: se comparte cuando un cliente pregunta precios. */
export default async function PaginaServicios({ params }: { params: Promise<{ slug: string }> }) {
  const b = await cargarNegocio((await params).slug);
  if (!b || b.estadoCuenta !== "activa") notFound();
  const config = leerConfig(b.citasConfig);
  const carta = await cargarCarta(b);
  return (
    <div className="fx fx-en-inicio fx-solo"><main className="fx-main">
      <header className="fx-top"><img className="fx-palabra" src="/logo-crabs.png" alt={b.nombre} width={946} height={209} /></header>
      <CartaPagina negocio={b.nombre} slug={b.slug!} servicios={carta.servicios} secciones={carta.secciones} populares={carta.populares}
        reserva={b.usaCitas && config.enLinea} instagram={config.instagram} facebook={config.facebook} />
    </main></div>
  );
}
