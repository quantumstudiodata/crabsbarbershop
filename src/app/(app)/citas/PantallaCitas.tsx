"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Avatar } from "@/components/Avatar";
import { Fl, Icono } from "@/components/Icono";
import { Modal, Selector } from "@/components/ui";
import { aHora, type Horario } from "@/lib/agenda";
import { formatoDinero } from "@/lib/money";
import {
  agendarCita, cambiarEstadoCita, horariosCita, cancelarCita, guardarHorarioPersona, guardarRotacion, horariosAgenda, quitarRotacion, reprogramarCita, type Res,
} from "./actions";
import { NuevoBloqueo } from "./MenuBloqueo";
export { NuevoBloqueo };
import { CampoFecha, CampoHora } from "@/components/Calendario";

export type CitaVista = {
  id: string; folio: string; cliente: string; telefono: string; barberoId: string; barbero: string; indiferente: boolean;
  fecha: string; hora: string; horaFin: string; inicioMs: number; duracion: number; servicios: string[]; total: number;
  pagado: number | null; metodo: string | null; estadoPago: string | null; estado: string; observaciones: string; origen: string; creada: string; ventaId: string | null;
  /** Llegó hace poco, la registró otra persona (o el cliente en línea) y quien ve la agenda aún no la abre. */ nueva: boolean;
  /** Correo que dejó el cliente al reservar en línea y si ya se le mandó el comprobante ("sin": reservó en línea y no lo dejó). */
  correo?: { direccion: string; aviso?: "comprobante" | "cambio" | "cancelacion"; estado: "enviado" | "pendiente" | "omitido" | "fallo" | "sin"; enviado?: string };
};
export type Bloqueo = { id: string; personaId: string; persona: string; fecha: string; desde: string; hasta: string; motivo: string };
export type Persona = { id: string; nombre: string; avatar: string; horario: Horario | null };
type Servicio = { id: string; nombre: string; categoria: string; precio: number; duracionMin: number };
export type Rot = { persona1: string; persona2: string; dia1: number; dia2: number; semanaInicio: string; activo: boolean; estaSemana: { dia: number; persona: string }[] };

const ESTADO: Record<string, string> = { apartada: "Apartada", en_espera: "En espera", llego: "Llegó", en_atencion: "En atención", completada: "Completada", no_asistio: "No asistió", cancelada: "Cancelada" };
const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const DIAS_L = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const ORDEN = [1, 2, 3, 4, 5, 6, 0];
const primer = (n: string) => n.split(" ")[0];
const lunesDe = (f: string) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
const dow = (f: string) => new Date(`${f}T12:00:00Z`).getUTCDay();
const fechaTxt = (f: string) => `${DIAS_L[dow(f)]} ${Number(f.slice(8))} de ${["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"][Number(f.slice(5, 7)) - 1]}`;
const activa = (e: string) => ["apartada", "en_espera", "llego", "en_atencion"].includes(e);

export function Chip({ e }: { e: string }) {
  return <span className={`chip-cita e-${e}`}><i />{ESTADO[e] ?? e}</span>;
}

export function DetalleCita({ c, cerrar, puede, equipo, avisar }: { c: CitaVista; cerrar: () => void; puede: { modificar: boolean; cancelar: boolean; pagos: boolean; cobrar: boolean }; equipo: Persona[]; avisar: (r: Res) => void }) {
  const [pend, iniciar] = useTransition();
  const [modo, setModo] = useState<"ver" | "cancelar" | "cambiar">("ver");
  const [motivo, setMotivo] = useState("");
  const correr = (f: () => Promise<Res>) => iniciar(async () => { const r = await f(); avisar(r); if (!r.error) cerrar(); });
  const tel = c.telefono.replace(/\D/g, "");
  const pendiente = c.pagado !== null ? Math.max(c.total - c.pagado, 0) : null;
  if (modo === "cambiar") return <Agendar equipo={equipo} servicios={[]} dia={c.fecha} hoy={c.fecha} cerrar={cerrar} avisar={avisar} cambiar={c} />;
  return (
    <Modal abierto cerrar={cerrar} etiqueta={`Cita ${c.folio}`} titulo={c.cliente}>
      {modo === "ver" ? (
        <div className="pila" style={{ gap: 12 }}>
          <div className="entre"><Chip e={c.estado} /><span className="fila" style={{ gap: 6 }}>
            <a className="ct-bt" href={`tel:${tel}`}>Llamar</a>
            <a className="ct-bt" href={`https://wa.me/${tel.length === 10 ? `52${tel}` : tel}`} target="_blank" rel="noreferrer">WhatsApp</a>
          </span></div>
          <div className="datos resumen-cfg">
            <div><span>Teléfono</span><b>{c.telefono}</b></div>
            {c.correo && (
              <div><span>Correo</span>
                {c.correo.estado === "sin" ? <b className="muted" style={{ fontWeight: 500 }}>No dejó correo</b>
                  : <b className="cita-correo"><a href={`mailto:${c.correo.direccion}`}>{c.correo.direccion}</a>
                    <small>{(() => {
                      const q = c.correo.aviso === "cambio" ? "Aviso del cambio" : c.correo.aviso === "cancelacion" ? "Aviso de la cancelación" : "Comprobante";
                      const el = c.correo.aviso === "comprobante" || !c.correo.aviso ? "el comprobante" : c.correo.aviso === "cambio" ? "el aviso del cambio" : "el aviso de la cancelación";
                      return c.correo.estado === "enviado" ? `${q} enviado${c.correo.enviado ? ` el ${fechaTxt(c.correo.enviado.slice(0, 10))}, ${c.correo.enviado.slice(11)}` : ""}`
                        : c.correo.estado === "omitido" ? `No se le mandó ${el}` : c.correo.estado === "fallo" ? `No se pudo mandar ${el}` : `${q} por mandar`;
                    })()}</small></b>}
              </div>
            )}
            <div><span>Servicios</span><b>{c.servicios.join(", ")}</b></div>
            <div><span>Atiende</span><b>{c.indiferente ? "Cualquiera disponible" : c.barbero}</b></div>
            <div><span>Fecha</span><b>{fechaTxt(c.fecha)}</b></div>
            <div><span>Hora</span><b>{c.hora} a {c.horaFin}, {c.duracion} min</b></div>
            <div><span>Precio</span><b>{formatoDinero(c.total)}</b></div>
            {puede.pagos && c.pagado !== null && <>
              <div><span>Pagado</span><b>{formatoDinero(c.pagado)}{c.metodo ? `, ${c.metodo}` : ""}</b></div>
              <div><span>Por pagar</span><b>{formatoDinero(pendiente ?? 0)}</b></div>
            </>}
            {c.observaciones && <div><span>Observaciones</span><b>{c.observaciones}</b></div>}
            <div><span>Registrada</span><b>{c.origen === "linea" ? "En línea" : "En el negocio"}, {c.creada}</b></div>
          </div>
          {puede.modificar && activa(c.estado) && (
            <div className="acc-cita">
              {c.estado === "en_espera" && <button type="button" className="bt sec chico" disabled={pend} onClick={() => correr(() => cambiarEstadoCita(c.id, "llego"))}>Llegó</button>}
              {(c.estado === "en_espera" || c.estado === "llego") && <button type="button" className="bt sec chico" disabled={pend} onClick={() => correr(() => cambiarEstadoCita(c.id, "en_atencion"))}>En atención</button>}
              <button type="button" className="bt sec chico" disabled={pend} onClick={() => correr(() => cambiarEstadoCita(c.id, "completada"))}>Completada</button>
              {c.estado === "en_espera" && <button type="button" className="bt sec chico" disabled={pend} onClick={() => correr(() => cambiarEstadoCita(c.id, "no_asistio"))}>No asistió</button>}
              {(c.estado === "en_espera" || c.estado === "llego") && <button type="button" className="bt sec chico" onClick={() => setModo("cambiar")}><Icono n="calendario" />Cambiar horario</button>}
            </div>
          )}
          <div className="entre acc-fin">
            {puede.cancelar && activa(c.estado) ? <button type="button" className="link-c peligro-t" onClick={() => setModo("cancelar")}>Cancelar cita</button> : <span />}
            {puede.cobrar && !c.ventaId && c.estado !== "cancelada" && c.estado !== "no_asistio" && <Link className="bt chico" href={`/cobrar?cita=${c.id}`}>Cobrar<Fl /></Link>}
          </div>
        </div>
      ) : (
        <div className="pila" style={{ gap: 12 }}>
          <p className="muted" style={{ margin: 0 }}>Se le avisará al cliente que su cita se canceló.</p>
          <label className="campo"><span>Motivo (opcional)</span><input className="input" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={200} placeholder="Ejemplo: el cliente pidió cancelar" /></label>
          <div className="acciones"><button type="button" className="bt peligro" disabled={pend} onClick={() => correr(() => cancelarCita(c.id, motivo))}>Sí, cancelar cita<Fl /></button></div>
        </div>
      )}
    </Modal>
  );
}

/** Agendar una cita desde el negocio (o cambiar el horario de una existente). */
function Agendar({ equipo, servicios, dia, hoy, cerrar, avisar, cambiar }: { equipo: Persona[]; servicios: Servicio[]; dia: string; hoy: string; cerrar: () => void; avisar: (r: Res) => void; cambiar?: CitaVista }) {
  const [elegidos, setElegidos] = useState<string[]>([]);
  const [persona, setPersona] = useState(cambiar?.barberoId ?? "");
  const [fecha, setFecha] = useState(dia < hoy ? hoy : dia);
  const [libres, setLibres] = useState<{ minuto: number; personas: string[] }[] | null>(null);
  const [minuto, setMinuto] = useState<number | null>(null);
  const [nombre, setNombre] = useState("");
  const [tel, setTel] = useState("");
  const [obs, setObs] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pend, iniciar] = useTransition();
  const cats = useMemo(() => [...new Set(servicios.map((s) => s.categoria))], [servicios]);
  const ids = cambiar ? null : elegidos;
  useEffect(() => {
    setMinuto(null);
    if (!cambiar && !elegidos.length) { setLibres(null); return; }
    let vivo = true;
    (async () => {
      // Al cambiar una cita se usan sus mismos servicios: se piden por duración con la persona elegida.
      const r = cambiar ? await horariosCita(cambiar.id, fecha, persona) : await horariosAgenda(fecha, ids!, persona || null);
      if (vivo) setLibres(r);
    })();
    return () => { vivo = false; };
  }, [fecha, persona, elegidos.join(","), cambiar?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = servicios.filter((s) => elegidos.includes(s.id)).reduce((a, s) => a + s.precio, 0);
  const guardar = () => iniciar(async () => {
    if (minuto === null) { setError("Elige la hora."); return; }
    const r = cambiar
      ? await reprogramarCita(cambiar.id, fecha, minuto, persona || libres?.find((x) => x.minuto === minuto)?.personas[0] || cambiar.barberoId)
      : await agendarCita({ servicioIds: elegidos, persona: persona || null, fecha, minuto, nombre, telefono: tel, observaciones: obs });
    if (r.error) setError(r.error); else { avisar(r); cerrar(); }
  });
  return (
    <Modal abierto cerrar={cerrar} etiqueta={cambiar ? `Cita ${cambiar.folio}` : "Nueva cita"} titulo={cambiar ? "Cambiar horario" : "Agendar cita"} ancho>
      <div className="pila form-cita">
        {!cambiar && (
          <div className="campo"><span>Servicios</span>
            <div className="svc-cita">
              {cats.map((c) => (
                <div key={c} className="grupo-sc"><small>{c}</small>
                  <div>{servicios.filter((s) => s.categoria === c).map((s) => (
                    <button type="button" key={s.id} className={elegidos.includes(s.id) ? "on" : ""} aria-pressed={elegidos.includes(s.id)} onClick={() => setElegidos(elegidos.includes(s.id) ? elegidos.filter((x) => x !== s.id) : [...elegidos, s.id])}>
                      {s.nombre}<small>{formatoDinero(s.precio)}</small>
                    </button>
                  ))}</div>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="fila-eg">
          <div className="campo"><span>Atiende</span>
            <Selector etiqueta="Quién atiende" valor={persona} onChange={setPersona} opciones={[...(cambiar ? [] : [{ valor: "", texto: "Cualquiera disponible" }]), ...equipo.map((e) => ({ valor: e.id, texto: primer(e.nombre), icono: <Avatar avatar={e.avatar} nombre={e.nombre} t={18} /> }))]} />
          </div>
          <div className="campo"><span>Día</span><CampoFecha valor={fecha} min={hoy} cambiar={setFecha} etiqueta="Día" /></div>
        </div>
        <div className="campo"><span>Hora</span>
          {libres === null ? <small className="muted">{cambiar ? "Buscando horarios…" : "Elige los servicios para ver los horarios libres."}</small>
            : libres.length === 0 ? <small className="muted">No hay horarios libres ese día.</small>
            : <div className="horas-c">{libres.map((x) => <button type="button" key={x.minuto} className={minuto === x.minuto ? "on" : ""} onClick={() => setMinuto(x.minuto)}>{aHora(x.minuto)}</button>)}</div>}
        </div>
        {!cambiar && (
          <>
            <div className="fila-eg">
              <label className="campo"><span>Cliente</span><input className="input" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} placeholder="Nombre" /></label>
              <label className="campo"><span>Teléfono</span><input className="input" inputMode="tel" value={tel} onChange={(e) => setTel(e.target.value)} placeholder="10 dígitos" /></label>
            </div>
            <label className="campo"><span>Observaciones (opcional)</span><input className="input" value={obs} onChange={(e) => setObs(e.target.value)} maxLength={300} /></label>
          </>
        )}
        {error && <p className="aviso error" style={{ margin: 0 }}>{error}</p>}
        <div className="entre">
          {!cambiar ? <span className="muted">{elegidos.length ? `Total ${formatoDinero(total)}` : ""}</span> : <span />}
          <button type="button" className="bt" disabled={pend} onClick={guardar}>{pend ? "Guardando…" : cambiar ? "Guardar cambio" : "Agendar"}<Fl /></button>
        </div>
      </div>
    </Modal>
  );
}



export function EditorSemana({ valor, onChange }: { valor: Horario; onChange: (h: Horario) => void }) {
  return (
    <div className="ed-semana">
      {ORDEN.map((d) => {
        const v = valor[String(d)];
        return (
          <div key={d} className={`dia-ed ${v ? "" : "off"}`}>
            <button type="button" className={`dia-b ${v ? "on" : ""}`} aria-pressed={!!v} onClick={() => { const n = { ...valor }; if (v) delete n[String(d)]; else n[String(d)] = ["10:00", "20:00"]; onChange(n); }}>{DIAS[d]}</button>
            {v ? (
              <span className="horas-ed">
                <CampoHora valor={v[0]} cambiar={(h) => onChange({ ...valor, [String(d)]: [h, v[1]] })} etiqueta={`Entrada ${DIAS_L[d]}`} />
                <span className="muted">a</span>
                <CampoHora valor={v[1]} cambiar={(h) => onChange({ ...valor, [String(d)]: [v[0], h] })} etiqueta={`Salida ${DIAS_L[d]}`} />
              </span>
            ) : <small className="muted">Cerrado</small>}
          </div>
        );
      })}
    </div>
  );
}

export function EditarHorario({ persona, negocio, cerrar, avisar }: { persona: Persona; negocio: Horario; cerrar: () => void; avisar: (r: Res) => void }) {
  const [propio, setPropio] = useState(!!persona.horario);
  const [h, setH] = useState<Horario>(persona.horario ?? negocio);
  const [error, setError] = useState<string | null>(null);
  const [pend, iniciar] = useTransition();
  return (
    <Modal abierto cerrar={cerrar} etiqueta="Horario" titulo={primer(persona.nombre)}>
      <div className="pila" style={{ gap: 12 }}>
        <nav className="seg chico" aria-label="Tipo de horario">
          <button type="button" aria-current={!propio ? "page" : undefined} onClick={() => setPropio(false)}>Igual que el negocio</button>
          <button type="button" aria-current={propio ? "page" : undefined} onClick={() => setPropio(true)}>Horario propio</button>
        </nav>
        {propio ? <EditorSemana valor={h} onChange={setH} /> : <small className="muted">Trabaja en el horario del negocio. El descanso rotativo se aplica aparte.</small>}
        {error && <p className="aviso error" style={{ margin: 0 }}>{error}</p>}
        <div className="acciones"><button type="button" className="bt" disabled={pend} onClick={() => iniciar(async () => { const r = await guardarHorarioPersona(persona.id, propio ? h : null, true); if (r.error) setError(r.error); else { avisar(r); cerrar(); } })}>Guardar<Fl /></button></div>
      </div>
    </Modal>
  );
}

export function EditarRotacion({ equipo: todos, actual, dia, cerrar, avisar, excluir = [] }: { equipo: Persona[]; actual: Rot | null; dia: string; cerrar: () => void; avisar: (r: Res) => void; excluir?: string[] }) {
  // Quien ya tiene descanso fijo no aparece: cada persona tiene un solo modo de descanso.
  const equipo = todos.filter((e) => !excluir.includes(e.id));
  const [p1, setP1] = useState(actual?.persona1 ?? equipo[0]?.id ?? "");
  const [p2, setP2] = useState(actual?.persona2 ?? equipo[1]?.id ?? "");
  const [d1, setD1] = useState(String(actual?.dia1 ?? 1));
  const [d2, setD2] = useState(String(actual?.dia2 ?? 3));
  const [inicio, setInicio] = useState(actual?.semanaInicio ?? lunesDe(dia));
  const [error, setError] = useState<string | null>(null);
  const [pend, iniciar] = useTransition();
  const personas = equipo.map((e) => ({ valor: e.id, texto: primer(e.nombre), icono: <Avatar avatar={e.avatar} nombre={e.nombre} t={18} /> }));
  const dias = ORDEN.map((d) => ({ valor: String(d), texto: DIAS_L[d][0].toUpperCase() + DIAS_L[d].slice(1) }));
  const n = (id: string) => primer(equipo.find((e) => e.id === id)?.nombre ?? "");
  const lunes = lunesDe(inicio);
  return (
    <Modal abierto cerrar={cerrar} etiqueta="Horarios" titulo="Descanso rotativo">
      <div className="pila" style={{ gap: 12 }}>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>En la semana de inicio, la primera persona descansa el primer día y la segunda el segundo día. La semana siguiente se invierte, y así sucesivamente.</p>
        {excluir.length > 0 && <small className="ac-nota">No aparecen quienes ya tienen descanso fijo.</small>}
        {equipo.length < 2 && <p className="aviso" style={{ margin: 0 }}>Se necesitan dos personas sin descanso fijo para la rotación.</p>}
        <div className="fila-eg">
          <div className="campo"><span>Primera persona</span><Selector etiqueta="Primera persona" valor={p1} onChange={setP1} opciones={personas} /></div>
          <div className="campo"><span>Descansa el</span><Selector etiqueta="Primer día" valor={d1} onChange={setD1} opciones={dias} /></div>
        </div>
        <div className="fila-eg">
          <div className="campo"><span>Segunda persona</span><Selector etiqueta="Segunda persona" valor={p2} onChange={setP2} opciones={personas} /></div>
          <div className="campo"><span>Descansa el</span><Selector etiqueta="Segundo día" valor={d2} onChange={setD2} opciones={dias} /></div>
        </div>
        <div className="campo"><span>Semana de inicio</span><CampoFecha valor={inicio} cambiar={setInicio} etiqueta="Semana de inicio" /></div>
        <div className="ejemplo-p rot-ej">
          <span><small>Semana del {Number(lunes.slice(8))} {MESES[Number(lunes.slice(5, 7)) - 1]}</small><span>{n(p1)} descansa el {DIAS_L[Number(d1)]}, {n(p2)} el {DIAS_L[Number(d2)]}</span></span>
          <span><small>Semana siguiente</small><span>{n(p1)} descansa el {DIAS_L[Number(d2)]}, {n(p2)} el {DIAS_L[Number(d1)]}</span></span>
        </div>
        {error && <p className="aviso error" style={{ margin: 0 }}>{error}</p>}
        <div className="entre">
          {actual ? <button type="button" className="link-c peligro-t" disabled={pend} onClick={() => iniciar(async () => { avisar(await quitarRotacion()); cerrar(); })}>Quitar descanso rotativo</button> : <span />}
          <button type="button" className="bt" disabled={pend || equipo.length < 2} onClick={() => iniciar(async () => { const r = await guardarRotacion({ persona1: p1, persona2: p2, dia1: Number(d1), dia2: Number(d2), semanaInicio: inicio, activo: true }); if (r.error) setError(r.error); else { avisar(r); cerrar(); } })}>Guardar<Fl /></button>
        </div>
      </div>
    </Modal>
  );
}

/** Capa flotante que se cierra al tocar fuera o con Escape. */
export function Flotante({ cerrar, className, rol, children }: { cerrar: () => void; className: string; rol: "menu" | "dialog"; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fuera = (e: MouseEvent) => { if (!ref.current?.parentElement?.contains(e.target as Node)) cerrar(); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") cerrar(); };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", tecla); };
  }, [cerrar]);
  return <div ref={ref} className={`ag-flot ${className}`} role={rol}>{children}</div>;
}

/** Compartir reservaciones: código QR a la vista, el enlace y las formas de enviarlo. */
export function Compartir({ enlace: base, cerrar }: { enlace: string; cerrar: () => void }) {
  const [copiado, setCopiado] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  // Qué se comparte: la página para reservar o solo la carta de servicios y precios (cuando un cliente pregunta precios).
  const [que, setQue] = useState<"reservar" | "precios">("reservar");
  const precios = que === "precios";
  const enlace = precios ? `${base}/servicios` : base;
  const url = typeof window === "undefined" ? enlace : `${window.location.origin}${enlace}`;
  const corto = url.replace(/^https?:\/\/(www\.)?/, "");
  useEffect(() => {
    let vivo = true;
    import("qrcode").then(({ default: QR }) => QR.toString(url, { type: "svg", margin: 1, color: { dark: "#13171c", light: "#ffffff" } })).then((x) => { if (vivo) setQr(x); }).catch(() => {});
    return () => { vivo = false; };
  }, [url]);
  const copiar = () => navigator.clipboard?.writeText(url).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 1800); });
  const texto = precios ? `Estos son nuestros servicios y precios: ${url}` : `Agenda tu cita en línea aquí: ${url}`;
  const titulo = precios ? "Servicios y precios" : "Reserva tu cita";
  const imprimir = () => {
    if (!qr) return;
    const w = window.open("", "_blank", "width=480,height=640");
    if (!w) return;
    w.document.write(`<title>${titulo}</title><body style="font-family:system-ui;text-align:center;padding:40px"><h2 style="margin:0 0 6px">${titulo}</h2><p style="color:#555;margin:0 0 20px">Escanea el código con tu teléfono</p><div style="width:280px;margin:0 auto">${qr}</div><p style="margin-top:16px;font-size:14px">${corto}</p><script>setTimeout(()=>print(),300)</` + `script></body>`);
    w.document.close();
  };
  return (
    <Flotante cerrar={cerrar} className="ag-comp ag-comp2" rol="dialog">
      <div className="ag-comp-cab"><span><b>Compartir</b><small>{precios ? "Tus servicios con sus precios, por si un cliente pregunta" : "Tus clientes agendan solos desde este enlace"}</small></span><button type="button" className="icb" onClick={cerrar} aria-label="Cerrar"><Icono n="cerrar" /></button></div>
      <div className="seg-p agc-que" role="radiogroup" aria-label="Qué compartir">
        <button type="button" role="radio" aria-checked={!precios} onClick={() => { setQue("reservar"); setCopiado(false); }}>Para reservar</button>
        <button type="button" role="radio" aria-checked={precios} onClick={() => { setQue("precios"); setCopiado(false); }}>Servicios y precios</button>
      </div>
      <div className="agc-qr">{qr ? <div className="qr" dangerouslySetInnerHTML={{ __html: qr }} /> : <div className="qr" />}</div>
      <button type="button" className="agc-enl" onClick={copiar} aria-label="Copiar enlace"><span>{corto}</span><Icono n={copiado ? "palomita" : "copiar"} /></button>
      {copiado && <small className="ag-ok">Enlace copiado</small>}
      <div className="agc-acc">
        <a className="bt" href={`https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noreferrer"><Icono n="enviar" />WhatsApp</a>
        <button type="button" className="bt sec" onClick={imprimir} disabled={!qr}><Icono n="imprimir" />Imprimir QR</button>
      </div>
      <a className="agc-ver" href={`${enlace}?desde=agenda`}><Icono n="ojo" />Ver la página como la ve el cliente</a>
    </Flotante>
  );
}

