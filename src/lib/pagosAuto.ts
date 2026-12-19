import "server-only";
import { cache } from "react";
import { and, asc, desc, eq, inArray, like, sql } from "drizzle-orm";
import { instante } from "./agenda";
import { elegirRegla } from "./comisiones";
import { reglasDe, ventasEntre } from "./datos";
import { db, schema as s, type Tx } from "./db";
import { NOMBRE_FORMA_PAGO, cuentaDe, periodoDePago } from "./equipo";
import { fechaCorta, fechaLocal, sumarDias } from "./fechas";
import { registrar } from "./historial";
import { formatoDinero } from "./money";

/** Marca con la que se reconocen los pagos que registró el sistema. */
export const MARCA_AUTO = "Pago automático";
export const MARCA_RENTA = "Renta automática";
/** Comisión ya liquidada que falta entregar en efectivo: se entrega (o se pasa a transferencia) en el corte de caja. */
export const POR_ENTREGAR = "Por entregar de caja";

/**
 * Pagos al equipo automáticos: cada periodo de pago ya vencido se da por pagado en su fecha de pago,
 * por lo que falte (lo registrado a mano cuenta como anticipo). Así Finanzas y la libreta siempre cuadran,
 * aunque nadie registre los pagos. La renta de silla tiene su propio interruptor: se da por cobrada en su fecha límite.
 * Es idempotente: cada periodo se paga una sola vez aunque varias pantallas lo pidan al mismo tiempo.
 */
export const liquidarAutomaticos = cache(async (barberiaId: string, incluirHoy = false) => {
  const [b] = await db.select({ auto: s.barberias.pagosEquipoAuto, desdePago: s.barberias.pagosEquipoDesde, rentas: s.barberias.rentasAuto, desdeRenta: s.barberias.rentasDesde, zona: s.barberias.zonaHoraria })
    .from(s.barberias).where(eq(s.barberias.id, barberiaId)).limit(1);
  if (!b || (!(b.auto && b.desdePago) && !(b.rentas && b.desdeRenta))) return;
  const hoy = fechaLocal(new Date(), b.zona);
  const reglas = await reglasDe(barberiaId);
  const gente = await db.select({ id: s.usuarios.id, nombre: s.usuarios.nombre, rol: s.usuarios.rol }).from(s.usuarios)
    .where(and(eq(s.usuarios.barberiaId, barberiaId), eq(s.usuarios.activo, true))).orderBy(asc(s.usuarios.creadoEn));
  const titular = gente.find((g) => g.rol === "duena")?.id;
  for (const p of gente.filter((g) => g.rol === "barbera" || g.rol === "encargada")) {
    const r = elegirRegla(reglas, p.id, null, new Date());
    if (!r) continue;
    const renta = r.tipo === "renta";
    // Cada tipo se automatiza con su propio interruptor y desde su propia fecha.
    const desdeCuenta = renta ? (b.rentas ? b.desdeRenta : null) : (b.auto ? b.desdePago : null);
    if (!desdeCuenta) continue;
    const marca = renta ? MARCA_RENTA : MARCA_AUTO;
    try {
      // Primero se calcula todo fuera de la transacción: los cálculos piden sus propias conexiones,
      // y si se hicieran dentro, varias pantallas a la vez agotarían las conexiones y se quedarían esperando entre sí.
      const ultimaSemana = async (q: typeof db | Tx) => (await q.select({ semana: sql<string | null>`max(${s.pagosComision.semana})::text` }).from(s.pagosComision)
        .where(and(eq(s.pagosComision.barberiaId, barberiaId), eq(s.pagosComision.barberoId, p.id), like(s.pagosComision.nota, `%${marca}%`))))[0]?.semana ?? null;
      const ult = await ultimaSemana(db);
      // Se revisa de nuevo el último periodo liquidado: si después se cobró algo más, se liquida solo la diferencia.
      let f = ult && ult >= desdeCuenta ? ult : desdeCuenta;
      const nuevos: { monto: number; semana: string; periodo: string; forma: string; pago: string }[] = [];
      for (let i = 0; i < 90; i++) {
        const per = periodoDePago(r, f);
        if (per.pago > hoy) break;
        // Un periodo que termina hoy se liquida en el corte de caja (con lo vendido en el día), no antes.
        if (per.hasta >= hoy && !incluirHoy) break;
        const desde = per.desde < desdeCuenta ? desdeCuenta : per.desde;
        const { ventas } = await ventasEntre(barberiaId, desde, per.hasta, { zona: b.zona, barberoId: p.id });
        const c = await cuentaDe(barberiaId, p.id, desde, per.hasta, ventas.filter((v) => v.estado === "pagada"));
        const monto = Math.round((renta ? c.rentaPendiente : c.saldo) / 100) * 100;
        if (monto > 0) {
          const efectivo = (r.formaPago ?? "efectivo") === "efectivo";
          const forma = !renta && efectivo ? POR_ENTREGAR : NOMBRE_FORMA_PAGO[r.formaPago ?? "efectivo"] ?? "Efectivo de caja";
          nuevos.push({ monto, semana: per.hasta, forma, pago: per.pago, periodo: desde === per.hasta ? fechaCorta(desde) : `del ${fechaCorta(desde)} al ${fechaCorta(per.hasta)}` });
        }
        f = sumarDias(per.hasta, 1);
        if (f > hoy) break;
      }
      if (!nuevos.length) continue;
      // Transacción corta: solo escribe, y solo si nadie liquidó a esta persona mientras se calculaba.
      await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`auto-${p.id}`}))`);
        if ((await ultimaSemana(tx)) !== ult) return;
        for (const n of nuevos) {
          await tx.insert(s.pagosComision).values({
            barberiaId, barberoId: p.id, tipo: renta ? "renta" : "pago", monto: n.monto, semana: n.semana,
            nota: `${n.forma}: ${marca} ${n.periodo}`.slice(0, 200), usuarioId: titular ?? p.id,
            creadoEn: new Date(instante(n.pago, 12 * 60, b.zona)),
          });
          await registrar(tx, {
            barberiaId, usuarioId: null, tipo: "equipo",
            accion: renta ? `Se registró automáticamente el cobro de renta de ${formatoDinero(n.monto)} a ${p.nombre}` : `Se registró automáticamente un pago de ${formatoDinero(n.monto)} a ${p.nombre}`,
            detalle: { periodo: n.periodo, forma: n.forma, fechaDePago: n.pago },
          });
        }
      });
    } catch (err) {
      console.error("pagos_auto", p.id, err);
    }
  }
});

/** Pagos automáticos de unas personas, para mostrarlos marcados en Equipo. */
export async function esAutomatico(ids: string[]) {
  if (!ids.length) return new Set<string>();
  const filas = await db.select({ id: s.pagosComision.id }).from(s.pagosComision).where(and(inArray(s.pagosComision.id, ids), like(s.pagosComision.nota, `%${MARCA_AUTO}%`)));
  return new Set(filas.map((x) => x.id));
}

/**
 * Una venta que se cancela o se modifica después de que su comisión ya se liquidó (al cerrar el corte):
 * la comisión de cada persona se vuelve a calcular en ese momento y lo pendiente se ajusta solo.
 * Si ahora le toca menos, baja lo que tiene pendiente de entregar; si ya se le había entregado, queda anotado lo que se le dio de más.
 * Si le toca más, se agrega lo que falta como pendiente. Nada se borra: el cambio queda en el historial con el antes y el ahora.
 */
export async function reajustarComisiones(barberiaId: string, barberoIds: string[], fecha: string, ctx: { usuarioId: string; turnoId: string | null; folio: string; motivo: string }) {
  const [b] = await db.select({ auto: s.barberias.pagosEquipoAuto, desdePago: s.barberias.pagosEquipoDesde, zona: s.barberias.zonaHoraria })
    .from(s.barberias).where(eq(s.barberias.id, barberiaId)).limit(1);
  if (!b?.auto || !b.desdePago || fecha < b.desdePago) return [];
  const ids = [...new Set(barberoIds.filter(Boolean))];
  if (!ids.length) return [];
  const reglas = await reglasDe(barberiaId);
  const gente = await db.select({ id: s.usuarios.id, nombre: s.usuarios.nombre }).from(s.usuarios).where(and(eq(s.usuarios.barberiaId, barberiaId), inArray(s.usuarios.id, ids)));
  const hechos: { nombre: string; antes: number; ahora: number; deMas: number }[] = [];
  for (const p of gente) {
    const r = elegirRegla(reglas, p.id, null, new Date());
    if (!r || r.tipo === "renta") continue;
    const per = periodoDePago(r, fecha);
    const desde = per.desde < b.desdePago ? b.desdePago : per.desde;
    const enPeriodo = and(eq(s.pagosComision.barberiaId, barberiaId), eq(s.pagosComision.barberoId, p.id), eq(s.pagosComision.tipo, "pago"),
      sql`${s.pagosComision.semana} >= ${desde}`, sql`${s.pagosComision.semana} <= ${per.hasta}`);
    // Si ese periodo todavía no se liquida, no hay nada que ajustar: se calcula bien en su corte.
    const [ya] = await db.select({ id: s.pagosComision.id }).from(s.pagosComision).where(and(enPeriodo, like(s.pagosComision.nota, `%${MARCA_AUTO}%`))).limit(1);
    if (!ya) continue;
    const { ventas } = await ventasEntre(barberiaId, desde, per.hasta, { zona: b.zona, barberoId: p.id });
    const c = await cuentaDe(barberiaId, p.id, desde, per.hasta, ventas.filter((v) => v.estado === "pagada"));
    const dif = Math.round((c.corresponde - c.pagado - c.faltantes) / 100) * 100;
    if (dif === 0) continue;
    const periodo = desde === per.hasta ? fechaCorta(desde) : `del ${fechaCorta(desde)} al ${fechaCorta(per.hasta)}`;
    const nombre = p.nombre.split(" ")[0];
    const r2 = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`auto-${p.id}`}))`);
      const pend = await tx.select({ id: s.pagosComision.id, monto: s.pagosComision.monto, nota: s.pagosComision.nota }).from(s.pagosComision)
        .where(and(enPeriodo, like(s.pagosComision.nota, `${POR_ENTREGAR}:%`), sql`${s.pagosComision.monto} > 0`)).orderBy(desc(s.pagosComision.creadoEn));
      const antes = pend.reduce((a, x) => a + x.monto, 0);
      if (dif > 0) {
        const efectivo = (r.formaPago ?? "efectivo") === "efectivo";
        const forma = efectivo ? POR_ENTREGAR : NOMBRE_FORMA_PAGO[r.formaPago ?? "efectivo"] ?? "Efectivo de caja";
        await tx.insert(s.pagosComision).values({ barberiaId, barberoId: p.id, tipo: "pago", monto: dif, semana: per.hasta, nota: `${forma}: ${MARCA_AUTO} ${periodo}`.slice(0, 200), usuarioId: ctx.usuarioId });
        return { antes, ahora: efectivo ? antes + dif : antes, deMas: 0 };
      }
      // Le toca menos: baja lo pendiente, empezando por lo más reciente. Lo que ya se le entregó no se puede quitar: se anota.
      let falta = -dif;
      for (const x of pend) {
        if (falta <= 0) break;
        const baja = Math.min(x.monto, falta);
        falta -= baja;
        await tx.update(s.pagosComision).set(baja === x.monto ? { monto: 0, nota: `${x.nota} (ajustado: ${ctx.motivo}; era ${formatoDinero(x.monto)})`.slice(0, 200) } : { monto: x.monto - baja })
          .where(and(eq(s.pagosComision.id, x.id), eq(s.pagosComision.monto, x.monto)));
      }
      return { antes, ahora: antes - (-dif - falta), deMas: falta };
    });
    hechos.push({ nombre, ...r2 });
    await registrar(db, {
      barberiaId, usuarioId: ctx.usuarioId, tipo: "equipo",
      accion: `La comisión de ${p.nombre} se ajustó sola por la venta ${ctx.folio}: pendiente ${formatoDinero(r2.antes)}, ahora ${formatoDinero(r2.ahora)}${r2.deMas ? `. Ya se le habían entregado ${formatoDinero(r2.deMas)} de más` : ""}`,
      detalle: { comisionAjustada: { turnoId: ctx.turnoId, barberoId: p.id, nombre, antes: r2.antes, ahora: r2.ahora, deMas: r2.deMas, periodo, folio: ctx.folio, motivo: ctx.motivo } },
    });
  }
  return hechos;
}
