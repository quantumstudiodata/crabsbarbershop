"use client";

import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";

const PIN = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></svg>;
const RUTA = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d="M12 3l8 18-8-4.5L4 21z" /></svg>;

/** Ubicación: el mapa en tonos grafito, la dirección y cómo llegar (Google Maps o Waze). */
export function Ubicacion({ negocio, direccion, enlace }: { negocio: string; direccion: string; enlace: string }) {
  // Se busca por la dirección: así el mapa cae justo en el lugar aunque el nombre no esté en Google.
  const q = encodeURIComponent(direccion);
  const mapa = enlace || `https://www.google.com/maps/search/?api=1&query=${q}`;
  return (
    <div className="fx-ini-sec">
      <span className="fx-lab">Ubicación</span>
      <div className="fx-ub">
        <a className="fx-ub-mapa" href={mapa} target="_blank" rel="noreferrer" aria-label={`Ver ${negocio} en el mapa`}>
          <iframe src={`https://maps.google.com/maps?q=${q}&z=16&output=embed`} title={`Mapa de ${negocio}`} loading="lazy" tabIndex={-1} referrerPolicy="no-referrer-when-downgrade" />
          <span className="fx-ub-pin" aria-hidden="true">{PIN}</span>
        </a>
        <div className="fx-ub-dir"><b>{negocio}</b><span>{direccion}</span></div>
        <div className="fx-ub-bts">
          <a className="si" href={`https://www.google.com/maps/dir/?api=1&destination=${q}`} target="_blank" rel="noreferrer">{RUTA}Cómo llegar</a>
          <a href={`https://waze.com/ul?q=${q}&navigate=yes`} target="_blank" rel="noreferrer">Abrir en Waze</a>
        </div>
      </div>
    </div>
  );
}

const WA = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d="M12 3.2a8.8 8.8 0 0 0-7.6 13.3L3.2 20.8l4.4-1.2A8.8 8.8 0 1 0 12 3.2z" /><path fill="currentColor" stroke="none" d="M9.1 7.9c.2-.3.4-.4.7-.4h.5c.2 0 .4.1.5.4l.7 1.6c.1.2 0 .5-.1.6l-.5.6c-.1.1-.1.3 0 .5.6 1 1.4 1.8 2.4 2.4.2.1.4.1.5 0l.6-.5c.2-.1.4-.2.6-.1l1.6.7c.3.1.4.3.4.5v.5c0 .3-.1.6-.4.8-.6.3-1.4.5-2.3.2-2.2-.8-4-2.6-4.8-4.8-.3-.9-.1-1.7.2-2.3z" /></svg>;
const MS = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d="M12 3.2c-4.9 0-8.8 3.6-8.8 8.2 0 2.5 1.2 4.8 3.2 6.3v3.1l2.9-1.6c.9.3 1.8.4 2.7.4 4.9 0 8.8-3.6 8.8-8.2S16.9 3.2 12 3.2z" /><path fill="currentColor" stroke="none" d="M6.9 14.1l3.1-3.3 2.2 1.7 3.9-2.6-3.1 3.3-2.2-1.7z" /></svg>;

/** Botones flotantes para escribir por WhatsApp o Messenger. Solo salen los que el negocio tiene. */
export function Flotantes({ whatsapp, facebook }: { whatsapp: string; facebook: string }) {
  const [raiz, setRaiz] = useState<Element | null>(null);
  // Se dibujan en la raíz: dentro del inicio (que tiene animación) no quedarían fijos en la pantalla.
  useEffect(() => { setRaiz(document.querySelector(".fx-raiz") ?? document.body); }, []);
  const wa = whatsapp.replace(/\D/g, "");
  const ms = facebook.startsWith("profile.php?id=") ? facebook.slice("profile.php?id=".length) : facebook;
  if (!raiz || (!wa && !ms)) return null;
  return createPortal(
    <div className="fx-fl">
      {wa && <a href={`https://wa.me/${wa.length === 10 ? `52${wa}` : wa}`} target="_blank" rel="noreferrer" aria-label="Escríbenos por WhatsApp">{WA}</a>}
      {ms && <a href={`https://m.me/${ms}`} target="_blank" rel="noreferrer" aria-label="Escríbenos por Messenger">{MS}</a>}
    </div>,
    raiz,
  );
}

const IG = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.3" cy="6.7" r=".9" fill="currentColor" stroke="none" /></svg>;
const FB = <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.8 1.4-3.8 3.9v2.3H8v3h2.5V21z" /></svg>;
const TT = <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.6 3h-3.1v12.2a2.7 2.7 0 1 1-2.7-2.7c.3 0 .6 0 .8.1V9.4a5.9 5.9 0 1 0 5 5.8V9a7.6 7.6 0 0 0 4.4 1.4V7.3A4.4 4.4 0 0 1 16.6 3z" /></svg>;

/** Redes y contacto del negocio: solo salen los que tiene. */
export function Redes({ instagram, facebook, tiktok, whatsapp }: { instagram: string; facebook: string; tiktok: string; whatsapp: string }) {
  const wa = whatsapp.replace(/\D/g, "");
  const ms = facebook.startsWith("profile.php?id=") ? facebook.slice("profile.php?id=".length) : facebook;
  const xs = [
    instagram && { n: "Instagram", h: `https://instagram.com/${instagram}`, i: IG },
    facebook && { n: "Facebook", h: `https://facebook.com/${facebook}`, i: FB },
    tiktok && { n: "TikTok", h: `https://www.tiktok.com/@${tiktok}`, i: TT },
    wa && { n: "WhatsApp", h: `https://wa.me/${wa.length === 10 ? `52${wa}` : wa}`, i: WA },
    ms && { n: "Messenger", h: `https://m.me/${ms}`, i: MS },
  ].filter(Boolean) as { n: string; h: string; i: ReactNode }[];
  if (!xs.length) return null;
  return (
    <div className="fx-redes" style={{ gridTemplateColumns: `repeat(${xs.length}, minmax(0, 1fr))` }}>
      {xs.map((x) => <a key={x.n} href={x.h} target="_blank" rel="noreferrer">{x.i}<b>{x.n}</b></a>)}
    </div>
  );
}
