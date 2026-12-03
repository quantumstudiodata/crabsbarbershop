import type { Metadata } from "next";
import { cargarNegocio } from "./datos";
import { VistaReservar } from "./vista";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const b = await cargarNegocio((await params).slug);
  return { title: b ? `Reservar en ${b.nombre}` : "Reservaciones", description: b ? `Agenda tu cita en ${b.nombre} en línea.` : undefined };
}

export default async function PaginaReservar({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ desde?: string; servicio?: string }> }) {
  const { desde, servicio } = await searchParams;
  return <VistaReservar slug={(await params).slug} desde={desde} servicio={servicio} />;
}
