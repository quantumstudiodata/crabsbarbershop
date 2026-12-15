import { and, asc, desc, eq, gt, gte, lt, ne, notInArray, inArray, or } from "drizzle-orm";
import { redirect } from "next/navigation";
import { requerirSesion } from "@/lib/auth";
import { esMovil } from "@/lib/dispositivo";
import { instante, leerConfig, type Horario } from "@/lib/agenda";
import { TIPO_CORREO_CAMBIO, TIPO_CORREO_CANCELADA, TIPOS_CORREO } from "@/lib/correoCliente";
import { equipoAgenda, rotacionesDe } from "@/lib/citas";
import { db, schema } from "@/lib/db";
import { fechaLocal, horaCorta, inicioDeMes, lunesDe, sumarDias } from "@/lib/fechas";
import { Agenda, type Vista } from "./Agenda";
import type { CitaVista } from "./PantallaCitas";

export const metadata = { title: "Citas y agenda" };

type Q = { dia?: string; vista?: string; persona?: string; nueva?: string; compartir?: string };

export default async function Citas({ searchParams }: { searchParams: Promise<Q> }) {
  const s = await requerirSesion("citas.ver");
  if (!s.barberia.usaCitas) redirect("/?aviso=sin-permiso");
  const q = await searchParams;
  // Los horarios se administran ahora en Ajustes, Citas y agenda.
  if (q.vista === "horarios") redirect("/ajustes/citas?tab=horarios");
  const b = s.barberia;
  const zona = b.zonaHoraria;
  const hoy = fechaLocal(new Date(), zona);
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(q.dia ?? "") ? q.dia! : hoy;
  // Abre en Mes (el calendario con la lista del día). Los enlaces viejos a la lista o la línea del tiempo abren el Día.
  const vista: Vista = q.vista === "semana" ? "semana" : q.vista === "dia" || q.vista === "lista" || q.vista === "linea" || q.vista === "calendario" ? "dia" : "mes";
  // Se carga el mes completo como se ve en el calendario (6 semanas desde el lunes antes del día 1): moverse dentro es instantáneo.
  const desde = lunesDe(inicioDeMes(dia));
  const hasta = sumarDias(desde, 42);
  const [equipo, rots, filas, bloqueos, servicios] = await Promise.all([
    equipoAgenda(b.id),
    rotacionesDe(b.id),
    db.select().from(schema.citas).where(and(eq(schema.citas.barberiaId, b.id),
      gte(schema.citas.inicio, new Date(instante(desde, 0, zona))), lt(schema.citas.inicio, new Date(instante(hasta, 0, zona))),
      notInArray(schema.citas.estado, ["expirada"]),
      or(ne(schema.citas.estado, "apartada"), gt(schema.citas.expiraEn, new Date())))).orderBy(asc(schema.citas.inicio)),
    db.select().from(schema.bloqueosAgenda).where(and(eq(schema.bloqueosAgenda.barberiaId, b.id),
      gt(schema.bloqueosAgenda.fin, new Date(instante(desde, 0, zona))), lt(schema.bloqueosAgenda.inicio, new Date(instante(hasta, 0, zona))))).orderBy(asc(schema.bloqueosAgenda.inicio)).limit(500),
    db.select({ id: schema.servicios.id, nombre: schema.servicios.nombre, categoria: schema.servicios.categoria, precio: schema.servicios.precio, duracionMin: schema.servicios.duracionMin })
      .from(schema.servicios).where(and(eq(schema.servicios.barberiaId, b.id), eq(schema.servicios.activo, true))).orderBy(asc(schema.servicios.orden)),
  ]);
  // NUEVO: citas registradas en las últimas 48 horas por otra persona (o por el cliente en línea) que quien ve la agenda aún no abre.
  const yo = s.usuario.id;
  const recientes = filas.filter((c) => c.creadoPor !== yo && c.creadoEn.getTime() > Date.now() - 48 * 3600000 && c.estado !== "cancelada").map((c) => c.id);
  // Si la tabla de citas vistas todavía no existe (falta el SQL 0037), no se marca ninguna como NUEVO.
  const vistas = recientes.length ? await db.select({ id: schema.citasVistas.citaId }).from(schema.citasVistas)
    .where(and(eq(schema.citasVistas.usuarioId, yo), inArray(schema.citasVistas.citaId, recientes)))
    .then((r) => new Set(r.map((x) => x.id))).catch(() => null) : new Set<string>();
  // El correo que dejó el cliente al reservar viaja con su comprobante (cola de avisos): se lee de ahí, con si ya se le mandó.
  const n = schema.notificacionesCita;
  const correos = filas.length ? await db.select({ citaId: n.citaId, tipo: n.tipo, destino: n.destino, estado: n.estado, enviadaEn: n.enviadaEn, creadoEn: n.creadoEn }).from(n)
    .where(and(eq(n.barberiaId, b.id), inArray(n.tipo, TIPOS_CORREO), inArray(n.citaId, filas.map((c) => c.id)))).orderBy(desc(n.creadoEn)) : [];
  // Lo pendiente solo se intenta mandar durante 2 horas: después ya no sale.
  // El campo de correo al reservar existe desde el 13 de diciembre de 2026 (19:14 en Tampico); antes no se podía dejar.
  const conCampo = new Date("2026-12-14T01:14:00Z").getTime();
  const correoDe = (c: (typeof filas)[number]): CitaVista["correo"] => {
    const x = correos.find((y) => y.citaId === c.id);
    // Lo último que se le mandó: el comprobante, el aviso de cambio o el de cancelación.
    if (x) return { direccion: x.destino, aviso: x.tipo === TIPO_CORREO_CAMBIO ? "cambio" : x.tipo === TIPO_CORREO_CANCELADA ? "cancelacion" : "comprobante", estado: x.estado === "enviada" ? "enviado" : x.estado === "omitida" ? "omitido" : x.creadoEn.getTime() < Date.now() - 2 * 3600e3 ? "fallo" : "pendiente", enviado: x.enviadaEn ? `${fechaLocal(x.enviadaEn, zona)} ${horaCorta(x.enviadaEn, zona)}` : undefined };
    return c.origen === "linea" && c.creadoEn.getTime() >= conCampo ? { direccion: "", estado: "sin" } : undefined;
  };
  const verPagos = s.puede("citas.pagos");
  // Citas de alguien que ya no atiende citas (o se dio de baja): su nombre se lee aparte para que la cita no se pierda.
  const faltan = [...new Set(filas.map((c) => c.barberoId))].filter((id) => !equipo.some((e) => e.id === id));
  const otros = faltan.length ? await db.select({ id: schema.usuarios.id, nombre: schema.usuarios.nombre, avatar: schema.usuarios.avatar }).from(schema.usuarios)
    .where(and(eq(schema.usuarios.barberiaId, b.id), inArray(schema.usuarios.id, faltan))) : [];
  const nombre = (id: string) => equipo.find((e) => e.id === id)?.nombre ?? otros.find((e) => e.id === id)?.nombre ?? "";
  const citas: CitaVista[] = filas.map((c) => ({
    id: c.id, folio: c.folio, cliente: c.clienteNombre, telefono: c.clienteTelefono, barberoId: c.barberoId, barbero: nombre(c.barberoId), indiferente: c.indiferente,
    fecha: fechaLocal(c.inicio, zona), hora: horaCorta(c.inicio, zona), horaFin: horaCorta(c.fin, zona), inicioMs: c.inicio.getTime(), duracion: c.duracionMin,
    servicios: c.servicios.map((x) => x.nombre), total: c.total, pagado: verPagos ? c.pagado : null, metodo: verPagos ? c.metodoPago : null,
    estadoPago: verPagos ? c.estadoPago : null, estado: c.estado, observaciones: c.observaciones, origen: c.origen,
    creada: `${fechaLocal(c.creadoEn, zona)} ${horaCorta(c.creadoEn, zona)}`, ventaId: c.ventaId,
    nueva: !!vistas && recientes.includes(c.id) && !vistas.has(c.id), correo: correoDe(c),
  }));
  const config = leerConfig(b.citasConfig);
  const finDia = (x: { inicio: Date; fin: Date }) => (fechaLocal(x.fin, zona) > fechaLocal(x.inicio, zona) ? "24:00" : horaCorta(x.fin, zona));
  return (
    <Agenda
      abrirNueva={q.nueva === "1"} abrirCompartir={q.compartir === "1"} movil={await esMovil()}
      zona={zona} hoy={hoy} dia={dia} vista={vista} persona={q.persona ?? ""} desde={desde} hasta={hasta} citas={citas} ahora={Date.now()}
      equipo={equipo.map((e) => ({ id: e.id, nombre: e.nombre, avatar: e.avatar, horario: e.horario as Horario | null }))}
      otros={otros.map((e) => ({ ...e, horario: null }))}
      servicios={servicios} horarioNegocio={b.horario as Horario} cerrados={b.diasCerrados}
      rots={config.usaRotacion ? rots : []} fijos={config.usaDescansoFijo ? config.descansosFijos : []} usaPropio={config.usaHorarioPersona}
      bloqueos={(config.usaBloqueos ? bloqueos : []).map((x) => ({ id: x.id, personaId: x.usuarioId ?? "", persona: x.usuarioId ? nombre(x.usuarioId) : "Todo el negocio", fecha: fechaLocal(x.inicio, zona), desde: horaCorta(x.inicio, zona), hasta: finDia(x), motivo: x.motivo }))}
      paso={config.pasoMin} anticipacion={config.anticipacionMinMin}
      enlace={config.enLinea && b.slug ? `/reservar/${b.slug}` : null}
      puede={{ modificar: s.puede("citas.modificar") && !s.vista, cancelar: s.puede("citas.cancelar") && !s.vista, pagos: verPagos, horarios: s.puede("citas.horarios") && !s.vista && config.usaBloqueos, cobrar: s.puede("ventas.registrar") || s.puede("ventas.registrar_otros") }}
    />
  );
}
