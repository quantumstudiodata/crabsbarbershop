// Qué puede hacer cada rol. El propietario puede dar permisos extra a una persona.

export const PERMISOS = {
  "atencion.cobro": "Ver y manejar sistema de cobro",
  "atencion.agenda": "Agenda y reseñas",
  "ventas.registrar": "Registrar ventas",
  "ventas.registrar_otros": "Cobrar servicios de otros",
  "ventas.descuento": "Aplicar descuentos mayores al límite",
  "ventas.cancelar": "Cancelar ventas",
  "ventas.modificar": "Modificar ventas realizadas",
  "servicios.editar": "Editar servicios y precios",
  "caja.ver": "Consultar caja",
  "caja.abrir": "Abrir caja",
  "caja.ingresos": "Registrar ingresos",
  "caja.retiros": "Realizar retiros",
  "caja.movimientos": "Ver listado de movimientos",
  "caja.corte": "Realizar corte",
  "cortes.ver": "Ver cortes anteriores",
  "caja.corregir": "Corregir cortes y movimientos",
  "gastos.ver": "Ver egresos",
  "gastos.registrar": "Registrar egresos",
  "gastos.cancelar": "Cancelar egresos",
  "equipo.pagar": "Registrar pagos al equipo",
  "equipo.autorizar": "Autorizar faltantes",
  "resenas.responder": "Responder reseñas",
  "ventas.ver_todas": "Ver ventas de todo el equipo",
  "usuarios.ver": "Ver usuarios",
  "usuarios.editar": "Editar usuarios",
  "servicios.ver": "Ver servicios y precios",
  "configuracion.ver": "Ver la configuración",
  "configuracion.cobros": "Editar cobros y métodos de pago",
  "configuracion.caja": "Editar configuración de caja",
  "configuracion.metas": "Editar metas de ventas",
  "configuracion.egresos": "Editar egresos y finanzas",
  "reportes.ver": "Ver reportes",
  "reportes.ganancia": "Ver la ganancia del negocio",
  "reportes.exportar": "Descargar reportes",
  "ideas.decidir": "Gestionar ideas",
  "citas.ver": "Consultar citas",
  "citas.modificar": "Registrar y modificar citas",
  "citas.cancelar": "Cancelar reservaciones",
  "citas.pagos": "Ver anticipos de citas",
  "citas.horarios": "Administrar horarios",
  "configuracion.citas": "Editar citas y reservaciones en línea",
} as const;

/** Explicación corta de los permisos que no se entienden solo con el nombre. */
export const DETALLE_PERMISO: Partial<Record<keyof typeof PERMISOS, string>> = {
  "ventas.cancelar": "Anular una venta; queda en el historial con quién y por qué",
  "ventas.modificar": "Cambiar el servicio, el precio o la forma de pago de una venta ya cobrada",
  "atencion.cobro": "Todo el sistema de cobro: cobrar servicios, abrir la caja y hacer el corte",
  "atencion.agenda": "Ver, agendar, mover, marcar llegada y cancelar citas, con lo que se pagó al reservar. Responder las reseñas de los clientes",
  "servicios.editar": "Cambiar nombre, precio y duración en la lista de servicios, desde Ajustes",
  "gastos.ver": "Los gastos del negocio y en qué se fueron",
  "gastos.registrar": "Anotar un gasto pagado con la caja o por transferencia, desde Movimientos",
  "gastos.cancelar": "Anular un gasto mal anotado, desde Movimientos",
  "caja.corregir": "Arreglar un corte o un movimiento ya guardado, desde Movimientos",
  "citas.pagos": "Lo que pagaron en línea al reservar",
  "equipo.pagar": "Anotar comisiones y sueldos ya pagados",
  "equipo.autorizar": "Descontar un faltante del pago, con el acuerdo por escrito de la persona",
  "ventas.ver_todas": "Las ventas de cada quien y el rendimiento del equipo. Sin esto, cada quien ve solo lo suyo",
  "citas.horarios": "Horarios, descansos y bloqueos de cada persona, desde Ajustes",
  "reportes.ver": "El Resumen: lo vendido y cómo va el mes. Lo de egresos y del equipo sale solo con esos permisos",
  "reportes.ganancia": "Lo que le queda al negocio: el resultado del Resumen, la ganancia de Movimientos, y el mes, el año y los reportes de Finanzas",
  "reportes.exportar": "Entrar a Finanzas (comisiones y pagos del equipo) y bajar ventas y movimientos en Excel",
  "configuracion.ver": "Consultar cómo está configurado el negocio, sin cambiar nada",
  "caja.ver": "Ver si la caja está abierta, desde qué hora y quién la abrió",
  "caja.abrir": "Contar el efectivo con el que empieza el día",
  "caja.ingresos": "Poner fondo o cambio en la caja",
  "caja.retiros": "Sacar dinero de la caja: pagar un gasto con ella o pagarle a alguien del equipo",
  "caja.movimientos": "Ventas, cortes y entradas y salidas de dinero en un solo historial",
  "caja.corte": "Contar el efectivo y cerrar la caja al terminar el día",
  "cortes.ver": "Ver los cortes de días pasados y su detalle",
  "citas.modificar": "Agendar citas, cambiar su horario y marcar llegada, atención o término",
  "configuracion.cobros": "Formas de pago, reglas de cobro y autorización de descuentos",
  "configuracion.caja": "Apertura, fondo inicial, diferencias y modelo de caja",
  "configuracion.metas": "Activar metas y cambiar los objetivos del negocio y del equipo",
  "configuracion.egresos": "Categorías, gastos frecuentes, comprobantes y periodicidad",
  "configuracion.citas": "Reservaciones en línea, anticipación, pagos y políticas",
};

/** Permisos que cambiaron de nombre o se separaron: se traducen al leerlos para no perder lo que ya estaba dado. */
const ANTES: Record<string, string[]> = {
  "ajustes.usuarios": ["usuarios.ver", "usuarios.editar"],
  "ajustes.negocio": ["servicios.ver", "servicios.editar", "configuracion.ver", "configuracion.cobros", "configuracion.caja", "configuracion.metas", "configuracion.egresos"],
  "ajustes.funciones": ["configuracion.ver", "configuracion.cobros", "configuracion.caja", "configuracion.metas", "configuracion.egresos"],
  "historial.ver": ["ventas.ver_todas"],
  "equipo.ver": [],
  // Antes, abrir y cerrar la caja era un solo permiso e incluía sus movimientos; registrar egresos incluía cancelarlos.
  "caja.operar": ["caja.ver", "caja.abrir", "caja.corte", "caja.movimientos", "caja.retiros", "caja.ingresos"],
  "gastos.registrar": ["gastos.registrar", "gastos.cancelar"],
};

export type Permiso = keyof typeof PERMISOS;
// En la base: duena = Titular, contador = Administrador, barbera = Barbero, recepcion = Recepcionista, admin = Soporte técnico.
export type Rol = "admin" | "duena" | "encargada" | "barbera" | "contador" | "recepcion";

const TODOS = Object.keys(PERMISOS) as Permiso[];

/** Lo que nadie pierde: ver la lista de servicios y precios (en Cobro, en la agenda y en la vista previa de Ajustes). */
export const INCLUIDOS: Permiso[] = ["servicios.ver"];

/**
 * Interruptores que abren varias pantallas a la vez: al tenerlo, la persona tiene todo lo de su lista.
 * Movimientos lleva los cortes pasados; Ver egresos, la vista completa de la configuración.
 */
export const PAQUETES: Partial<Record<Permiso, Permiso[]>> = {
  "atencion.cobro": ["ventas.registrar", "ventas.registrar_otros", "caja.ver", "caja.abrir", "caja.ingresos", "caja.retiros", "caja.corte"],
  "atencion.agenda": ["citas.ver", "citas.modificar", "citas.cancelar", "citas.pagos", "resenas.responder"],
  "caja.movimientos": ["cortes.ver"],
  "gastos.ver": ["configuracion.ver"],
};
/** Lo que se hace desde Movimientos: sin Ver listado de movimientos no se puede. */
export const REQUIERE: Partial<Record<Permiso, Permiso>> = {
  "gastos.registrar": "caja.movimientos", "gastos.cancelar": "caja.movimientos", "caja.corregir": "caja.movimientos",
  // La ganancia se ve dentro de los reportes.
  "reportes.ganancia": "reportes.ver",
};

/** Solo la Titular: personas y permisos, ideas, los descuentos mayores al límite y la configuración de cada apartado. */
export const SOLO_TITULAR: Permiso[] = [
  "ventas.descuento", "usuarios.ver", "usuarios.editar", "ideas.decidir",
  "configuracion.cobros", "configuracion.caja", "configuracion.metas", "configuracion.egresos", "configuracion.citas",
];

/** Plantillas: los permisos con los que empieza cada puesto. Se pueden ajustar por persona. */
const ATIENDE: Permiso[] = [
  "atencion.cobro", "atencion.agenda",
  "caja.movimientos", "ventas.cancelar", "ventas.modificar",
  "gastos.registrar", "gastos.cancelar", "caja.corregir",
  "ventas.ver_todas", "reportes.ver",
];
export const PERMISOS_POR_ROL: Record<Rol, Permiso[]> = {
  duena: TODOS,
  admin: TODOS,
  // Lleva el dinero, sin atender: no cobra ni lleva la agenda.
  contador: [
    "caja.movimientos", "ventas.cancelar", "ventas.modificar", "servicios.editar",
    "gastos.ver", "gastos.registrar", "gastos.cancelar", "caja.corregir", "equipo.autorizar",
    "ventas.ver_todas", "citas.horarios", "reportes.ver", "reportes.ganancia", "reportes.exportar", "equipo.pagar",
  ],
  // Atiende y cobra. Registra egresos y movimientos de caja, pero no ve las finanzas (Resumen, ganancia) ni las ventas de los demás.
  barbera: ATIENDE.filter((p) => p !== "reportes.ver" && p !== "ventas.ver_todas"),
  // Recibe a los clientes y cobra por todos: ve las ventas de todos, pero tampoco las finanzas.
  recepcion: ATIENDE.filter((p) => p !== "reportes.ver"),
  // Atiende y supervisa el día. Ve lo vendido y lo del equipo, pero no la ganancia del negocio.
  encargada: [
    "atencion.cobro", "atencion.agenda",
    "caja.movimientos", "ventas.cancelar", "ventas.modificar", "servicios.editar",
    "gastos.ver", "gastos.registrar", "gastos.cancelar", "caja.corregir", "equipo.autorizar",
    "ventas.ver_todas", "citas.horarios", "reportes.ver", "reportes.exportar", "equipo.pagar",
  ],
};

export const NOMBRE_ROL: Record<Rol, string> = {
  duena: "Titular",
  contador: "Administrador",
  barbera: "Barbero",
  encargada: "Encargada",
  recepcion: "Recepcionista",
  admin: "Soporte técnico",
};

/** Todas las plantillas que existen en la base. */
export const PLANTILLAS: Rol[] = ["duena", "contador", "encargada", "barbera", "recepcion", "admin"];

/** Partes de Cobro y de la agenda que antes se daban sueltas: si una lista vieja las trae, lleva el interruptor nuevo. */
const DE_COBRO = ["ventas.registrar", "ventas.registrar_otros", "caja.operar"];
const DE_AGENDA = ["citas.ver", "citas.modificar", "citas.cancelar"];
const DE_MOVIMIENTOS = ["caja.operar", "caja.retiros", "cortes.ver"];

/** Traduce permisos guardados con nombres anteriores a los actuales. */
export function expandirPermisos(xs: string[]): Permiso[] {
  const s = new Set(xs.flatMap((p) => ANTES[p] ?? [p]).filter((p) => p in PERMISOS) as Permiso[]);
  // Listas guardadas antes de los interruptores de Atención al cliente y Movimientos: se conserva lo que ya hacían.
  if (xs.some((p) => DE_COBRO.includes(p))) s.add("atencion.cobro");
  if (xs.some((p) => DE_AGENDA.includes(p))) s.add("atencion.agenda");
  if (xs.some((p) => DE_MOVIMIENTOS.includes(p))) s.add("caja.movimientos");
  return [...s];
}

/** Lo que se decide por persona o por puesto, agrupado, con un interruptor cada uno. */
export const GRUPOS_PERMISOS: { titulo: string; nota: string; permisos: Permiso[] }[] = [
  { titulo: "Atención al cliente", nota: "Cobrar, la caja del día y la agenda.", permisos: ["atencion.cobro", "atencion.agenda"] },
  { titulo: "Ventas", nota: "Movimientos y lo que se puede hacer con una venta ya cobrada.", permisos: ["caja.movimientos", "ventas.cancelar", "ventas.modificar", "servicios.editar"] },
  { titulo: "Dinero", nota: "Egresos, correcciones y faltantes.", permisos: ["gastos.ver", "gastos.registrar", "gastos.cancelar", "caja.corregir", "equipo.autorizar"] },
  { titulo: "Equipo y administración", nota: "Ver más allá de lo propio y organizar al equipo.", permisos: ["ventas.ver_todas", "citas.horarios", "reportes.ver", "reportes.ganancia", "reportes.exportar", "equipo.pagar"] },
];
/** Los permisos que se pueden dar o quitar por persona o por puesto. */
export const ASIGNABLES: Permiso[] = GRUPOS_PERMISOS.flatMap((g) => g.permisos);

/**
 * Permisos reales de una persona: los de su puesto (plantilla o puesto personalizado),
 * más los que se le dieron aparte, menos los que se le quitaron.
 */
export function permisosDe(rol: Rol, extra: string[] = [], quitados: string[] = [], puesto?: string[] | null): Set<Permiso> {
  // Titular y Soporte técnico tienen todo, menos lo que se quitaron. Con un puesto personalizado, lo de su puesto.
  if ((rol === "duena" || rol === "admin") && !puesto) {
    const s = new Set<Permiso>(TODOS);
    for (const p of quitados) for (const x of ANTES[p] ?? [p]) s.delete(x as Permiso);
    return s;
  }
  const s = new Set<Permiso>(puesto ? expandirPermisos(puesto) : PERMISOS_POR_ROL[rol]);
  for (const p of expandirPermisos(extra)) s.add(p);
  // Los interruptores quitados se quitan antes de abrir los paquetes; las partes sueltas que se quitaron antes, al final.
  const sueltos = new Set<Permiso>();
  for (const p of quitados) {
    if ((ASIGNABLES as string[]).includes(p)) s.delete(p as Permiso);
    else for (const x of ANTES[p] ?? [p]) if (x in PERMISOS) sueltos.add(x as Permiso);
  }
  for (const p of INCLUIDOS) s.add(p);
  if (rol !== "duena" && rol !== "admin") for (const p of SOLO_TITULAR) s.delete(p);
  for (const [p, req] of Object.entries(REQUIERE)) if (!s.has(req)) s.delete(p as Permiso);
  for (const [p, xs] of Object.entries(PAQUETES)) if (s.has(p as Permiso)) for (const x of xs) s.add(x);
  for (const p of sueltos) s.delete(p);
  return s;
}

/** Quién puede asignar qué plantilla: solo Titular y Soporte técnico pueden crear a alguien con todo el poder. */
export function rolesAsignables(rol: Rol, conPuesto = false): Rol[] {
  if (!conPuesto && (rol === "admin" || rol === "duena")) return ["duena", "contador", "encargada", "barbera", "recepcion", "admin"];
  return ["contador", "barbera", "recepcion"];
}

/** Orden de jerarquía para listas de personas. */
export const ORDEN_ROL: Rol[] = ["duena", "admin", "contador", "encargada", "barbera", "recepcion"];

export const DESCRIPCION_ROL: Record<Rol, string> = {
  duena: "Titular del negocio, con acceso a todo",
  contador: "Lleva el dinero, sin atender: egresos, pagos al equipo y reportes",
  barbera: "Atiende y cobra",
  recepcion: "Recibe a los clientes, agenda y cobra",
  encargada: "Atiende y supervisa el día: ventas del equipo, horarios y reportes",
  admin: "Mantiene el sistema y ayuda con problemas técnicos",
};

/** Puede entrar a Configurar negocio quien la ve o edita algún apartado. */
export const PERMISOS_CONFIG: Permiso[] = ["configuracion.ver", "configuracion.cobros", "configuracion.caja", "configuracion.metas", "configuracion.egresos", "configuracion.citas"];
