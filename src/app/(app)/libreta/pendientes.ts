import "server-only";
import type { requerirSesion } from "@/lib/auth";
import { cajaDe, movimientosDeTurno } from "@/lib/datos";
import { efectivoUsable } from "@/lib/caja";
import { cuentaDuena } from "@/lib/duena";
import { cuentasEnCurso, pendientesPorEntregar, personasEquipo } from "../equipo/datos";

type Sesion = Awaited<ReturnType<typeof requerirSesion>>;

/**
 * Lo pendiente con el equipo, igual que en Equipo: lo que se le debe a cada quien (su periodo más lo liquidado que espera el corte)
 * y la renta de silla por cobrar. También trae lo necesario para pagar desde Finanzas con las mismas ventanas de Equipo.
 */
export async function pendientesEquipo(se: Sesion, hoy: string) {
  const zona = se.barberia.zonaHoraria;
  const puedePagar = se.puede("equipo.pagar");
  const auto = se.barberia.pagosEquipoAuto;
  const activas = (await personasEquipo(se.barberia.id)).filter((p) => p.activo);
  const [cuentas, porEntregar, caja] = await Promise.all([
    cuentasEnCurso(se.barberia.id, zona, activas, puedePagar),
    puedePagar && auto ? pendientesPorEntregar(se.barberia.id) : Promise.resolve(new Map<string, { monto: number; dias: string }[]>()),
    puedePagar && auto ? cajaDe(se) : Promise.resolve(null),
  ]);
  const conRegla = cuentas.filter((c) => !c.sinRegla);
  const deben = conRegla.filter((c) => !c.renta && c.debe > 0);
  const rentas = conRegla.filter((c) => c.renta);
  // Lo que debe de renta quien renta silla: lo pendiente acumulado, como en Equipo.
  const deudas = rentas.map((c) => Math.max(c.saldo, 0));
  const nombre = (id: string) => activas.find((p) => p.id === id)?.nombre ?? "";
  const pendEntrega = activas.filter((p) => porEntregar.has(p.id)).map((p) => ({ id: p.id, nombre: p.nombre, avatar: p.avatar, partes: porEntregar.get(p.id)! }));
  return {
    puedePagar, auto,
    /** Lo que se le debe a cada quien del equipo (sin rentas). */
    deben: deben.map((c) => ({ id: c.id, nombre: nombre(c.id), debe: c.debe })),
    porPagar: deben.reduce((a, c) => a + c.debe, 0),
    rentas: rentas.map((c, i) => ({ id: c.id, nombre: nombre(c.id), avatar: c.fila.avatar, deuda: deudas[i], pagado: c.cifras.pagado, trato: c.modalidad, frecuencia: c.frecuencia })),
    porCobrar: deudas.reduce((a, n) => a + n, 0),
    /** Cómo se le paga a cada quien, para el historial. */
    modos: Object.fromEntries(cuentas.map((c) => [c.id, c.sinRegla ? "" : c.modalidad])) as Record<string, string>,
    // Para las ventanas de pago de Equipo.
    filas: cuentas.filter((c) => c.saldo > 0).map((c) => c.fila),
    pendEntrega,
    caja: caja ? { abierta: true, efectivo: efectivoUsable(await movimientosDeTurno(se.barberia.id, caja.id, caja.fondoInicial)) } : { abierta: false, efectivo: 0 },
    negocio: pendEntrega.length ? (await cuentaDuena(se.barberia.id)).saldo : 0,
  };
}
