"use client";

import { useContext } from "react";
import { AnularPago } from "../equipo/pagos/AnularPago";
import { VentanaCtx } from "./SemanaCliente";

/** Anular un pago desde la ficha: al terminar, la ficha se vuelve a cargar con el pago en cero. */
export function AnularEnFicha({ id, persona, texto }: { id: string; persona: string; texto: string }) {
  const { abrir } = useContext(VentanaCtx);
  return <AnularPago id={id} texto={texto} alTerminar={() => abrir(persona)} />;
}
