import { and, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { CONCEPTO_DEPOSITO_CAJA, depositoCajaNeto, efectivoUsable, esDepositoCaja, esDepositoCajaAnulado, esPagoAnulado, esPagoEquipo, esPropinaEntregada } from "@/lib/caja";
import { asentarCitasPagadas, esCategoriaComisiones } from "@/lib/pagos";
import { cobraEnLinea } from "@/lib/stripe";
import { requerirSesion } from "@/lib/auth";
import { cajaOAbrir, categoriasGasto, equipoQueAtiende, folioCorte, metodosActivos, movimientosDeTurno, serviciosActivos } from "@/lib/datos";
import { db, schema } from "@/lib/db";
import { debeAvisarCorte } from "@/lib/avisoCorte";
import { cobradasAparteDe } from "../pendientes";
import { desdeElDia, diaCortoDe, fechaLarga, fechaLocal, horaCorta, sumarDias } from "@/lib/fechas";
import { BarraCaja, CajaCerrada, CajaModal, CajaPendiente, type Turno } from "./CajaModal";
import { FormCobro } from "./FormCobro";
import type { Promo } from "@/lib/promociones";
import { ModoFoco } from "./ModoFoco";
import { comisionesDeTurno, entregasDeCorte, propinasDeTurno } from "@/lib/comisionesCorte";
import { datosDuena, leTocaAlNegocio } from "@/lib/duena";
import { efectoPendientes, pendientesCaja, textoPendiente } from "@/lib/pendientesCaja";
import { personasConPendiente } from "../equipo/datos";
import { AvisoUrl } from "@/components/Encabezado";

export const metadata = { title: "Cobro" };

export default async function Cobrar({ searchParams }: { searchParams: Promise<{ caja?: string; cita?: string; aviso?: string }> }) {
  const s = await requerirSesion();
  await asentarCitasPagadas(s.barberia.id);
  if (!s.puede("ventas.registrar") && !s.puede("ventas.registrar_otros")) return <p className="aviso error">No tienes permiso para cobrar.</p>;
  const q = await searchParams;
  const zona = s.barberia.zonaHoraria;
  const [t, servicios, equipo, metodos, cats] = await Promise.all([
    cajaOAbrir(s), serviciosActivos(s.barberia.id), equipoQueAtiende(s.barberia.id), metodosActivos(s.barberia.id), categoriasGasto(s.barberia.id),
  ]);
  const opera = s.puede("caja.abrir") || s.puede("caja.corte");
  // Cobrar una cita: llega con sus servicios y su barbero; la venta queda ligada a la cita.
  const [cita] = q.cita && /^[0-9a-f-]{36}$/.test(q.cita)
    ? await db.select().from(schema.citas).where(and(eq(schema.citas.id, q.cita), eq(schema.citas.barberiaId, s.barberia.id))).limit(1)
    : [];
  const citaViva = cita && !cita.ventaId && !["cancelada", "no_asistio", "expirada"].includes(cita.estado) ? cita : null;
  // Una cita respeta las promociones vigentes el día en que se reservó.
  const reserva = citaViva ? fechaLocal(citaViva.creadoEn, zona) : undefined;
  const todasPromos = s.barberia.usaPromociones ? await db.select().from(schema.promociones).where(eq(schema.promociones.barberiaId, s.barberia.id)) : [];
  // Promociones que se pueden usar en el cobro (las vencidas o pausadas no se mandan).
  const desdeFecha = reserva && reserva < fechaLocal(new Date(), zona) ? reserva : fechaLocal(new Date(), zona);
  const promos = todasPromos.filter((x) => (x.enCobro || (citaViva?.origen === "linea" && x.enLinea)) && !x.pausada && (!x.hasta || x.hasta >= desdeFecha));
  const desdeCita = citaViva
    ? { id: citaViva.id, folio: citaViva.folio, cliente: citaViva.clienteNombre, barberoId: citaViva.barberoId, servicioIds: citaViva.servicios.map((x) => x.servicioId), reserva, enLinea: citaViva.origen === "linea",
      promos: citaViva.servicios.filter((x) => x.promocionId && x.descuento > 0)
        .map((x) => ({ servicioId: x.servicioId, descuento: x.descuento, promocionId: x.promocionId, nombre: todasPromos.find((y) => y.id === x.promocionId)?.nombre ?? "Promoción" })),
      // Una transferencia por confirmar se da por hecha al cobrar.
      pagado: Math.min(citaViva.pagado + (citaViva.estadoPago === "transferencia" ? citaViva.transferenciaMonto : 0), citaViva.total) }
    : null;
  // Si un servicio de la cita se eliminó después de agendarla, igual aparece para cobrarla.
  const faltantes = desdeCita ? desdeCita.servicioIds.filter((id) => !servicios.some((x) => x.id === id)) : [];
  if (faltantes.length) servicios.push(...await db.select().from(schema.servicios).where(and(eq(schema.servicios.barberiaId, s.barberia.id), inArray(schema.servicios.id, faltantes))));
  let turno: Turno | null = null;
  let usable = 0;
  let avisaCorte = false;
  if (t) {
    avisaCorte = await debeAvisarCorte(s.barberia.id, zona, t);
    // Quien no ve al equipo completo solo ve su propia comisión en el corte.
    // Con caja compartida, quien cierre (aunque sea un barbero) ve y entrega lo de todo el equipo: el corte es uno para todos.
    const verTodo = s.puede("ventas.ver_todas") || s.puede("equipo.pagar") || s.barberia.modeloCaja !== "individual";
    const mio = <T extends { id: string }>(xs: T[]) => (verTodo ? xs : xs.filter((x) => x.id === s.usuario.id));
    const [datos, [abrio], folio, comisiones, entregas, propinasEq] = await Promise.all([
      movimientosDeTurno(s.barberia.id, t.id, t.fondoInicial),
      db.select({ nombre: schema.usuarios.nombre, avatar: schema.usuarios.avatar }).from(schema.usuarios).where(and(eq(schema.usuarios.id, t.abiertoPor), eq(schema.usuarios.barberiaId, s.barberia.id))),
      folioCorte(s.barberia.id, t.abiertoEn),
      comisionesDeTurno(s.barberia.id, t.id),
      s.barberia.pagosEquipoAuto ? entregasDeCorte(s.barberia.id, zona, s.barberia.pagosEquipoDesde) : Promise.resolve([]),
      propinasDeTurno(s.barberia.id, t.id),
    ]);
    // Citas que ya se atendieron y no se han cobrado: el corte avisa antes de cerrar. Las que se cobraron aparte no cuentan (igual que en Inicio).
    const atendidas = s.barberia.usaCitas ? await db.select({ id: schema.citas.id, barberoId: schema.citas.barberoId, inicio: schema.citas.inicio, total: schema.citas.total }).from(schema.citas)
      .where(and(eq(schema.citas.barberiaId, s.barberia.id), isNull(schema.citas.ventaId), inArray(schema.citas.estado, ["llego", "en_atencion", "completada"]),
        gt(schema.citas.inicio, new Date(Date.now() - 7 * 86400000)), sql`(${schema.citas.estado} = 'completada' or ${schema.citas.fin} < now())`)) : [];
    const { cobradasAparte } = await cobradasAparteDe(s.barberia.id, zona, atendidas);
    const sinCobrar = atendidas.filter((c) => !cobradasAparte.has(c.id)).length;
    // Lo del negocio: lo que le toca de este turno (se acumula al cerrar) y lo que ya se le debe de cortes anteriores, con sus días.
    const [leToca, duena] = await Promise.all([leTocaAlNegocio(s.barberia.id, t.id, datos), datosDuena(s.barberia.id, zona)]);
    usable = efectivoUsable(datos);
    // Lo que se registró con la caja cerrada y se sumó al abrirla: ya estaba en lo que se contó al abrir.
    const antesDeAbrir = datos.movimientos.filter((x) => x.creadoEn < t.abiertoEn).reduce((a, x) => a + (x.tipo === "entrada" ? x.monto : -x.monto), 0)
      - datos.gastos.filter((g) => g.creadoEn < t.abiertoEn).reduce((a, g) => a + g.monto, 0);
    turno = {
      leToca, duena, depositoCaja: s.puede("caja.corte") || s.puede("caja.retiros") ? Math.min(leToca, usable) : 0, contadoAlAbrir: antesDeAbrir ? t.fondoInicial + antesDeAbrir : undefined,
      esTitular: s.usuario.rol === "duena",
      desde: horaCorta(t.abiertoEn, zona), abrio: abrio?.nombre.split(" ")[0] ?? "", abrioAvatar: abrio?.avatar ?? "iniciales", abiertoEn: t.abiertoEn.toISOString(), dia: fechaLarga(t.fechaOperativa).toLowerCase(),
      deOtroDia: t.fechaOperativa < fechaLocal(new Date(), zona),
      // El día real en que se abrió (una caja vacía de otro día pasa a hoy, pero se abrió antes).
      abrioDia: fechaLocal(t.abiertoEn, zona) === fechaLocal(new Date(), zona) ? "" : fechaLarga(fechaLocal(t.abiertoEn, zona)).toLowerCase(), folioCorte: folio, m: datos.m, esperado: datos.esperado,
      ventas: datos.ventas, ventasEfectivo: datos.ventasEfectivo, propinas: datos.propinasTotal, otros: datos.otrosPorMetodo.map((x) => ({ metodo: x.metodo, total: x.total, ventas: x.ventas })),
      comisiones: mio(comisiones), entregas: mio(entregas), verTodo, sinCobrar,
      pagosEquipo: datos.movimientos.filter((x) => x.tipo === "retiro" && esPagoEquipo(x.concepto)).reduce((a, x) => a + x.monto, 0),
      // Las propinas se ven con nombre: quien cierra la caja es quien las entrega.
      // Quien atiende ve solo lo suyo; la encargada o titular, el sobre de cada persona.
      propinasEquipo: mio(propinasEq),
      detalle: {
        gastos: datos.gastos.map((g) => ({ concepto: g.concepto, monto: g.monto })),
        // Lo depositado de la caja abierta va en una sola línea, ya sin lo que se anuló y regresó a la caja.
        sacado: [...datos.movimientos.filter((x) => x.tipo === "retiro" && !esPagoEquipo(x.concepto) && !esPropinaEntregada(x.concepto) && !esDepositoCaja(x.concepto)).map((x) => ({ concepto: x.concepto, monto: x.monto })),
          ...(depositoCajaNeto(datos.movimientos) > 0 ? [{ concepto: CONCEPTO_DEPOSITO_CAJA, monto: depositoCajaNeto(datos.movimientos) }] : [])],
        puesto: datos.movimientos.filter((x) => x.tipo === "entrada" && !esPagoAnulado(x.concepto) && !esDepositoCajaAnulado(x.concepto)).map((x) => ({ concepto: x.concepto, monto: x.monto })),
      },
      // Depósitos de la caja que se anularon con la caja abierta: el efectivo regresó y se descuenta del depósito, no es dinero que alguien puso.
      depositoAnulado: datos.movimientos.filter((x) => x.tipo === "entrada" && esDepositoCajaAnulado(x.concepto)).reduce((a, x) => a + x.monto, 0),
      pagosAnulados: datos.movimientos.filter((x) => x.tipo === "entrada" && esPagoAnulado(x.concepto)).reduce((a, x) => a + x.monto, 0),
      otrosEgresos: s.puede("gastos.ver") ? (await db.select({ concepto: schema.gastos.concepto, metodo: schema.gastos.metodo, monto: schema.gastos.monto }).from(schema.gastos)
        .where(and(eq(schema.gastos.barberiaId, s.barberia.id), eq(schema.gastos.fecha, t.fechaOperativa), isNull(schema.gastos.turnoId), ne(schema.gastos.metodo, "efectivo"), isNull(schema.gastos.canceladoEn))))
        .map((g) => ({ concepto: g.concepto, metodo: g.metodo === "tarjeta" ? "Tarjeta" : "Transferencia", monto: g.monto })) : [],
    };
  }
  // Con la caja cerrada: lo que se registró mientras tanto (se suma al abrirla) y lo pendiente de depositar a la dueña.
  const [pendCaja, duenaCerrada] = !turno && opera
    ? await Promise.all([pendientesCaja(s.barberia.id, s.barberia.modeloCaja === "individual" ? s.usuario.id : null), datosDuena(s.barberia.id, zona)])
    : [[], undefined];
  const pendVista = pendCaja.map((x) => textoPendiente(x, zona));
  // Lo que dejó el último corte en la caja (menos lo que se registró después con la caja cerrada): al abrir con otra cantidad se pregunta si es correcto.
  const [ultimoCorte] = !turno && opera ? await db.select({ contado: schema.turnosCaja.efectivoContado, dia: schema.turnosCaja.fechaOperativa }).from(schema.turnosCaja)
    .where(and(eq(schema.turnosCaja.barberiaId, s.barberia.id), eq(schema.turnosCaja.estado, "cerrado"),
      s.barberia.modeloCaja === "individual" ? eq(schema.turnosCaja.responsableId, s.usuario.id) : isNull(schema.turnosCaja.responsableId)))
    .orderBy(sql`${schema.turnosCaja.cerradoEn} desc nulls last`).limit(1) : [];
  const hoyCaja = fechaLocal(new Date(), zona);
  const ultimo = ultimoCorte?.contado != null ? {
    monto: Math.max(0, ultimoCorte.contado - efectoPendientes(pendCaja)),
    dia: ultimoCorte.dia === hoyCaja ? "Hoy" : ultimoCorte.dia === sumarDias(hoyCaja, -1) ? "Ayer" : `El ${diaCortoDe(ultimoCorte.dia, hoyCaja).toLowerCase()}`,
  } : undefined;
  // Comisiones pendientes del equipo: en Movimientos se registra que ya se pagaron, de la caja o por transferencia.
  // Egreso con transferencia o tarjeta: se registra aquí mismo, desde Movimientos, sin salir de Cobro.
  const egreso = s.puede("gastos.registrar") ? {
    hoy: fechaLocal(new Date(), zona),
    categorias: (await categoriasGasto(s.barberia.id)).filter((c) => !esCategoriaComisiones(c.nombre)),
    opciones: { cajaHref: null, metodos: s.barberia.metodosEgreso, periodicidad: false, comprobantes: s.barberia.usaComprobantes, obligatorio: s.barberia.comprobanteObligatorio,
      frecuentes: (await db.select().from(schema.conceptosFrecuentes).where(eq(schema.conceptosFrecuentes.barberiaId, s.barberia.id))).map(({ id, concepto, categoria, monto, metodo, periodicidad }) => ({ id, concepto, categoria, monto, metodo, periodicidad })) },
  } : undefined;
  const pagosEq = s.barberia.pagosEquipoAuto && (s.puede("equipo.pagar") || s.puede("caja.retiros") || s.puede("caja.corte"))
    ? { personas: await personasConPendiente(s.barberia.id), abierta: !!t, efectivo: usable } : undefined;
  const folioVenta = `${s.barberia.folioPrefijo}-${String(s.barberia.siguienteFolio).padStart(6, "0")}`;

  return (
    <>
      <ModoFoco />
      <AvisoUrl aviso={q.aviso} />
      {!turno ? <CajaCerrada opera={opera} sugerido={s.barberia.fondoPredeterminado} ultimo={ultimo} pendientes={pendVista} mover={s.puede("caja.retiros")} cortadaHoy={ultimoCorte?.dia === hoyCaja} />
        : turno.deOtroDia && s.barberia.corteObligatorio && avisaCorte ? <CajaPendiente dia={turno.dia} opera={opera} />
        : (
          <>
            <BarraCaja turno={turno} folioVenta={folioVenta} />
            {servicios.length === 0 || metodos.length === 0 ? <p className="aviso">Faltan servicios o formas de pago. Se agregan en Ajustes.</p> : (
              <FormCobro
                servicios={servicios.map(({ id, nombre, duracionMin, precio, categoria }) => ({ id, nombre, duracionMin, precio, categoria }))}
                equipo={equipo.map(({ id, nombre, avatar }) => ({ id, nombre, avatar }))}
                metodos={metodos.map(({ id, nombre, esEfectivo }) => ({ id, nombre, esEfectivo }))}
                cuenta={s.barberia.transferenciaClabe ? { banco: s.barberia.transferenciaBanco, clabe: s.barberia.transferenciaClabe, titular: s.barberia.transferenciaTitular } : null}
                yo={s.usuario.id}
                puedeOtros={s.puede("ventas.registrar_otros")}
                limiteDescuento={s.barberia.limiteDescuentoPct}
                desdeCita={desdeCita}
                promos={promos.map(({ creadoEn: _c, creadoPor: _p, barberiaId: _b, ...x }) => x) as unknown as Promo[]} zona={zona}
                usa={{ propinas: s.barberia.usaPropinas, descuentos: s.barberia.usaDescuentos, dividir: s.barberia.usaDividirPago }}
                qr={cobraEnLinea(s.barberia)}
              />
            )}
          </>
        )}
      {opera && <CajaModal equipo={pagosEq} egreso={egreso} titular={s.usuario.rol === "duena"} inicial={q.caja === "cerrar" ? "corte" : q.caja === "retiro" || q.caja === "movimiento" ? "movimiento" : null} turno={turno} limiteDiferencia={s.barberia.limiteDiferenciaCaja} categorias={cats.filter((c) => !esCategoriaComisiones(c.nombre)).map((c) => c.nombre)} evidencias={s.barberia.usaEvidenciaCorte} egresos={s.puede("gastos.registrar")} configurar={s.puede("configuracion.egresos") && !s.vista}
        duena={duenaCerrada} pendientes={pendVista} mover={s.puede("caja.retiros")} />}
    </>
  );
}
