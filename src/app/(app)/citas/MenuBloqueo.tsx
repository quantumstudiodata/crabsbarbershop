"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Fl, Icono } from "@/components/Icono";
import { Interruptor, Modal, Selector } from "@/components/ui";
import { CampoFecha, CampoHora } from "@/components/Calendario";
import { bloquearDias, bloquearHorario, misBloqueos, quitarBloqueo, type Res } from "./actions";

export type PersonaBloqueo = { id: string; nombre: string };
const primer = (n: string) => n.split(" ")[0];
const sumar = (f: string, n: number) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const fechaCorta = (f: string) => `${DIAS[new Date(`${f}T12:00:00Z`).getUTCDay()]} ${Number(f.slice(8))} ${MESES[Number(f.slice(5, 7)) - 1]}`;

/** Bloquear unas horas o un día: a quién, qué día, de qué hora a qué hora y el motivo. */
export function NuevoBloqueo({ equipo, dia, cerrar, avisar, personaInicial = "", titulo = "Bloquear horario o día", desdeInicial = "14:00", hastaInicial = "15:00" }: {
  equipo: PersonaBloqueo[]; dia: string; cerrar: () => void; avisar: (r: Res) => void; personaInicial?: string; titulo?: string; desdeInicial?: string; hastaInicial?: string;
}) {
  // Con una sola persona, bloquear "todo el negocio" o a esa persona es lo mismo: no se pregunta.
  const unaPersona = equipo.length <= 1;
  const [quien, setQuien] = useState(personaInicial);
  const [fecha, setFecha] = useState(dia);
  const [desde, setDesde] = useState(desdeInicial);
  const [hasta, setHasta] = useState(hastaInicial);
  const [todoDia, setTodoDia] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pend, iniciar] = useTransition();
  return (
    <Modal abierto cerrar={cerrar} etiqueta="Horarios" titulo={titulo}>
      <div className="pila" style={{ gap: 12 }}>
        <div className="fila-eg">
          {!unaPersona && <div className="campo"><span>A quién</span><Selector etiqueta="A quién" valor={quien} onChange={setQuien} opciones={[{ valor: "", texto: "Todo el negocio" }, ...equipo.map((e) => ({ valor: e.id, texto: primer(e.nombre) }))]} /></div>}
          <div className="campo"><span>Día</span><CampoFecha valor={fecha} cambiar={setFecha} etiqueta="Día" /></div>
        </div>
        <div className="ac-sw"><span><b>Todo el día</b><small>Para días festivos, vacaciones o cuando el negocio no abre.</small></span><Interruptor etiqueta="Todo el día" checked={todoDia} onChange={setTodoDia} /></div>
        {!todoDia && (
          <div className="fila-eg horario-p">
            <div className="campo"><span>De</span><CampoHora valor={desde} cambiar={setDesde} etiqueta="Desde" /></div>
            <div className="campo"><span>A</span><CampoHora valor={hasta} cambiar={setHasta} etiqueta="Hasta" /></div>
          </div>
        )}
        <label className="campo"><span>Motivo (opcional)</span><input className="input" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={120} placeholder={todoDia ? "Ejemplo: día festivo, vacaciones" : "Ejemplo: comida, cita médica"} /></label>
        {error && <p className="aviso error" style={{ margin: 0 }}>{error}</p>}
        <div className="acciones"><button type="button" className="bt" disabled={pend} onClick={() => iniciar(async () => { const r = await bloquearHorario({ usuarioId: quien || null, fecha, desde: todoDia ? "00:00" : desde, hasta: todoDia ? "24:00" : hasta, motivo }); if (r.error) setError(r.error); else { avisar(r); cerrar(); } })}>Bloquear<Fl /></button></div>
      </div>
    </Modal>
  );
}

type Rapido = null | "descanso" | "horas" | "manana" | "vacaciones" | "ver";

/**
 * Menú de tres puntos para bloquear sin entrar a Configuración: hoy descanso, unas horas, cerrar mañana, vacaciones y la lista de bloqueos.
 * Va en Inicio y en Citas y agenda.
 */
/**
 * Botón Bloquear con su menú de bloqueo rápido. `dia`: el día que se está viendo en la agenda (para Bloquear unas horas);
 * `texto`: la palabra junto al candado, para que se entienda qué hace.
 */
export function MenuBloqueo({ equipo, hoy, dia, persona = "", avisar, className = "", texto }: { equipo: PersonaBloqueo[]; hoy: string; dia?: string; persona?: string; avisar?: (r: Res) => void; className?: string; texto?: string }) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [rapido, setRapido] = useState<Rapido>(null);
  const [aviso, setAviso] = useState<Res>({});
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setAbierto(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierto(false); };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", tecla); };
  }, [abierto]);
  const listo = (r: Res) => { (avisar ?? setAviso)(r); router.refresh(); };
  const elegir = (r: Rapido) => { setAbierto(false); setRapido(r); };
  const opciones: [Rapido, string, string, string][] = [
    ["descanso", "reloj", "Hoy descanso", "Nadie puede reservar hoy"],
    ["horas", "candado", "Bloquear unas horas", "Comida, una cita médica, un pendiente"],
    ["manana", "calendario", "Cerrar mañana", "Todo el día de mañana"],
    ["vacaciones", "chispa", "Vacaciones", "Varios días seguidos"],
    ["ver", "lista", "Ver mis bloqueos", "Los que vienen, para quitarlos"],
  ];
  return (
    <div className={`mb-w ${className}`} ref={ref}>
      <button type="button" className={`ag-bt mb-bt${texto ? " con-texto" : ""}`} aria-haspopup="menu" aria-expanded={abierto} aria-label={texto ? undefined : "Bloquear horarios"} title="Bloquear horarios" onClick={() => setAbierto(!abierto)}><Icono n="candado" />{texto && <span>{texto}</span>}</button>
      {abierto && (
        <div className="ag-flot mb-menu" role="menu">
          <small className="mb-tit">Bloqueo rápido</small>
          {opciones.map(([k, ic, t, d]) => (
            <button key={k} type="button" role="menuitem" className="mb-it" onClick={() => elegir(k)}>
              <span className="mb-ic"><Icono n={ic} /></span><span><b>{t}</b><small>{d}</small></span>
            </button>
          ))}
        </div>
      )}
      {!avisar && aviso.mensaje && !aviso.error && <p className="aviso ok mb-aviso" role="status">{aviso.mensaje}</p>}
      {rapido === "horas" && <NuevoBloqueo equipo={equipo} dia={dia && dia > hoy ? dia : hoy} personaInicial={persona} titulo="Bloquear unas horas" cerrar={() => setRapido(null)} avisar={listo} />}
      {(rapido === "descanso" || rapido === "manana" || rapido === "vacaciones") && (
        <BloquearDias tipo={rapido} equipo={equipo} hoy={hoy} persona={persona} cerrar={() => setRapido(null)} avisar={listo} />
      )}
      {rapido === "ver" && <VerBloqueos equipo={equipo} cerrar={() => setRapido(null)} avisar={listo} />}
    </div>
  );
}

export function BloquearDias({ tipo, equipo, hoy, persona, cerrar, avisar }: { tipo: "descanso" | "manana" | "vacaciones"; equipo: PersonaBloqueo[]; hoy: string; persona: string; cerrar: () => void; avisar: (r: Res) => void }) {
  const unaPersona = equipo.length <= 1;
  const [quien, setQuien] = useState(persona);
  const inicio = tipo === "descanso" ? hoy : sumar(hoy, 1);
  const [desde, setDesde] = useState(inicio);
  const [hasta, setHasta] = useState(tipo === "vacaciones" ? sumar(hoy, 7) : inicio);
  const [motivo, setMotivo] = useState(tipo === "vacaciones" ? "Vacaciones" : "Descanso");
  const [error, setError] = useState<string | null>(null);
  const [pend, iniciar] = useTransition();
  const titulo = tipo === "descanso" ? "¿Hoy descansas?" : tipo === "manana" ? "¿Cerrar mañana?" : "Vacaciones";
  const que = tipo === "descanso" ? `Se bloquea todo el día de hoy, ${fechaCorta(hoy)}.` : tipo === "manana" ? `Se bloquea todo el día de mañana, ${fechaCorta(inicio)}.` : null;
  return (
    <Modal abierto cerrar={cerrar} etiqueta="Bloqueo rápido" titulo={titulo}>
      <div className="pila" style={{ gap: 12 }}>
        {que && <p className="muted" style={{ margin: 0 }}>{que} Nadie podrá reservar en línea. Las citas que ya estaban agendadas se quedan: revísalas en tu agenda.</p>}
        {!unaPersona && <div className="campo"><span>A quién</span><Selector etiqueta="A quién" valor={quien} onChange={setQuien} opciones={[{ valor: "", texto: "Todo el negocio" }, ...equipo.map((e) => ({ valor: e.id, texto: primer(e.nombre) }))]} /></div>}
        {tipo === "vacaciones" && (
          <>
            <div className="fila-eg">
              <div className="campo"><span>Desde</span><CampoFecha valor={desde} cambiar={(f) => { setDesde(f); if (hasta < f) setHasta(f); }} min={hoy} etiqueta="Desde" /></div>
              <div className="campo"><span>Hasta</span><CampoFecha valor={hasta} cambiar={setHasta} min={desde} etiqueta="Hasta" /></div>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>Nadie podrá reservar en esos días. Las citas que ya estaban agendadas se quedan.</p>
          </>
        )}
        <label className="campo"><span>Motivo (opcional)</span><input className="input" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={120} /></label>
        {error && <p className="aviso error" style={{ margin: 0 }}>{error}</p>}
        <div className="acciones">
          <button type="button" className="bt sec solo" onClick={cerrar}>Cancelar</button>
          <button type="button" className="bt" disabled={pend} onClick={() => iniciar(async () => {
            const r = await bloquearDias({ usuarioId: quien || null, desde, hasta: tipo === "vacaciones" ? hasta : desde, motivo });
            if (r.error) setError(r.error); else { avisar(r); cerrar(); }
          })}>{pend ? "Bloqueando…" : "Sí, bloquear"}<Fl /></button>
        </div>
      </div>
    </Modal>
  );
}

export function VerBloqueos({ equipo, cerrar, avisar }: { equipo: PersonaBloqueo[]; cerrar: () => void; avisar: (r: Res) => void }) {
  const [lista, setLista] = useState<Awaited<ReturnType<typeof misBloqueos>> | null>(null);
  const [pend, iniciar] = useTransition();
  useEffect(() => { misBloqueos().then(setLista).catch(() => setLista([])); }, []);
  const quien = (id: string) => (id ? primer(equipo.find((e) => e.id === id)?.nombre ?? "Una persona") : "Todo el negocio");
  return (
    <Modal abierto cerrar={cerrar} etiqueta="Bloqueo rápido" titulo="Tus bloqueos">
      {lista === null ? <p className="muted">Cargando…</p> : !lista.length ? <p className="muted" style={{ margin: 0 }}>No tienes días ni horas bloqueadas de hoy en adelante.</p> : (
        <ul className="mb-lista">
          {lista.map((b) => (
            <li key={b.id}>
              <span>
                <b>{fechaCorta(b.fecha)}, {b.desde === "00:00" && b.hasta === "24:00" ? "todo el día" : `${b.desde} a ${b.hasta}`}</b>
                <small>{equipo.length > 1 ? quien(b.personaId) : ""}{equipo.length > 1 && b.motivo ? ", " : ""}{b.motivo}</small>
              </span>
              <button type="button" className="bt chico sec" disabled={pend} onClick={() => iniciar(async () => { const r = await quitarBloqueo(b.id); avisar(r); if (!r.error) setLista((l) => (l ?? []).filter((x) => x.id !== b.id)); })}>Quitar</button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
