"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icono } from "@/components/Icono";
import type { Foto } from "./galeria";

/** Fotos de trabajos: una tira que se desliza; al tocar una se abre en grande. */
export function Galeria({ fotos }: { fotos: Foto[] }) {
  const [abierta, setAbierta] = useState<number | null>(null);
  return (
    <div className="fx-ini-sec">
      <div className="fx-ini-lab"><span className="fx-lab">Nuestros trabajos</span><button type="button" onClick={() => setAbierta(0)}>Ver las {fotos.length}</button></div>
      <div className="fx-gl">
        {fotos.map((f, i) => (
          <button type="button" key={f.src} className="fx-gl-it" onClick={() => setAbierta(i)} aria-label={`Ver foto ${i + 1} de ${fotos.length}`}>
            <img src={f.src} alt="" width={f.w} height={f.h} loading={i < 3 ? "eager" : "lazy"} decoding="async" />
          </button>
        ))}
      </div>
      {abierta !== null && <Visor fotos={fotos} inicio={abierta} cerrar={() => setAbierta(null)} />}
    </div>
  );
}

/** Visor a pantalla completa: se pasa de foto deslizando o con las flechas; se cierra con la X o con Escape. */
function Visor({ fotos, inicio, cerrar }: { fotos: Foto[]; inicio: number; cerrar: () => void }) {
  const tira = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(inicio);
  const fin = useRef(cerrar);
  fin.current = cerrar;
  const ir = (n: number) => {
    const t = tira.current;
    if (!t) return;
    const k = Math.max(0, Math.min(fotos.length - 1, n));
    t.scrollTo({ left: k * t.clientWidth, behavior: "smooth" });
  };
  const irRef = useRef(ir);
  irRef.current = ir;
  const iRef = useRef(i);
  iRef.current = i;
  useEffect(() => {
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") fin.current();
      else if (e.key === "ArrowRight") irRef.current(iRef.current + 1);
      else if (e.key === "ArrowLeft") irRef.current(iRef.current - 1);
    };
    document.addEventListener("keydown", tecla);
    return () => { document.body.style.overflow = antes; document.removeEventListener("keydown", tecla); };
  }, []);
  const [raiz, setRaiz] = useState<Element | null>(null);
  useEffect(() => { setRaiz(document.querySelector(".fx-raiz") ?? document.body); }, []);
  // Abre en la foto que se tocó, sin animación.
  useEffect(() => { const t = tira.current; if (t) t.scrollLeft = inicio * t.clientWidth; }, [raiz, inicio]);
  if (!raiz) return null;
  return createPortal(
    <div className="fx-gv" role="dialog" aria-modal="true" aria-label="Nuestros trabajos">
      <div className="fx-gv-top">
        <span>{i + 1} de {fotos.length}</span>
        <button type="button" className="fx-gv-x" onClick={cerrar} aria-label="Cerrar"><Icono n="cerrar" /></button>
      </div>
      <div className="fx-gv-tira" ref={tira} onScroll={(e) => { const t = e.currentTarget; setI(Math.round(t.scrollLeft / Math.max(1, t.clientWidth))); }}>
        {fotos.map((f) => <div key={f.src} className="fx-gv-it"><img src={f.src} alt="" width={f.w} height={f.h} loading="lazy" decoding="async" /></div>)}
      </div>
      {i > 0 && <button type="button" className="fx-gv-fl izq" onClick={() => ir(i - 1)} aria-label="Foto anterior"><Icono n="izquierda" /></button>}
      {i < fotos.length - 1 && <button type="button" className="fx-gv-fl der" onClick={() => ir(i + 1)} aria-label="Foto siguiente"><Icono n="derecha" /></button>}
    </div>,
    raiz,
  );
}
