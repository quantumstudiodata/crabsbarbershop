import { redirect } from "next/navigation";
import { requerirSesion } from "@/lib/auth";

export const metadata = { title: "Usuarios" };

/** Usuarios ahora es el apartado 1 de Configuración del negocio. Se conservan ?editar y ?restablecer. */
export default async function PaginaPersonas({ searchParams }: { searchParams: Promise<{ restablecer?: string; editar?: string }> }) {
  const s = await requerirSesion();
  if (!s.puede("usuarios.ver")) redirect(s.puede("servicios.ver") ? "/ajustes/servicios" : "/ajustes/cobro");
  const q = await searchParams;
  const p = new URLSearchParams([["usuarios", "1"], ...(Object.entries(q).filter(([, v]) => typeof v === "string") as [string, string][])]).toString();
  // Usuarios es el primer apartado: se abre sin mover la página, para que se vean el título y el menú.
  redirect(`/ajustes/cobro?${p}`);
}
