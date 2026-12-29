import type { Permiso, Rol } from "./permisos";

export type ItemMenuApp = { href: string; texto: string; icono: string; resalta?: boolean; /** Otras rutas que pertenecen a esta sección. */ tambien?: string[] };
export type GrupoMenu = { base: string; items: [string, string][] };

/**
 * Secciones del menú principal y sus pestañas según el puesto y sus permisos:
 * Inicio, Cobro, Movimientos (Movimientos y Actividad), Reportes (Resumen y Finanzas, que lleva lo del equipo) y Clientes (Citas y agenda y Reseñas).
 */
export function menuDe(rol: Rol, puede: (p: Permiso) => boolean, citas = false) {
  const atiende = rol === "barbera" || rol === "encargada";
  const cobra = puede("ventas.registrar") || puede("ventas.registrar_otros");
  const equipo = puede("ventas.ver_todas") || puede("equipo.pagar");
  // Quien atiende ve sus propios movimientos.
  const verMov = atiende || puede("reportes.ver") || puede("gastos.ver") || puede("ventas.ver_todas") || puede("cortes.ver") || puede("caja.movimientos");
  const verHistorial = puede("ventas.ver_todas") || atiende;
  const movs: [string, string][] = [];
  if (verMov) movs.push(["/analitica/finanzas", "Movimientos"]);
  if (verMov && verHistorial) movs.push(["/historial", "Actividad"]);
  const sub: [string, string][] = [];
  if (puede("reportes.ver")) sub.push(["/analitica", "Resumen"]);
  // Finanzas (la semana, el mes, el año y por persona) pide descargar reportes.
  const finanzas = puede("reportes.exportar");
  // Quien atiende y no las ve tiene ahí las suyas: lo que vendió, lo que ganó y lo que ya le pagaron.
  if (finanzas || atiende) sub.push(["/libreta", "Finanzas"]);
  // Lo del equipo (pagos pendientes y comisiones) vive en Finanzas; la pestaña Equipo queda solo para quien no ve Finanzas.
  if (equipo && !finanzas) sub.push(["/equipo", "Equipo"]);
  const clientes: [string, string][] = [];
  if (citas && puede("citas.ver")) clientes.push(["/citas", "Citas y agenda"]);
  if (equipo) clientes.push(["/clientes/resenas", "Reseñas"]);

  const items: ItemMenuApp[] = [];
  items.push({ href: "/", texto: "Inicio", icono: "inicio" });
  if (cobra) items.push({ href: "/cobrar", texto: "Cobro", icono: "cobro" });
  if (movs.length) items.push({ href: movs[0][0], texto: "Movimientos", icono: "lista", tambien: [...VISTAS_MOVIMIENTOS, ...(movs.length > 1 ? ["/historial"] : [])] });
  if (sub.length) {
    const solaUna = sub.length === 1 ? sub[0] : null;
    if (solaUna?.[0] === "/equipo") items.push({ href: "/equipo", texto: "Equipo", icono: "persona" });
    else if (solaUna?.[0] === "/libreta" && !finanzas) items.push({ href: "/libreta", texto: "Finanzas", icono: "grafica" });
    else items.push({ href: sub[0][0], texto: "Reportes", icono: "grafica", tambien: [...sub.slice(1).map(([h]) => h), ...(equipo && finanzas ? ["/equipo"] : [])] });
  }
  if (clientes.length > 1) items.push({ href: "/clientes", texto: "Clientes", icono: "clientes", tambien: ["/citas"] });
  else if (clientes.length === 1) items.push({ href: clientes[0][0], texto: clientes[0][0] === "/citas" ? "Citas" : "Reseñas", icono: clientes[0][0] === "/citas" ? "calendario" : "estrella", tambien: ["/clientes"] });
  const grupos: GrupoMenu[] = [];
  if (movs.length > 1) grupos.push({ base: "/movimientos", items: movs });
  if (sub.length > 1) grupos.push({ base: "/analitica", items: sub });
  if (clientes.length > 1) grupos.push({ base: "/clientes", items: clientes });
  // La actividad ya vive en Movimientos; el menú de la cuenta solo la ofrece si no hay pestaña.
  return { items, sub, grupos, atiende, historialEnPestana: movs.length > 1 };
}

/** Pantallas que viven dentro de Movimientos: el detalle de los cortes y la dirección vieja de Ventas. */
export const VISTAS_MOVIMIENTOS = ["/analitica/cortes", "/analitica/ventas"];
const comoMovimientos = (ruta: string) => (VISTAS_MOVIMIENTOS.some((v) => ruta === v || ruta.startsWith(v + "/")) ? "/analitica/finanzas" : ruta);

/** Si la ruta está dentro de la pestaña: la que es prefijo de otra solo cuenta exacta (Resumen en /analitica). */
export function pestanaActiva(rutaReal: string, href: string, items: [string, string][]) {
  let ruta = comoMovimientos(rutaReal);
  // Equipo (la ficha de cada quien y sus pagos) se abre desde Finanzas: ahí se queda marcada Finanzas.
  if ((ruta === "/equipo" || ruta.startsWith("/equipo/")) && items.some(([h]) => h === "/libreta") && !items.some(([h]) => h === "/equipo")) ruta = "/libreta";
  // Resumen (/analitica) es la portada de Reportes: solo cuenta en su propia página, no en Movimientos ni en otras de /analitica.
  const exacta = href === "/analitica" || items.some(([o]) => o !== href && o.startsWith(href + "/"));
  return exacta ? ruta === href : ruta === href || ruta.startsWith(href + "/");
}

/** Grupo de pestañas en el que está la ruta, si lo hay. */
export function grupoDe(ruta: string, grupos: GrupoMenu[]) {
  return grupos.find((g) => g.items.some(([h]) => pestanaActiva(ruta, h, g.items)));
}
