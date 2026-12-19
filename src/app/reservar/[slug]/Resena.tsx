"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icono } from "@/components/Icono";
import { dejarResena } from "../actions";
import { EMOJIS, type EmojiPixel, partes } from "./emojisPixel";

export const ESTRELLA = "M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 16.9l-5.3 2.7 1-5.8-4.2-4.1 5.9-.9z";
const QUE = ["", "Mala", "Regular", "Buena", "Muy buena", "Excelente"];

/** Texto de una reseña con los emojis dibujados en pixeles. */
export function TextoPixel({ texto }: { texto: string }) {
  return <>{partes(texto).map((x, i) => ("e" in x ? <img key={i} className="px-emo" src={x.e.src} alt={x.e.ch} draggable={false} /> : <span key={i}>{x.t}</span>))}</>;
}

/** Lee el cuadro de comentario: el texto tal cual y cada emoji como su emoji normal. */
function leerCuadro(n: Node): string {
  if (n.nodeType === Node.TEXT_NODE) return n.nodeValue ?? "";
  if (!(n instanceof HTMLElement)) return "";
  if (n.tagName === "IMG") return n.getAttribute("alt") ?? "";
  if (n.tagName === "BR") return "\n";
  const dentro = [...n.childNodes].map(leerCuadro).join("");
  return (n.tagName === "DIV" || n.tagName === "P") && n !== n.closest("[contenteditable]") ? `\n${dentro}` : dentro;
}

const MAX = 500;

/** Ventana para dejar una reseña: nombre, comentario y emojis pixel que se ponen al tocarlos. Se cierra con la X o con Escape. */
export function DejarResena({ slug, cerrar }: { slug: string; cerrar: () => void }) {
  const cuadro = useRef<HTMLDivElement>(null);
  const rango = useRef<Range | null>(null);
  const [nombre, setNombre] = useState("");
  const [estrellas, setEstrellas] = useState(0);
  const [largo, setLargo] = useState(0);
  const [vacio, setVacio] = useState(true);
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState(false);
  const fin = useRef(cerrar);
  fin.current = cerrar;
  useEffect(() => {
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") fin.current(); };
    // Recuerda dónde está el cursor dentro del comentario para poner ahí el emoji.
    const sel = () => {
      const s = window.getSelection();
      if (s && s.rangeCount && cuadro.current?.contains(s.getRangeAt(0).startContainer)) rango.current = s.getRangeAt(0).cloneRange();
    };
    document.addEventListener("keydown", tecla);
    document.addEventListener("selectionchange", sel);
    return () => { document.body.style.overflow = antes; document.removeEventListener("keydown", tecla); document.removeEventListener("selectionchange", sel); };
  }, []);
  const [raiz, setRaiz] = useState<Element | null>(null);
  useEffect(() => { setRaiz(document.querySelector(".fx-raiz") ?? document.body); }, []);

  const texto = () => (cuadro.current ? [...cuadro.current.childNodes].map(leerCuadro).join("").replace(/ /g, " ") : "");
  const medir = () => { const t = texto(); setLargo([...t].length); setVacio(!t.trim()); setError(""); };

  const poner = (nodo: Node) => {
    const c = cuadro.current;
    if (!c) return;
    let r = rango.current && c.contains(rango.current.startContainer) ? rango.current : null;
    if (!r) { r = document.createRange(); r.selectNodeContents(c); r.collapse(false); }
    const ultimo = nodo.nodeType === Node.DOCUMENT_FRAGMENT_NODE ? nodo.lastChild : nodo;
    r.deleteContents();
    r.insertNode(nodo);
    if (ultimo) r.setStartAfter(ultimo);
    r.collapse(true);
    // Solo se mueve el cursor si el comentario ya estaba en uso (así no se abre el teclado al tocar un emoji).
    if (document.activeElement === c) { const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(r); }
    rango.current = r.cloneRange();
    medir();
  };
  const emoji = (e: EmojiPixel) => {
    if (largo + 2 > MAX) return;
    const img = document.createElement("img");
    img.src = e.src; img.alt = e.ch; img.className = "px-emo"; img.draggable = false;
    poner(img);
  };
  const pegar = (ev: React.ClipboardEvent) => {
    ev.preventDefault();
    const t = ev.clipboardData.getData("text/plain").slice(0, Math.max(0, MAX - largo));
    if (!t) return;
    // Lo pegado entra como texto, y si trae alguno de estos emojis, se dibuja en pixeles.
    const f = document.createDocumentFragment();
    for (const x of partes(t)) {
      if ("e" in x) { const img = document.createElement("img"); img.src = x.e.src; img.alt = x.e.ch; img.className = "px-emo"; img.draggable = false; f.appendChild(img); }
      else f.appendChild(document.createTextNode(x.t));
    }
    poner(f);
  };
  const enviar = async () => {
    const t = texto().trim();
    if (!estrellas) return setError("Elige cuántas estrellas le das.");
    if (nombre.trim().length < 2) return setError("Escribe tu nombre.");
    if (t.length < 3) return setError("Escribe tu comentario.");
    if ([...t].length > MAX) return setError(`El comentario es muy largo: hasta ${MAX} letras.`);
    setEnviando(true);
    try {
      const r = await dejarResena(slug, nombre, t, estrellas);
      if (r.error) setError(r.error); else setListo(true);
    } catch { setError("No se pudo enviar. Revisa tu conexión e intenta otra vez."); }
    setEnviando(false);
  };

  if (!raiz) return null;
  return createPortal(
    <>
      <div className="fx-ct-velo" aria-hidden="true" />
      <div className="fx-ct fx-rv" role="dialog" aria-modal="true" aria-label="Deja tu reseña">
        <button type="button" className="fx-ct-x" onClick={cerrar} aria-label="Cerrar"><Icono n="cerrar" /></button>
        {listo ? (
          <div className="fx-rv-ok">
            <span className="fx-rv-ok-i" aria-hidden="true"><img className="px-emo" src={EMOJIS[0].src} alt="" /></span>
            <h2>Gracias, {nombre.trim().split(" ")[0]}</h2>
            <p>Recibimos tu reseña. Saldrá en esta página en cuanto la revisemos.</p>
            <button type="button" className="fx-rv-env" onClick={cerrar}>Listo</button>
          </div>
        ) : (
          <div className="fx-rv-cuerpo">
            <h2>Deja tu reseña</h2>
            <p className="fx-rv-sub">Cuéntanos cómo te fue.</p>
            <span className="fx-rv-lab" id="rv-est">Tu calificación</span>
            <div className="fx-rv-est" role="radiogroup" aria-labelledby="rv-est">
              {[1, 2, 3, 4, 5].map((k) => (
                <button type="button" key={k} role="radio" aria-checked={estrellas === k} aria-label={`${k} de 5 estrellas`} className={k <= estrellas ? "si" : ""} onClick={() => { setEstrellas(k); setError(""); }}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ESTRELLA} /></svg>
                </button>
              ))}
              <span className="fx-rv-que">{QUE[estrellas]}</span>
            </div>
            <label className="fx-rv-lab" htmlFor="rv-nombre">Tu nombre</label>
            <input id="rv-nombre" className="fx-rv-in" value={nombre} onChange={(e) => { setNombre(e.target.value); setError(""); }} maxLength={40} autoComplete="given-name" placeholder="Cómo quieres que aparezca" />
            <span className="fx-rv-lab" id="rv-com">Tu comentario</span>
            <div
              ref={cuadro} className={`fx-rv-in fx-rv-txt ${vacio ? "vacio" : ""}`} contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-labelledby="rv-com"
              data-ph="Qué te pareció el corte, la atención, el lugar..." onInput={medir} onPaste={pegar}
              onKeyDown={(e) => { if (largo >= MAX && e.key.length === 1 && !e.metaKey && !e.ctrlKey) e.preventDefault(); }}
            />
            <div className="fx-rv-emo" role="group" aria-label="Emojis">
              {EMOJIS.map((e) => (
                <button type="button" key={e.ch} onPointerDown={(ev) => ev.preventDefault()} onClick={() => emoji(e)} aria-label={e.nombre} title={e.nombre}>
                  <img className="px-emo" src={e.src} alt="" draggable={false} />
                </button>
              ))}
            </div>
            <div className="fx-rv-pie">
              {error ? <span className="fx-rv-err" role="alert">{error}</span> : <span className="fx-rv-cont">{largo} de {MAX}</span>}
            </div>
            <button type="button" className="fx-rv-env" onClick={enviar} disabled={enviando}>{enviando ? "Enviando..." : "Enviar reseña"}</button>
          </div>
        )}
      </div>
    </>,
    raiz,
  );
}
