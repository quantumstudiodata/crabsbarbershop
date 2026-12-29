import "server-only";
import { and, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { ventasEntre } from "./datos";
import { db, schema as s } from "./db";
import { finDeMes, sumarDias } from "./fechas";
import { cuentaGanancia, gananciaEntre } from "./ganancia";
import { POR_ENTREGAR } from "./pagosAuto";
import { semanaDe } from "./semanas";

// Finanzas de una semana (lunes a domingo): lo que entró, lo que se fue al equipo y a gastos, lo que quedó,
// lo más destacado, los servicios y el historial de comisiones día por día.

export type ServicioDia = { nombre: string; precio: number };
export type PersonaDia = { id: string; nombre: string; avatar: string; servicios: ServicioDia[]; vendido: number; comision: number };
export type PagoDia = { id: string; persona: string; nombre: string; avatar: string; tipo: "pago" | "renta"; monto: number; forma: string; porEntregar: boolean; auto: boolean };
export type DiaFinanzas = { fecha: string; servicios: number; comisiones: number; personas: PersonaDia[]; pagos: PagoDia[] };

/** Semanas anteriores a la elegida que también salen en el historial, para que no se quede en uno o dos días. */
const SEMANAS_ANTES = 4;

/** Lo que quedó cada semana en las últimas n semanas, terminando en la elegida. Misma cuenta que la Ganancia de Movimientos. */
async function quedoPorSemana(barberiaId: string, lunes: string, zona: string, n: number) {
  const desde = sumarDias(lunes, -7 * (n - 1));
  const cuenta = await cuentaGanancia(barberiaId, desde, sumarDias(lunes, 6), zona);
  return Array.from({ length: n }, (_, i) => {
    const l = sumarDias(desde, 7 * i), g = cuenta(l, sumarDias(l, 6));
    return { lunes: l, numero: semanaDe(l).numero, quedo: g.resultado, conDatos: g.conDatos, g };
  });
}

export async function finanzasSemana(barberiaId: string, lunes: string, zona: string, hoy: string) {
  const domingo = sumarDias(lunes, 6), hasta = domingo > hoy ? hoy : domingo, desdeH = sumarDias(lunes, -7 * SEMANAS_ANTES);
  const fechaPago = sql<string>`to_char(${s.pagosComision.creadoEn} at time zone ${zona}, 'YYYY-MM-DD')`;
  const mes = semanaDe(lunes).mes;
  const [{ ventas }, pagosRaw, gente, semanasG, delMes, [mayorGasto]] = await Promise.all([
    ventasEntre(barberiaId, desdeH, hasta, { zona }),
    db.select({ id: s.pagosComision.id, persona: s.pagosComision.barberoId, tipo: s.pagosComision.tipo, monto: s.pagosComision.monto, nota: s.pagosComision.nota, f: fechaPago })
      .from(s.pagosComision).where(and(eq(s.pagosComision.barberiaId, barberiaId), sql`${fechaPago} between ${desdeH} and ${domingo}`)).orderBy(s.pagosComision.creadoEn),
    db.select({ id: s.usuarios.id, nombre: s.usuarios.nombre, avatar: s.usuarios.avatar }).from(s.usuarios).where(eq(s.usuarios.barberiaId, barberiaId)),
    quedoPorSemana(barberiaId, lunes, zona, 6),
    // El mes de esa semana, para que se entienda que la semana es solo una parte.
    gananciaEntre(barberiaId, `${mes}-01`, finDeMes(`${mes}-01`), zona),
    db.select({ categoria: s.gastos.categoria, monto: sql<number>`sum(${s.gastos.monto})::int` }).from(s.gastos)
      .where(and(eq(s.gastos.barberiaId, barberiaId), gte(s.gastos.fecha, lunes), lte(s.gastos.fecha, domingo), isNull(s.gastos.canceladoEn)))
      .groupBy(s.gastos.categoria).orderBy(desc(sql`2`)).limit(1),
  ]);
  // La última de las semanas de la gráfica es la elegida: de ahí sale lo que quedó.
  const g = semanasG[semanasG.length - 1].g;
  const semanas = semanasG.map((w) => ({ lunes: w.lunes, numero: w.numero, quedo: w.quedo, conDatos: w.conDatos }));
  const quien = (id: string) => gente.find((x) => x.id === id) ?? { id, nombre: "Sin nombre", avatar: "" };
  const corto = (n: string) => n.split(" ")[0];
  const pagadas = ventas.filter((v) => v.estado === "pagada");
  const todos = pagadas.flatMap((v) => v.conceptos.map((c) => ({ ...c, fecha: v.fecha })));
  const conceptos = todos.filter((c) => c.fecha >= lunes);
  // En Crabs todo lo que se cobra es servicio.
  const servicios = conceptos;

  // Los pagos anulados quedan en cero; se ignoran.
  const pagos = pagosRaw.filter((p) => p.monto !== 0);
  const rentaCobrada = pagos.filter((p) => p.tipo === "renta" && p.f >= lunes).reduce((a, p) => a + p.monto, 0);
  // Lo que quedó sale igual que la Ganancia de Movimientos: lo del equipo cuenta por lo que se vendió en la semana, aunque se pague otro día.
  const entro = g.entro, alEquipo = g.alEquipo, gastos = g.egresos;
  const vendido = conceptos.reduce((a, c) => a + c.precioCobrado, 0);

  // Lo más destacado.
  const porPersona = new Map<string, { vendido: number; servicios: number }>();
  for (const c of conceptos) {
    const x = porPersona.get(c.barberoId) ?? { vendido: 0, servicios: 0 };
    x.vendido += c.precioCobrado; x.servicios++;
    porPersona.set(c.barberoId, x);
  }
  const ranking = [...porPersona.entries()].map(([id, x]) => ({ id, nombre: corto(quien(id).nombre), ...x }));
  const mejor = [...ranking].sort((a, b) => b.vendido - a.vendido)[0] ?? null;
  const masServicios = [...ranking].sort((a, b) => b.servicios - a.servicios)[0] ?? null;
  const ventasN = new Set(conceptos.map((c) => c.ventaId)).size;
  const ticket = ventasN ? Math.round(vendido / ventasN / 100) * 100 : 0;

  // Servicios de la semana, del más vendido al menos.
  const porServicio = new Map<string, { nombre: string; veces: number; monto: number; quien: Map<string, number> }>();
  for (const c of servicios) {
    const x = porServicio.get(c.nombre) ?? { nombre: c.nombre, veces: 0, monto: 0, quien: new Map() };
    x.veces++; x.monto += c.precioCobrado; x.quien.set(c.barberoId, (x.quien.get(c.barberoId) ?? 0) + 1);
    porServicio.set(c.nombre, x);
  }
  const listaServicios = [...porServicio.values()].sort((a, b) => b.veces - a.veces || b.monto - a.monto)
    .map((x) => ({ nombre: x.nombre, veces: x.veces, monto: x.monto, quien: corto(quien([...x.quien.entries()].sort((a, b) => b[1] - a[1])[0][0]).nombre) }));

  // El historial: cada día, hacia atrás desde la semana elegida, con lo de cada persona y los pagos de ese día.
  const dias: DiaFinanzas[] = [];
  for (let f = hasta; f >= desdeH; f = sumarDias(f, -1)) {
    const cs = todos.filter((c) => c.fecha === f);
    const ids = [...new Set(cs.map((c) => c.barberoId))];
    const personas: PersonaDia[] = ids.map((id) => {
      const suyos = cs.filter((c) => c.barberoId === id);
      const p = quien(id);
      return { id, nombre: p.nombre, avatar: p.avatar, servicios: suyos.map((c) => ({ nombre: c.nombre, precio: c.precioCobrado })),
        vendido: suyos.reduce((a, c) => a + c.precioCobrado, 0), comision: suyos.reduce((a, c) => a + c.comision, 0) };
    }).sort((a, b) => b.vendido - a.vendido);
    const delDia: PagoDia[] = pagos.filter((p) => p.f === f).map((p) => {
      const q = quien(p.persona), i = p.nota.indexOf(": ");
      return { id: p.id, persona: p.persona, nombre: q.nombre, avatar: q.avatar, tipo: p.tipo as "pago" | "renta", monto: p.monto,
        forma: i > 0 ? p.nota.slice(0, i) : "", porEntregar: p.nota.startsWith(POR_ENTREGAR), auto: /autom[áa]tic/.test(p.nota) };
    });
    if (!personas.length && !delDia.length) continue;
    dias.push({ fecha: f, servicios: personas.reduce((a, p) => a + p.servicios.length, 0), comisiones: personas.reduce((a, p) => a + p.comision, 0), personas, pagos: delDia });
  }
  const diaTop = dias.filter((d) => d.fecha >= lunes).sort((a, b) => b.servicios - a.servicios)[0];

  return {
    entro, alEquipo, gastos, rentaCobrada, quedo: g.resultado, vendido, semanas,
    mes: { clave: mes, quedo: delMes.resultado }, mayorGasto: mayorGasto ?? null,
    destacados: { mejor, masServicios, ticket, ventas: ventasN, servicios: servicios.length, top: listaServicios[0] ?? null, diaTop: diaTop?.servicios ? { fecha: diaTop.fecha, servicios: diaTop.servicios } : null },
    servicios: listaServicios, dias,
  };
}
