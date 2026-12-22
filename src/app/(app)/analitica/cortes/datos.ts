import { and, desc, eq, gte, inArray, isNull, like, lte, ne, sql } from "drizzle-orm";
import { depositoCajaNeto, esAcumulado, esDepositoCaja, esDepositoCajaAnulado, esLlevoDuena, esPagoAnulado, esPagoEquipo, esPropinaEntregada } from "@/lib/caja";
import { cobradoresDe } from "@/lib/faltantes";
import { ajustesDeTurnos, detalleCortes, metodosActivos, turnosCerrados } from "@/lib/datos";
import { db, schema } from "@/lib/db";
import { cuentaDuena } from "@/lib/duena";
import { DINERO_NEGOCIO } from "@/lib/equipo";
import { diaCortoDe, diasCortos, fechaCorta, fechaLarga, fechaLocal, horaCorta } from "@/lib/fechas";
import { formatoDinero } from "@/lib/money";
import { porQueNoReabrir, ultimosCortes } from "@/lib/reabrir";
import type { Corte } from "./HistorialCortes";

type Turno = Awaited<ReturnType<typeof turnosCerrados>>[number];
type Persona = { id: string; nombre: string; avatar: string; activo: boolean };

/**
 * Arma el comprobante completo de cada corte (cobros, efectivo, movimientos, evidencias y ajustes).
 * Lo usa Movimientos, donde cada corte se abre a un lado sin salir de la página.
 */
export async function armarCortes(barberiaId: string, turnos: Turno[], o: { zona: string; hoy: string; gente: Persona[]; folios: Map<string, string>; verEgresos: boolean; /** Todos los cortes, para saber de qué corte viene un pendiente. */ todos?: Turno[] }) {
  if (!turnos.length) return [];
  const ids = turnos.map((c) => c.id);
  const [ajustes, det, evid, activos] = await Promise.all([
    ajustesDeTurnos(barberiaId, ids), detalleCortes(barberiaId, ids),
    db.select({ id: schema.evidenciasCorte.id, turnoId: schema.evidenciasCorte.turnoId, etiqueta: schema.evidenciasCorte.etiqueta, nombre: schema.evidenciasCorte.nombre, tipo: schema.evidenciasCorte.tipo })
      .from(schema.evidenciasCorte).where(and(eq(schema.evidenciasCorte.barberiaId, barberiaId), inArray(schema.evidenciasCorte.turnoId, ids))),
    metodosActivos(barberiaId),
  ]);
  // Gastos de esos días pagados con transferencia o tarjeta: no tocan el efectivo, pero se informan junto al corte.
  const fechas = [...new Set(turnos.map((c) => c.fechaOperativa))];
  const otrosEgresos = o.verEgresos ? await db.select({ fecha: schema.gastos.fecha, concepto: schema.gastos.concepto, metodo: schema.gastos.metodo, monto: schema.gastos.monto }).from(schema.gastos)
    .where(and(eq(schema.gastos.barberiaId, barberiaId), inArray(schema.gastos.fecha, fechas), isNull(schema.gastos.turnoId), ne(schema.gastos.metodo, "efectivo"), isNull(schema.gastos.canceladoEn))) : [];
  // Lo que se decidió en cada cierre y no salió de la caja (por transferencia o para el próximo corte): se informa en el detalle,
  // y lo que quedó pendiente se muestra en el desglose del corte. Si un pendiente sigue sin pagarse, vuelve a salir en el corte siguiente
  // y dice desde qué corte viene.
  const cerrados = turnos.map((c) => c.cerradoEn).filter((x): x is Date => !!x).map((x) => x.getTime());
  const cierres = cerrados.length ? await db.select({ creadoEn: schema.historial.creadoEn, detalle: schema.historial.detalle }).from(schema.historial)
    .where(and(eq(schema.historial.barberiaId, barberiaId), eq(schema.historial.tipo, "caja"), sql`${schema.historial.detalle} ? 'comisiones'`,
      lte(schema.historial.creadoEn, new Date(Math.max(...cerrados) + 5 * 60000))))
    .orderBy(desc(schema.historial.creadoEn)).limit(Math.max(60, turnos.length + 30)) : [];
  // Un cierre que después se deshizo (se reabrió el corte) ya no cuenta: vale el último.
  const reaperturas = await db.select({ creadoEn: schema.historial.creadoEn, detalle: schema.historial.detalle, usuario: schema.usuarios.nombre }).from(schema.historial)
    .leftJoin(schema.usuarios, eq(schema.usuarios.id, schema.historial.usuarioId))
    .where(and(eq(schema.historial.barberiaId, barberiaId), sql`${schema.historial.detalle} ? 'corteReabierto'`)).orderBy(schema.historial.creadoEn);
  const deReabierto = (x: (typeof reaperturas)[number]) => (x.detalle as { corteReabierto: { turnoId: string; motivo: string } }).corteReabierto;
  for (let i = cierres.length - 1; i >= 0; i--) {
    const tid = (cierres[i].detalle as { cierre?: { turnoId: string } }).cierre?.turnoId;
    if (tid && reaperturas.some((x) => deReabierto(x).turnoId === tid && x.creadoEn > cierres[i].creadoEn)) cierres.splice(i, 1);
  }
  const ultimos = await ultimosCortes(barberiaId).catch(() => new Set<string>());
  const noReabrir = new Map(await Promise.all(ids.filter((id) => ultimos.has(id)).map(async (id) => [id, await porQueNoReabrir(barberiaId, id).catch(() => "No se pudo revisar si se puede reabrir. Intenta de nuevo.")] as const)));
  const todos = o.todos ?? turnos;
  const leer = (h: (typeof cierres)[number] | undefined) => [...String((h?.detalle as { comisiones?: string } | undefined)?.comisiones ?? "")
    .matchAll(/([^,]+?) \$([\d,]+(?:\.\d{1,2})?) (por transferencia|para el próximo corte)(?: \(([^)]*)\))?/g)]
    .map((m) => ({ nombre: m[1].trim(), monto: Math.round(Number(m[2].replace(/,/g, "")) * 100), como: m[3], dias: m[4] ?? "" }));
  // El cierre se anota en el historial justo al cerrar la caja: se toma el más cercano (dos cortes pueden cerrarse con minutos de diferencia).
  const cercano = <T,>(lista: T[], hora: (x: T) => number, t: number) => {
    let mejor = -1, dif = 5 * 60000;
    lista.forEach((x, i) => { const d = Math.abs(hora(x) - t); if (d < dif) { dif = d; mejor = i; } });
    return mejor;
  };
  const turnoDe = (h: (typeof cierres)[number]) => {
    const conCierre = todos.filter((x) => x.cerradoEn);
    const k = cercano(conCierre, (x) => x.cerradoEn!.getTime(), h.creadoEn.getTime());
    return k >= 0 ? conCierre[k].id : undefined;
  };
  const fueraDe = (cerradoEn: Date | null) => {
    if (!cerradoEn) return [];
    const i = cercano(cierres, (x) => x.creadoEn.getTime(), cerradoEn.getTime());
    if (i < 0) return [];
    return leer(cierres[i]).map((x) => {
      if (x.como !== "para el próximo corte") return x;
      // Se busca hacia atrás mientras el mismo pendiente (persona, monto y días) siga apareciendo: el más viejo es donde se quedó.
      let origen = turnoDe(cierres[i]);
      for (let k = i + 1; k < cierres.length; k++) {
        // La misma comisión (persona y días); si se pagó una parte, el monto que sigue pendiente baja, pero es la misma.
        if (!leer(cierres[k]).some((y) => y.como === x.como && y.nombre === x.nombre && y.dias === x.dias && (x.dias ? y.monto >= x.monto : y.monto === x.monto))) break;
        origen = turnoDe(cierres[k]) ?? origen;
      }
      return { ...x, origen };
    });
  };
  // Lo que vendió y le tocó a cada quien en cada turno, y lo que quedó pendiente para la dueña.
  const desdeT = new Date(Math.min(...turnos.map((c) => c.abiertoEn.getTime())));
  const [porPersona, acumulados, cuentaNeg, propinasP, delFondo] = await Promise.all([
    db.select({ turnoId: schema.ventas.turnoId, barberoId: schema.conceptos.barberoId, vendio: sql<number>`coalesce(sum(${schema.conceptos.precioCobrado}),0)::int`, toca: sql<number>`coalesce(sum(${schema.conceptos.comision}),0)::int` })
      .from(schema.conceptos).innerJoin(schema.ventas, eq(schema.ventas.id, schema.conceptos.ventaId))
      .where(and(eq(schema.ventas.barberiaId, barberiaId), inArray(schema.ventas.turnoId, ids), eq(schema.ventas.estado, "pagada")))
      .groupBy(schema.ventas.turnoId, schema.conceptos.barberoId),
    db.select({ turnoId: schema.negocioDuena.turnoId, monto: schema.negocioDuena.monto }).from(schema.negocioDuena)
      .where(and(eq(schema.negocioDuena.barberiaId, barberiaId), eq(schema.negocioDuena.tipo, "acumulado"), inArray(schema.negocioDuena.turnoId, ids), isNull(schema.negocioDuena.anuladoEn))),
    cuentaDuena(barberiaId),
    // Propinas de cada persona en cada turno: en efectivo (se le dan aparte) y con tarjeta o transferencia.
    db.select({ turnoId: schema.ventas.turnoId, barberoId: schema.propinas.barberoId, efectivo: schema.propinas.esEfectivo, monto: sql<number>`coalesce(sum(${schema.propinas.monto}),0)::int` })
      .from(schema.propinas).innerJoin(schema.ventas, eq(schema.ventas.id, schema.propinas.ventaId))
      .where(and(eq(schema.ventas.barberiaId, barberiaId), inArray(schema.ventas.turnoId, ids), eq(schema.ventas.estado, "pagada")))
      .groupBy(schema.ventas.turnoId, schema.propinas.barberoId, schema.propinas.esEfectivo),
    // Lo que alguien del equipo tomó del fondo (el dinero que se tiene para depositar al negocio) durante el turno.
    db.select({ barberoId: schema.pagosComision.barberoId, monto: schema.pagosComision.monto, creadoEn: schema.pagosComision.creadoEn }).from(schema.pagosComision)
      .where(and(eq(schema.pagosComision.barberiaId, barberiaId), eq(schema.pagosComision.tipo, "pago"), like(schema.pagosComision.nota, `${DINERO_NEGOCIO}:%`),
        sql`${schema.pagosComision.monto} > 0`, gte(schema.pagosComision.creadoEn, desdeT))),
  ]);
  // Correcciones después del corte (pagos modificados o fondo corregido). Lo registrado no se borra; aquí se muestra lo último.
  const mods = await db.select({ creadoEn: schema.historial.creadoEn, detalle: schema.historial.detalle, usuario: schema.usuarios.nombre }).from(schema.historial)
    .leftJoin(schema.usuarios, eq(schema.usuarios.id, schema.historial.usuarioId))
    .where(and(eq(schema.historial.barberiaId, barberiaId), sql`(${schema.historial.detalle} ? 'pagosModificados' or ${schema.historial.detalle} ? 'fondoCorregido')`,
      inArray(sql<string>`coalesce(${schema.historial.detalle}->'pagosModificados'->>'turnoId', ${schema.historial.detalle}->'fondoCorregido'->>'turnoId')`, ids)))
    .orderBy(schema.historial.creadoEn);
  // Cortes vacíos que se anularon (no se borran: se ven tachados en Cortes y no salen en Movimientos).
  const anulaciones = await db.select({ creadoEn: schema.historial.creadoEn, detalle: schema.historial.detalle, usuario: schema.usuarios.nombre }).from(schema.historial)
    .leftJoin(schema.usuarios, eq(schema.usuarios.id, schema.historial.usuarioId))
    .where(and(eq(schema.historial.barberiaId, barberiaId), sql`${schema.historial.detalle} ? 'corteAnulado'`, inArray(sql<string>`${schema.historial.detalle}->'corteAnulado'->>'turnoId'`, ids)));
  // Lo que cambió después de cerrar: ventas canceladas o modificadas, comisiones que se ajustaron solas y pendientes anulados en Equipo.
  // Nada de eso cambia lo registrado al cerrar; se explica en "Correcciones después del corte" y lo pendiente se muestra como quedó.
  const [ventasCanc, ventasMod, comAjustes, pendAnulados, pendAhora] = await Promise.all([
    db.select({ turnoId: schema.ventas.turnoId, folio: schema.ventas.folio, total: schema.ventas.total, canceladaEn: schema.ventas.canceladaEn, motivo: schema.ventas.motivoCancelacion, quien: schema.usuarios.nombre })
      .from(schema.ventas).leftJoin(schema.usuarios, eq(schema.usuarios.id, schema.ventas.canceladaPor))
      .where(and(eq(schema.ventas.barberiaId, barberiaId), inArray(schema.ventas.turnoId, ids), eq(schema.ventas.estado, "cancelada"))),
    db.select({ turnoId: schema.ventas.turnoId, creadoEn: schema.historial.creadoEn, detalle: schema.historial.detalle, quien: schema.usuarios.nombre }).from(schema.historial)
      .innerJoin(schema.ventas, and(eq(schema.ventas.barberiaId, barberiaId), sql`${schema.ventas.folio} = ${schema.historial.detalle}->>'folio'`, inArray(schema.ventas.turnoId, ids)))
      .leftJoin(schema.usuarios, eq(schema.usuarios.id, schema.historial.usuarioId))
      .where(and(eq(schema.historial.barberiaId, barberiaId), eq(schema.historial.tipo, "venta"), sql`${schema.historial.detalle} ? 'antes'`)),
    db.select({ creadoEn: schema.historial.creadoEn, detalle: schema.historial.detalle, quien: schema.usuarios.nombre }).from(schema.historial)
      .leftJoin(schema.usuarios, eq(schema.usuarios.id, schema.historial.usuarioId))
      .where(and(eq(schema.historial.barberiaId, barberiaId), sql`${schema.historial.detalle} ? 'comisionAjustada'`, inArray(sql<string>`${schema.historial.detalle}->'comisionAjustada'->>'turnoId'`, ids))),
    cerrados.length ? db.select({ creadoEn: schema.historial.creadoEn, accion: schema.historial.accion, detalle: schema.historial.detalle, quien: schema.usuarios.nombre }).from(schema.historial)
      .leftJoin(schema.usuarios, eq(schema.usuarios.id, schema.historial.usuarioId))
      .where(and(eq(schema.historial.barberiaId, barberiaId), eq(schema.historial.tipo, "equipo"), sql`${schema.historial.detalle}->>'nota' like 'Por entregar de caja:%'`,
        like(schema.historial.accion, "% anuló el pago de %"), gte(schema.historial.creadoEn, new Date(Math.min(...cerrados))))) : Promise.resolve([]),
    db.select({ barberoId: schema.pagosComision.barberoId, nota: schema.pagosComision.nota, monto: schema.pagosComision.monto }).from(schema.pagosComision)
      .where(and(eq(schema.pagosComision.barberiaId, barberiaId), eq(schema.pagosComision.tipo, "pago"), sql`${schema.pagosComision.nota} like 'Por entregar de caja:%'`, sql`${schema.pagosComision.monto} > 0`)),
  ]);
  const { zona, hoy, gente, folios } = o;
  const cuandoFue = (d: Date) => `${fechaCorta(fechaLocal(d, zona))}, ${horaCorta(d, zona)}`;
  const persona = (id: string | null) => gente.find((g) => g.id === id) ?? { nombre: "", avatar: "iniciales" };
  const lista = turnos.map((c): Corte => {
    const cobros = det.cobros.filter((x) => x.turnoId === c.id);
    const efectivo = cobros.filter((x) => x.esEfectivo).reduce((a, x) => a + x.total, 0);
    const otros = cobros.filter((x) => !x.esEfectivo).map((x) => ({ metodo: x.metodo, total: x.total }));
    for (const m of activos) if (!m.esEfectivo && !otros.some((x) => x.metodo === m.nombre)) otros.push({ metodo: m.nombre, total: 0 });
    const metodos = [{ metodo: "Efectivo", total: efectivo }, ...otros];
    const movs = det.movimientos.filter((x) => x.turnoId === c.id);
    const gastos = det.gastos.filter((x) => x.turnoId === c.id);
    const suma = (t: string) => movs.filter((x) => x.tipo === t).reduce((a, x) => a + x.monto, 0);
    const anulados = movs.filter((x) => x.tipo === "entrada" && esPagoAnulado(x.concepto)).reduce((a, x) => a + x.monto, 0);
    const propinasEnt = movs.filter((x) => x.tipo === "retiro" && esPropinaEntregada(x.concepto)).reduce((a, x) => a + x.monto, 0);
    const pagosEquipo = movs.filter((x) => x.tipo === "retiro" && esPagoEquipo(x.concepto)).reduce((a, x) => a + x.monto, 0) - anulados;
    const depAnulado = movs.filter((x) => x.tipo === "entrada" && esDepositoCajaAnulado(x.concepto)).reduce((a, x) => a + x.monto, 0);
    const negocioBruto = movs.filter((x) => x.tipo === "retiro" && (esAcumulado(x.concepto) || esLlevoDuena(x.concepto))).reduce((a, x) => a + x.monto, 0);
    // Lo del negocio que salió de la caja, sin lo depositado que se anuló y regresó a ella.
    const negocio = negocioBruto - depAnulado;
    return {
      id: c.id, folio: folios.get(c.id) ?? "", dia: fechaLarga(c.fechaOperativa), fechaCorta: c.fechaOperativa === hoy ? "Hoy" : fechaCorta(c.fechaOperativa),
      // Un corte que se cerró otro día (por ejemplo, el del sábado cerrado el lunes) dice el día real del cierre.
      ...(() => {
        const fc = c.cerradoEn ? fechaLocal(c.cerradoEn, zona) : c.fechaOperativa;
        const otro = fc !== c.fechaOperativa;
        const largo = fc === hoy ? "de hoy" : `del ${fechaLarga(fc).toLowerCase()}`;
        const corto = fc === hoy ? "hoy" : `el ${diaCortoDe(fc, hoy).toLowerCase().replace(/ [a-z]+$/, "")}`;
        const hc = c.cerradoEn ? horaCorta(c.cerradoEn, zona) : "";
        return { horario: `${horaCorta(c.abiertoEn, zona)} a ${hc}${otro && hc ? ` ${largo}` : ""}`, cerroEl: otro && hc ? corto : "" };
      })(),
      abrio: persona(c.abiertoPor), cerro: (() => { const x = persona(c.cerradoPorId); return x.nombre ? x : { nombre: c.cerradoPor ?? "", avatar: "iniciales" }; })(),
      metodos, total: metodos.reduce((a, x) => a + x.total, 0), ventas: cobros.reduce((a, x) => Math.max(a, x.ventas), 0),
      fondo: c.fondoInicial, ventasEfectivo: efectivo, propinasEfectivo: det.propinas.find((x) => x.turnoId === c.id)?.efectivo ?? 0,
      entradas: suma("entrada") - anulados - depAnulado, retiros: suma("retiro") + suma("devolucion") - pagosEquipo - anulados - propinasEnt - negocioBruto, negocio, pagosEquipo, propinasEnt, gastos: gastos.reduce((a, x) => a + x.monto, 0),
      otrosEgresos: otrosEgresos.filter((x) => x.fecha === c.fechaOperativa).map((x) => ({ concepto: x.concepto, metodo: x.metodo === "tarjeta" ? "Tarjeta" : "Transferencia", monto: x.monto })),
      esperado: c.efectivoEsperado ?? 0, contado: c.efectivoContado ?? 0, diferencia: c.diferencia ?? 0, ajustado: ajustes.filter((x) => x.turnoId === c.id).reduce((a, x) => a + x.monto, 0), notas: c.notasCierre,
      movimientos: [
        ...movs.map((m) => ({ t: m.creadoEn.getTime(), tipo: m.tipo, hora: horaCorta(m.creadoEn, zona), cerrada: m.creadoEn < c.abiertoEn || undefined, titulo: m.tipo === "retiro" ? (esPropinaEntregada(m.concepto) ? "Propinas entregadas" : esPagoEquipo(m.concepto) ? "Pago al equipo" : esAcumulado(m.concepto) ? "Negocio, pendiente de depositar" : esDepositoCaja(m.concepto) ? "Depósito al negocio desde la caja" : esLlevoDuena(m.concepto) ? "Retiro de efectivo del negocio" : "Dinero que se sacó") : m.tipo === "entrada" ? (esPagoAnulado(m.concepto) ? "Pago anulado, el dinero regresó" : esDepositoCajaAnulado(m.concepto) ? "Depósito anulado, el dinero regresó" : "Dinero que se puso") : "Devolución", detalle: esPagoEquipo(m.concepto) ? m.concepto.replace(/^Pago (de comisiones )?a /, "Comisión de ") : m.concepto, monto: m.tipo === "entrada" ? m.monto : -m.monto })),
        ...gastos.map((g) => ({ t: g.creadoEn.getTime(), tipo: "gasto", hora: horaCorta(g.creadoEn, zona), cerrada: g.creadoEn < c.abiertoEn || undefined, titulo: "Gasto pagado con la caja", detalle: g.concepto, monto: -g.monto })),
      ].sort((a, b) => a.t - b.t),
      fueraCaja: fueraDe(c.cerradoEn),
      vacio: metodos.every((x) => x.total === 0) && movs.length === 0 && gastos.length === 0 && (c.diferencia ?? 0) === 0 && !ajustes.some((x) => x.turnoId === c.id),
      reabrir: noReabrir.has(c.id) ? noReabrir.get(c.id) ?? "" : "Solo se puede reabrir el último corte.",
      reabierto: reaperturas.filter((x) => deReabierto(x).turnoId === c.id)
        .map((x) => ({ motivo: deReabierto(x).motivo, quien: (x.usuario ?? "").split(" ")[0], cuando: `${fechaLarga(fechaLocal(x.creadoEn, zona)).toLowerCase()}, ${horaCorta(x.creadoEn, zona)}` })),
      anulado: (() => {
        const a = anulaciones.find((x) => (x.detalle as { corteAnulado?: { turnoId: string } }).corteAnulado?.turnoId === c.id);
        if (!a) return undefined;
        return { motivo: (a.detalle as { corteAnulado: { motivo: string } }).corteAnulado.motivo, quien: (a.usuario ?? "").split(" ")[0], cuando: `${fechaLarga(fechaLocal(a.creadoEn, zona)).toLowerCase()}, ${horaCorta(a.creadoEn, zona)}` };
      })(),
      reparto: (() => {
        const fuera = fueraDe(c.cerradoEn);
        // Quien vendió en el turno, y quien no vendió pero recibió algo en el corte (comisiones de días anteriores).
        const vendieron = porPersona.filter((x) => x.turnoId === c.id && x.barberoId);
        const nombres = new Set(vendieron.map((x) => persona(x.barberoId).nombre.split(" ")[0]));
        const propT = propinasP.filter((x) => x.turnoId === c.id);
        const sinVenta = [...new Set([...movs.filter((m) => m.tipo === "retiro" && esPagoEquipo(m.concepto)).map((m) => m.concepto.replace(/^Pago (de comisiones )?a /, "")), ...fuera.map((y) => y.nombre),
          ...propT.map((x) => persona(x.barberoId).nombre.split(" ")[0])])]
          .filter((n) => n && !nombres.has(n)).map((n) => ({ nombre: n, vendio: 0, toca: 0 }));
        const personas = [...vendieron.map((x) => ({ nombre: persona(x.barberoId).nombre.split(" ")[0], vendio: x.vendio, toca: x.toca })), ...sinVenta].map((x) => {
          const nombre = x.nombre;
          const pagos = movs.filter((m) => m.tipo === "retiro" && esPagoEquipo(m.concepto) && m.concepto.endsWith(` ${nombre}`));
          // Lo que se entregó al cerrar es lo que se decidió en el corte; lo que se pagó antes, durante el turno, va aparte
          // (menos lo que se anuló y regresó a la caja). Las salidas del cierre se guardan justo después de la hora de cierre.
          const alCerrar = (m: (typeof pagos)[number]) => !!c.cerradoEn && m.creadoEn.getTime() >= c.cerradoEn.getTime() - 5_000;
          const caja = pagos.filter(alCerrar).reduce((a, m) => a + m.monto, 0);
          const regreso = movs.filter((m) => m.tipo === "entrada" && esPagoAnulado(m.concepto) && m.concepto.endsWith(` ${nombre}`)).reduce((a, m) => a + m.monto, 0);
          const enTurno = Math.max(0, pagos.filter((m) => !alCerrar(m)).reduce((a, m) => a + m.monto, 0) - regreso);
          const de = (como: string) => fuera.filter((y) => y.nombre === nombre && y.como === como).reduce((a, y) => a + y.monto, 0);
          const transf = de("por transferencia"), pendiente = de("para el próximo corte");
          // Propinas: en efectivo se le dan aparte; con tarjeta, lo que salió de la caja para la persona es lo entregado menos lo de efectivo.
          const deEsta = propT.filter((y) => persona(y.barberoId).nombre.split(" ")[0] === nombre);
          const propEf = deEsta.filter((y) => y.efectivo).reduce((a, y) => a + y.monto, 0);
          const propTar = deEsta.filter((y) => !y.efectivo).reduce((a, y) => a + y.monto, 0);
          const entregada = movs.filter((m) => m.tipo === "retiro" && esPropinaEntregada(m.concepto) && m.concepto.endsWith(` ${nombre}`)).reduce((a, m) => a + m.monto, 0);
          const propCaja = Math.min(propTar, Math.max(0, entregada - propEf));
          const fondo = c.cerradoEn ? delFondo.filter((y) => persona(y.barberoId).nombre.split(" ")[0] === nombre && y.creadoEn >= c.abiertoEn && y.creadoEn.getTime() <= c.cerradoEn!.getTime() + 5 * 60000).reduce((a, y) => a + y.monto, 0) : 0;
          return { nombre, vendio: x.vendio, toca: x.toca, caja, transf, pendiente, enTurno, fondo, propEf, propCaja, propTransf: Math.max(0, propTar - propCaja) };
        }).filter((p) => p.vendio || p.caja || p.transf || p.pendiente || p.enTurno || p.fondo || p.propEf || p.propCaja || p.propTransf);
        const total = metodos.reduce((a, x) => a + x.total, 0);
        const toca = Math.max(0, total - personas.reduce((a, x) => a + x.toca, 0));
        const recibido = total - efectivo;
        // Lo que se llevó Titular y, aparte, lo que se depositó al negocio directo de la caja abierta.
        const llevo = movs.filter((m) => m.tipo === "retiro" && esLlevoDuena(m.concepto) && !esDepositoCaja(m.concepto)).reduce((a, m) => a + m.monto, 0);
        const depCaja = Math.max(0, depositoCajaNeto(movs));
        const gastosCaja = gastos.reduce((a, g) => a + g.monto, 0);
        // Propinas con tarjeta que llegaron al banco y a la persona se le dieron con efectivo de la caja.
        const propCaja = Math.max(0, propinasEnt - (det.propinas.find((x) => x.turnoId === c.id)?.efectivo ?? 0));
        const pendiente = acumulados.filter((x) => x.turnoId === c.id).reduce((a, x) => a + x.monto, 0);
        // De lo que quedó pendiente en este corte, cuánto ya se le depositó después.
        const depositado = cuentaNeg.partes.filter((x) => x.turnoId === c.id).reduce((a, x) => a + x.monto - x.queda, 0);
        // Lo que le llegó de más (por transferencia o tarjeta) sobre lo que le tocaba: es del equipo.
        const deMas = Math.max(0, recibido + gastosCaja + llevo + depCaja + propCaja - toca);
        // Lo que salió de la caja al cerrar para depositarle a la dueña.
        const enCaja = movs.filter((m) => m.tipo === "retiro" && esAcumulado(m.concepto)).reduce((a, m) => a + m.monto, 0);
        // Si todo lo del negocio se depositó de la caja antes del corte, no queda pendiente, pero el corte sí llevó la cuenta.
        const conCuenta = acumulados.some((x) => x.turnoId === c.id) || depCaja > 0;
        return { personas, negocio: { vendio: total, toca, recibido, gastos: gastosCaja, llevo, depCaja, pendiente, depositado, deMas, propCaja, enCaja, conCuenta, gastosTxt: gastos.map((g) => g.concepto).join(", ") } };
      })(),
      evidencias: evid.filter((x) => x.turnoId === c.id).map((x) => ({ id: x.id, etiqueta: x.etiqueta, nombre: x.nombre, tipo: x.tipo })),
      // Los ajustes que salen solos de una corrección (pagos o fondo) no se repiten: la corrección ya se explica abajo.
      ajustes: ajustes.filter((x) => x.turnoId === c.id && !AJUSTE_AUTOMATICO.includes(x.motivo)).map((x) => `Ajuste de ${formatoDinero(x.monto)} por ${x.usuario.split(" ")[0]}: ${x.motivo}`),
      correcciones: ajustes.filter((x) => x.turnoId === c.id && !AJUSTE_AUTOMATICO.includes(x.motivo)).map((x) => ({
        t: x.creadoEn.getTime(), titulo: x.monto < 0 ? "Faltó dinero después del corte" : "Apareció dinero después del corte", monto: formatoDinero(Math.abs(x.monto)),
        quien: x.usuario.split(" ")[0], cuando: cuandoFue(x.creadoEn), motivo: x.motivo })),
    };
  });
  for (const c of lista) {
    const tc = turnos.find((x) => x.id === c.id);
    if (!tc?.cerradoEn) continue;
    let dif = 0;
    // El fondo corregido: con cuánto abrió de verdad. Cambia lo que debía quedar y, por lo tanto, la diferencia.
    const fondos = mods.map((m) => ({ ...m, f: (m.detalle as { fondoCorregido?: FondoCorregido }).fondoCorregido })).filter((m) => m.f?.turnoId === c.id);
    const ultimo = fondos[fondos.length - 1]?.f;
    if (ultimo && ultimo.ahora !== tc.fondoInicial) {
      const d = ultimo.ahora - tc.fondoInicial;
      c.fondo = ultimo.ahora; c.esperado += d; dif -= d;
      c.correccion = { ...c.correccion, dif: 0, fondoAntes: tc.fondoInicial };
    }
    for (const m of fondos) c.ajustes.push(`Fondo corregido por ${(m.usuario ?? "").split(" ")[0]}: de ${formatoDinero(m.f!.antes)} a ${formatoDinero(m.f!.ahora)}. ${m.f!.motivo}`);
    for (const m of fondos) (c.correcciones ??= []).push({ t: m.creadoEn.getTime(), titulo: "Fondo corregido", cambios: [{ que: "Fondo con el que abrió", antes: formatoDinero(m.f!.antes), ahora: formatoDinero(m.f!.ahora) }],
      quien: (m.usuario ?? "").split(" ")[0], cuando: cuandoFue(m.creadoEn), motivo: m.f!.motivo });
    c.correccion = dif || c.correccion ? { ...c.correccion, dif } : undefined;
    const ms = mods.map((m) => ({ ...m, d: (m.detalle as { pagosModificados?: PagosModificados }).pagosModificados })).filter((m): m is typeof m & { d: PagosModificados } => m.d?.turnoId === c.id);
    if (!ms.length || !c.reparto) continue;
    const finales = new Map<string, PagosModificados["personas"][number]>();
    for (const m of ms) for (const x of m.d.personas) finales.set(x.nombre, x);
    const fin = tc.cerradoEn.getTime();
    let delta = 0;
    for (const [nombre, f] of finales) {
      let p = c.reparto.personas.find((x) => x.nombre === nombre);
      if (!p) { p = { nombre, vendio: 0, toca: 0, caja: 0, transf: 0, pendiente: 0 }; c.reparto.personas.push(p); }
      delta += f.caja - p.caja;
      const dias = (c.fueraCaja ?? []).find((y) => y.nombre === nombre && y.dias)?.dias ?? "";
      p.caja = f.caja; p.transf = f.transf; p.pendiente = f.pendiente;
      c.fueraCaja = [...(c.fueraCaja ?? []).filter((y) => y.nombre !== nombre),
        ...(f.transf ? [{ nombre, monto: f.transf, como: "por transferencia", dias }] : []),
        ...(f.pendiente ? [{ nombre, monto: f.pendiente, como: "para el próximo corte", dias, origen: c.id }] : [])];
      // La caja: lo que de verdad se le dio al cerrar, en lugar de lo registrado.
      c.movimientos = c.movimientos.filter((m) => !(m.titulo === "Pago al equipo" && m.detalle === `Comisión de ${nombre}` && ((m as { t?: number }).t ?? 0) >= fin - 5_000));
      if (f.caja) c.movimientos.push({ t: fin, tipo: "retiro", hora: horaCorta(tc.cerradoEn, zona), titulo: "Pago al equipo", detalle: `Comisión de ${nombre}`, monto: -f.caja } as Corte["movimientos"][number]);
    }
    c.movimientos.sort((a, b) => ((a as { t?: number }).t ?? 0) - ((b as { t?: number }).t ?? 0));
    c.pagosEquipo += delta;
    c.esperado -= delta;
    c.correccion = { ...c.correccion, dif: dif + delta };
    for (const m of ms) c.ajustes.push(`Pagos modificados por ${(m.usuario ?? "").split(" ")[0]}: ${m.d.motivo}`);
    // Cada persona: lo que decía antes (tachado) y lo que de verdad se le dio.
    const como = (x: { caja: number; transf: number; pendiente: number }) => [x.caja ? `${formatoDinero(x.caja)} de la caja` : "", x.transf ? `${formatoDinero(x.transf)} por transferencia` : "",
      x.pendiente ? `${formatoDinero(x.pendiente)} pendiente` : ""].filter(Boolean).join(", ") || "Nada";
    for (const m of ms) (c.correcciones ??= []).push({ t: m.creadoEn.getTime(), titulo: "Pagos modificados",
      cambios: m.d.personas.map((x) => ({ que: x.nombre, antes: x.antes ? como(x.antes) : "", ahora: como(x) })),
      quien: (m.usuario ?? "").split(" ")[0], cuando: cuandoFue(m.creadoEn), motivo: m.d.motivo });
  }
  // Ventas canceladas o modificadas después del corte, y lo pendiente al equipo como quedó después.
  const primero = (n: string | null) => (n ?? "").split(" ")[0];
  const pendienteAhora = (nombre: string, dias: string) => pendAhora.filter((x) => primero(gente.find((g) => g.id === x.barberoId)?.nombre ?? "") === nombre && diasDe(x.nota) === dias).reduce((a, x) => a + x.monto, 0);
  for (const c of lista) {
    const tc = turnos.find((x) => x.id === c.id);
    if (!tc?.cerradoEn) continue;
    const fin = tc.cerradoEn.getTime();
    for (const v of ventasCanc.filter((x) => x.turnoId === c.id && x.canceladaEn && x.canceladaEn.getTime() > fin))
      (c.correcciones ??= []).push({ t: v.canceladaEn!.getTime(), titulo: "Venta cancelada", grupo: { folio: v.folio, desc: "" }, cambios: [{ que: `Venta ${v.folio}`, antes: formatoDinero(v.total), ahora: "Cancelada, ya no cuenta" }],
        quien: primero(v.quien), cuando: cuandoFue(v.canceladaEn!), motivo: v.motivo ?? undefined });
    for (const m of ventasMod.filter((x) => x.turnoId === c.id && x.creadoEn.getTime() > fin)) {
      const d = m.detalle as { folio?: string; antes?: string; ahora?: string; motivo?: string; efectivoCorte?: number; negocioAntes?: number; negocioAhora?: number };
      const cambio = d.efectivoCorte ?? 0;
      if (cambio) {
        // El efectivo que cambió en la venta se apartó con lo del negocio: la caja sigue cuadrando y sube o baja lo de depositar.
        c.negocio = (c.negocio ?? 0) + cambio;
        if (c.reparto) c.reparto.negocio.enCaja = (c.reparto.negocio.enCaja ?? 0) + cambio;
        c.movimientos.push({ t: fin, tipo: "retiro", hora: horaCorta(tc.cerradoEn, zona), titulo: "Negocio, pendiente de depositar", detalle: `Por la venta ${d.folio ?? ""} corregida`, monto: -cambio } as Corte["movimientos"][number]);
        c.movimientos.sort((a, b) => ((a as { t?: number }).t ?? 0) - ((b as { t?: number }).t ?? 0));
      }
      // Las correcciones de una misma venta se agrupan bajo su folio, con lo que se vendió (sin la forma de pago).
      const desc = (d.antes ?? d.ahora ?? "").split(". Pago: ")[0];
      (c.correcciones ??= []).push({ t: m.creadoEn.getTime(), titulo: "Venta modificada", grupo: { folio: d.folio ?? "", desc }, cambios: [{ que: `Venta ${d.folio ?? ""}`, antes: d.antes ?? "", ahora: d.ahora ?? "" },
        ...(cambio && d.negocioAntes !== undefined && d.negocioAhora !== undefined ? [{ que: "Para depositar al negocio", antes: formatoDinero(d.negocioAntes), ahora: formatoDinero(d.negocioAhora) }] : [])],
        quien: primero(m.quien), cuando: cuandoFue(m.creadoEn), motivo: d.motivo });
    }
    // Lo pendiente que se dejó en este corte: si después se ajustó solo o se anuló en Equipo, se muestra como quedó.
    const cambiar = (nombre: string, dias: string, ahora: number) => {
      const it = (c.fueraCaja ?? []).find((y) => y.como === "para el próximo corte" && y.nombre === nombre && (!dias || !y.dias || y.dias === dias));
      if (!it) return;
      const p = c.reparto?.personas.find((x) => x.nombre === nombre);
      if (p) p.pendiente = Math.max(0, p.pendiente - it.monto + ahora);
      if (ahora > 0) it.monto = ahora;
      else c.fueraCaja = (c.fueraCaja ?? []).filter((y) => y !== it);
    };
    for (const m of comAjustes.filter((x) => (x.detalle as { comisionAjustada: { turnoId: string } }).comisionAjustada.turnoId === c.id)) {
      const a = (m.detalle as { comisionAjustada: { nombre: string; antes: number; ahora: number; deMas: number; periodo: string; folio: string; motivo: string } }).comisionAjustada;
      const dias = diasDe(`: ${a.periodo}`);
      cambiar(a.nombre, dias, a.ahora);
      (c.correcciones ??= []).push({ t: m.creadoEn.getTime() + 1, titulo: "Comisión ajustada", cambios: [{ que: `Pendiente de ${a.nombre}`, antes: formatoDinero(a.antes), ahora: formatoDinero(a.ahora) },
        ...(a.deMas ? [{ que: `Se le dio de más a ${a.nombre}`, antes: "", ahora: formatoDinero(a.deMas) }] : [])],
        quien: primero(m.quien), cuando: cuandoFue(m.creadoEn), motivo: `Se ajustó sola porque ${a.motivo}` });
    }
    for (const m of pendAnulados.filter((x) => x.creadoEn.getTime() > fin)) {
      const d = m.detalle as { nota?: string; motivo?: string };
      const x = /anuló el pago de \$([\d,]+(?:\.\d{1,2})?) de (.+)$/.exec(m.accion);
      if (!x) continue;
      const nombre = primero(x[2]), dias = diasDe(d.nota ?? ""), antes = Math.round(Number(x[1].replace(/,/g, "")) * 100);
      const it = (c.fueraCaja ?? []).find((y) => y.como === "para el próximo corte" && y.nombre === nombre && y.dias === dias && (!y.origen || y.origen === c.id));
      if (!it) continue;
      const ahora = pendienteAhora(nombre, dias);
      cambiar(nombre, dias, ahora);
      (c.correcciones ??= []).push({ t: m.creadoEn.getTime(), titulo: "Pendiente corregido en Equipo", cambios: [{ que: `Pendiente de ${nombre}`, antes: formatoDinero(antes), ahora: formatoDinero(ahora) }],
        quien: primero(m.quien), cuando: cuandoFue(m.creadoEn), motivo: d.motivo });
    }
  }
  for (const c of lista) c.correcciones?.sort((a, b) => a.t - b.t);
  return lista;
}

/** Los días de una comisión como los anota el cierre ("10 dic", "10 al 15 nov"), a partir de la nota de su pago. */
const diasDe = (nota: string) => diasCortos(nota.slice(nota.indexOf(":") + 1));


const AJUSTE_AUTOMATICO = ["Por los pagos modificados", "Por el fondo corregido"];
type FondoCorregido = { turnoId: string; folio: string; motivo: string; antes: number; ahora: number };
type PagosModificados = { turnoId: string; folio: string; motivo: string; deltaCaja: number; personas: { nombre: string; caja: number; transf: number; pendiente: number; antes?: { caja: number; transf: number; pendiente: number } }[] };

/** Cortes con faltante de los últimos 30 días que nadie ha revisado, con lo necesario para decidir. */
export async function cortesPorRevisar(barberiaId: string, todos: Turno[], o: Parameters<typeof armarCortes>[2] & { desde: string }) {
  // Si después se corrigió y ya no falta dinero, no necesita revisión.
  const revisar = todos.filter((c) => c.difFinal < 0 && !c.revisadoEn && c.fechaOperativa >= o.desde);
  const armados = await armarCortes(barberiaId, revisar, o);
  const persona = (id: string) => o.gente.find((g) => g.id === id) ?? { nombre: "", avatar: "iniciales" };
  return Promise.all(armados.map(async (c, i) => ({
    ...c, abrioId: revisar[i].abiertoPor,
    cobradores: (await cobradoresDe(barberiaId, c.id)).map((x) => ({ ...x, nombre: persona(x.id).nombre, avatar: persona(x.id).avatar })),
    equipo: o.gente.filter((g) => g.activo).map(({ id, nombre, avatar }) => ({ id, nombre, avatar })),
  })));
}
