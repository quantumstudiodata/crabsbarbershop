import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { elegirRegla } from "@/lib/comisiones";
import { cajaDe, movimientosDeTurno, reglasDe, ventasEntre } from "@/lib/datos";
import { db, schema } from "@/lib/db";
import { efectivoUsable } from "@/lib/caja";
import { cuentaDuena } from "@/lib/duena";
import { NOMBRE_FORMA_PAGO, NOMBRE_FRECUENCIA, cuentaDe, frecuenciaDe, modalidadCorta, periodoDePago, rendimiento } from "@/lib/equipo";
import { fechaCorta, fechaLarga, fechaLocal } from "@/lib/fechas";
import { formatoDinero } from "@/lib/money";
import { NOMBRE_ROL, type Rol } from "@/lib/permisos";
import { cuentasEnCurso, pendientesPorEntregar, type sesionEquipo } from "./datos";

type Se = Awaited<ReturnType<typeof sesionEquipo>>;
type Mes = { mes: string; hoy: string; desde: string; hasta: string; nombre: string };

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const DIAS_PAGO = ["domingos", "lunes", "martes", "miércoles", "jueves", "viernes", "sábados"];

/** "Lunes a sábado, 10:00 a 20:00" a partir del horario por día. */
function resumenHorario(h: Record<string, [string, string]>) {
  const dias = Object.keys(h).map(Number).filter((d) => d >= 0 && d <= 6).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (!dias.length) return { dias: "Sin días laborales", horas: "" };
  const seguidos = dias.every((d, i) => i === 0 || (d + 6) % 7 === ((dias[i - 1] + 6) % 7) + 1);
  const may = (t: string) => t[0].toUpperCase() + t.slice(1);
  const txtDias = seguidos && dias.length > 2 ? `${may(DIAS[dias[0]])} a ${DIAS[dias[dias.length - 1]]}` : may(dias.map((d) => DIAS[d]).join(", "));
  const grupos = new Map<string, number[]>();
  for (const d of dias) { const k = `${h[d][0]} a ${h[d][1]}`; grupos.set(k, [...(grupos.get(k) ?? []), d]); }
  const horas = [...grupos.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, ds], i) => (i === 0 ? k : `${DIAS[ds[0]]} ${k}`)).join("; ");
  return { dias: txtDias, horas };
}

/** Todo lo de la ficha de una persona en un mes: lo que vendió, lo que se le debe, sus pagos y su horario. La usan la página y la ventana de Finanzas. */
export async function fichaDatos(se: Se, id: string, m: Mes) {
  const [u] = await db.select().from(schema.usuarios).where(and(eq(schema.usuarios.id, id), eq(schema.usuarios.barberiaId, se.barberia.id))).limit(1);
  if (!u) return null;
  const zona = se.barberia.zonaHoraria;
  const [{ ventas }, anterior] = await Promise.all([
    ventasEntre(se.barberia.id, m.desde, m.hasta, { zona, barberoId: u.id }),
    (async () => {
      const d = new Date(`${m.desde}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1);
      const ym = d.toISOString().slice(0, 7);
      const fin = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);
      return { nombre: ym, r: rendimiento((await ventasEntre(se.barberia.id, `${ym}-01`, fin, { zona, barberoId: u.id })).ventas, u.id) };
    })(),
  ]);
  const r = rendimiento(ventas, u.id);
  const cuenta = await cuentaDe(se.barberia.id, u.id, m.desde, m.hasta, ventas.filter((v) => v.estado === "pagada"));
  const [neg] = await db.select({ horario: schema.barberias.horario }).from(schema.barberias).where(eq(schema.barberias.id, se.barberia.id)).limit(1);
  const h = resumenHorario(u.horario ?? neg.horario);
  const mesAnt = new Date(`${anterior.nombre}-15T12:00:00Z`).toLocaleDateString("es-MX", { month: "long", timeZone: "UTC" });
  const regla = cuenta.regla;
  const cal = elegirRegla(await reglasDe(se.barberia.id), u.id, null, new Date());
  const per = cal ? periodoDePago(cal, m.hoy) : null;
  const [res] = await db.select({ n: sql<number>`count(*)::int`, prom: sql<number>`coalesce(avg(${schema.resenas.calificacion}), 0)::float` })
    .from(schema.resenas).where(and(eq(schema.resenas.barberiaId, se.barberia.id), eq(schema.resenas.barberoId, u.id)));
  const pagosRecientes = await db.select({ id: schema.pagosComision.id, tipo: schema.pagosComision.tipo, monto: schema.pagosComision.monto, nota: schema.pagosComision.nota, creadoEn: schema.pagosComision.creadoEn })
    .from(schema.pagosComision).where(and(eq(schema.pagosComision.barberiaId, se.barberia.id), eq(schema.pagosComision.barberoId, u.id)))
    .orderBy(desc(schema.pagosComision.creadoEn)).limit(10);
  const puedePagar = se.puede("equipo.pagar");
  const [enCurso] = u.activo ? await cuentasEnCurso(se.barberia.id, zona, [{ id: u.id, nombre: u.nombre, avatar: u.avatar }], puedePagar) : [];
  const renta = regla?.tipo === "renta";
  const sePaga = cal && !renta ? (frecuenciaDe(cal) === "semana" && per ? `se paga los ${DIAS_PAGO[new Date(`${per.pago}T12:00:00Z`).getUTCDay()]}` : `se paga ${(NOMBRE_FRECUENCIA[frecuenciaDe(cal)] ?? "").toLowerCase()}`) : "";
  const delMes = m.mes === m.hoy.slice(0, 7) ? "del mes" : `de ${m.nombre.toLowerCase().split(" ")[0]}`;
  const enMes = m.mes === m.hoy.slice(0, 7) ? "en el mes" : `en ${m.nombre.toLowerCase().split(" ")[0]}`;
  const sinActividad = r.servicios === 0 && cuenta.corresponde === 0 && cuenta.pagado === 0 && cuenta.renta === 0;
  // Lo que se le debe hoy: lo que lleva su periodo de pago más lo ya liquidado que espera entregarse en el corte.
  const debe = enCurso && !enCurso.sinRegla ? enCurso.debe : 0;
  const nombrePeriodo = per ? (per.desde === per.hasta ? (per.desde === m.hoy ? "de hoy" : `del ${fechaCorta(per.desde)}`) : `del ${fechaCorta(per.desde)} al ${fechaCorta(per.hasta)}`) : "";
  const dia = (d: string) => fechaLarga(d).replace(/^./, (x) => x.toLowerCase());
  const esperaCorte = (enCurso?.porEntregar ?? 0) > 0;
  const auto = se.barberia.pagosEquipoAuto;
  const cuando = !per ? "" : renta ? `Vence el ${dia(per.pago)}`
    : per.pago === m.hoy ? (auto ? "Se entrega hoy en el corte de caja" : "Se paga hoy")
    : esperaCorte ? `Lo pendiente se entrega en el corte de caja; lo demás se paga el ${dia(per.pago)}` : `Se paga el ${dia(per.pago)}`;
  const desglose: [string, string][] = !enCurso || enCurso.sinRegla ? [] : renta
    ? enCurso.fila.detalle.filter(([a]) => !["Periodo", "Fecha límite", "Pendiente"].includes(a))
    : [
        [`${cuenta.sueldo ? "Le corresponde" : "Comisión"} ${nombrePeriodo}`, formatoDinero(Math.max(enCurso.saldo - enCurso.anteriores, 0))],
        ...(enCurso.porEntregar > 0 ? [["Pendiente de entregar", formatoDinero(enCurso.porEntregar)] as [string, string]] : []),
        ...(enCurso.anteriores > 0 ? [["De periodos anteriores", formatoDinero(enCurso.anteriores)] as [string, string]] : []),
      ];
  // Con pagos automáticos, lo pendiente de entregar se puede marcar como pagado sin esperar al corte.
  const [pendPropios, cajaPropia] = auto && puedePagar && esperaCorte ? await Promise.all([pendientesPorEntregar(se.barberia.id), cajaDe(se)]) : [null, null];
  const entrega = pendPropios?.get(u.id) ? {
    partes: pendPropios.get(u.id)!, cajaAbierta: !!cajaPropia,
    efectivo: cajaPropia ? efectivoUsable(await movimientosDeTurno(se.barberia.id, cajaPropia.id, cajaPropia.fondoInicial)) : 0,
    negocio: (await cuentaDuena(se.barberia.id)).saldo,
  } : null;
  const modalidad = `${modalidadCorta(regla)}${regla && (regla.tipo === "porcentaje" || regla.tipo === "mixto") && !modalidadCorta(regla).includes("%") ? `, ${regla.porcentaje / 100}%` : ""}`;
  const info: [string, string][] = [
    ["Horario", h.horas || "Sin horario"],
    ["Días", h.dias],
    ["Modalidad", modalidad],
    ...(cal ? [["Cada cuándo se le paga", `${NOMBRE_FRECUENCIA[frecuenciaDe(cal)] ?? "Semanal"}${frecuenciaDe(cal) === "semana" ? `, corte el ${DIAS[cal.diaCorte ?? 0]}` : ""}`] as [string, string],
      ["Forma de pago", NOMBRE_FORMA_PAGO[cal.formaPago ?? "efectivo"]] as [string, string]] : []),
    ...(per && !renta ? [["Próximo pago", fechaLarga(per.pago)] as [string, string]] : []),
    ["Mes anterior", `${formatoDinero(anterior.r.vendido)} en ${mesAnt}`],
  ];
  return {
    u, puesto: NOMBRE_ROL[u.rol as Rol] ?? "", r, cuenta, res, renta, auto, puedePagar, enCurso, debe, cuando, desglose, entrega,
    forma: [cuenta.forma, sePaga].filter(Boolean).join(", "), delMes, enMes, sinActividad, info,
    pagos: pagosRecientes.map((x) => ({ id: x.id, renta: x.tipo === "renta", monto: x.monto, fecha: fechaLarga(fechaLocal(x.creadoEn, zona)), anulado: /\(anulado: /.test(x.nota ?? "") })),
  };
}
