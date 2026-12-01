"use client";

import { useRouter } from "next/navigation";
import { Icono } from "@/components/Icono";

/** Regresa a donde estaba la persona (la lista de Actividad con sus filtros); si llegó directo, a Actividad. */
export function Regresar() {
  const router = useRouter();
  return (
    <button type="button" className="bt sec chico hilo-atras" onClick={() => { if (history.length > 1) router.back(); else router.push("/historial"); }}>
      <Icono n="izquierda" />Regresar
    </button>
  );
}
