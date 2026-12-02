import { and, asc, desc, eq, gte, isNotNull, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { aplicarPromos, momentoEn, type Promo } from "@/lib/promociones";

export type ServicioPublico = {
  id: string; nombre: string; descripcion: string; categoria: string; precio: number; duracionMin: number;
  promo: { nombre: string; precio: number } | null;
};
export type Carta = { servicios: ServicioPublico[]; secciones: { nombre: string; descripcion: string }[]; populares: string[] };

type Negocio = { id: string; zonaHoraria: string; usaPromociones: boolean };

export async function cargarNegocio(slug: string) {
  const [b] = await db.select().from(schema.barberias).where(eq(schema.barberias.slug, slug.slice(0, 40))).limit(1);
  return b ?? null;
}

/** Servicios que ve el cliente, en el orden de sus secciones, con la promoción en línea del día y los más pedidos. */
export async function cargarCarta(b: Negocio): Promise<Carta> {
  const hace90 = new Date(Date.now() - 90 * 86400000);
  const [servicios, cats, promos, masPedidos] = await Promise.all([
    db.select().from(schema.servicios)
      .where(and(eq(schema.servicios.barberiaId, b.id), eq(schema.servicios.activo, true), isNull(schema.servicios.eliminadoEn)))
      .orderBy(asc(schema.servicios.orden), asc(schema.servicios.nombre)),
    db.select().from(schema.categoriasServicio)
      .where(and(eq(schema.categoriasServicio.barberiaId, b.id), isNull(schema.categoriasServicio.eliminadoEn)))
      .orderBy(asc(schema.categoriasServicio.orden)),
    b.usaPromociones ? db.select().from(schema.promociones).where(eq(schema.promociones.barberiaId, b.id)) : Promise.resolve([]),
    // Lo más pedido: los servicios que más se cobraron en los últimos 90 días.
    db.select({ id: schema.conceptos.servicioId, n: sql<number>`count(*)::int` })
      .from(schema.conceptos).innerJoin(schema.ventas, eq(schema.ventas.id, schema.conceptos.ventaId))
      .where(and(eq(schema.conceptos.barberiaId, b.id), eq(schema.ventas.estado, "pagada"), gte(schema.ventas.creadoEn, hace90), isNotNull(schema.conceptos.servicioId)))
      .groupBy(schema.conceptos.servicioId).orderBy(desc(sql`count(*)`)).limit(6),
  ]);
  const ocultas = new Set(cats.filter((c) => !c.activo).map((c) => c.nombre));
  const visibles = servicios.filter((s) => !ocultas.has(s.categoria));
  const orden = cats.filter((c) => c.activo).map((c) => c.nombre);
  // Precio con promoción automática en línea, como referencia (el precio final se calcula con el día y la hora).
  const m = momentoEn(b.zonaHoraria);
  const conPromo: ServicioPublico[] = visibles.map((s) => {
    const ap = aplicarPromos(promos as unknown as Promo[], [{ servicioId: s.id, categoria: s.categoria, precio: s.precio }], { ...m, hora: "12:00" }, "", "linea");
    const d = ap.porLinea[0]?.descuento ?? 0;
    const promo = d ? (promos as unknown as Promo[]).find((x) => x.id === ap.porLinea[0]!.promocionId) : null;
    return { id: s.id, nombre: s.nombre, descripcion: s.descripcion, categoria: s.categoria, precio: s.precio, duracionMin: s.duracionMin || 30, promo: promo ? { nombre: promo.nombre, precio: s.precio - d } : null };
  });
  const pos = (c: string) => { const i = orden.indexOf(c); return i < 0 ? orden.length : i; };
  conPromo.sort((a, c) => pos(a.categoria) - pos(c.categoria));
  const nombres = [...new Set(conPromo.map((s) => s.categoria))];
  const secciones = nombres.map((n) => ({ nombre: n, descripcion: cats.find((c) => c.nombre === n)?.descripcion ?? "" }));
  const ids = new Set(conPromo.map((s) => s.id));
  // Solo cuenta como "lo más pedido" si se cobró al menos 3 veces.
  const populares = masPedidos.filter((x) => x.id && ids.has(x.id) && x.n >= 3).slice(0, 2).map((x) => x.id!);
  return { servicios: conPromo, secciones, populares };
}
