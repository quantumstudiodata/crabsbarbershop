// Aviso de "corte de caja pendiente". Regla: si la caja de un día anterior sigue abierta, avisa a partir de las 12 del día siguiente.
// Excepción: la caja que se dejó abierta después del corte del mismo día, sin ventas, no avisa (así no molesta la caja de mañana).

import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { avisaCorte } from "./caja";
import { fechaLocal, horaLocal } from "./fechas";

/** La caja abierta se dejó para mañana: hubo corte cerrado de ese mismo día y en este turno no hay ventas. */
async function dejadaParaManana(barberiaId: string, t: { id: string; fechaOperativa: string }): Promise<boolean> {
  const [ventas] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.ventas)
    .where(and(eq(schema.ventas.barberiaId, barberiaId), eq(schema.ventas.turnoId, t.id)));
  if ((ventas?.n ?? 0) > 0) return false;
  const [cerrada] = await db.select({ id: schema.turnosCaja.id }).from(schema.turnosCaja)
    .where(and(eq(schema.turnosCaja.barberiaId, barberiaId), eq(schema.turnosCaja.fechaOperativa, t.fechaOperativa), eq(schema.turnosCaja.estado, "cerrado")))
    .limit(1);
  return !!cerrada;
}

/** Para una caja abierta: ¿hay que mostrar el aviso de corte pendiente ahora? */
export async function debeAvisarCorte(barberiaId: string, zona: string, t: { id: string; fechaOperativa: string }): Promise<boolean> {
  const ahora = new Date();
  const hoy = fechaLocal(ahora, zona);
  const hora = horaLocal(ahora, zona);
  // Primero lo barato: si con la fecha y la hora no hay aviso, no hace falta consultar.
  if (!avisaCorte({ fechaOperativa: t.fechaOperativa, hoy, hora, dejadaParaManana: false })) return false;
  return avisaCorte({ fechaOperativa: t.fechaOperativa, hoy, hora, dejadaParaManana: await dejadaParaManana(barberiaId, t) });
}
