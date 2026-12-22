"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Fl, Icono } from "@/components/Icono";
import { Interruptor, Modal } from "@/components/ui";
import { guardarAccionesRapidas } from "./acciones-usuario";

export type AccionInicio = { k: string; href: string; texto: string; corto: string; icono: string; dato?: string; principal?: boolean; aviso?: boolean };
export type Acciones = { visibles: AccionInicio[]; todas: { k: string; texto: string; icono: string; oculta: boolean; fija: boolean }[]; sugerido: string[] };

/** Cada persona elige el orden de sus acciones rápidas y cuáles no quiere ver. Cobrar siempre está. */
function Personalizar({ datos, cerrar }: { datos: Acciones; cerrar: () => void }) {
  const router = useRouter();
  const [lista, setLista] = useState(datos.todas);
  const [error, setError] = useState<string | null>(null);
  const [pend, iniciar] = useTransition();
  // Arrastre con el dedo o el ratón desde la asa: la fila se mueve a donde pase el puntero.
  const filas = useRef<(HTMLDivElement | null)[]>([]);
  const [arrastra, setArrastra] = useState<string | null>(null);
  const empezar = (k: string) => (e: React.PointerEvent<HTMLElement>) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setArrastra(k); };
  const moverA = (e: React.PointerEvent<HTMLElement>) => {
    if (!arrastra) return;
    const y = e.clientY;
    const desde = lista.findIndex((x) => x.k === arrastra);
    let hacia = desde;
    filas.current.forEach((el, i) => { if (!el) return; const r = el.getBoundingClientRect(); if (y > r.top && y < r.bottom) hacia = i; });
    if (hacia !== desde) { const n = [...lista]; const [x] = n.splice(desde, 1); n.splice(hacia, 0, x); setLista(n); }
  };
  const soltar = () => setArrastra(null);
  const guardar = (orden: string[], ocultas: string[]) => iniciar(async () => { const r = await guardarAccionesRapidas(orden, ocultas); if (r.error) setError(r.error); else { router.refresh(); cerrar(); } });
  return (
    <Modal abierto cerrar={cerrar} etiqueta="Inicio" titulo="Acciones rápidas">
      <div className="pila" style={{ gap: 12 }}>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>Arrastra desde los puntos para ordenarlas y apaga las que no uses. Las primeras se ven directo; las demás, en Más acciones.</p>
        <div className="ar-lista">
          {lista.map((a, i) => (
            <div key={a.k} ref={(el) => { filas.current[i] = el; }} className={`ar-fila ${a.oculta ? "apagada" : ""} ${arrastra === a.k ? "arrastra" : ""}`}>
              <span className="ar-asa" role="button" tabIndex={0} aria-label={`Mover ${a.texto}`}
                onPointerDown={empezar(a.k)} onPointerMove={moverA} onPointerUp={soltar} onPointerCancel={soltar}
                onKeyDown={(e) => { if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return; e.preventDefault(); const j = i + (e.key === "ArrowUp" ? -1 : 1); if (j < 0 || j >= lista.length) return; const n = [...lista]; [n[i], n[j]] = [n[j], n[i]]; setLista(n); }}>⋮⋮</span>
              <span className="ar-ic"><Icono n={a.icono} /></span>
              <span className="ar-t">{a.texto}</span>
              {a.fija ? <span className="ar-fija">Siempre</span> : <Interruptor etiqueta={`Mostrar ${a.texto}`} checked={!a.oculta} onChange={(v) => setLista(lista.map((x) => (x.k === a.k ? { ...x, oculta: !v } : x)))} />}
            </div>
          ))}
        </div>
        {error && <p className="aviso error" style={{ margin: 0 }}>{error}</p>}
        <div className="entre">
          <button type="button" className="link-c" disabled={pend} onClick={() => guardar([], [])}>Usar el orden sugerido</button>
          <button type="button" className="bt" disabled={pend} onClick={() => guardar(lista.map((x) => x.k), lista.filter((x) => x.oculta).map((x) => x.k))}>{pend ? "Guardando…" : "Guardar"}<Fl /></button>
        </div>
      </div>
    </Modal>
  );
}

/** Escritorio: grupo compacto a la derecha del saludo. Cobrar primero; lo que no cabe va en el botón de tres puntos. */
export function AccionesEscritorio({ acciones, personalizar }: { acciones: AccionInicio[]; personalizar?: Acciones }) {
  const [editar, setEditar] = useState(false);
  const visibles = acciones.slice(0, 4);
  const mas = acciones.slice(4);
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierto(false); };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", tecla); };
  }, [abierto]);
  if (!acciones.length) return null;
  return (
    <nav className="ini-acc glass" aria-label="Acciones rápidas">
      {visibles.map((a) => (
        <Link key={a.k} href={a.href} className={`${a.principal ? "pri" : ""} ${a.aviso ? "pend" : ""}`} title={a.dato}><Icono n={a.icono} />{a.corto}</Link>
      ))}
      {mas.length > 0 && (
        <div ref={caja} className="ini-mas">
          <button type="button" className="ini-pts" aria-label={`Más acciones: ${mas.map((a) => a.texto.toLowerCase()).join(" y ")}`} aria-haspopup="menu" aria-expanded={abierto} onClick={() => setAbierto((x) => !x)}><Icono n="puntos" /></button>
          {abierto && (
            <div className="menu ini-menu" role="menu">
              {mas.map((a) => <Link key={a.k} href={a.href} role="menuitem" className="it" onClick={() => setAbierto(false)}><Icono n={a.icono} />{a.texto}</Link>)}
              {personalizar && <button type="button" role="menuitem" className="it" onClick={() => { setAbierto(false); setEditar(true); }}><Icono n="ajustes" />Personalizar acciones</button>}
            </div>
          )}
        </div>
      )}
      {mas.length === 0 && personalizar && <button type="button" className="ini-pts" aria-label="Personalizar acciones rápidas" onClick={() => setEditar(true)}><Icono n="ajustes" /></button>}
      {editar && personalizar && <Personalizar datos={personalizar} cerrar={() => setEditar(false)} />}
    </nav>
  );
}

/** Teléfono: lista de acciones en una tarjeta. Cobrar vive en la barra de abajo. Si son más de cuatro, el resto se despliega. */
/**
 * Íconos propios de las acciones rápidas del teléfono: trazo fino con un relleno suave (clase t) para que se lean
 * de un vistazo. Si una acción no tiene el suyo, se usa el ícono general.
 */
const DIBUJOS: Record<string, React.ReactNode> = {
  corte: <><path className="t" d="M3 14h18v5.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19.5z" /><path d="M3 14h18v5.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19.5zM5.5 14l1-5h11l1 5M9 9V4.5h6V9M10 17.5h4" /></>,
  retiro: <><circle className="t" cx="12" cy="12" r="9" /><path d="M9 16V8m0 0-2.5 2.5M9 8l2.5 2.5M15 8v8m0 0-2.5-2.5M15 16l2.5-2.5" /></>,
  cita: <><path className="t" d="M3.5 7.5A2.5 2.5 0 0 1 6 5h12a2.5 2.5 0 0 1 2.5 2.5V10h-17z" /><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M8 3v4M16 3v4M3.5 10h17M12 12.8v5M9.5 15.3h5" /></>,
  compartir: <><circle className="t" cx="18" cy="5.5" r="2.5" /><circle className="t" cx="6" cy="12" r="2.5" /><circle className="t" cx="18" cy="18.5" r="2.5" /><circle cx="18" cy="5.5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="18.5" r="2.5" /><path d="m8.2 10.8 7.6-4.1M8.2 13.2l7.6 4.1" /></>,
  egreso: <><path className="t" d="M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 21z" /><path d="M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 21zM9.5 8h5M9.5 12.5h5" /></>,
  pago: <><rect className="t" x="2.5" y="6.5" width="19" height="11" rx="2" /><rect x="2.5" y="6.5" width="19" height="11" rx="2" /><circle cx="12" cy="12" r="2.4" /><path d="M6 9.5v.01M18 14.5v.01" /></>,
  ventas: <><path className="t" d="M4 20v-6h4v6zM10 20V10h4v10zM16 20V5h4v15z" /><path d="M4 20v-6h4v6M10 20V10h4v10M16 20V5h4v15M3 20h18" /></>,
  historial: <><circle className="t" cx="12" cy="12" r="8.5" /><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1M3.5 4.5v4h4M12 8v4.2l2.8 1.8" /></>,
  correccion: <><path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21H11M8.5 8h6M8.5 11.5h4" /><path className="t" d="m14 20 6.5-6.5-2-2L12 18v2z" /><path d="m14 20 6.5-6.5-2-2L12 18v2z" /></>,
  resenas: <><path className="t" d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 16.9l-5.3 2.7 1-5.8-4.2-4.1 5.9-.9z" /><path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 16.9l-5.3 2.7 1-5.8-4.2-4.1 5.9-.9z" /></>,
  reservadas: <><path className="t" d="M3.5 7.5A2.5 2.5 0 0 1 6 5h12a2.5 2.5 0 0 1 2.5 2.5V10h-17z" /><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M8 3v4M16 3v4M3.5 10h17M9 15.2l2 2 4-4" /></>,
  mias: <><circle className="t" cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  ajustar: <><path d="M4 7h9M17.5 7H20M4 17h2.5M11 17h9" /><circle className="t" cx="15.2" cy="7" r="2.3" /><circle cx="15.2" cy="7" r="2.3" /><circle className="t" cx="8.8" cy="17" r="2.3" /><circle cx="8.8" cy="17" r="2.3" /></>,
  mas: <><rect className="t" x="4" y="4" width="7" height="7" rx="2" /><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="2" /><rect x="4" y="13" width="7" height="7" rx="2" /><rect x="13" y="13" width="7" height="7" rx="2" /></>,
};
function Dibujo({ k, icono }: { k: string; icono: string }) {
  return DIBUJOS[k] ? <svg className="ic-acc" viewBox="0 0 24 24" aria-hidden="true">{DIBUJOS[k]}</svg> : <Icono n={icono} />;
}

/**
 * Teléfono. Cobrar no se repite: ya está en la barra de abajo.
 * Las acciones van al pie de la tarjeta Hoy llevan, en una fila que se desliza, y al final Ajustar. Lo pendiente lleva un punto.
 */
export function AccionesMovil({ acciones, personalizar }: { acciones: AccionInicio[]; personalizar?: Acciones }) {
  const [editar, setEditar] = useState(false);
  const lista = acciones.filter((a) => a.k !== "cobrar");
  if (!lista.length && !personalizar) return null;
  return (
    <nav className="solo-movil ini-hoyacc" aria-label="Acciones rápidas">
      {lista.map((a) => (
        <Link key={a.k} href={a.href} className={a.aviso ? "pend" : ""} title={a.dato} aria-label={a.aviso && a.dato ? `${a.texto}: ${a.dato}` : a.texto}>
          <span className="o"><Dibujo k={a.k} icono={a.icono} /></span><small>{a.corto}</small>
        </Link>
      ))}
      {personalizar && (
        <button type="button" className="aj" onClick={() => setEditar(true)} aria-label="Personalizar acciones rápidas">
          <span className="o"><Dibujo k="ajustar" icono="ajustes" /></span><small>Ajustar</small>
        </button>
      )}
      {editar && personalizar && <Personalizar datos={personalizar} cerrar={() => setEditar(false)} />}
    </nav>
  );
}
