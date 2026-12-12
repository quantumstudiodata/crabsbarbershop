"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icono } from "@/components/Icono";
import { formatoDinero } from "@/lib/money";
import type { ServicioPublico } from "./datos";

type Seccion = { nombre: string; descripcion: string };
type Props = {
  negocio: string; slug: string; servicios: ServicioPublico[]; secciones: Seccion[]; populares: string[];
  elegir: ((id: string) => void) | null; // null: no se puede reservar en línea, solo se ven los precios
};

/** Compartir la carta: en el celular abre el menú de compartir; en la computadora copia el enlace. */
function useCompartir(negocio: string, slug: string) {
  const [copiado, setCopiado] = useState(false);
  const compartir = async () => {
    const url = `${window.location.origin}/reservar/${slug}/servicios`;
    const titulo = `Servicios y precios de ${negocio}`;
    if (navigator.share) {
      try { await navigator.share({ title: titulo, text: titulo, url }); return; } catch (e) { if ((e as Error).name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(url); setCopiado(true); setTimeout(() => setCopiado(false), 2200); } catch { /* sin portapapeles */ }
  };
  return { copiado, compartir };
}

/** La carta de servicios, como menú de restaurante: secciones con su título al centro, nombre, línea y precio. */
function Hoja(p: Props) {
  const por = (n: string) => p.servicios.filter((s) => s.categoria === n);
  return (
    <div className="fx-ct-hoja">
      <header className="fx-ct-cab"><img className="fx-ct-logo" src="/logo-crabs.png" alt={p.negocio} width={946} height={209} /><h2>Servicios</h2></header>
      {p.secciones.map((sec) => (
        <section key={sec.nombre} className="fx-ct-sec">
          <h3>{sec.nombre}</h3>
          {sec.descripcion && <p className="fx-ct-sd">{sec.descripcion}</p>}
          {por(sec.nombre).map((s) => {
            const cuerpo = (
              <>
                <span className="fx-ct-l">
                  <b>{s.nombre}</b>{p.populares.includes(s.id) && <em>Más pedido</em>}<i />
                  <span className="fx-ct-p">{s.promo ? <><s>{formatoDinero(s.precio)}</s>{formatoDinero(s.promo.precio)}</> : formatoDinero(s.precio)}</span>
                </span>
                {s.descripcion && <span className="fx-ct-d">{s.descripcion}</span>}
                <small>{s.duracionMin} min{s.promo ? `, ${s.promo.nombre}` : ""}</small>
              </>
            );
            return p.elegir
              ? <button type="button" key={s.id} className="fx-ct-it" onClick={() => p.elegir!(s.id)} aria-label={`Reservar ${s.nombre}`}>{cuerpo}</button>
              : <div key={s.id} className="fx-ct-it">{cuerpo}</div>;
          })}
        </section>
      ))}
    </div>
  );
}

function Pie(p: { negocio: string; slug: string; reservar: (() => void) | null }) {
  const { copiado, compartir } = useCompartir(p.negocio, p.slug);
  return (
    <div className="fx-ct-pie">
      {p.reservar && <small>Toca un servicio para reservarlo</small>}
      <div>
        <button type="button" className="fx-ct-comp" onClick={compartir}><Icono n={copiado ? "palomita" : "enviar"} />{copiado ? "Enlace copiado" : "Compartir"}</button>
        {p.reservar && <button type="button" className="fx-ct-res" onClick={p.reservar}>Reservar cita</button>}
      </div>
    </div>
  );
}

/** La carta en una ventana: se cierra con la X o con Escape; el fondo no se mueve mientras está abierta. */
export function CartaModal(p: Props & { cerrar: () => void; reservar: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const cerrar = useRef(p.cerrar);
  cerrar.current = p.cerrar;
  useEffect(() => {
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") cerrar.current(); };
    document.addEventListener("keydown", tecla);
    return () => { document.body.style.overflow = antes; document.removeEventListener("keydown", tecla); };
  }, []);
  // Se dibuja en la raíz de la página: dentro del inicio (que tiene animación) la ventana quedaría recortada.
  const [raiz, setRaiz] = useState<Element | null>(null);
  useEffect(() => { setRaiz(document.querySelector(".fx-raiz") ?? document.body); }, []);
  useEffect(() => { if (raiz) ref.current?.focus({ preventScroll: true }); }, [raiz]);
  if (!raiz) return null;
  return createPortal(
    <>
      <div className="fx-ct-velo" aria-hidden="true" />
      <div className="fx-ct" role="dialog" aria-modal="true" aria-label="Servicios" tabIndex={-1} ref={ref}>
        <button type="button" className="fx-ct-x" onClick={p.cerrar} aria-label="Cerrar"><Icono n="cerrar" /></button>
        <div className="fx-ct-scroll"><Hoja {...p} /></div>
        <Pie negocio={p.negocio} slug={p.slug} reservar={p.reservar} />
      </div>
    </>,
    raiz,
  );
}
