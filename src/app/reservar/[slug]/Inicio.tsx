"use client";

import { useEffect, useState } from "react";
import { Icono } from "@/components/Icono";
import { Cangrejo } from "./Cangrejo";
import { aHora } from "@/lib/agenda";
import { formatoDinero } from "@/lib/money";
import { CartaModal } from "./Carta";
import type { ServicioPublico as Servicio } from "./datos";
import type { ResenaGoogle } from "./resenasGoogle";
import type { Foto } from "./galeria";
import { Galeria } from "./Galeria";
import { DejarResena, ESTRELLA, TextoPixel } from "./Resena";
import { Flotantes, Redes, Ubicacion } from "./Ubicacion";

type Persona = { id: string; nombre: string; avatar: string };
export type DatosInicio = {
  horario: Record<string, [string, string]>; cerrados: string[]; zona: string; whatsapp: string;
  resenas: { promedio: number; n: number; comentario: string } | null;
  secciones: { nombre: string; descripcion: string }[]; populares: string[]; instagram: string; facebook: string; tiktok: string;
  google: { resenas: ResenaGoogle[]; enlace: string } | null;
  propias: { id: string; nombre: string; texto: string; estrellas: number; fecha: string }[];
  fotos: Foto[];
  direccion: string; mapa: string;
};

const DIAS_L = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const aMin = (h: string) => { const [a, b] = h.split(":").map(Number); return a * 60 + b; };

/** Hora y día de la semana del negocio, para saber si está abierto. */
function ahoraEn(zona: string) {
  const x = new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, weekday: "short" }).formatToParts(new Date());
  const v = (t: string) => x.find((y) => y.type === t)?.value ?? "";
  const fecha = `${v("year")}-${v("month")}-${v("day")}`;
  return { fecha, dia: new Date(`${fecha}T12:00:00Z`).getUTCDay(), min: (Number(v("hour")) % 24) * 60 + Number(v("minute")) };
}

function estadoNegocio(d: DatosInicio) {
  const { fecha, dia, min } = ahoraEn(d.zona);
  const hoy = d.cerrados.includes(fecha) ? undefined : d.horario[String(dia)];
  if (hoy && min < aMin(hoy[0])) return { abierto: false, t: `Abrimos hoy a las ${hoy[0]}` };
  if (hoy && min < aMin(hoy[1])) return { abierto: true, t: `Abierto ahora, cierra a las ${hoy[1]}` };
  for (let k = 1; k <= 7; k++) {
    const h = d.horario[String((dia + k) % 7)];
    if (h) return { abierto: false, t: `Cerrado, abrimos ${k === 1 ? "mañana" : `el ${DIAS_L[(dia + k) % 7].toLowerCase()}`} a las ${h[0]}` };
  }
  return { abierto: false, t: "Por ahora no hay horario" };
}

/** Pantalla de inicio de la página de reservas: invita a reservar y muestra lo esencial del negocio. */
export function Inicio(p: {
  slug: string; abrirCarta: boolean; cartaCerrada: () => void; negocio: string; servicios: Servicio[]; equipo: Persona[]; elegir: boolean; datos: DatosInicio;
  libres: { fecha: string; hoy: boolean; xs: number[] } | null;
  empezar: () => void; conServicio: (id: string) => void; conPersona: (id: string) => void; conHora: (fecha: string, minuto: number) => void;
}) {
  const [saludo, setSaludo] = useState("Hola");
  const [estado, setEstado] = useState<{ abierto: boolean; t: string } | null>(null);
  const [carta, setCarta] = useState(p.abrirCarta);
  // Al cerrar la carta que se abrió desde el enlace de servicios, la dirección vuelve a la de reservar.
  const cerrarCarta = () => {
    setCarta(false);
    p.cartaCerrada();
    try { if (window.location.pathname.endsWith("/servicios")) history.replaceState(null, "", `/reservar/${p.slug}`); } catch { /* sin historial */ }
  };
  useEffect(() => {
    const h = ahoraEn(p.datos.zona).min / 60;
    setSaludo(h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches");
    setEstado(estadoNegocio(p.datos));
  }, [p.datos]);
  const semana = [1, 2, 3, 4, 5, 6, 0];
  // Días seguidos con el mismo horario se agrupan: "Lunes a sábado, 10:00 a 20:00".
  const filas: { dias: string; horas: string }[] = [];
  for (const d of semana) {
    const h = p.datos.horario[String(d)];
    const horas = h ? `${h[0]} a ${h[1]}` : "Cerrado";
    const ult = filas[filas.length - 1];
    if (ult && ult.horas === horas) { ult.dias = `${ult.dias.split(" a ")[0]} a ${DIAS_L[d].toLowerCase()}`; } else filas.push({ dias: DIAS_L[d], horas });
  }
  const wa = p.datos.whatsapp.replace(/\D/g, "");
  return (
    <section className="fx-ini">
      <div className="fx-ini-hero"><Cangrejo />
        <p className="fx-ini-sal">{saludo}</p>
        <h1>Agenda tu cita</h1>
        {estado && <span className={`fx-ini-est ${estado.abierto ? "si" : ""}`}><i />{estado.t}</span>}
        <button type="button" className="fx-ini-cta" onClick={p.empezar}>Reservar cita<span><Icono n="derecha" /></span></button>
        {p.libres && p.libres.xs[0] !== undefined && (
          <button type="button" className="fx-ini-prox" onClick={() => p.conHora(p.libres!.fecha, p.libres!.xs[0])}>
            <span>Próximo horario libre</span><b>{p.libres.hoy ? "Hoy" : "Mañana"} a las {aHora(p.libres.xs[0])}</b>
          </button>
        )}
      </div>

      <Redes instagram={p.datos.instagram} facebook={p.datos.facebook} tiktok={p.datos.tiktok} whatsapp={wa} />

      {p.datos.direccion && <Ubicacion negocio={p.negocio} direccion={p.datos.direccion} enlace={p.datos.mapa} />}

      <div className="fx-ini-sec">
        <span className="fx-lab">Horario</span>
        <div className="fx-ini-info">{filas.map((f) => <div key={f.dias}><span>{f.dias}</span><b>{f.horas}</b></div>)}</div>
      </div>

      {p.servicios.length > 0 && (() => {
        // Lo más pedido según lo cobrado; si todavía no hay suficientes ventas, los primeros de la carta.
        const pop = p.datos.populares.length > 0;
        const muestra = (pop ? p.datos.populares.map((id) => p.servicios.find((s) => s.id === id)!) : p.servicios.slice(0, 2)).filter(Boolean);
        return (
          <div className="fx-ini-sec">
            <div className="fx-mn">
              <div className="fx-mn-top"><h2>Servicios</h2><small>{p.servicios.length} {p.servicios.length === 1 ? "servicio" : "servicios"}</small></div>
              {p.datos.secciones.length > 1 && <p className="fx-mn-secs">{p.datos.secciones.map((x) => x.nombre).join(", ")}</p>}
              {pop && <span className="fx-mn-lab">Lo más pedido</span>}
              {muestra.map((s) => (
                <button type="button" key={s.id} className="fx-mn-it" onClick={() => p.conServicio(s.id)} aria-label={`Reservar ${s.nombre}`}>
                  <b>{s.nombre}</b><i /><span>{formatoDinero(s.promo ? s.promo.precio : s.precio)}</span>
                </button>
              ))}
              <button type="button" className="fx-mn-bt" onClick={() => setCarta(true)}>Ver todos los servicios<Icono n="derecha" /></button>
            </div>
          </div>
        );
      })()}

      {p.libres && p.libres.xs.length > 1 && (
        <div className="fx-ini-sec">
          <span className="fx-lab">{p.libres.hoy ? "Libres hoy" : "Libres mañana"}</span>
          <div className="fx-ini-hrs">{p.libres.xs.slice(0, 12).map((m) => <button type="button" key={m} onClick={() => p.conHora(p.libres!.fecha, m)}>{aHora(m)}</button>)}</div>
        </div>
      )}

      {p.datos.fotos.length > 0 && <Galeria fotos={p.datos.fotos} />}

      <Resenas google={p.datos.google && p.datos.google.resenas.length > 0 ? p.datos.google : null} propias={p.datos.propias} slug={p.slug} />
      <Flotantes whatsapp={wa} facebook={p.datos.facebook} />
      {carta && (
        <CartaModal negocio={p.negocio} slug={p.slug} servicios={p.servicios} secciones={p.datos.secciones} populares={p.datos.populares}
          elegir={(id) => { cerrarCarta(); p.conServicio(id); }} cerrar={cerrarCarta} reservar={() => { cerrarCarta(); p.empezar(); }} />
      )}
    </section>
  );
}


/** Reseñas: las que dejaron en esta página (ya publicadas) y las de Google. Se ven 3 y el resto con "Ver más". */
function Resenas({ google, propias, slug }: { google: { resenas: ResenaGoogle[]; enlace: string } | null; propias: { id: string; nombre: string; texto: string; estrellas: number; fecha: string }[]; slug: string }) {
  const [todas, setTodas] = useState(false);
  const [dejar, setDejar] = useState(false);
  const xs = [
    ...propias.map((r) => ({ k: r.id, nombre: r.nombre, texto: r.texto, estrellas: r.estrellas, fecha: r.fecha })),
    ...(google?.resenas ?? []).map((r) => ({ k: `g-${r.nombre}`, nombre: r.nombre, texto: r.texto, estrellas: r.estrellas, fecha: "" })),
  ];
  const vistas = todas ? xs : xs.slice(0, 3);
  return (
    <div className="fx-ini-sec">
      <span className="fx-lab">Reseñas</span>
      {xs.length > 0 && (
        <div className="fx-rs">
          {vistas.map((r) => (
            <figure key={r.k} className="fx-rs-it">
              <figcaption>
                <i aria-hidden="true">{r.nombre.charAt(0).toUpperCase()}</i><b>{r.nombre}{r.fecha && <small>{r.fecha}</small>}</b>
                {r.estrellas > 0 && (
                  <span className="fx-rs-est" role="img" aria-label={`${r.estrellas} de 5 estrellas`}>
                    {[0, 1, 2, 3, 4].map((k) => <svg key={k} viewBox="0 0 24 24" className={k < r.estrellas ? "" : "no"} aria-hidden="true"><path d={ESTRELLA} /></svg>)}
                  </span>
                )}
              </figcaption>
              <blockquote><TextoPixel texto={r.texto} /></blockquote>
            </figure>
          ))}
        </div>
      )}
      <button type="button" className="fx-rs-dejar" onClick={() => setDejar(true)}>Deja tu reseña</button>
      {(xs.length > 3 && !todas) || google ? (
        <div className="fx-rs-acc">
          {!todas && xs.length > 3 && <button type="button" onClick={() => setTodas(true)}>Ver {xs.length - 3} reseñas más</button>}
          {google && <a href={google.enlace} target="_blank" rel="noreferrer">Ver todas en Google</a>}
        </div>
      ) : null}
      {dejar && <DejarResena slug={slug} cerrar={() => setDejar(false)} />}
    </div>
  );
}
