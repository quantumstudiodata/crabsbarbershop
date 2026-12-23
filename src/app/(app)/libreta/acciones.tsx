"use server";

import { sesionEquipo } from "../equipo/datos";
import { FichaCorta, ListaEquipo } from "./VentanaEquipo";

/** Lo que va dentro de la ventana de Equipo en Finanzas: la lista o la ficha de una persona. */
export async function contenidoEquipo(id: string | null) {
  const se = await sesionEquipo();
  return id ? <FichaCorta se={se} id={id} /> : <ListaEquipo se={se} />;
}
