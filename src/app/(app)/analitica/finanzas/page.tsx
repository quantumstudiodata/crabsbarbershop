import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, isNull, like, lte, or, sql, type SQL } from "drizzle-orm";
import { registrarGastosAutomaticos } from "@/lib/gastosAuto";
import { alias } from "drizzle-orm/pg-core";
import { DINERO_NEGOCIO } from "@/lib/equipo";
import { redirect } from "next/navigation";
import { BarraFiltros } from "@/components/BarraFiltros";
import { BotonCajon } from "@/components/Cajon";
import { Icono } from "@/components/Icono";
import { Paginacion } from "@/components/Paginacion";
import { SelectorUrl } from "@/components/SelectorUrl";
import { AvisoUrl, } from "@/components/Encabezado";
import { requerirSesion } from "@/lib/auth";
import { faltantesDe } from "@/lib/faltantes";
import { cajaDe, categoriasGasto, diasYTotalVentas, equipoConVentas, foliosCorte, metodosActivos, movimientosDeTurno, resumenPeriodo, turnosCerrados, ventasEntre } from "@/lib/datos";
import { personasConPendiente } from "../../equipo/datos";
import { armarCortes, cortesPorRevisar } from "../cortes/datos";
import { NecesitaRevision } from "../cortes/HistorialCortes";
import { desdeElDia, diaCortoDe, sumarDias } from "@/lib/fechas";
import { CabeceraVentas } from "@/components/CabeceraPeriodo";
import { db, schema as t } from "@/lib/db";
import { fechaLarga, fechaLocal, horaCorta } from "@/lib/fechas";
import { condicionVentas, type ConsultaFiltros, leerFiltros, urlDescarga } from "@/lib/filtros";
import { esMovil } from "@/lib/dispositivo";
import { formatoDinero } from "@/lib/money";
import { CONCEPTO_DEPOSITO_CAJA, CONCEPTO_DEPOSITO_CAJA_ANULADO, efectivoUsable, esAcumulado, esDepositoCaja, esDepositoCajaAnulado, esLlevoDuena, esPagoAnulado, esPagoEquipo, esPropinaEntregada, MINUTOS_CORRECCION } from "@/lib/caja";
import { cuentaDuena, datosDuena } from "@/lib/duena";
import { pendientesCaja, textoPendiente } from "@/lib/pendientesCaja";
import { Ayuda } from "@/components/Ayuda";
import { CajaModal } from "../../cobrar/CajaModal";
import { BotonCaja } from "./BotonCaja";
import { esCategoriaComisiones, verificadosDe } from "@/lib/pagos";
import { Movimientos, type DiaHistorial, type ItemHistorial } from "./Movimientos";
import { liquidarAutomaticos } from "@/lib/pagosAuto";
import { asentarCitasPagadas } from "@/lib/pagos";
import { periodoEncabezado } from "@/components/CabeceraPeriodo";
import type { FilaVenta } from "@/components/HistorialVentas";

export const metadata = { title: "Movimientos" };

const $ = formatoDinero;
const SUELDO = new Set(["sueldo", "mixto"]);
const METODO: Record<string, string> = { efectivo: "efectivo", transferencia: "transferencia", tarjeta: "tarjeta" };

type Q = ConsultaFiltros & { tipo?: string; egreso?: string; caja?: string; aviso?: string; error?: string; corte?: string };

/**
 * Movimientos: todo lo que pasa con el dinero en un solo lugar. Arriba, el resultado y las ventas en corto;
 * abajo, el historial con ventas, cortes de caja, egresos, pagos al equipo y lo que entró o salió de la caja.
 * Cada quien ve solo lo que su puesto permite.
 */
export default async function MovimientosPagina({ searchParams }: { searchParams: Promise<Q> }) {
  const s = await requerirSesion();
  await registrarGastosAutomaticos(s.barberia.id);
  await liquidarAutomaticos(s.barberia.id);
  await asentarCitasPagadas(s.barberia.id);
  const verTodo = s.puede("reportes.ver");
  // La ganancia del negocio es aparte: hay quien ve los movimientos, pero no lo que le quedó al negocio.
  const verGanancia = s.puede("reportes.ganancia");
  const verTodas = s.puede("ventas.ver_todas");
  const atiende = s.usuario.rol === "barbera" || s.usuario.rol === "encargada";
  const verVentas = verTodas || atiende;
  const verCortes = verVentas || s.puede("cortes.ver");
  const verEgresos = verTodo || s.puede("gastos.ver");
  // Entradas y salidas de caja: quien maneja la caja (cobra, saca o pone dinero) o ve los cortes.
  const verCaja = verTodo || s.puede("caja.retiros") || s.puede("cortes.ver");
  // Pagos al equipo: quien ve reportes ve los de todos. Quien atiende también los ve, para saber de dónde sale el dinero de la caja;
  // solo con caja individual ve únicamente los suyos (entregados y pendientes).
  const verPagos = verTodo || atiende;
  const soloMios = !verTodo && atiende && s.barberia.modeloCaja === "individual";
  // Lo que el cliente pagó al reservar (anticipo en línea o transferencia confirmada). Lo ve quien ve los pagos de las citas o el dinero del negocio.
  const verAnticipos = !!s.barberia.usaCitas && (verTodo || verTodas || s.puede("citas.pagos"));
  if (!verVentas && !verEgresos && !verCortes && !verAnticipos) redirect("/?aviso=sin-permiso");
  const q = await searchParams;
  const zona = s.barberia.zonaHoraria;
  const hoy = fechaLocal(new Date(), zona);
  const bId = s.barberia.id;
  // Como en Cobro, la vista previa por puesto también deja registrar movimientos (en un negocio de prueba son reales).
  // Registrar movimientos trae todas las opciones aquí mismo, también para quien cobra (antes lo mandaba a Cobro).
  const movCaja = s.puede("caja.retiros");
  // Lo pendiente de la dueña: el depósito se puede registrar desde aquí aunque la caja esté cerrada (cualquiera del equipo).
  const duenaCaja = await datosDuena(s.barberia.id, s.barberia.zonaHoraria);
  // Con la caja cerrada, quien registra movimientos los puede guardar como pendientes: se suman cuando alguien la abra.
  const puedeMover = s.puede("caja.retiros");
  const TIPOS: [string, string][] = [["", "Todos los movimientos"],
    ...(verVentas ? [["ventas", "Ventas"] as [string, string]] : []), ...(verAnticipos ? [["anticipos", "Pagos al reservar"] as [string, string]] : []), ...(verCortes ? [["cortes", "Cortes de caja"] as [string, string]] : []),
    ...(verEgresos ? [["egresos", "Egresos"] as [string, string]] : []), ...(verPagos ? [["equipo", soloMios ? "Mis pagos" : "Pagos al equipo"] as [string, string]] : []),
    ...(verCaja ? [["caja", "Entradas y salidas de caja"] as [string, string]] : [])];
  const tipo = TIPOS.some(([k]) => k === q.tipo) ? q.tipo ?? "" : "";
  const equipo = verTodas || verTodo ? await equipoConVentas(bId) : [];
  const f = leerFiltros(q, hoy, equipo.map((e) => e.id));
  const persona = f.persona;
  const pagosDe = soloMios ? s.usuario.id : persona;
  // Con una persona elegida solo se ve lo suyo: sus ventas y lo que se le pagó. Lo demás no es de nadie en particular.
  const ver = (x: string) => (!tipo || tipo === x) && (!persona || x === "ventas" || x === "equipo");
  const desde = f.periodo?.desde, hasta = f.periodo?.hasta;
  const local = (col: unknown) => sql<string>`to_char((${col} at time zone ${zona})::date, 'YYYY-MM-DD')`;
  const enFechas = (col: unknown): SQL[] => (desde && hasta ? [sql`(${col} at time zone ${zona})::date between ${desde}::date and ${hasta}::date`] : []);
  const texto = f.buscar ? `%${f.buscar}%` : null;
  const condV = condicionVentas(f);

  // Cada fila del historial se cuenta por día, para armar páginas de un largo parecido.
  const porFila = (d: unknown) => ({ d: sql<string>`${d}`, n: sql<number>`count(*)::int` });
  const diaGasto = sql`to_char(${t.gastos.fecha}, 'YYYY-MM-DD')`;
  // Egresos: lo que se pagó fuera de la caja. Lo que se pagó con la caja es un gasto de caja y va con las entradas y salidas de caja.
  // Quien no ve egresos pero maneja la caja ve solo los gastos que se pagaron con la caja.
  const verGastos = (verEgresos && (ver("egresos") || ver("caja"))) || (verCaja && ver("caja"));
  // La propina por transferencia de un cierre que después se deshizo (se reabrió el corte) ya no cuenta: vale la del cierre nuevo.
  const sinReabrir = sql`not exists (select 1 from historial r where r.barberia_id = ${bId} and r.detalle->'corteReabierto'->>'turnoId' = ${t.historial.detalle}->>'turnoId' and r.creado_en > ${t.historial.creadoEn})`;
  const condGasto: SQL[] = [eq(t.gastos.barberiaId, bId), ...(tipo === "egresos" ? [isNull(t.gastos.turnoId)] : tipo === "caja" || !verEgresos ? [isNotNull(t.gastos.turnoId)] : []),
    ...(desde && hasta ? [gte(t.gastos.fecha, desde), lte(t.gastos.fecha, hasta)] : []), ...(texto ? [or(ilike(t.gastos.concepto, texto), ilike(t.gastos.categoria, texto))!] : [])];
  // Lo que pasó en la caja cuenta en el día de trabajo de esa caja, aunque el corte se haya hecho después de medianoche.
  const diaCaja = sql`to_char(${t.turnosCaja.fechaOperativa}, 'YYYY-MM-DD')`;
  const condMovBase: SQL[] = [eq(t.movimientosCaja.barberiaId, bId), inArray(t.movimientosCaja.tipo, ["retiro", "entrada"]),
    ...(desde && hasta ? [gte(t.turnosCaja.fechaOperativa, desde), lte(t.turnosCaja.fechaOperativa, hasta)] : [])];
  const condMov: SQL[] = [...condMovBase, ...(texto ? [ilike(t.movimientosCaja.concepto, texto)] : [])];
  const [gente, folios] = await Promise.all([
    db.select({ id: t.usuarios.id, nombre: t.usuarios.nombre, avatar: t.usuarios.avatar, activo: t.usuarios.activo }).from(t.usuarios).where(eq(t.usuarios.barberiaId, bId)),
    verCortes ? foliosCorte(bId) : Promise.resolve(new Map<string, string>()),
  ]);
  const verCorte = s.puede("cortes.ver");
  const [diasV, turnos, diasG, diasP, diasM, diasT] = await Promise.all([
    verVentas && ver("ventas") ? diasYTotalVentas(bId, zona, { desde, hasta, persona, condiciones: condV }).then((r) => r.porDia) : [],
    verCortes && ver("cortes") ? turnosCerrados(bId, 100000, f.periodo ?? undefined).then((x) => {
      const b = f.buscar?.toLowerCase();
      return b ? x.filter((c) => (folios.get(c.id) ?? "").toLowerCase().includes(b) || (c.cerradoPor ?? "").toLowerCase().includes(b)) : x;
    }) : [],
    verGastos ? db.select(porFila(diaGasto)).from(t.gastos).where(and(...condGasto)).groupBy(sql`1`) : [],
    verPagos && ver("equipo") ? db.select(porFila(local(t.pagosComision.creadoEn))).from(t.pagosComision).innerJoin(t.usuarios, eq(t.usuarios.id, t.pagosComision.barberoId))
      // Lo pendiente de entregar va en su propio grupo arriba, no en su día: no cuenta para armar las páginas.
      .where(and(eq(t.pagosComision.barberiaId, bId), ...enFechas(t.pagosComision.creadoEn), sql`${t.pagosComision.nota} not like 'Por entregar de caja:%'`, ...(pagosDe ? [eq(t.pagosComision.barberoId, pagosDe)] : []), ...(texto ? [ilike(t.usuarios.nombre, texto)] : []))).groupBy(sql`1`) : [],
    // Las salidas por pagos al equipo no se cuentan: ya aparecen como pago.
    verCaja && ver("caja") ? db.select(porFila(diaCaja)).from(t.movimientosCaja).innerJoin(t.turnosCaja, eq(t.turnosCaja.id, t.movimientosCaja.turnoId))
      // Lo pendiente de la dueña tampoco: va dentro de su corte.
      .where(and(...condMov, sql`${t.movimientosCaja.concepto} !~ '^Pago (de comisiones |anulado )?a '`,
        sql`${t.movimientosCaja.concepto} not in ('Pendiente de depositar a la dueña', 'Acumulado para la dueña', 'Depósito a la dueña', 'Resguardado para depositar', ${CONCEPTO_DEPOSITO_CAJA}, ${CONCEPTO_DEPOSITO_CAJA_ANULADO})`)).groupBy(sql`1`) : [],
    verPagos && ver("equipo") ? db.select(porFila(local(t.historial.creadoEn))).from(t.historial)
      .where(and(eq(t.historial.barberiaId, bId), sql`${t.historial.detalle} ? 'propinaTransferencia'`, sinReabrir, ...enFechas(t.historial.creadoEn), ...(pagosDe ? [sql`${t.historial.detalle}->>'barberoId' = ${pagosDe}`] : []))).groupBy(sql`1`) : [],
  ]);
  async function anticiposDe() {
    const [linea, transf] = await Promise.all([
      db.select({ id: t.pagosLinea.id, monto: t.pagosLinea.monto, estado: t.pagosLinea.estado, tarjeta: t.pagosLinea.tarjeta, en: t.pagosLinea.pagadoEn,
        folio: t.citas.folio, cliente: t.citas.clienteNombre, inicio: t.citas.inicio, barbero: t.usuarios.nombre })
        .from(t.pagosLinea).innerJoin(t.citas, eq(t.citas.id, t.pagosLinea.citaId)).innerJoin(t.usuarios, eq(t.usuarios.id, t.citas.barberoId))
        .where(and(eq(t.pagosLinea.barberiaId, bId), eq(t.pagosLinea.tipo, "cita"), inArray(t.pagosLinea.estado, ["pagado", "reembolsado"]), isNotNull(t.pagosLinea.pagadoEn),
          // Una cita pagada completa en línea ya se registró como venta con la hora del pago: no se repite aquí.
          sql`not exists (select 1 from ventas v where v.id = ${t.pagosLinea.ventaId} and v.clave_unica = 'cita-linea-' || ${t.pagosLinea.citaId}::text)`,
          ...enFechas(t.pagosLinea.pagadoEn), ...(texto ? [or(ilike(t.citas.clienteNombre, texto), ilike(t.citas.folio, texto))!] : []))),
      db.select({ id: t.historial.id, accion: t.historial.accion, en: t.historial.creadoEn }).from(t.historial)
        .where(and(eq(t.historial.barberiaId, bId), sql`${t.historial.accion} ~ 'transferencia de \\$[0-9,.]+ de la cita '`, ...enFechas(t.historial.creadoEn))),
    ]);
    const leidas = transf.flatMap((h) => {
      const m = h.accion.match(/transferencia de \$([\d,]+(?:\.\d{1,2})?) de la cita (\S+)/);
      return m ? [{ id: h.id, en: h.en, monto: Math.round(Number(m[1].replace(/,/g, "")) * 100), folio: m[2].replace(/[.,;]$/, "") }] : [];
    });
    const citas = leidas.length ? await db.select({ folio: t.citas.folio, cliente: t.citas.clienteNombre, inicio: t.citas.inicio, barbero: t.usuarios.nombre })
      .from(t.citas).innerJoin(t.usuarios, eq(t.usuarios.id, t.citas.barberoId))
      .where(and(eq(t.citas.barberiaId, bId), inArray(t.citas.folio, [...new Set(leidas.map((x) => x.folio))]))) : [];
    const b = f.buscar?.toLowerCase();
    return [
      ...linea.map((x) => ({ id: x.id, en: x.en!, dia: fechaLocal(x.en!, zona), monto: x.monto, cliente: x.cliente, folio: x.folio, inicio: x.inicio, barbero: x.barbero,
        como: x.tarjeta ? `en línea con ${x.tarjeta}` : "en línea con tarjeta", reembolsado: x.estado === "reembolsado" })),
      ...leidas.flatMap((x) => {
        const c = citas.find((y) => y.folio === x.folio);
        if (!c || (b && !c.cliente.toLowerCase().includes(b) && !x.folio.toLowerCase().includes(b))) return [];
        return [{ id: String(x.id), en: x.en, dia: fechaLocal(x.en, zona), monto: x.monto, cliente: c.cliente, folio: x.folio, inicio: c.inicio, barbero: c.barbero, como: "por transferencia", reembolsado: false }];
      }),
    ];
  }
  const porDia = new Map<string, number>();
  const sumar = (d: string, n: number) => { if (d) porDia.set(d, (porDia.get(d) ?? 0) + n); };
  for (const [d, n] of diasV) sumar(d, n);
  // La caja abierta todavía no es un corte: no se cuenta como renglón (si no, un día sin nada que mostrar ocuparía una página).
  for (const c of turnos) if (c.cerradoEn) sumar(c.fechaOperativa, 1);
  for (const x of [...diasG, ...diasP, ...diasM, ...diasT]) sumar(x.d, x.n);
  // Pagos al reservar: con tarjeta en línea y transferencias ya confirmadas. Son pocos: se traen todos los del filtro (con una persona elegida no salen).
  const anticipos = verAnticipos && ver("anticipos") ? await anticiposDe() : [];
  for (const a of anticipos) sumar(a.dia, 1);
  // Los depósitos a la dueña son renglones propios de Movimientos (también los anulados).
  if (verCaja && ver("caja") && !f.buscar) for (const x of await db.select(porFila(local(t.negocioDuena.creadoEn))).from(t.negocioDuena)
    .where(and(eq(t.negocioDuena.barberiaId, bId), inArray(t.negocioDuena.tipo, ["deposito", "saldado"]), ...enFechas(t.negocioDuena.creadoEn))).groupBy(sql`1`)) sumar(x.d, x.n);
  const todosDias = [...porDia.keys()].sort().reverse();
  const totalFilas = [...porDia.values()].reduce((a, n) => a + n, 0);
  // Páginas por días completos: cada página lleva al menos 2 días, y se le suman más días mientras quepan en 10 filas (15 en el teléfono).
  const movil = await esMovil();
  const LIMITE = movil ? 15 : 10;
  type Grupo = { dias: string[]; parte?: { desde: number; hasta: number } };
  const grupos: Grupo[] = [];
  for (const d of todosDias) {
    const n = porDia.get(d) ?? 0;
    const ultimo = grupos[grupos.length - 1];
    const lleva = ultimo ? ultimo.dias.reduce((a, x) => a + (porDia.get(x) ?? 0), 0) : 0;
    if (ultimo && (ultimo.dias.length < 2 || lleva + n <= LIMITE)) ultimo.dias.push(d); else grupos.push({ dias: [d] });
  }
  const paginas = Math.max(1, grupos.length);
  // Al llegar con ?corte=<id> (desde un aviso), se abre la página donde está ese corte.
  const pedido = q.corte ? turnos.find((c) => c.id === q.corte) : undefined;
  const paginaPedida = pedido ? grupos.findIndex((g) => g.dias.includes(pedido.fechaOperativa)) + 1 : 0;
  const pagina = Math.min(paginaPedida || f.pagina, paginas);
  const grupo = grupos[pagina - 1];
  const dias = grupo?.dias ?? [];
  const pd = dias.length ? dias[dias.length - 1] : null, ph = dias.length ? dias[0] : null;
  // Un día más hacia adelante: lo que se entregó al cerrar después de medianoche pertenece al día anterior.
  const phMas = ph ? sumarDias(ph, 1) : null;
  const enPagina = (col: unknown): SQL[] => (pd && phMas ? [sql`(${col} at time zone ${zona})::date between ${pd}::date and ${phMas}::date`] : [sql`false`]);

  const quien = alias(t.usuarios, "quien");
  const cancelo = alias(t.usuarios, "cancelo");
  const turnosPagina = turnos.filter((c) => dias.includes(c.fechaOperativa));
  const [ventas, cortes, gastos, pagos, movsCaja, propTrans, turno, metodos] = await Promise.all([
    diasV.length && pd && ph ? ventasEntre(bId, pd, ph, { zona, condiciones: condV }).then((r) => r.ventas) : [],
    armarCortes(bId, turnosPagina, { zona, hoy, gente, folios, verEgresos, todos: turnos }),
    diasG.length && pd && ph ? db.select({ g: t.gastos, quien: quien.nombre, cancelo: cancelo.nombre }).from(t.gastos)
      .innerJoin(quien, eq(quien.id, t.gastos.usuarioId)).leftJoin(cancelo, eq(cancelo.id, t.gastos.canceladoPor))
      .where(and(...condGasto, gte(t.gastos.fecha, pd), lte(t.gastos.fecha, ph)))
      .orderBy(desc(t.gastos.creadoEn)) : [],
    diasP.length ? db.select({ p: t.pagosComision, nombre: t.usuarios.nombre }).from(t.pagosComision).innerJoin(t.usuarios, eq(t.usuarios.id, t.pagosComision.barberoId))
      .where(and(eq(t.pagosComision.barberiaId, bId), ...enPagina(t.pagosComision.creadoEn), ...(pagosDe ? [eq(t.pagosComision.barberoId, pagosDe)] : []), ...(texto ? [ilike(t.usuarios.nombre, texto)] : []))) : [],
    // Los movimientos se traen también para el filtro de pagos: con ellos se sabe en qué corte se entregó cada pago.
    (diasM.length || diasP.length) && pd && ph ? db.select({ id: t.movimientosCaja.id, turnoId: t.movimientosCaja.turnoId, dia: sql<string>`${diaCaja}`, tipo: t.movimientosCaja.tipo, monto: t.movimientosCaja.monto, concepto: t.movimientosCaja.concepto, creadoEn: t.movimientosCaja.creadoEn, quien: t.usuarios.nombre })
      .from(t.movimientosCaja).innerJoin(t.usuarios, eq(t.usuarios.id, t.movimientosCaja.usuarioId)).innerJoin(t.turnosCaja, eq(t.turnosCaja.id, t.movimientosCaja.turnoId))
      .where(and(...condMovBase, gte(t.turnosCaja.fechaOperativa, pd), lte(t.turnosCaja.fechaOperativa, ph))) : [],
    diasT.length ? db.select({ id: t.historial.id, creadoEn: t.historial.creadoEn, accion: t.historial.accion, detalle: t.historial.detalle }).from(t.historial)
      .where(and(eq(t.historial.barberiaId, bId), sql`${t.historial.detalle} ? 'propinaTransferencia'`, sinReabrir, ...enPagina(t.historial.creadoEn), ...(pagosDe ? [sql`${t.historial.detalle}->>'barberoId' = ${pagosDe}`] : []))) : [],
    cajaDe(s),
    s.puede("ventas.modificar") ? metodosActivos(bId) : Promise.resolve([]),
  ]);
  // Pagos de días anteriores a la página que se entregaron (o se dejaron pendientes) en un corte que sí está en la página:
  // sin ellos, un corte no mostraría a quién le pagó una comisión vieja.
  const pagosAntes = verCortes && ver("cortes") && verPagos && ver("equipo") && pd && turnosPagina.length
    ? await db.select({ p: t.pagosComision, nombre: t.usuarios.nombre }).from(t.pagosComision).innerJoin(t.usuarios, eq(t.usuarios.id, t.pagosComision.barberoId))
      .where(and(eq(t.pagosComision.barberiaId, bId), eq(t.pagosComision.tipo, "pago"), sql`${t.pagosComision.nota} like '%Pago automático%'`, sql`${t.pagosComision.nota} not like 'Por entregar de caja:%'`,
        sql`(${t.pagosComision.creadoEn} at time zone ${zona})::date between ${sumarDias(pd, -45)}::date and ${sumarDias(pd, -1)}::date`,
        ...(pagosDe ? [eq(t.pagosComision.barberoId, pagosDe)] : [])))
    : [];
  // Para saber en qué corte se entregó cada pago se miran también las salidas de caja y los cierres de días anteriores:
  // si no, un pago de ayer tomaría la salida o el renglón del cierre de hoy (mismo nombre y monto) y saldría dos veces aquí.
  const conPagos = pd && ph && (pagos.length > 0 || pagosAntes.length > 0);
  const [salidasAmplias, cierresAmplios] = conPagos ? await Promise.all([
    db.select({ id: t.movimientosCaja.id, turnoId: t.movimientosCaja.turnoId, dia: t.turnosCaja.fechaOperativa, monto: t.movimientosCaja.monto, concepto: t.movimientosCaja.concepto, creadoEn: t.movimientosCaja.creadoEn })
      .from(t.movimientosCaja).innerJoin(t.turnosCaja, eq(t.turnosCaja.id, t.movimientosCaja.turnoId))
      .where(and(eq(t.movimientosCaja.barberiaId, bId), eq(t.movimientosCaja.tipo, "retiro"), like(t.movimientosCaja.concepto, "Pago %"),
        gte(t.turnosCaja.fechaOperativa, sumarDias(pd!, -45)), lte(t.turnosCaja.fechaOperativa, phMas!)))
      .orderBy(asc(t.movimientosCaja.creadoEn)),
    db.select({ creadoEn: t.historial.creadoEn, detalle: t.historial.detalle }).from(t.historial)
      .where(and(eq(t.historial.barberiaId, bId), eq(t.historial.tipo, "caja"), sql`${t.historial.detalle} ? 'comisiones'`,
        sql`(${t.historial.creadoEn} at time zone ${zona})::date between ${sumarDias(pd!, -45)}::date and ${phMas}::date`))
      .orderBy(asc(t.historial.creadoEn)),
  ]) : [[], []];
  // Con un filtro de fechas o de búsqueda solo se ven algunos cortes; para asignar los pagos se usan todos.
  const cortesTodos = conPagos && (f.periodo || f.buscar) ? await turnosCerrados(bId, 100000) : turnos;
  // Pagos que siguen pendientes de entregar: se muestran siempre en la primera página, sean del día que sean,
  // para que nadie pierda de vista de cuándo es ese dinero.
  const pendientesTodos = verPagos && ver("equipo") && pagina === 1 && !f.periodo
    ? await db.select({ p: t.pagosComision, nombre: t.usuarios.nombre }).from(t.pagosComision).innerJoin(t.usuarios, eq(t.usuarios.id, t.pagosComision.barberoId))
      .where(and(eq(t.pagosComision.barberiaId, bId), eq(t.pagosComision.tipo, "pago"), sql`${t.pagosComision.nota} like 'Por entregar de caja:%'`, sql`${t.pagosComision.monto} > 0`,
        ...(pagosDe ? [eq(t.pagosComision.barberoId, pagosDe)] : []), ...(texto ? [ilike(t.usuarios.nombre, texto)] : [])))
    : [];
  const comps = gastos.length ? await db.select({ id: t.comprobantes.id, gastoId: t.comprobantes.gastoId, nombre: t.comprobantes.nombre }).from(t.comprobantes)
    .where(and(eq(t.comprobantes.barberiaId, bId), inArray(t.comprobantes.gastoId, gastos.map((x) => x.g.id)))) : [];
  const stripeDe = ventas.length ? await verificadosDe(ventas.map((v) => v.id)) : new Map();

  // Ventas, con lo mismo que tenía la pantalla de Ventas: detalle, pago confirmado, cancelar, anular o modificar.
  const puedeCancelar = s.puede("ventas.cancelar");
  const puedeModificar = s.puede("ventas.modificar");
  const ahora = Date.now();
  const opcionesVenta = puedeModificar ? { equipo: equipo.map((e) => ({ id: e.id, nombre: e.nombre })), metodos: metodos.map((m) => ({ id: m.id, nombre: m.nombre })) } : undefined;
  const monto = (v: (typeof ventas)[number]) => (persona ? v.conceptos.filter((c) => c.barberoId === persona).reduce((a, c) => a + c.precioCobrado, 0) : v.total);
  const propios = (v: (typeof ventas)[number]) => (persona ? v.conceptos.filter((c) => c.barberoId === persona) : v.conceptos);
  const filaVenta = (v: (typeof ventas)[number]): FilaVenta => ({
    id: v.id, folio: v.folio, hora: horaCorta(v.creadoEn, zona), monto: monto(v), cancelada: v.estado === "cancelada",
    servicios: propios(v).map((c) => c.nombre).join(", "),
    quien: [...new Set(propios(v).map((c) => c.barbero.split(" ")[0]))].join(", "),
    stripe: (() => {
      const st = stripeDe.get(v.id);
      return st ? { reembolsado: st.estado === "reembolsado", tarjeta: st.tarjeta, referencia: st.referencia, confirmado: st.pagadoEn ? `${fechaLarga(fechaLocal(st.pagadoEn, zona))}, ${horaCorta(st.pagadoEn, zona)}` : "Sí" } : undefined;
    })(),
    detalle: [
      ["Servicios", propios(v).map((c) => `${c.nombre} con ${c.barbero.split(" ")[0]}, ${$(c.precioCobrado)}`).join("; ")],
      ...(v.conceptos.some((c) => c.descuento) ? [["Descuento", v.conceptos.filter((c) => c.descuento).map((c) => `${$(c.descuento)} en ${c.nombre}`).join("; ")] as [string, string]] : []),
      ...(v.propinas.length ? [["Propina", v.propinas.map((x) => `${$(x.monto)}${x.esEfectivo ? " en efectivo" : " con tarjeta o transferencia"}`).join(" y ")] as [string, string]] : []),
      ["Pago", v.pagos.map((pg) => `${pg.metodo} ${$(pg.monto)}`).join(" y ") || "Sin pago"],
      ["Registró", v.registradaPor.split(" ")[0]],
      ...(v.estado === "cancelada" ? [["Cancelada", v.motivoCancelacion ?? ""] as [string, string]] : []),
    ],
    accion: puedeCancelar && v.estado === "pagada" ? { tipo: "cancelar" }
      : !verTodas && v.estado === "pagada" && v.registradaPorId === s.usuario.id && turno?.id === v.turnoId && ahora < v.creadoEn.getTime() + MINUTOS_CORRECCION * 60000
        ? { tipo: "anular", hasta: horaCorta(new Date(v.creadoEn.getTime() + MINUTOS_CORRECCION * 60000), zona) } : undefined,
    edicion: puedeModificar && v.estado === "pagada" ? {
      conceptos: v.conceptos.map((c) => ({ id: c.id, nombre: c.nombre, barberoId: c.barberoId, precio: c.precioCobrado })),
      pagos: v.pagos.filter((pg) => pg.metodoId).map((pg) => ({ metodoId: pg.metodoId!, monto: pg.monto })),
    } : undefined,
  });

  // Todo lo de la página, cada cosa con su día. Lo que se entregó al cerrar la caja va con su corte.
  const items: (ItemHistorial & { dia: string })[] = [];
  const cortePorTurno = new Map(turnosPagina.map((c) => [c.id, c]));
  for (const v of ventas) items.push({ k: "venta", dia: v.fecha, t: v.creadoEn.getTime(), f: filaVenta(v) });
  for (const c of cortes) {
    // Un corte vacío anulado ya no sale entre los movimientos; en "Cortes de caja" se ve tachado.
    if (c.anulado && tipo !== "cortes") continue;
    const tc = cortePorTurno.get(c.id)!;
    items.push({ k: "corte", dia: tc.fechaOperativa, t: tc.cerradoEn!.getTime(), c, ver: verCorte });
  }
  // No suman al total del día: al cobrar la cita, lo que ya se pagó se descuenta de lo que falta y la venta lleva el total.
  for (const a of anticipos) if (dias.includes(a.dia)) items.push({ k: "mov", dia: a.dia, t: a.en.getTime(), m: {
    id: `a${a.id}`, tipo: "anticipo", titulo: `Pago al reservar de ${a.cliente}`, sub: `Cita ${a.folio}, ${a.como}`, monto: a.monto, hora: horaCorta(a.en, zona), cancelado: a.reembolsado,
    detalle: [
      ["Cita", `${a.folio}${a.barbero ? ` con ${a.barbero.split(" ")[0]}` : ""}${a.inicio ? `, ${fechaLarga(fechaLocal(a.inicio, zona)).replace(/^./, (x) => x.toLowerCase())} a las ${horaCorta(a.inicio, zona)}` : ""}`],
      ["Se pagó", a.como.replace(/^./, (x) => x.toUpperCase())],
      [a.reembolsado ? "Reembolsado" : "Al cobrar", a.reembolsado ? "Se le devolvió al cliente" : "Se descuenta de lo que falta por pagar; la venta lleva el total"],
    ],
  } });
  for (const { g, quien: qn, cancelo: cn } of gastos) {
    const comp = comps.find((c) => c.gastoId === g.id);
    const deCaja = !!g.turnoId;
    const det: [string, string][] = [
      ["Registró", `${qn.split(" ")[0]}, ${horaCorta(g.creadoEn, zona)}`],
      ["Se pagó", g.metodo === "efectivo" ? (deCaja ? "En efectivo, de la caja" : "En efectivo, fuera de la caja") : `Con ${METODO[g.metodo] ?? g.metodo}`],
      ...(g.descripcion ? [["Descripción", g.descripcion] as [string, string]] : []),
      ...(g.canceladoEn ? [["Cancelado", `${cn?.split(" ")[0] ?? ""}: ${g.motivoCancelacion ?? ""}`] as [string, string]] : []),
    ];
    const cerrado = deCaja && g.turnoId !== turno?.id;
    items.push({ k: "mov", dia: g.fecha, t: g.creadoEn.getTime(), m: {
      id: `g${g.id}`, tipo: deCaja ? "gasto" : "egreso", titulo: g.concepto, sub: [g.categoria, deCaja ? "pagado con la caja" : METODO[g.metodo]].filter(Boolean).join(", "), monto: -g.monto, hora: horaCorta(g.creadoEn, zona),
      cancelado: !!g.canceladoEn, detalle: det, comprobante: comp ? { id: comp.id, nombre: comp.nombre } : undefined,
      egreso: { id: g.id, concepto: g.concepto, categoria: g.categoria, metodo: g.metodo, monto: g.monto, cancelado: !!g.canceladoEn, puedeCancelar: s.puede("gastos.cancelar") && !g.canceladoEn && !cerrado, detalle: det },
    } });
  }
  // Cada pago en efectivo dejó una salida en la caja ("Pago a Ana"): con ella se sabe en qué corte se entregó.
  const salidasPago = salidasAmplias.filter((m) => esPagoEquipo(m.concepto));
  const usadas = new Set<string>();
  // Cortes del más viejo al más nuevo: la comisión automática se decide (caja, transferencia o mañana) en el primer corte después de liquidarse.
  const cortesAsc = [...turnos].filter((c) => c.cerradoEn).sort((a, b) => a.cerradoEn!.getTime() - b.cerradoEn!.getTime());
  const corteDespuesDe = (d: Date) => cortesAsc.find((c) => c.cerradoEn!.getTime() > d.getTime());
  const ultimoCorte = cortesAsc[cortesAsc.length - 1];
  const todosAsc = cortesTodos === turnos ? cortesAsc : [...cortesTodos].filter((c) => c.cerradoEn).sort((a, b) => a.cerradoEn!.getTime() - b.cerradoEn!.getTime());
  // El corte de cada cierre anotado y sus renglones ("Ana $1,250 por transferencia"). Cada renglón se usa para un solo pago.
  const renglones = cierresAmplios.flatMap((h, k) => {
    const c = todosAsc.reduce<{ c?: (typeof todosAsc)[number]; d: number }>((m, x) => {
      const d = Math.abs(x.cerradoEn!.getTime() - h.creadoEn.getTime());
      return d < m.d ? { c: x, d } : m;
    }, { d: 5 * 60000 }).c;
    if (!c) return [];
    return [...String((h.detalle as { comisiones?: string }).comisiones ?? "").matchAll(/([^,]+?) \$([\d,]+(?:\.\d{1,2})?) (de la caja|por transferencia)/g)]
      .map((m, n) => ({ k: `${k}-${n}`, corte: c.id, dia: c.fechaOperativa, nombre: m[1].trim(), monto: Math.round(Number(m[2].replace(/,/g, "")) * 100), como: m[3] }));
  });
  const renglonUsado = new Set<string>();
  // Pagos cuyo corte se supo por su salida de caja o por lo anotado en el cierre (no por cercanía de fechas).
  const seguro = new Set<string>();
  // Cada pago se resuelve una sola vez, del más viejo al más nuevo: toma la primera salida (o renglón del cierre) de su día en adelante
  // que nadie más tomó. Así el pago de ayer se queda en el corte de ayer y no se repite en el de hoy.
  const corteDePago = new Map<string, string | undefined>();
  const buscarCorteDePago = (p: (typeof pagos)[number]["p"], nombre: string) => {
    if (p.tipo !== "pago") return undefined;
    // Pagado con el dinero del negocio: no salió de ninguna caja ni de ningún corte.
    if (p.nota.startsWith(`${DINERO_NEGOCIO}:`)) return undefined;
    const primero = nombre.split(" ")[0], desde = fechaLocal(p.creadoEn, zona);
    if (/^Efectivo de caja/.test(p.nota)) {
      const m = salidasPago.find((x) => !usadas.has(x.id) && x.monto === p.monto && x.concepto.endsWith(` ${primero}`) && x.dia >= desde);
      if (m) { usadas.add(m.id); seguro.add(p.id); return m.turnoId ?? undefined; }
    }
    // Comisión entregada en un corte (por transferencia o en efectivo): el cierre guardó "Ana $1,250 por transferencia".
    if (!p.nota.startsWith("Por entregar de caja")) {
      // Mismo nombre, monto y forma: un pago por transferencia no se pone en el renglón de un pago de la caja aunque sea del mismo monto.
      const como = /^Transferencia/i.test(p.nota) ? "por transferencia" : /^Efectivo de caja/i.test(p.nota) ? "de la caja" : "";
      const r = renglones.find((x) => !renglonUsado.has(x.k) && x.nombre === primero && x.monto === p.monto && x.dia >= desde && (!como || x.como === como));
      if (r) { renglonUsado.add(r.k); seguro.add(p.id); return r.corte; }
      if (/Pago automático/.test(p.nota)) return corteDespuesDe(p.creadoEn)?.id;
    }
    return undefined;
  };
  for (const { p, nombre } of [...pagosAntes, ...pagos].sort((a, b) => a.p.creadoEn.getTime() - b.p.creadoEn.getTime()))
    if (!corteDePago.has(p.id)) corteDePago.set(p.id, buscarCorteDePago(p, nombre));
  const turnoDePago = (p: (typeof pagos)[number]["p"], nombre: string) => {
    if (!corteDePago.has(p.id)) corteDePago.set(p.id, buscarCorteDePago(p, nombre));
    return corteDePago.get(p.id);
  };
  const diasCortos = (t: string) => t.replace(/^(de|del)\s+/i, "").replace(/ de ([a-záéíóú]+)/gi, (_, m: string) => ` ${({ enero: "ene", febrero: "feb", marzo: "mar", abril: "abr", mayo: "may", junio: "jun", julio: "jul", agosto: "ago", septiembre: "sep", octubre: "oct", noviembre: "nov", diciembre: "dic" } as Record<string, string>)[m.toLowerCase()] ?? m}`).replace(/(\d+) (\w+) al (\d+) \2\b/, "$1 al $3 $2");
  const DE_QUE = (nota: string) => nota.slice(nota.indexOf(":") + 1).replace(/^\s*Pago automático\s*/, "").replace(/\s*\(entregado en el corte\)\s*$/, "").trim();
  const filaPago = (p: (typeof pagos)[number]["p"], nombre: string, extra: { corte?: string; pend?: boolean } = {}): ItemHistorial & { dia: string } => {
    const renta = p.tipo === "renta";
    const pendiente = !renta && p.monto > 0 && p.nota.startsWith("Por entregar de caja");
    // De dónde viene un pago pendiente: de qué días es la comisión y en qué corte se dejó para después.
    const origen = pendiente ? origenDe(p) : undefined;
    const deCuando = DE_QUE(p.nota);
    // Corto para que quepa en la fila: "10 al 15 nov", "13 nov".
    const MES: Record<string, string> = { enero: "ene", febrero: "feb", marzo: "mar", abril: "abr", mayo: "may", junio: "jun", julio: "jul", agosto: "ago", septiembre: "sep", octubre: "oct", noviembre: "nov", diciembre: "dic" };
    const corto = deCuando.replace(/^(de|del)\s+/, "").replace(/ de (\w+)/g, (_, m: string) => ` ${MES[m.toLowerCase()] ?? m}`).replace(/^(\d+) (\w+) al (\d+) \2\b/, "$1 al $3 $2");
    const folioOrigen = origen ? folios.get(origen.id) ?? "" : "";
    const subPend = `Comisión ${corto || "de días anteriores"}. ${origen ? `Quedó en el corte ${folioOrigen}` : "Va en el próximo corte"}`;
    return { k: "mov" as const, dia: fechaLocal(p.creadoEn, zona), t: p.creadoEn.getTime(), ...extra, m: {
      id: `p${p.id}`, tipo: (renta ? "renta" : "pago") as "renta" | "pago", titulo: renta ? `Renta de silla de ${nombre.split(" ")[0]}` : `Pago a ${nombre.split(" ")[0]}`,
      pendiente,
      sub: pendiente ? subPend : (p.nota.split(":")[0] || (renta ? "Ingreso" : "Pago al equipo")).replace(/^Efectivo de caja$/, "En efectivo, de la caja").replace(/^Transferencia$/, "Por transferencia").replace(new RegExp(`^${DINERO_NEGOCIO}$`), "Con dinero del fondo"),
      monto: renta ? p.monto : -p.monto, hora: horaCorta(p.creadoEn, zona), cancelado: p.monto === 0,
      detalle: [["Hora", horaCorta(p.creadoEn, zona)] as [string, string], ...(pendiente ? [["Estado", origen ? `Pendiente de entregar. Quedó así en el corte ${folioOrigen} del ${fechaLarga(origen.fechaOperativa).replace(/^./, (x) => x.toLowerCase())}` : "Pendiente de entregar en el próximo corte"] as [string, string]] : []), ...(p.nota ? [["Nota", p.nota.replace(new RegExp(`^${DINERO_NEGOCIO}:`), "Dinero del fondo:")] as [string, string]] : [])],
    } };
  };
  // Pendientes: si se dejaron en el último corte, van debajo de ese corte; si no, arriba de todo (o al inicio de hoy si hoy no hay corte).
  const pendIds = new Set(pendientesTodos.map((x) => x.p.id));
  const fijos: (ItemHistorial & { dia: string })[] = [];
  // Con los cortes a la vista, lo pendiente va en el desglose de cada corte (en chico, con su ícono), no como renglón suelto:
  // en el corte donde se quedó ("para el próximo corte") y en cada corte siguiente mientras no se pagó ("desde el corte C-…").
  // Los cierres nuevos lo dejan anotado; para los de antes se reconstruye con la fecha de la comisión y el corte donde se pagó.
  const enCortes = verCortes && ver("cortes");
  // Lo que el cierre dejó anotado manda: si un corte ya trae los pendientes de una persona, no se le agregan otros reconstruidos
  // (por ejemplo, la parte que se pagó al día siguiente de una comisión que se quedó completa).
  const anotado = new Set(cortes.flatMap((c) => (c.fueraCaja ?? []).filter((y) => y.como === "para el próximo corte").map((y) => `${c.id}|${y.nombre}`)));
  // El corte donde se quedó: el primero que cerró después de liquidarse y que ya es del día en que termina el periodo de la comisión.
  const origenDe = (p: (typeof pagos)[number]["p"]) => cortesAsc.find((c) => c.cerradoEn!.getTime() > p.creadoEn.getTime() && (!p.semana || c.fechaOperativa >= p.semana));
  const seguirPendiente = (p: (typeof pagos)[number]["p"], nombre: string, pagadoEn?: string) => {
    const origen = origenDe(p);
    if (!origen) return;
    const iO = cortesAsc.findIndex((x) => x.id === origen.id);
    const iH = pagadoEn ? cortesAsc.findIndex((x) => x.id === pagadoEn) : cortesAsc.length;
    if (iH <= iO) return; // se entregó en el mismo corte: nunca estuvo pendiente
    const nom = nombre.split(" ")[0], dias = diasCortos(DE_QUE(p.nota));
    for (let k = iO; k < iH; k++) {
      const c = cortes.find((x) => x.id === cortesAsc[k].id);
      if (!c) continue;
      if (anotado.has(`${c.id}|${nom}`)) continue;
      const lista = (c.fueraCaja ??= []);
      if (lista.some((y) => y.como === "para el próximo corte" && y.nombre === nom && y.monto === p.monto)) continue;
      lista.push({ nombre: nom, monto: p.monto, como: "para el próximo corte", dias, origen: origen.id });
    }
  };
  if (enCortes) for (const { p, nombre } of [...pagos, ...pagosAntes]) {
    // Comisiones que ya se pagaron: estuvieron pendientes en los cortes entre el día de la comisión y el corte donde se entregaron.
    if (p.tipo !== "pago" || p.monto <= 0 || p.nota.startsWith("Por entregar de caja") || !/Pago automático/.test(p.nota)) continue;
    const pagado = turnoDePago(p, nombre);
    if (pagado && seguro.has(p.id)) seguirPendiente(p, nombre, pagado);
  }
  for (const { p, nombre } of pendientesTodos) {
    const origen = origenDe(p);
    if (enCortes) { seguirPendiente(p, nombre); continue; }
    if (origen && origen.id === ultimoCorte?.id && turnosPagina.some((c) => c.id === origen.id)) items.push(filaPago(p, nombre, { corte: origen.id, pend: true }));
    else fijos.push(filaPago(p, nombre));
  }
  // El recorrido de cada pendiente: los cortes desde donde se quedó hasta este, con su día y hora. Cada uno abre ese corte.
  // Cada corte se cita por su día y su folio ("Lun 16 nov, corte C-000001").
  const etiquetaCorte = (t: (typeof cortesAsc)[number]) => `${diaCortoDe(t.fechaOperativa, hoy)}, corte ${folios.get(t.id) ?? horaCorta(t.cerradoEn!, zona)}`;
  if (enCortes) for (const c of cortes) {
    const iC = cortesAsc.findIndex((x) => x.id === c.id);
    if (iC < 0) continue;
    for (const e of c.fueraCaja ?? []) {
      if (e.como !== "para el próximo corte") continue;
      const iO = e.origen ? cortesAsc.findIndex((x) => x.id === e.origen) : -1;
      const desde = iO >= 0 && iO <= iC ? iO : iC;
      // Lo que estaba pendiente en cada corte (si se pagó una parte, en los cortes de antes era más).
      const montoEn = (id: string) => cortes.find((x) => x.id === id)?.fueraCaja?.find((y) => y.como === e.como && y.nombre === e.nombre && y.dias === e.dias)?.monto ?? e.monto;
      e.recorrido = cortesAsc.slice(desde, iC + 1).map((t, k) => ({ id: t.id, texto: etiquetaCorte(t), estado: k === 0 ? "quedó pendiente" : "sigue pendiente", monto: montoEn(t.id) }));
      // En el corte donde se quedó no se desglosa: solo se dice "para el próximo corte". El recorrido sale desde el corte siguiente.
      e.desdeTxt = desde < iC ? desdeElDia(cortesAsc[desde].fechaOperativa, hoy) : undefined;
      if (c.id === ultimoCorte?.id) e.final = "Se le paga en el próximo corte o por transferencia";
    }
  }
  // Lo del negocio para la dueña: en cada corte se ve todo lo que a esa hora seguía sin depositarse, con los cortes de donde viene.
  const duena = (enCortes && cortes.length) || (verCaja && ver("caja")) ? await cuentaDuena(bId) : null;
  const corteDe = (id: string | null) => (id ? cortesAsc.find((x) => x.id === id) : undefined);
  if (enCortes && duena?.partes.length) for (const c of cortes) {
    const tc = corteDe(c.id);
    if (!tc?.cerradoEn) continue;
    const iC = cortesAsc.indexOf(tc), fin = tc.cerradoEn.getTime();
    const hasta = (turnoId: string | null, t: Date) => { const k = turnoId ? cortesAsc.findIndex((x) => x.id === turnoId) : -1; return k >= 0 ? k <= iC : t.getTime() <= fin; };
    const vivas = duena.partes.filter((p) => hasta(p.turnoId, p.creadoEn))
      .map((p) => ({ p, monto: p.monto - p.depositos.filter((d) => d.creadoEn.getTime() <= fin).reduce((a, d) => a + d.monto, 0) })).filter((x) => x.monto > 0);
    if (!vivas.length) continue;
    // En el corte donde se acumuló no se desglosa; desde el corte siguiente, sí ("desde el lunes 16"), con cada corte citado.
    const k0 = cortesAsc.findIndex((x) => x.id === vivas[0].p.turnoId);
    const antes = k0 >= 0 ? k0 < iC : vivas[0].p.creadoEn.getTime() < fin;
    c.negocioRes = [{
      tipo: "pendiente", monto: vivas.reduce((a, x) => a + x.monto, 0),
      desdeTxt: antes ? desdeElDia(k0 >= 0 ? cortesAsc[k0].fechaOperativa : fechaLocal(vivas[0].p.creadoEn, zona), hoy) : "",
      // Lo más reciente arriba.
      recorrido: vivas.map(({ p, monto }) => { const t = corteDe(p.turnoId); return { id: p.turnoId ?? "", texto: t ? etiquetaCorte(t) : diaCortoDe(fechaLocal(p.creadoEn, zona), hoy), estado: "quedó el depósito pendiente", monto }; }).reverse(),
    }];
  }
  // En el detalle de cada corte: lo de la dueña en los cortes recientes (pendiente o saldado y por qué) y lo que quedó pendiente al equipo.
  if (enCortes && cortes.length) {
    const inicioCuenta = duena?.partes[0]?.creadoEn.getTime();
    const cuando = (d: Date) => diaCortoDe(fechaLocal(d, zona), hoy).replace(/^./, (x) => x.toLowerCase());
    const primerNombre = (n: string) => n.split(" ")[0];
    // Pagos tomados del fondo: para decir quién tomó el dinero en lo pendiente de depositar.
    const delFondo = await db.select({ barberoId: t.pagosComision.barberoId, creadoEn: t.pagosComision.creadoEn }).from(t.pagosComision)
      .where(and(eq(t.pagosComision.barberiaId, bId), eq(t.pagosComision.tipo, "pago"), sql`${t.pagosComision.nota} like ${DINERO_NEGOCIO + ":%"}`));
    const porEntregar = await db.select({ id: t.pagosComision.barberoId, nota: t.pagosComision.nota }).from(t.pagosComision)
      .where(and(eq(t.pagosComision.barberiaId, bId), eq(t.pagosComision.tipo, "pago"), sql`${t.pagosComision.nota} like 'Por entregar de caja:%'`, sql`${t.pagosComision.monto} > 0`));
    const norm = (s: string) => diasCortos(s.replace(/^\s*Pago automático\s*/i, "")).replace(/[(),]/g, "").trim();
    const siguePend = porEntregar.map((x) => ({ nombre: (gente.find((g) => g.id === x.id)?.nombre ?? "").split(" ")[0], dias: norm(x.nota.slice(x.nota.indexOf(":") + 1)) }));
    for (const c of cortes) {
      const iC = cortesAsc.findIndex((x) => x.id === c.id);
      if (iC < 0) continue;
      if (duena && inicioCuenta) {
        c.historialNeg = cortesAsc.slice(Math.max(0, iC - 4), iC + 1).reverse().flatMap((tc) => {
          const parte = duena.partes.find((x) => x.turnoId === tc.id);
          const folio = folios.get(tc.id) ?? "";
          const dia = diaCortoDe(tc.fechaOperativa, hoy);
          if (!parte) return tc.cerradoEn && tc.cerradoEn.getTime() >= inicioCuenta - 60_000 ? [{ id: tc.id, dia, folio, monto: 0, pendiente: 0, nota: "Saldado, no quedó nada por depositar" }] : [];
          // "hoy" va sin "el" (depositado hoy); las demás fechas llevan "el" (depositado el vie 4 dic).
          const enCuando = (d: Date) => (cuando(d) === "hoy" ? "hoy" : `el ${cuando(d)}`);
          // Lo que lo bajó: depósitos, pagos al equipo con ese dinero o lo que Titular dio por saldado.
          const VERBO = { deposito: "depositado", pago_equipo: "pagado al equipo", saldado: "dado por saldado" } as const;
          const soloDep = parte.depositos.every((d) => d.tipo === "deposito");
          const deps = parte.depositos.map((d) => `${formatoDinero(d.monto)} ${soloDep ? "" : `${VERBO[d.tipo]} `}${enCuando(d.creadoEn)}`);
          const nota = parte.queda === 0 ? (soloDep ? `Saldado, depositado ${parte.depositos.length === 1 ? enCuando(parte.depositos[0].creadoEn) : deps.join(" y ")}` : `Saldado: ${deps.join(" y ")}`)
            : parte.queda < parte.monto ? (soloDep ? `Pendiente ${formatoDinero(parte.queda)}, se depositaron ${deps.join(" y ")}` : `Pendiente ${formatoDinero(parte.queda)}: ${deps.join(" y ")}`) : "Pendiente";
          return [{ id: tc.id, dia, folio, monto: parte.monto, pendiente: parte.queda, nota }];
        });
        c.faltaNeg = duena.partes.filter((x) => { const k = cortesAsc.findIndex((y) => y.id === x.turnoId); return k >= 0 ? k <= iC : true; }).reduce((a, x) => a + x.queda, 0);
        // Lo que falta depositar, día por día: lo que dejó cada corte y, abajo, lo que ya se bajó de esos días (depósitos o lo que se tomó del fondo).
        const vivas = duena.partes.filter((x) => { const k = cortesAsc.findIndex((y) => y.id === x.turnoId); return (k >= 0 ? k <= iC : true) && x.queda > 0; });
        const bajas = new Map<string, { tipo: string; monto: number; creadoEn: Date }>();
        for (const x of vivas) for (const d of x.depositos) { const b = bajas.get(d.id); if (b) b.monto += d.monto; else bajas.set(d.id, { tipo: d.tipo, monto: d.monto, creadoEn: d.creadoEn }); }
        const quienFondo = (d: Date) => primerNombre(gente.find((g) => g.id === delFondo.find((y) => Math.abs(y.creadoEn.getTime() - d.getTime()) < 2000)?.barberoId)?.nombre ?? "");
        c.negLineas = [
          ...vivas.map((x) => { const tc = corteDe(x.turnoId); return { t: diaCortoDe(tc ? tc.fechaOperativa : fechaLocal(x.creadoEn, zona), hoy), v: x.monto }; }),
          ...[...bajas.values()].sort((a, b) => a.creadoEn.getTime() - b.creadoEn.getTime()).map((b) => {
            // El día va abajo, en chico, para que el renglón no se corte.
            const dia = cuando(b.creadoEn).replace(/^./, (x) => x.toUpperCase());
            const n = b.tipo === "pago_equipo" ? quienFondo(b.creadoEn) : "";
            return { t: b.tipo === "deposito" ? "Menos lo depositado" : b.tipo === "pago_equipo" ? `Menos lo que tomó ${n || "el equipo"} del fondo` : "Menos lo dado por saldado", s: dia, v: -b.monto };
          }),
        ];
      }
      c.historialEq = (c.fueraCaja ?? []).map((y) => {
        if (y.como === "por transferencia") return { nombre: y.nombre, monto: y.monto, dias: y.dias, saldado: true, nota: "Por transferencia" };
        const sigue = siguePend.some((x) => x.nombre === y.nombre && (!y.dias || !x.dias || x.dias === y.dias));
        // Si se anuló o se ajustó después, el detalle ya lo muestra con su monto nuevo en "Correcciones después del corte": aquí no se dice que se le pagó.
        const corregido = (c.correcciones ?? []).some((x) => (x.cambios ?? []).some((z) => z.que === `Pendiente de ${y.nombre}`));
        return { nombre: y.nombre, monto: y.monto, dias: y.dias, saldado: !sigue, nota: sigue ? (corregido ? "Pendiente, corregido después del corte" : "Pendiente") : corregido ? "Saldado, corregido después del corte" : "Saldado, ya se le pagó" };
      });
    }
  }
  // Depósitos con el monto corregido: el original (anulado) no se repite y el nuevo dice que se corrigió, antes cuánto, quién, cuándo y por qué.
  type DepCorr = { original: string; nuevo: string; antes: number; ahora: number; motivo: string };
  const corrDep = verCaja && ver("caja") && duena ? (await db.select({ detalle: t.historial.detalle, creadoEn: t.historial.creadoEn, usuarioId: t.historial.usuarioId }).from(t.historial)
    .where(and(eq(t.historial.barberiaId, bId), sql`${t.historial.detalle} ? 'depositoCorregido'`)))
    .map((x) => ({ ...(x.detalle as { depositoCorregido: DepCorr }).depositoCorregido, creadoEn: x.creadoEn, usuarioId: x.usuarioId })) : [];
  // Depósitos anulados por error que se volvieron a contar: el anulado no se repite y el nuevo dice quién lo anuló y quién lo volvió a contar.
  type DepRest = { original: string; nuevo: string; motivo: string };
  const restDep = verCaja && ver("caja") && duena ? (await db.select({ detalle: t.historial.detalle, creadoEn: t.historial.creadoEn, usuarioId: t.historial.usuarioId }).from(t.historial)
    .where(and(eq(t.historial.barberiaId, bId), sql`${t.historial.detalle} ? 'depositoRestaurado'`)))
    .map((x) => ({ ...(x.detalle as { depositoRestaurado: DepRest }).depositoRestaurado, creadoEn: x.creadoEn, usuarioId: x.usuarioId })) : [];
  const corregidos = new Set([...corrDep.map((x) => x.original), ...restDep.map((x) => x.original)]);
  const raizDe = (id: string): string => { const c = corrDep.find((x) => x.nuevo === id); return c ? raizDe(c.original) : id; };
  // Cada depósito a la dueña es un renglón propio con los cortes que cubre.
  // Lo que Titular dio por saldado, con su motivo (se guarda en el historial).
  const saldados = verCaja && ver("caja") && duena && [...duena.depositos, ...duena.anulados].some((d) => d.tipo === "saldado")
    ? new Map((await db.select({ detalle: t.historial.detalle }).from(t.historial).where(and(eq(t.historial.barberiaId, bId), sql`${t.historial.detalle} ? 'negocioSaldado'`)))
      .map((x) => { const n = (x.detalle as { negocioSaldado: { id: string; motivo: string } }).negocioSaldado; return [n.id, n.motivo] as const; })) : new Map<string, string>();
  if (verCaja && ver("caja") && duena) for (const d of duena.depositos) {
    // Un pago al equipo con el dinero del negocio ya sale como "Pago a…"; aquí no se repite.
    if (d.tipo === "pago_equipo") continue;
    const dia = fechaLocal(d.creadoEn, zona);
    if (!dias.includes(dia) || f.buscar) continue;
    const cub = d.cubre.map((x) => ({ ...x, t: corteDe(x.turnoId) }));
    const fechas = cub.map((x) => x.t?.fechaOperativa).filter((x): x is string => !!x).sort();
    const largo = (x: string) => fechaLarga(x).split(" de ")[0].toLowerCase();
    const sub = fechas.length ? `${fechas[0] === fechas[fechas.length - 1] ? `Del ${largo(fechas[0])}` : `Del ${largo(fechas[0])} al ${largo(fechas[fechas.length - 1])}`}, ${cub.length} ${cub.length === 1 ? "corte" : "cortes"}` : "Lo pendiente del negocio";
    const quien = gente.find((g) => g.id === d.usuarioId)?.nombre.split(" ")[0] ?? "";
    // Lo que seguía pendiente justo después de este depósito: lo acumulado hasta ese momento menos lo depositado hasta ese momento.
    const hastaDep = d.creadoEn.getTime();
    const quedan = duena.partes.filter((p) => p.creadoEn.getTime() <= hastaDep)
      .map((p) => ({ t: corteDe(p.turnoId), monto: p.monto - p.depositos.filter((x) => x.creadoEn.getTime() <= hastaDep).reduce((a, x) => a + x.monto, 0) }))
      .filter((x) => x.monto > 0);
    if (d.tipo === "saldado") {
      const motivo = saldados.get(d.id) ?? "";
      items.push({ k: "mov", dia, t: d.creadoEn.getTime(), m: {
        id: `d${d.id}`, tipo: "deposito", titulo: "Dado por saldado", hora: horaCorta(d.creadoEn, zona), sub: motivo || sub, monto: -d.monto,
        detalle: [...[...cub].reverse().map((x) => [x.t ? etiquetaCorte(x.t) : "Corte", formatoDinero(x.monto)] as [string, string]),
          ["Pendiente", formatoDinero(quedan.reduce((a, x) => a + x.monto, 0))],
          ...(motivo ? [["Motivo", motivo] as [string, string]] : []),
          ["Lo hizo", `${quien}${quien ? ", " : ""}${horaCorta(d.creadoEn, zona)}. No llegó dinero al banco`]],
        saldado: d.id,
      } });
      continue;
    }
    const corr = corrDep.find((x) => x.nuevo === d.id);
    const rest = restDep.find((x) => x.nuevo === d.id);
    const orig = rest ? duena.anulados.find((x) => x.id === rest.original) : undefined;
    const raiz = corr ? duena.anulados.find((x) => x.id === raizDe(d.id)) : orig;
    const corrigio = corr ? gente.find((g) => g.id === corr.usuarioId)?.nombre.split(" ")[0] ?? "" : "";
    const nombreDe = (id: string | null | undefined) => gente.find((g) => g.id === id)?.nombre.split(" ")[0] ?? "";
    const cuandoDe = (x: Date) => `${diaCortoDe(fechaLocal(x, zona), hoy)} ${horaCorta(x, zona)}`;
    items.push({ k: "mov", dia, t: d.creadoEn.getTime(), m: {
      id: `d${d.id}`, tipo: "deposito", titulo: "Depósito al negocio", hora: horaCorta(d.creadoEn, zona), sub: corr ? `Corregido, antes ${formatoDinero(corr.antes)}. ${sub}` : rest ? `Anulación deshecha. ${sub}` : sub, monto: -d.monto,
      // Lo que cubrió (lo más reciente arriba), lo que quedó pendiente después de este depósito y de qué cortes es.
      detalle: [...[...cub].reverse().map((x) => [x.t ? etiquetaCorte(x.t) : "Corte", formatoDinero(x.monto)] as [string, string]),
        ["Pendiente", formatoDinero(quedan.reduce((a, x) => a + x.monto, 0))],
        ...[...quedan].reverse().map((x) => ["Sigue pendiente", `${x.t ? etiquetaCorte(x.t) : "Un corte"}, ${formatoDinero(x.monto)}`] as [string, string]),
        ["Registró", `${quien}${quien ? ", " : ""}${horaCorta(d.creadoEn, zona)}`],
        ...(corr ? [["Corrigió", `${corrigio}${corrigio ? ", " : ""}${diaCortoDe(fechaLocal(corr.creadoEn, zona), hoy)} ${horaCorta(corr.creadoEn, zona)}. Antes ${formatoDinero(corr.antes)}`], ["Motivo", corr.motivo]] as [string, string][] : []),
        ...(rest ? [...(orig?.anuladoEn ? [["Anuló", `${nombreDe(orig.anuladoPor)}, ${cuandoDe(orig.anuladoEn)}`]] : []), ["Deshizo la anulación", `${nombreDe(rest.usuarioId)}, ${cuandoDe(rest.creadoEn)}`], ["Motivo", rest.motivo]] as [string, string][] : [])],
      comprobante: d.comprobanteNombre ? { id: d.id, nombre: d.comprobanteNombre, url: `/api/deposito/${d.id}` }
        : raiz?.comprobanteNombre ? { id: raiz.id, nombre: raiz.comprobanteNombre, url: `/api/deposito/${raiz.id}` } : undefined,
      deposito: d.id,
    } });
  }
  // Los depósitos anulados se siguen viendo, tachados, con quién los anuló.
  if (verCaja && ver("caja") && duena) for (const d of duena.anulados) {
    if (corregidos.has(d.id)) continue;
    const dia = fechaLocal(d.creadoEn, zona);
    if (!dias.includes(dia) || f.buscar) continue;
    const quien = gente.find((g) => g.id === d.usuarioId)?.nombre.split(" ")[0] ?? "";
    const anulo = gente.find((g) => g.id === d.anuladoPor)?.nombre.split(" ")[0] ?? "";
    items.push({ k: "mov", dia, t: d.creadoEn.getTime(), m: {
      id: `d${d.id}`, tipo: "deposito", titulo: d.tipo === "saldado" ? "Dado por saldado" : "Depósito al negocio", hora: horaCorta(d.creadoEn, zona), sub: `Anulado${anulo ? ` por ${anulo}` : ""}. No cuenta`, monto: -d.monto, cancelado: true,
      detalle: [["Registró", `${quien}${quien ? ", " : ""}${horaCorta(d.creadoEn, zona)}`], ["Anuló", `${anulo}${anulo && d.anuladoEn ? ", " : ""}${d.anuladoEn ? horaCorta(d.anuladoEn, zona) : ""}`]],
      comprobante: d.comprobanteNombre ? { id: d.id, nombre: d.comprobanteNombre, url: `/api/deposito/${d.id}` } : undefined,
      // Un depósito anulado por error se puede volver a contar (lo que se dio por saldado no).
      restaurar: d.tipo === "deposito" ? d.id : undefined,
    } });
  }
  for (const { p, nombre } of pagos) {
    if (pendIds.has(p.id)) continue;
    // Los pendientes no se repiten en su día: salen arriba, en la primera página.
    if (p.tipo === "pago" && p.monto > 0 && p.nota.startsWith("Por entregar de caja") && (enCortes || (!f.periodo && verPagos && ver("equipo")))) continue;
    items.push(filaPago(p, nombre, { corte: turnoDePago(p, nombre) }));
  }
  // Los de días anteriores solo salen si se entregaron en un corte de esta página, debajo de ese corte.
  for (const { p, nombre } of pagosAntes) {
    const corte = turnoDePago(p, nombre);
    if (corte && seguro.has(p.id) && turnosPagina.some((c) => c.id === corte)) items.push(filaPago(p, nombre, { corte }));
  }
  // Lo que entró o salió de la caja sin ser venta ni gasto. Los pagos al equipo ya aparecen como pago; aquí no se repiten.
  // Lo acumulado para la dueña no sale como renglón: va en el desglose de su corte.
  if (verCaja && ver("caja")) for (const c of movsCaja.filter((x) => !esPagoEquipo(x.concepto) && !esPagoAnulado(x.concepto) && !esAcumulado(x.concepto) && !esDepositoCaja(x.concepto) && !esDepositoCajaAnulado(x.concepto) && (!f.buscar || x.concepto.toLowerCase().includes(f.buscar.toLowerCase())))) {
    const sale = c.tipo === "retiro", propina = esPropinaEntregada(c.concepto);
    items.push({ k: "mov", dia: c.dia, t: c.creadoEn.getTime(), corte: propina ? c.turnoId : undefined, m: {
      id: `c${c.id}`, tipo: propina ? "propina" : "caja", titulo: c.concepto, hora: horaCorta(c.creadoEn, zona),
      sub: propina ? "Es de quien hizo el servicio" : esLlevoDuena(c.concepto) ? "Cuenta como lo del negocio. No es un gasto" : sale ? "Se sacó de la caja. No es un gasto" : "Se puso en la caja. No es una venta", monto: sale ? -c.monto : c.monto,
      detalle: [["Registró", `${c.quien.split(" ")[0]}, ${horaCorta(c.creadoEn, zona)}`],
        ["Cuenta en la ganancia", propina ? "No. La propina es de quien hizo el servicio" : "No. Solo cambia el efectivo de la caja"]],
    } });
  }
  // Quien atiende y no ve la caja completa ve las propinas que se entregaron en el corte (con caja individual, solo las suyas).
  const mioNombre = s.usuario.nombre.split(" ")[0];
  if (!(verCaja && ver("caja")) && !verTodo && atiende && ver("equipo")) for (const c of movsCaja.filter((x) => esPropinaEntregada(x.concepto) && (!soloMios || x.concepto.endsWith(` ${mioNombre}`)))) {
    items.push({ k: "mov", dia: c.dia, t: c.creadoEn.getTime(), corte: c.turnoId, m: {
      id: `c${c.id}`, tipo: "propina", titulo: c.concepto, hora: horaCorta(c.creadoEn, zona), sub: "Es de quien hizo el servicio", monto: -c.monto,
      detalle: [["Cuenta en la ganancia", "No. La propina es de quien hizo el servicio"]],
    } });
  }
  for (const h of propTrans) {
    const det = h.detalle as { propinaTransferencia?: number; turnoId?: string };
    items.push({ k: "mov", dia: fechaLocal(h.creadoEn, zona), t: h.creadoEn.getTime(), corte: det.turnoId, m: {
      id: `h${h.id}`, tipo: "propina", titulo: h.accion.split(":")[0], sub: "Por transferencia, no tocó la caja", monto: -Number(det.propinaTransferencia ?? 0), hora: horaCorta(h.creadoEn, zona),
      detalle: [["Cuenta en la ganancia", "No. La propina es de quien hizo el servicio"]],
    } });
  }
  // Lo que pertenece a un corte que está en la lista se acomoda justo debajo de él, en su mismo día.
  const filaCorte = new Map(items.filter((x) => x.k === "corte").map((x) => [(x as { c: { id: string } }).c.id, x]));
  for (const it of items) {
    const c = it.corte ? filaCorte.get(it.corte) : undefined;
    if (it.k !== "corte" && c) {
      it.dia = c.dia; it.t = c.t;
      // Un pago al equipo se decidió al cerrar: se muestra con la hora del corte, no con la de la liquidación.
      if (it.k === "mov" && it.m.id.startsWith("p")) {
        const hc = horaCorta(new Date(c.t), zona);
        it.m.hora = hc; it.m.detalle = it.m.detalle?.map(([k, v]) => (k === "Hora" ? [k, hc] : [k, v]) as [string, string]);
      }
    }
  }
  // Orden por hora, del más reciente al más viejo. El corte va a la hora en que se cerró la caja, con lo suyo debajo
  // (lo pendiente que se dejó en ese corte y lo que se entregó al cerrar). Lo que pasó después del corte queda arriba de él.
  const nivel = (x: ItemHistorial) => (x.k === "corte" ? 0 : (x as { pend?: boolean }).pend ? 1 : x.corte ? 2 : 3);
  const orden = (lista: (ItemHistorial & { dia: string })[]) => lista.sort((a, b) => b.t - a.t || nivel(a) - nivel(b));
  // Pendientes que vienen de antes: si hoy ya hubo corte, van en su propio bloque arriba; si no, al inicio de hoy.
  const hoyConCorte = items.some((x) => x.k === "corte" && x.dia === hoy);
  const enHoy = !hoyConCorte && dias.includes(hoy);
  for (const it of fijos) { it.dia = enHoy ? hoy : "pendientes"; it.t = Number.MAX_SAFE_INTEGER; }
  items.push(...fijos);
  const diasConPend = fijos.length && !enHoy ? ["pendientes", ...dias] : dias;
  const historial: DiaHistorial[] = diasConPend.map((d) => {
    if (d === "pendientes") return { fecha: d, titulo: "Pendientes por entregar", total: 0, sinTotal: true, items: items.filter((x) => x.dia === d) };
    const ordenados = orden(items.filter((x) => x.dia === d));
    const delDia = grupo?.parte ? ordenados.slice(grupo.parte.desde, grupo.parte.hasta) : ordenados;
    const total = ventas.filter((v) => v.fecha === d && v.estado === "pagada").reduce((a, v) => a + monto(v), 0)
      // Solo con el filtro de pagos al reservar, el día suma lo pagado (junto con las ventas se contaría dos veces).
      + (ver("ventas") ? 0 : anticipos.filter((x) => x.dia === d && !x.reembolsado).reduce((a, x) => a + x.monto, 0));
    const nombre = d === hoy ? "Hoy" : fechaLarga(d);
    return { fecha: d, titulo: grupo?.parte && grupo.parte.desde > 0 ? `${nombre}, continúa` : nombre, total, items: delDia };
  }).filter((d) => d.items.length);

  // Encabezado: el periodo elegido o el mes en curso (el día 1, el mes anterior, igual que en Ventas).
  // La lista de abajo sigue siendo el historial completo.
  const { p, anterior } = periodoEncabezado(f.periodo, hoy);
  const enP = (col: unknown) => sql`(${col} at time zone ${zona})::date between ${p.desde}::date and ${p.hasta}::date`;
  const [rp, pagosP, gastosP, reglas, generadas, cats, frecuentes] = await Promise.all([
    verGanancia ? resumenPeriodo(bId, p.desde, p.hasta, zona) : null,
    db.select({ id: t.pagosComision.barberoId, tipo: t.pagosComision.tipo, monto: sql<number>`sum(${t.pagosComision.monto})::int` }).from(t.pagosComision)
      .where(and(eq(t.pagosComision.barberiaId, bId), enP(t.pagosComision.creadoEn))).groupBy(t.pagosComision.barberoId, t.pagosComision.tipo),
    db.select({ categoria: t.gastos.categoria, monto: sql<number>`sum(${t.gastos.monto})::int` }).from(t.gastos)
      .where(and(eq(t.gastos.barberiaId, bId), gte(t.gastos.fecha, p.desde), lte(t.gastos.fecha, p.hasta), isNull(t.gastos.canceladoEn))).groupBy(t.gastos.categoria),
    db.select({ id: t.reglasComision.barberoId, tipo: t.reglasComision.tipo }).from(t.reglasComision)
      .where(and(eq(t.reglasComision.barberiaId, bId), isNull(t.reglasComision.vigenteHasta), isNull(t.reglasComision.servicioId))),
    db.select({ id: t.conceptos.barberoId, nombre: t.usuarios.nombre, comision: sql<number>`coalesce(sum(${t.conceptos.comision}), 0)::int` })
      .from(t.conceptos).innerJoin(t.ventas, eq(t.ventas.id, t.conceptos.ventaId)).innerJoin(t.usuarios, eq(t.usuarios.id, t.conceptos.barberoId))
      .where(and(eq(t.ventas.barberiaId, bId), eq(t.ventas.estado, "pagada"), enP(t.ventas.creadoEn))).groupBy(t.conceptos.barberoId, t.usuarios.nombre),
    categoriasGasto(bId, false),
    db.select().from(t.conceptosFrecuentes).where(eq(t.conceptosFrecuentes.barberiaId, bId)),
  ]);
  // Conceptos ya usados con su categoría (el más reciente manda), para sugerirla al registrar un egreso.
  const sugeridas: [string, string][] = s.puede("gastos.registrar") ? [...new Map((await db.select({ c: t.gastos.concepto, k: t.gastos.categoria }).from(t.gastos)
    .where(and(eq(t.gastos.barberiaId, bId), isNull(t.gastos.canceladoEn))).orderBy(desc(t.gastos.creadoEn)).limit(400)).reverse().map((x) => [x.c.trim().toLowerCase(), [x.c.trim(), x.k] as [string, string]])).values()] : [];
  const retirado = verGanancia ? (await db.select({ concepto: t.movimientosCaja.concepto, monto: t.movimientosCaja.monto }).from(t.movimientosCaja)
    .where(and(eq(t.movimientosCaja.barberiaId, bId), eq(t.movimientosCaja.tipo, "retiro"), enP(t.movimientosCaja.creadoEn)))).filter((x) => !esPagoEquipo(x.concepto) && !esPropinaEntregada(x.concepto)).reduce((a, x) => a + x.monto, 0) : 0;
  const ventasP = rp?.netas ?? 0;
  const rentas = pagosP.filter((x) => x.tipo === "renta").reduce((a, x) => a + x.monto, 0);
  const egresos = gastosP.reduce((a, x) => a + x.monto, 0);
  const esSueldo = (id: string) => SUELDO.has(reglas.find((x) => x.id === id)?.tipo ?? "");
  const comisionesMes = generadas.filter((g) => !esSueldo(g.id));
  const falt = await faltantesDe(bId, p.desde, p.hasta);
  // Lo del equipo se cuenta por lo vendido en estas fechas (la comisión de cada venta), no por el día en que se paga:
  // así pagar comisiones atrasadas no baja la ganancia del día en que se pagan, ni se cuenta dos veces.
  // Quien gana sueldo se cuenta por lo que se le pagó en estas fechas.
  const comisionesEq = comisionesMes.reduce((a, g) => a + Math.max(g.comision - (falt.find((x) => x.usuarioId === g.id)?.monto ?? 0), 0), 0);
  const descontado = comisionesMes.reduce((a, g) => a + Math.min(g.comision, falt.find((x) => x.usuarioId === g.id)?.monto ?? 0), 0);
  const sueldos = pagosP.filter((x) => x.tipo === "pago" && esSueldo(x.id)).reduce((a, x) => a + x.monto, 0);
  const equipoP = comisionesEq + sueldos;
  const entro = ventasP + rentas, salio = egresos + equipoP;
  // Resultado: lo vendido menos lo gastado y menos lo que le corresponde al equipo, ya pagado o todavía por pagar.
  const resultado = entro - salio;
  const nombreP = p.tipo === "dia" && p.desde === hoy ? "hoy" : p.tipo === "mes" ? p.etiqueta.split(" ")[0].toLowerCase() : p.etiqueta.toLowerCase();
  const maxB = Math.max(entro, salio, 1);
  const firma = (c: number) => (c < 0 ? `−${$(-c)}` : $(c));

  const cuenta = (
    <div className="cuenta-c">
      <div className="paso-c"><span><b>Entró por ventas</b><small>lo que pagaron los clientes</small></span><b className="num">{$(ventasP)}</b></div>
      {rp?.porMetodo.map(([m, v]) => <div key={m} className="sub-c"><span>{m}</span><span className="num">{$(v)}</span></div>)}
      {rentas > 0 && <div className="paso-c"><span><b>Rentas de silla</b><small>lo que pagaron los barberos</small></span><b className="num">+{$(rentas)}</b></div>}
      <div className="paso-c resta"><span><b>Lo que le toca al equipo</b><small>de lo vendido en estas fechas, ya pagado o por pagar</small></span><b className="num">{equipoP ? `−${$(equipoP)}` : $(0)}</b></div>
      {comisionesMes.length > 0 && <div className="sub-c"><span>Comisiones de lo vendido</span><span className="num">{$(comisionesEq + descontado)}</span></div>}
      {descontado > 0 && <div className="sub-c"><span>Faltantes que se les descuentan</span><span className="num">−{$(descontado)}</span></div>}
      {sueldos > 0 && <div className="sub-c"><span>Sueldos pagados</span><span className="num">{$(sueldos)}</span></div>}
      <div className="paso-c resta"><span><b>Gastos del negocio</b><small>egresos registrados</small></span><b className="num">{egresos ? `−${$(egresos)}` : $(0)}</b></div>
      {[...gastosP].sort((a, b) => b.monto - a.monto).map((g) => <div key={g.categoria} className="sub-c"><span>{g.categoria}</span><span className="num">{$(g.monto)}</span></div>)}
      <div className="paso-c total"><span><b>Ganancia</b></span><b className="num">{firma(resultado)}</b></div>
      <p className="ayuda-txt">La ganancia es lo que le quedó al negocio en estas fechas: lo que se vendió, menos lo que se gastó y menos lo que le toca al equipo. No es el dinero que hay en la caja ni en el banco.</p>
      {retirado > 0 && <p className="ayuda-txt">En estas fechas salieron {$(retirado)} de la caja para el negocio o para guardarlos. No es un gasto, por eso no se resta aquí.</p>}
    </div>
  );

  // Cortes con faltante de los últimos 30 días sin revisar: se avisan arriba del historial.
  const revision = verCorte && (!tipo || tipo === "cortes")
    ? await cortesPorRevisar(bId, await turnosCerrados(bId, 1000, { desde: sumarDias(hoy, -30), hasta: hoy }), { zona, hoy, gente, folios: folios.size ? folios : await foliosCorte(bId), verEgresos, desde: sumarDias(hoy, -30) })
    : [];
  const descarga = s.puede("reportes.exportar") ? (tipo === "egresos" ? urlDescarga("gastos", f) : urlDescarga("ventas", f)) : undefined;

  // Comisiones pendientes del equipo: en Movimientos se registra que ya se pagaron, de la caja o por transferencia.
  const pagosEq = s.barberia.pagosEquipoAuto && (s.puede("equipo.pagar") || puedeMover || s.puede("caja.corte"))
    ? { personas: await personasConPendiente(bId), abierta: !!turno, efectivo: turno ? efectivoUsable(await movimientosDeTurno(bId, turno.id, turno.fondoInicial)) : 0 } : undefined;
  const hayPagosEq = (pagosEq?.personas.length ?? 0) > 0;
  // Movimientos se abre también para quien solo registra egresos (con transferencia o tarjeta).
  const egresa = s.puede("gastos.registrar");
  return (
    <>
      <AvisoUrl aviso={q.aviso} error={q.error} />
      {verGanancia && (
        <section className="cab-v cab-fin glass subir">
          <div className="cv-num">
            <span className="lab lab-ay">Ganancia {nombreP === "hoy" ? "de hoy" : `de ${nombreP}`}<Ayuda titulo="Ganancia">Lo que le quedó al negocio: lo vendido, menos los gastos y menos lo que le toca al equipo, aunque todavía no se le pague. No es el dinero que hay en la caja.</Ayuda></span>
            <b className="num">{firma(resultado)}</b>
            <BotonCajon texto={<>Cómo se llega<Icono n="derecha" /></>} titulo="Cómo se llega a la ganancia">{cuenta}</BotonCajon>
          </div>
          <div className="es-c">
            <div><span className="muted">Entró</span><span className="barra-m"><i style={{ width: `${(entro / maxB) * 100}%` }} /></span><b className="num">{$(entro)}</b></div>
            <div><span className="muted">Salió</span><span className="barra-m sal"><i style={{ width: `${(salio / maxB) * 100}%` }} /></span><b className="num">{$(salio)}</b></div>
          </div>
        </section>
      )}
      {verVentas && <CabeceraVentas barberiaId={bId} zona={zona} hoy={hoy} persona={verTodas ? persona || undefined : s.usuario.id} propias={!verTodas} {...periodoEncabezado(f.periodo, hoy)} />}
      {revision.length > 0 && <NecesitaRevision cortes={revision} puede={s.puede("caja.corregir")} />}
      {anterior && <p className="aviso-sutil">Mostrando {nombreP} hasta que empiece el mes.</p>}
      {(movCaja || duenaCaja.saldo > 0 || (!turno && puedeMover) || hayPagosEq || egresa) && <CajaModal equipo={pagosEq} egresos={s.puede("gastos.registrar")} egreso={s.puede("gastos.registrar") ? { hoy, categorias: cats.filter((c) => c.activo && !esCategoriaComisiones(c.nombre)), opciones: { cajaHref: null, metodos: s.barberia.metodosEgreso, periodicidad: false, comprobantes: s.barberia.usaComprobantes, obligatorio: s.barberia.comprobanteObligatorio, frecuentes: frecuentes.map(({ id, concepto, categoria, monto, metodo, periodicidad }) => ({ id, concepto, categoria, monto, metodo, periodicidad })), sugeridas } } : undefined} titular={s.usuario.rol === "duena"} inicial={q.caja === "movimiento" ? "movimiento" : null} turno={null} abierta={movCaja && !!turno} enCobro={false} duena={duenaCaja} limiteDiferencia={0} mover={puedeMover}
        pendientes={!turno && puedeMover ? (await pendientesCaja(s.barberia.id, s.barberia.modeloCaja === "individual" ? s.usuario.id : null)).map((x) => textoPendiente(x, s.barberia.zonaHoraria)) : []}
        categorias={cats.filter((c) => c.activo && !esCategoriaComisiones(c.nombre)).map((c) => c.nombre)} configurar={s.puede("configuracion.egresos") && !s.vista} />}
      <Movimientos corregir={s.puede("caja.corregir")} abrirCorte={q.corte} botonCaja={movCaja || duenaCaja.saldo > 0 || (!turno && puedeMover) || hayPagosEq || egresa ? <BotonCaja abierta={movCaja && !!turno} pendiente={duenaCaja.saldo > 0 || (!turno && puedeMover) || hayPagosEq || egresa} /> : undefined} abrirEgreso={q.egreso === "1" || q.egreso === "transferencia"} egresoSinIntro={q.egreso === "transferencia"} dias={historial} registrar={s.puede("gastos.registrar")} hoy={hoy} cajaAbierta={!!turno} categorias={cats}
        regreso={`/analitica/finanzas${new URLSearchParams(Object.entries(q).filter(([k, v]) => v && !["aviso", "error", "egreso", "caja"].includes(k)) as [string, string][]).toString() ? `?${new URLSearchParams(Object.entries(q).filter(([k, v]) => v && !["aviso", "error", "egreso", "caja"].includes(k)) as [string, string][])}` : ""}`}
        opcionesVenta={opcionesVenta}
        opciones={{ cajaHref: movCaja ? "/analitica/finanzas?caja=movimiento" : null, metodos: s.barberia.metodosEgreso, periodicidad: false, comprobantes: s.barberia.usaComprobantes, obligatorio: s.barberia.comprobanteObligatorio, frecuentes: frecuentes.map(({ id, concepto, categoria, monto, metodo, periodicidad }) => ({ id, concepto, categoria, monto, metodo, periodicidad })), sugeridas }}
        filtros={<BarraFiltros p={f.periodo} hoy={hoy} personas={equipo} persona={persona} buscar={f.buscar} sinPeriodo="Todas las fechas" textoBuscar="Buscar folio, servicio, persona o concepto"
          descarga={descarga}
          extra={TIPOS.length > 2 ? <SelectorUrl nombre="tipo" valor={tipo} opciones={TIPOS.map(([valor, texto]) => ({ valor, texto }))} etiqueta="Tipo de movimiento" /> : undefined} />} />
      <Paginacion ruta="/analitica/finanzas" ancla="historial" params={q as Record<string, string | undefined>} pagina={pagina} paginas={paginas}
        texto={todosDias.length ? `${totalFilas} ${totalFilas === 1 ? "movimiento" : "movimientos"}${paginas > 1 ? `, página ${pagina} de ${paginas}` : ""}` : ""} />
    </>
  );
}
