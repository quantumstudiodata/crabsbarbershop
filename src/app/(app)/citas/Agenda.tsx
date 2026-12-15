"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Avatar } from "@/components/Avatar";
import { Icono } from "@/components/Icono";
import { Modal } from "@/components/ui";
import { useVivo } from "@/components/useVivo";
import { aHora, aMin, ahoraEnZona, ventanaDelDia, type DescansoFijo, type Horario, type Rotacion } from "@/lib/agenda";
import { bloquearHorario, marcarVista, quitarBloqueo, type Res } from "./actions";
import { BloquearDias, NuevoBloqueo, VerBloqueos } from "./MenuBloqueo";
import { NuevaCita } from "./NuevaCita";
import { Chip, Compartir, DetalleCita, type Bloqueo, type CitaVista, type Persona } from "./PantallaCitas";

/*
 * Citas y agenda con el diseño "Mes y lista": Día, Semana y Mes, la lista del día en vivo,
 * las citas nuevas marcadas hasta que se abren y acciones al tocar cualquier hora de la agenda.
 */

export type Vista = "dia" | "semana" | "mes";
type Servicio = { id: string; nombre: string; categoria: string; precio: number; duracionMin: number };
type Slot = { dia: string; min: number; p?: Persona };
type Menu = null | "horas" | "descanso" | "vacaciones" | "ver";

const DIAS_C = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const DIAS_L = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const PUNTO: Record<string, string> = { en_atencion: "#13171c", llego: "#2b4a5f", en_espera: "#9aa9b6", apartada: "#a5afb8", completada: "#c3cad1", no_asistio: "#a33b2c", cancelada: "#d5dbe0" };
const sumar = (f: string, n: number) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const lunesDe = (f: string) => sumar(f, -((new Date(`${f}T12:00:00Z`).getUTCDay() + 6) % 7));
const dow = (f: string) => new Date(`${f}T12:00:00Z`).getUTCDay();
const dian = (f: string) => Number(f.slice(8));
const mesDe = (f: string) => Number(f.slice(5, 7)) - 1;
const primer = (n: string) => n.split(" ")[0];
const corto = (n: string) => { const [a, b] = n.split(" "); return b ? `${a} ${b[0]}.` : a; };
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const finDe = (b: Bloqueo) => (b.hasta === "24:00" || aMin(b.hasta) <= aMin(b.desde) ? 24 * 60 : aMin(b.hasta));
const enCurso = (e: string) => e !== "cancelada";

// Citas que se enciman se ponen lado a lado: [carril, carriles del grupo].
function carriles(lista: CitaVista[]) {
  const out = new Map<string, [number, number]>();
  let grupo: [CitaVista, number][] = [], fin = -1, finCarril: number[] = [];
  const cerrar = () => grupo.forEach(([c, l]) => out.set(c.id, [l, finCarril.length]));
  for (const c of [...lista].sort((a, b) => a.inicioMs - b.inicioMs)) {
    const ini = aMin(c.hora);
    if (ini >= fin) { cerrar(); grupo = []; finCarril = []; }
    let l = finCarril.findIndex((f) => f <= ini);
    if (l < 0) { l = finCarril.length; finCarril.push(0); }
    finCarril[l] = ini + c.duracion; grupo.push([c, l]); fin = Math.max(fin, ini + c.duracion);
  }
  cerrar();
  return out;
}

function Seg<T extends string>({ items, on, cambiar, ancho = false, etiqueta }: { items: [T, React.ReactNode][]; on: T; cambiar: (v: T) => void; ancho?: boolean; etiqueta: string }) {
  return (
    <div className={`am-seg${ancho ? " ancho" : ""}`} role="tablist" aria-label={etiqueta}>
      {items.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={k === on} onClick={() => cambiar(k)}>{t}</button>)}
    </div>
  );
}

export function Agenda(p: {
  zona: string; hoy: string; dia: string; vista: Vista; persona: string; movil: boolean; desde: string; hasta: string;
  citas: CitaVista[]; ahora: number; equipo: Persona[]; otros: Persona[]; servicios: Servicio[];
  horarioNegocio: Horario; cerrados: string[]; rots: Rotacion[]; fijos: DescansoFijo[]; usaPropio: boolean;
  bloqueos: Bloqueo[]; paso: number; anticipacion: number; enlace: string | null; abrirNueva?: boolean; abrirCompartir?: boolean;
  puede: { modificar: boolean; cancelar: boolean; pagos: boolean; horarios: boolean; cobrar: boolean };
}) {
  const router = useRouter();
  const [cargando, iniciar] = useTransition();
  const [sel, setSel] = useState(p.dia);
  const [vista, setVista] = useState<Vista>(p.vista);
  const [persona, setPersona] = useState(p.persona);
  const [movil, setMovil] = useState(p.movil);
  const [ahora, setAhora] = useState(() => ahoraEnZona(p.zona, p.ahora));
  const [ver, setVer] = useState<CitaVista | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [nueva, setNueva] = useState<false | { dia: string; minuto?: number; persona?: string }>(p.abrirNueva && p.puede.modificar ? { dia: p.dia } : false);
  const [menu, setMenu] = useState<Menu>(null);
  const [menuMas, setMenuMas] = useState(false);
  const [compartir, setCompartir] = useState(!!p.abrirCompartir && !!p.enlace);
  const [elegir, setElegir] = useState(false);
  const [verPasadas, setVerPasadas] = useState(false);
  const [quitar, setQuitar] = useState<Bloqueo | null>(null);
  const [leidas, setLeidas] = useState<Set<string>>(new Set());
  const [aviso, setAviso] = useState<{ t: string; error?: boolean; cita?: CitaVista } | null>(null);

  // Cuando el servidor trae otro día (al cambiar de mes), la agenda se acomoda a él.
  useEffect(() => { setSel(p.dia); }, [p.dia]);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 760px)");
    const f = () => setMovil(m.matches);
    f(); m.addEventListener("change", f);
    const t = setInterval(() => setAhora(ahoraEnZona(p.zona)), 30000);
    return () => { m.removeEventListener("change", f); clearInterval(t); };
  }, [p.zona]);
  // Escape cierra lo que esté abierto encima de la agenda.
  useEffect(() => {
    const t = (e: KeyboardEvent) => { if (e.key === "Escape") { setElegir(false); setMenuMas(false); setSlot(null); } };
    document.addEventListener("keydown", t);
    return () => document.removeEventListener("keydown", t);
  }, []);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), aviso.cita ? 9000 : 5000); return () => clearTimeout(t); }, [aviso]);

  // En vivo: cuando llega una reservación o alguien mueve una cita, la agenda se vuelve a leer sola.
  const vivo = useVivo();
  const firma = `${vivo.avisos.map((a) => a.id).join(",")}|${vivo.eventos.slice(0, 8).map((e) => e.id).join(",")}`;
  const firmaAntes = useRef<string | null>(null);
  useEffect(() => {
    if (firma === "|") return;
    if (firmaAntes.current !== null && firmaAntes.current !== firma) router.refresh();
    firmaAntes.current = firma;
  }, [firma, router]);
  // Y si en lo que se leyó viene una cita nueva que no estaba, se avisa arriba con un botón para verla.
  const conocidas = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (conocidas.current) {
      const llego = p.citas.find((c) => c.nueva && !conocidas.current!.has(c.id));
      if (llego) setAviso({ t: `Nueva cita: ${llego.cliente}, ${llego.fecha === p.hoy ? "hoy" : `el ${DIAS_L[dow(llego.fecha)]} ${dian(llego.fecha)}`} a las ${llego.hora}`, cita: llego });
    }
    conocidas.current = new Set(p.citas.map((c) => c.id));
  }, [p.citas, p.hoy]);

  const avisar = (r: Res) => { if (r.error) setAviso({ t: r.error, error: true }); else if (r.mensaje) setAviso({ t: r.mensaje }); };
  // Quienes ya no atienden citas pero tienen alguna en estas fechas también se ven, para no perder ninguna cita.
  const gente = [...p.equipo, ...p.otros];
  const esOtro = (pe?: Persona) => !!pe && p.otros.some((o) => o.id === pe.id);
  const varios = gente.length > 1;
  const hoy = p.hoy;
  const nowMin = ahora.fecha === hoy ? ahora.min : ahora.fecha > hoy ? 24 * 60 : 0;
  const sinLeer = useMemo(() => new Set(p.citas.filter((c) => c.nueva && !leidas.has(c.id)).map((c) => c.id)), [p.citas, leidas]);
  const quienDe = (id: string) => gente.find((e) => e.id === id);
  const todas = p.citas.filter((c) => !persona || c.barberoId === persona);
  const delDia = (k: string, pid?: string) => todas.filter((c) => c.fecha === k && (!pid || c.barberoId === pid));
  const activasDel = (k: string, pid?: string) => delDia(k, pid).filter((c) => enCurso(c.estado));

  // Horario del negocio y de cada persona, con sus descansos (fijo, rotativo o días cerrados).
  const negocioAbre = (k: string) => ventanaDelDia(k, p.horarioNegocio, p.cerrados, null, [], "", []);
  const ventana = (k: string, pe?: Persona) => (pe && !esOtro(pe) ? ventanaDelDia(k, p.horarioNegocio, p.cerrados, p.usaPropio ? pe.horario : null, p.rots, pe.id, p.fijos) : negocioAbre(k));
  const trabajan = (k: string) => p.equipo.filter((e) => ventana(k, e));

  // Navegar: dentro de lo que ya se cargó (el mes en pantalla) es instantáneo; fuera, se pide al servidor.
  const url = (x: { dia?: string; vista?: Vista; persona?: string }) => {
    const u = new URLSearchParams();
    const d = x.dia ?? sel, v = x.vista ?? vista, pe = x.persona ?? persona;
    if (d !== hoy) u.set("dia", d);
    if (v !== "mes") u.set("vista", v);
    if (pe) u.set("persona", pe);
    const t = u.toString();
    return `/citas${t ? `?${t}` : ""}`;
  };
  const cargado = (k: string, v: Vista) => {
    const a = v === "mes" ? lunesDe(`${k.slice(0, 7)}-01`) : v === "semana" ? lunesDe(k) : k;
    const b = v === "mes" ? sumar(a, 34) : v === "semana" ? sumar(a, 6) : k;
    return a >= p.desde && b < p.hasta;
  };
  const ir = (x: { dia?: string; vista?: Vista; persona?: string }) => {
    const d = x.dia ?? sel, v = x.vista ?? vista;
    if (x.dia !== undefined) setSel(x.dia);
    if (x.vista !== undefined) setVista(x.vista);
    if (x.persona !== undefined) setPersona(x.persona);
    setSlot(null);
    const u = url(x);
    if (cargado(d, v)) window.history.replaceState(null, "", u);
    else iniciar(() => router.push(u, { scroll: false }));
  };

  const abrir = (c: CitaVista) => {
    setVer(c); setSlot(null);
    if (sinLeer.has(c.id)) { setLeidas((s) => new Set(s).add(c.id)); marcarVista(c.id).catch(() => {}); }
  };

  // Qué tan lleno está el día, en tres puntos como las rayitas de señal: citas contra lo que cabe (quienes trabajan por las horas abiertas).
  const nivel = (k: string) => {
    const n = activasDel(k).length;
    if (!n) return 0;
    const v = negocioAbre(k);
    const quienes = persona ? 1 : Math.max(1, trabajan(k).length);
    const r = n / Math.max(1, (quienes * (v ? v[1] - v[0] : 600)) / 60);
    return r < 0.15 ? 1 : r < 0.4 ? 2 : 3;
  };
  const puntos = (k: string) => {
    if (!negocioAbre(k) && !activasDel(k).length) return <span className="am-pts" />;
    const l = nivel(k), nuevaAqui = delDia(k).some((c) => sinLeer.has(c.id));
    return (
      <span className={`am-pts${nuevaAqui ? " nueva" : ""}`} title={["Sin citas", "Con lugar", "A la mitad", "Casi lleno"][l]}>
        {[0, 1, 2].map((j) => <i key={j} className={j < l ? "on" : ""} />)}
      </span>
    );
  };

  const titulo = vista === "mes" ? `${MESES[mesDe(sel)]} ${sel.slice(0, 4)}` : vista === "semana"
    ? (() => { const a = lunesDe(sel), b = sumar(a, 6); return mesDe(a) === mesDe(b) ? `${dian(a)} al ${dian(b)} de ${MESES[mesDe(a)]}` : `${dian(a)} de ${MESES[mesDe(a)]} al ${dian(b)} de ${MESES[mesDe(b)]}`; })()
    : `${sel === hoy ? "Hoy, " : ""}${DIAS_L[dow(sel)]} ${dian(sel)}${sel.slice(0, 7) !== hoy.slice(0, 7) ? ` de ${MESES[mesDe(sel)]}` : ""}`;

  /* ---------- Rejilla de horas (Día y Semana) ---------- */
  const rejilla = (cols: { k: string; p?: Persona }[], alto: number, conCabecera: boolean) => {
    const vs = cols.map((c) => negocioAbre(c.k)).filter(Boolean) as [number, number][];
    const base = Object.values(p.horarioNegocio).map((x) => [aMin(x[0]), aMin(x[1])]);
    const enVista = cols.flatMap((c) => activasDel(c.k, c.p?.id)).map((c) => [aMin(c.hora), aMin(c.hora) + c.duracion]);
    const todo = [...vs, ...(vs.length ? [] : base), ...enVista];
    let a = todo.length ? Math.min(...todo.map((x) => x[0])) : 9 * 60, b = todo.length ? Math.max(...todo.map((x) => x[1])) : 20 * 60;
    // La hora actual se incluye solo si está cerca del horario: a las 2 de la mañana no se estira la agenda.
    if (cols.some((c) => c.k === hoy) && nowMin > a - 120 && nowMin < b + 120) { a = Math.min(a, nowMin - 30); b = Math.max(b, nowMin + 30); }
    const h0 = Math.max(0, Math.floor(a / 60)), h1 = Math.min(24, Math.ceil(b / 60));
    const y = (m: number) => (m / 60 - h0) * alto;
    const porPersona = cols.length > 1 && cols.every((c) => c.k === cols[0].k);
    const col = cols.length;
    const plantilla = `44px repeat(${col}, minmax(${porPersona && col > 2 ? 120 : 0}px, 1fr))`;
    const tocar = (c: { k: string; p?: Persona }, e: React.MouseEvent<HTMLDivElement>) => {
      const v = ventana(c.k, c.p);
      if (!v) { setAviso({ t: !negocioAbre(c.k) ? "Ese día el negocio está cerrado. Se cambia en Ajustes, Citas y agenda." : `${primer(c.p?.nombre ?? "")} descansa ese día. Se cambia en Ajustes, Citas y agenda.` }); return; }
      const r = e.currentTarget.getBoundingClientRect();
      const m = Math.floor(((e.clientY - r.top) / alto * 60 + h0 * 60) / p.paso) * p.paso;
      setSlot({ dia: c.k, min: m, p: c.p ?? (varios ? undefined : gente[0]) });
    };
    return (
      <div className="am-rej" key={cols.map((c) => c.k + (c.p?.id ?? "")).join()} ref={(el) => {
        if (!el || el.dataset.listo) return;
        el.dataset.listo = "1";
        const hayHoy = cols.some((c) => c.k === hoy);
        const primera = cols.flatMap((c) => activasDel(c.k, c.p?.id)).map((c) => aMin(c.hora)).sort((x, z) => x - z)[0];
        const objetivo = hayHoy && nowMin >= h0 * 60 && nowMin <= h1 * 60 ? nowMin : primera ?? (vs[0]?.[0] ?? h0 * 60);
        el.scrollTop = Math.max(0, y(objetivo) - 90);
      }}>
        {conCabecera && porPersona && (
          <div className="am-rej-cab" style={{ gridTemplateColumns: plantilla }}>
            <span />
            {cols.map(({ k, p: pe }) => <span key={pe?.id ?? k}>{pe && <Avatar avatar={pe.avatar} nombre={pe.nombre} t={20} />}<b>{pe ? primer(pe.nombre) : ""}</b><small>{activasDel(k, pe?.id).length}</small></span>)}
          </div>
        )}
        <div className="am-rej-cu" style={{ gridTemplateColumns: plantilla, height: (h1 - h0) * alto }}>
          {Array.from({ length: h1 - h0 + 1 }, (_, i) => h0 + i).map((h) => (
            <span key={h} className="am-hr" style={{ top: (h - h0) * alto }}><small>{aHora(h * 60)}</small><i /></span>
          ))}
          <span />
          {cols.map((c) => {
            const { k, p: pe } = c;
            const lista = activasDel(k, pe?.id), lugar = carriles(lista), v = ventana(k, pe), esHoy = k === hoy;
            const motivo = v ? "" : !negocioAbre(k) ? "Cerrado" : "Descansa";
            const blq = p.bloqueos.filter((b) => b.fecha === k && (!pe || !b.personaId || b.personaId === pe.id));
            return (
              <div key={k + (pe?.id ?? "")} className={`am-col${!v ? " off" : ""}${esHoy && col > 1 && !porPersona ? " hoy" : ""}`} onClick={(e) => tocar(c, e)}>
                {v && <i className="am-fuera" style={{ top: 0, height: Math.max(0, y(v[0])) }} />}
                {v && <i className="am-fuera" style={{ top: y(v[1]), bottom: 0 }} />}
                {esHoy && v && p.anticipacion > 0 && Math.min(nowMin + p.anticipacion, v[1]) > Math.max(nowMin, v[0]) && (
                  <i className="am-antic" style={{ top: y(Math.max(nowMin, v[0])), height: y(Math.min(nowMin + p.anticipacion, v[1])) - y(Math.max(nowMin, v[0])) }} title="Tus clientes ya no pueden reservar aquí" />
                )}
                {motivo && <span className="am-off">{motivo}</span>}
                {blq.map((b) => {
                  const de = Math.max(aMin(b.desde), h0 * 60), al = Math.min(finDe(b), h1 * 60);
                  if (al <= de) return null;
                  return (
                    <button key={b.id} type="button" className="am-blq" style={{ top: y(de) + 1, height: Math.max(16, y(al) - y(de) - 2) }}
                      onClick={(e) => { e.stopPropagation(); if (p.puede.horarios) setQuitar(b); }} disabled={!p.puede.horarios} title={b.motivo || "Bloqueado"}>
                      <span>Bloqueado{b.motivo && (al - de) >= 45 ? `, ${b.motivo}` : ""}</span>
                    </button>
                  );
                })}
                {lista.map((x) => {
                  const [l, de] = lugar.get(x.id)!, angosto = col > 2 || de > 1, ini = aMin(x.hora);
                  return (
                    <button key={x.id} type="button" onClick={(e) => { e.stopPropagation(); abrir(x); }}
                      className={`am-c e-${x.estado}${ver?.id === x.id ? " sel" : ""}${angosto ? " ang" : ""}`}
                      style={{ top: y(ini) + 1, height: Math.max(20, (x.duracion / 60) * alto - 3), left: `calc(${(l / de) * 100}% + 3px)`, width: `calc(${100 / de}% - 6px)` }}>
                      <span className="am-c1"><b>{x.hora} {angosto ? corto(x.cliente) : x.cliente}</b>{sinLeer.has(x.id) && (angosto ? <i className="am-pn" title="Nueva" /> : <em className="am-nuevo">NUEVO</em>)}</span>
                      {(x.duracion / 60) * alto > 32 && <small>{x.servicios.join(", ")}{!pe && varios ? `, ${x.indiferente ? "cualquiera disponible" : primer(x.barbero)}` : ""}</small>}
                    </button>
                  );
                })}
                {slot && slot.dia === k && (!pe || slot.p?.id === pe.id) && (
                  <span className="am-slot" style={{ top: y(slot.min), height: (Math.max(p.paso, 30) / 60) * alto }}>{aHora(slot.min)}</span>
                )}
                {esHoy && nowMin >= h0 * 60 && nowMin <= h1 * 60 && <i className="am-ahora" style={{ top: y(nowMin) }} />}
              </div>
            );
          })}
          {cols.some((c) => c.k === hoy) && nowMin >= h0 * 60 && nowMin <= h1 * 60 && <span className="am-ahora-t" style={{ top: y(nowMin) }}>{aHora(nowMin)}</span>}
        </div>
      </div>
    );
  };

  /* ---------- Menú al tocar un horario ---------- */
  const opciones = () => {
    if (!slot) return null;
    const pe = slot.p, v = ventana(slot.dia, pe);
    const pasado = slot.dia < hoy || (slot.dia === hoy && slot.min < nowMin);
    const ocupado = activasDel(slot.dia, pe?.id).some((c) => slot.min >= aMin(c.hora) && slot.min < aMin(c.hora) + c.duracion);
    const fuera = !v || slot.min < v[0] || slot.min >= v[1];
    const bloqueado = p.bloqueos.some((b) => b.fecha === slot.dia && (!pe || !b.personaId || b.personaId === pe.id) && slot.min >= aMin(b.desde) && slot.min < finDe(b));
    const cliente = slot.dia > hoy || slot.min >= nowMin + p.anticipacion;
    const fin = v ? v[1] : slot.min + 60;
    const quien = pe && varios ? pe.id : null;
    const bloquear = (a: number, b: number) => {
      const t = slot;
      setSlot(null);
      iniciar(async () => { const r = await bloquearHorario({ usuarioId: quien, fecha: t.dia, desde: aHora(a), hasta: b >= 24 * 60 ? "24:00" : aHora(b), motivo: "" }); avisar(r.error ? r : { mensaje: b === fin && b - a > 60 ? "Listo, cerraste el resto del día." : "Listo, ese horario ya no se puede reservar." }); });
    };
    const acciones: [string, string, () => void][] = [];
    if (p.puede.modificar) acciones.push(["mas", `Nueva cita a las ${aHora(slot.min)}`, () => { setNueva({ dia: slot.dia, minuto: slot.min, persona: pe && varios ? pe.id : persona }); setSlot(null); }]);
    if (p.puede.horarios) {
      const opc = [...new Set([Math.min(slot.min + 30, fin), Math.min(slot.min + 60, fin)])].filter((b) => b > slot.min);
      opc.forEach((b) => acciones.push(["candado", `Bloquear de ${aHora(slot.min)} a ${aHora(b)}`, () => bloquear(slot.min, b)]));
      if (fin - slot.min > 60) acciones.push(["candado", "Cerrar el resto del día", () => bloquear(slot.min, fin)]);
    }
    return (
      <>
        <div className="am-velo" onClick={() => setSlot(null)} />
        <div className="am-op" role="dialog" aria-label="Opciones de este horario">
          <div className="am-op-cab"><b>{cap(DIAS_L[dow(slot.dia)])} {dian(slot.dia)}, {aHora(slot.min)}{pe && varios ? `, ${primer(pe.nombre)}` : ""}</b><button type="button" className="icb" onClick={() => setSlot(null)} aria-label="Cerrar"><Icono n="cerrar" /></button></div>
          {esOtro(pe) ? <p>{primer(pe!.nombre)} ya no atiende citas. Se cambia en Ajustes, Usuarios.</p>
            : pasado ? <p>Esa hora ya pasó.</p>
            : ocupado ? <p>Ya hay una cita a esa hora. Tócala para verla.</p>
            : bloqueado ? <p>Esa hora está bloqueada. Toca el bloqueo para quitarlo.</p>
            : fuera ? <p>Fuera del horario de trabajo. Se cambia en Ajustes, Citas y agenda.</p>
            : !acciones.length ? <p>Libre. Tu usuario no puede agendar ni bloquear.</p>
            : (
              <>
                <small className="am-op-nota">{cliente ? "Libre. Tus clientes también la ven en tu página." : `Libre solo para ti: tus clientes reservan con ${p.anticipacion >= 60 ? `${Math.round(p.anticipacion / 6) / 10} h` : `${p.anticipacion} min`} de anticipación.`}</small>
                {acciones.map(([ic, t, fn]) => <button key={t} type="button" className="am-op-it" onClick={fn} disabled={cargando}><span><Icono n={ic} /></span>{t}</button>)}
                <small className="am-op-pie">Horarios cada {p.paso} min, como en Ajustes, Citas y agenda.</small>
              </>
            )}
        </div>
      </>
    );
  };

  /* ---------- Elegir persona (equipo) ---------- */
  const chips = (todos = true) => varios && (
    <div className="am-chips" role="group" aria-label="Persona">
      {todos && <button type="button" aria-pressed={!persona} onClick={() => ir({ persona: "" })}>Todo el equipo</button>}
      {gente.map((e) => <button key={e.id} type="button" aria-pressed={persona === e.id} onClick={() => ir({ persona: e.id })}><Avatar avatar={e.avatar} nombre={e.nombre} t={18} />{primer(e.nombre)}</button>)}
    </div>
  );

  /* ---------- Lista del día, en vivo ---------- */
  const lista = (k: string) => {
    const xs = delDia(k).sort((a, b) => a.inicioMs - b.inicioMs);
    const activas = xs.filter((c) => enCurso(c.estado));
    const pasadas = k === hoy ? activas.filter((c) => aMin(c.hora) + c.duracion <= nowMin) : [];
    const proxima = k === hoy ? activas.find((c) => aMin(c.hora) + c.duracion > nowMin && c.estado !== "en_atencion") : undefined;
    const visibles = xs.filter((c) => k !== hoy || verPasadas || !pasadas.includes(c));
    return (
      <div className="am-lista">
        <div className="am-lista-cab">
          <span><b>{k === hoy ? "Hoy, " : ""}{DIAS_L[dow(k)]} {dian(k)}</b><small>{activas.length} {activas.length === 1 ? "cita" : "citas"}{k === hoy ? `, ${activas.filter((c) => aMin(c.hora) > nowMin).length} por llegar` : ""}</small></span>
          {k === hoy && <span className="am-envivo"><i />En vivo</span>}
        </div>
        {chips()}
        <div className="am-lista-cu">
          {!xs.length && <p className="am-vacio">{!negocioAbre(k) ? "El negocio no abre este día." : vista === "dia" && !movil ? "Sin citas. Toca una hora de la agenda para agendar o bloquear." : "Sin citas este día."}</p>}
          {k === hoy && !verPasadas && pasadas.length > 0 && <button type="button" className="am-pasadas" onClick={() => setVerPasadas(true)}><span>Ya pasaron {pasadas.length}</span><b>Ver</b></button>}
          {visibles.map((c) => {
            const pasada = k < hoy || pasadas.includes(c) || !enCurso(c.estado);
            return (
              <button key={c.id} type="button" onClick={() => abrir(c)} className={`am-fila${pasada ? " pasada" : ""}${ver?.id === c.id ? " sel" : ""}`}>
                <span className="am-fh">{c.hora}</span>
                <i className="am-fb" style={{ background: PUNTO[c.estado] ?? "#c3cad1" }} />
                <span className="am-ft"><b><span>{c.cliente}</span>{sinLeer.has(c.id) && <em className="am-nuevo">NUEVO</em>}</b><small>{c.servicios.join(", ")}{varios ? `, ${c.indiferente ? "cualquiera disponible" : primer(c.barbero)}` : ""}</small></span>
                {proxima?.id === c.id ? <span className="am-sigue">Sigue</span> : c.estado !== "en_espera" && <Chip e={c.estado} />}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  /* ---------- Mes ---------- */
  const celdasMes = () => {
    const ini = lunesDe(`${sel.slice(0, 7)}-01`);
    const cs = Array.from({ length: 42 }, (_, i) => sumar(ini, i));
    return cs.slice(0, mesDe(cs[35]) === mesDe(sel) ? 42 : 35);
  };
  const mesChico = (alElegir?: () => void) => (
    <div className="am-mini">
      {["L", "M", "M", "J", "V", "S", "D"].map((d, i) => <span key={i} className="am-mini-d">{d}</span>)}
      {celdasMes().map((k) => {
        const fuera = mesDe(k) !== mesDe(sel);
        return (
          <button key={k} type="button" onClick={() => { ir({ dia: k }); alElegir?.(); }} aria-current={k === sel ? "date" : undefined}
            className={`${k === sel ? "on" : ""}${k === hoy ? " hoy" : ""}${fuera ? " fuera" : ""}${!negocioAbre(k) ? " cerr" : ""}`}>
            {dian(k)}{!fuera && cargado(k, "dia") ? puntos(k) : <span className="am-pts" />}
          </button>
        );
      })}
    </div>
  );
  const mesGrande = () => {
    const cs = celdasMes();
    return (
      <div className="am-mes" style={{ gridTemplateRows: `auto repeat(${cs.length / 7}, minmax(0, 1fr))` }}>
        {["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"].map((d) => <span key={d} className="am-mes-d">{d}</span>)}
        {cs.map((k) => {
          const fuera = mesDe(k) !== mesDe(sel), xs = activasDel(k), nuevaAqui = xs.some((c) => sinLeer.has(c.id));
          return (
            <button key={k} type="button" onClick={() => ir({ dia: k })} onDoubleClick={() => ir({ dia: k, vista: "dia" })} aria-current={k === sel ? "date" : undefined}
              className={`am-cel${k === sel ? " on" : ""}${fuera ? " fuera" : ""}${!negocioAbre(k) ? " cerr" : ""}`} title="Doble clic para ver el día">
              <span className="am-cel-n"><span className={k === hoy ? "hoy" : ""}>{dian(k)}</span>{xs.length > 0 && <small>{nuevaAqui && <i />}{xs.length}</small>}</span>
              {!fuera && xs.slice(0, 3).map((c) => <span key={c.id} className={`am-cel-c${k < hoy ? " pas" : ""}${sinLeer.has(c.id) ? " nueva" : ""}`}>{c.hora} {corto(c.cliente)}</span>)}
              {!fuera && xs.length > 3 && <span className="am-cel-mas">+{xs.length - 3} más</span>}
            </button>
          );
        })}
      </div>
    );
  };

  /* ---------- Semana: tira de días (celular) y agenda de 7 días ---------- */
  const semana = Array.from({ length: 7 }, (_, i) => sumar(lunesDe(sel), i));
  const tira = () => (
    <div className="am-tira">
      {semana.map((k) => (
        <button key={k} type="button" onClick={() => ir({ dia: k })} aria-current={k === sel ? "date" : undefined} className={`${k === sel ? "on" : ""}${k === hoy ? " hoy" : ""}${!negocioAbre(k) ? " cerr" : ""}`}>
          <small>{DIAS_C[dow(k)]}</small><b>{dian(k)}</b>{puntos(k)}
        </button>
      ))}
    </div>
  );
  // Con equipo, la semana se ve de una persona a la vez: siete columnas angostas por persona no se leen.
  const quien = quienDe(persona) ?? p.equipo[0] ?? gente[0];
  const semanaPc = () => (
    <div className="am-panel am-sem">
      {varios && (
        <div className="am-sem-per">
          {gente.map((e) => {
            const n = p.citas.filter((c) => c.barberoId === e.id && semana.includes(c.fecha) && enCurso(c.estado)).length;
            return <button key={e.id} type="button" aria-pressed={e.id === quien?.id} onClick={() => ir({ persona: e.id })}><Avatar avatar={e.avatar} nombre={e.nombre} t={20} /><b>{primer(e.nombre)}</b><small>{n}</small></button>;
          })}
          <button type="button" className="am-sem-todos" onClick={() => ir({ persona: "", vista: "dia" })}>Ver a todo el equipo en Día</button>
        </div>
      )}
      <div className="am-sem-dias">
        <span />
        {semana.map((k) => <button key={k} type="button" onClick={() => ir({ dia: k })} onDoubleClick={() => ir({ dia: k, vista: "dia" })} className={k === sel ? "on" : ""} title="Doble clic para ver el día">{DIAS_C[dow(k)]} <span className={k === hoy ? "hoy" : ""}>{dian(k)}</span></button>)}
      </div>
      {rejilla(semana.map((k) => ({ k, p: quien })), 46, false)}
    </div>
  );
  const colsDia = () => {
    if (!varios) return [{ k: sel, p: gente[0] }];
    const pe = quienDe(persona);
    if (pe) return [{ k: sel, p: pe }];
    const xs = gente.filter((e) => (!esOtro(e) && ventana(sel, e)) || activasDel(sel, e.id).length);
    return xs.length ? xs.map((e) => ({ k: sel, p: e })) : [{ k: sel, p: undefined }];
  };

  /* ---------- Barra: vista, título con su menú, Hoy y Nuevo ---------- */
  const vistas: [Vista, string][] = [["dia", "Día"], ["semana", "Semana"], ["mes", "Mes"]];
  const cambiarVista = (v: Vista) => { setElegir(false); ir({ vista: v, ...(v === "semana" && varios && !persona && !movil ? { persona: (p.equipo[0] ?? gente[0]).id } : {}) }); };
  const elegirMenu = () => {
    if (!elegir) return null;
    const anio = Number(sel.slice(0, 4)), m = mesDe(sel), mesHoy = hoy.slice(0, 7);
    const cerrarCon = (k: string) => { setElegir(false); ir({ dia: k }); };
    const de = (a: number, mm: number) => `${a}-${String(mm + 1).padStart(2, "0")}-01`;
    let cuerpo: React.ReactNode;
    if (vista === "mes") cuerpo = (
      <>
        <Seg etiqueta="Año" items={[anio - 1, anio, anio + 1].map((a) => [String(a), String(a)] as [string, string])} on={String(anio)} cambiar={(a) => cerrarCon(de(Number(a), m))} ancho />
        <div className="am-meses">{MESES.map((t, i) => <button key={t} type="button" onClick={() => cerrarCon(de(anio, i) === mesHoy + "-01" ? hoy : de(anio, i))} className={`${i === m ? "on" : ""}${de(anio, i).slice(0, 7) === mesHoy ? " hoy" : ""}`}>{t}</button>)}</div>
      </>
    );
    else if (vista === "semana") {
      const esta = lunesDe(hoy);
      cuerpo = (
        <div className="am-semanas">
          {Array.from({ length: 10 }, (_, i) => sumar(esta, (i - 3) * 7)).map((l) => {
            const b = sumar(l, 6);
            const t = mesDe(l) === mesDe(b) ? `${dian(l)} al ${dian(b)} de ${MESES[mesDe(l)]}` : `${dian(l)} de ${MESES[mesDe(l)]} al ${dian(b)} de ${MESES[mesDe(b)]}`;
            return (
              <button key={l} type="button" onClick={() => cerrarCon(l === esta ? hoy : l)} className={l === lunesDe(sel) ? "on" : ""}>
                <b>{t}</b><small>{l === esta ? "Esta semana" : l === sumar(esta, 7) ? "La próxima" : l === sumar(esta, -7) ? "La pasada" : ""}</small>
              </button>
            );
          })}
        </div>
      );
    } else cuerpo = (
      <>
        <div className="am-meses-f">{Array.from({ length: 6 }, (_, i) => { const d = new Date(Date.UTC(anio, m - 2 + i, 1)); return d.toISOString().slice(0, 10); }).map((k) => <button key={k} type="button" onClick={() => ir({ dia: k.slice(0, 7) === mesHoy ? hoy : k })} className={mesDe(k) === m ? "on" : ""}>{MESES[mesDe(k)].slice(0, 3)}</button>)}</div>
        {mesChico(() => setElegir(false))}
      </>
    );
    return (
      <>
        <div className="am-velo claro" onClick={() => setElegir(false)} />
        <div className="am-elegir">{cuerpo}</div>
      </>
    );
  };
  const menuNuevo = () => menuMas && (
    <>
      <div className="am-velo claro" onClick={() => setMenuMas(false)} />
      <div className="am-nuevo-m" role="menu">
        {p.puede.modificar && <button type="button" role="menuitem" onClick={() => { setMenuMas(false); setNueva({ dia: sel < hoy ? hoy : sel, persona }); }}><span><Icono n="mas" /></span><span><b>Nueva cita</b><small>Para un cliente que llamó o llegó</small></span></button>}
        {p.puede.horarios && <>
          <button type="button" role="menuitem" onClick={() => { setMenuMas(false); setMenu("horas"); }}><span><Icono n="candado" /></span><span><b>Bloquear unas horas</b><small>También tocando la hora en la agenda</small></span></button>
          <button type="button" role="menuitem" onClick={() => { setMenuMas(false); setMenu("descanso"); }}><span><Icono n="reloj" /></span><span><b>Hoy descanso</b><small>Nadie puede reservar hoy</small></span></button>
          <button type="button" role="menuitem" onClick={() => { setMenuMas(false); setMenu("vacaciones"); }}><span><Icono n="chispa" /></span><span><b>Vacaciones</b><small>Varios días seguidos</small></span></button>
          <button type="button" role="menuitem" onClick={() => { setMenuMas(false); setMenu("ver"); }}><span><Icono n="lista" /></span><span><b>Ver mis bloqueos</b><small>Los que vienen, para quitarlos</small></span></button>
        </>}
        {p.enlace && <button type="button" role="menuitem" onClick={() => { setMenuMas(false); setCompartir(true); }}><span><Icono n="enviar" /></span><span><b>Compartir enlace</b><small>Para que tus clientes reserven solos</small></span></button>}
      </div>
    </>
  );
  const hayNuevo = p.puede.modificar || p.puede.horarios || !!p.enlace;
  const tituloBt = (
    <span className="am-tit-w">
      <button type="button" className="am-tit" aria-expanded={elegir} onClick={() => setElegir(!elegir)}><b>{cap(titulo)}</b><Icono n="abajo" /></button>
      {elegirMenu()}
    </span>
  );
  const hoyBt = sel !== hoy && <button type="button" className="am-hoy" onClick={() => ir({ dia: hoy })}>Hoy</button>;
  const nuevoBt = hayNuevo && (
    <span className="am-mas-w">
      <button type="button" className="am-mas" aria-expanded={menuMas} aria-haspopup="menu" onClick={() => setMenuMas(!menuMas)} aria-label="Nuevo"><Icono n="mas" /><span>Nuevo</span></button>
      {menuNuevo()}
      {compartir && p.enlace && <Compartir enlace={p.enlace} cerrar={() => setCompartir(false)} />}
    </span>
  );
  const barra = movil ? (
    <div className="am-barra m">
      <div className="am-barra-f">{tituloBt}{hoyBt}{nuevoBt}</div>
      <Seg etiqueta="Vista" items={vistas} on={vista} cambiar={cambiarVista} ancho />
    </div>
  ) : (
    <div className="am-barra">
      <Seg etiqueta="Vista" items={vistas} on={vista} cambiar={cambiarVista} />
      {tituloBt}{hoyBt}
      {cargando && <span className="am-carga" aria-live="polite">Cargando…</span>}
      {nuevoBt}
    </div>
  );

  const toast = aviso && (
    <div className={`am-toast${aviso.error ? " err" : ""}`} role="status">
      {aviso.cita && <em className="am-nuevo">NUEVO</em>}<span>{aviso.t}</span>
      {aviso.cita ? <button type="button" onClick={() => { const c = aviso.cita!; setAviso(null); ir({ dia: c.fecha }); abrir(c); }}>Ver</button> : <button type="button" className="x" onClick={() => setAviso(null)} aria-label="Cerrar"><Icono n="cerrar" /></button>}
    </div>
  );

  const modales = (
    <>
      {opciones()}
      {ver && <DetalleCita c={p.citas.find((c) => c.id === ver.id) ?? ver} cerrar={() => setVer(null)} puede={p.puede} equipo={p.equipo} avisar={avisar} />}
      {nueva && <NuevaCita zona={p.zona} equipo={p.equipo} servicios={p.servicios} dia={nueva.dia < hoy ? hoy : nueva.dia} hoy={hoy} horario={p.horarioNegocio} cerrados={p.cerrados} minutoInicial={nueva.minuto} personaInicial={nueva.persona ?? ""} cerrar={() => setNueva(false)} avisar={avisar} />}
      {menu === "horas" && <NuevoBloqueo equipo={p.equipo} dia={sel < hoy ? hoy : sel} personaInicial={persona} titulo="Bloquear unas horas" cerrar={() => setMenu(null)} avisar={avisar} />}
      {(menu === "descanso" || menu === "vacaciones") && <BloquearDias tipo={menu} equipo={p.equipo} hoy={hoy} persona={persona} cerrar={() => setMenu(null)} avisar={(r) => { avisar(r); router.refresh(); }} />}
      {menu === "ver" && <VerBloqueos equipo={p.equipo} cerrar={() => { setMenu(null); router.refresh(); }} avisar={avisar} />}
      {quitar && (
        <Modal abierto cerrar={() => setQuitar(null)} etiqueta="Bloqueo" titulo={quitar.desde === "00:00" && finDe(quitar) === 24 * 60 ? "Todo el día" : `${quitar.desde} a ${finDe(quitar) === 24 * 60 ? "24:00" : quitar.hasta}`}>
          <div className="pila" style={{ gap: 12 }}>
            <p className="muted" style={{ margin: 0 }}>{varios ? (quitar.personaId ? primer(quitar.persona) : "Todo el negocio") : "Bloqueado"}{quitar.motivo ? `, ${quitar.motivo}` : ""}. Mientras esté bloqueado nadie puede reservar en ese horario.</p>
            <div className="acciones"><button type="button" className="bt sec" disabled={cargando} onClick={() => { const b = quitar; iniciar(async () => { const r = await quitarBloqueo(b.id); avisar(r); if (!r.error) setQuitar(null); }); }}><Icono n="basura" />Quitar bloqueo</button></div>
          </div>
        </Modal>
      )}
    </>
  );

  if (movil) {
    return (
      <div className="am m">
        <h1 className="sr">Citas y agenda</h1>
        {barra}
        {toast}
        {vista === "mes" && <><div className="am-panel am-mini-w">{mesChico()}</div>{lista(sel)}</>}
        {vista === "semana" && <>{tira()}{lista(sel)}</>}
        {vista === "dia" && <>{tira()}{chips()}<div className="am-panel am-dia">{rejilla(colsDia(), 64, true)}</div></>}
        {modales}
      </div>
    );
  }
  return (
    <div className="am">
      {toast}
      <h1 className="sr">Citas y agenda</h1>
      <div className="am-pc">
        <div className="am-main">
          {barra}
          {vista === "mes" && mesGrande()}
          {vista === "semana" && semanaPc()}
          {vista === "dia" && <div className="am-panel am-dia">{rejilla(colsDia(), 60, true)}</div>}
        </div>
        <aside className="am-lado">{lista(sel)}</aside>
      </div>
      {modales}
    </div>
  );
}
