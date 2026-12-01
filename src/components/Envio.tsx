"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icono } from "./Icono";

/**
 * Evita que un formulario se mande dos veces por un doble toque: el segundo envío se ignora
 * hasta que termina el primero. Se pone como onSubmit del formulario.
 */
export function useUnEnvio(guardando: boolean) {
  const enviando = useRef(false);
  useEffect(() => { if (!guardando) enviando.current = false; }, [guardando]);
  return (e: React.FormEvent) => {
    if (enviando.current) { e.preventDefault(); return; }
    enviando.current = true;
    // Por si el envío no llega a empezar, se libera solo después de unos segundos (el servidor también ignora repetidos).
    setTimeout(() => { enviando.current = false; }, 8000);
  };
}

/** Pide mostrar el aviso de "guardado" (lo muestra AvisoGuardado, que vive una sola vez en la app). */
export function avisarGuardado(texto?: string) {
  if (texto && typeof window !== "undefined") window.dispatchEvent(new CustomEvent("crabs:guardado", { detail: texto }));
}

/** Aviso corto abajo de la pantalla que confirma que algo se guardó. Se va solo. */
export function AvisoGuardado() {
  const [visible, setVisible] = useState<{ texto: string; n: number } | null>(null);
  // Freno general contra el doble toque: si el mismo botón manda el mismo formulario dos veces seguidas, la segunda se ignora.
  // Solo cuenta cuando lo manda un botón (no los filtros que se envían solos) y no aplica a búsquedas.
  useEffect(() => {
    // Se compara también el texto del botón: en los formularios por pasos (como el corte), "Repartir", "Contar" y "Cerrar corte"
    // son toques distintos y no se frenan aunque vayan rápido.
    const ultimo = new WeakMap<HTMLFormElement, { boton: string; t: number }>();
    const f = (e: SubmitEvent) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement) || !e.submitter || form.getAttribute("method")?.toLowerCase() === "get") return;
      const boton = (e.submitter.textContent ?? "").trim(), ahora = Date.now(), antes = ultimo.get(form);
      if (antes && antes.boton === boton && ahora - antes.t < 1500) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      ultimo.set(form, { boton, t: ahora });
    };
    document.addEventListener("submit", f, true);
    return () => document.removeEventListener("submit", f, true);
  }, []);
  useEffect(() => {
    const f = (e: Event) => setVisible({ texto: String((e as CustomEvent).detail), n: Date.now() });
    window.addEventListener("crabs:guardado", f);
    return () => window.removeEventListener("crabs:guardado", f);
  }, []);
  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => setVisible(null), 4000);
    return () => clearTimeout(t);
  }, [visible]);
  if (!visible) return null;
  return createPortal(<div key={visible.n} className="aviso-guardado" role="status"><span className="ag-ok" aria-hidden="true"><Icono n="palomita" /></span><span>{visible.texto}</span></div>, document.body);
}

/** Lo que regresa una acción por la URL (?aviso=guardado) se muestra igual que cualquier otro guardado y se quita de la dirección. */
export function AvisoAlCargar({ texto, clave }: { texto: string; clave: string }) {
  useEffect(() => {
    avisarGuardado(texto);
    try {
      const u = new URL(location.href);
      if (u.searchParams.get("aviso") === clave) { u.searchParams.delete("aviso"); history.replaceState(history.state, "", u.pathname + (u.search ? u.search : "") + u.hash); }
    } catch { /* sin cambios en la dirección */ }
  }, [texto, clave]);
  return null;
}
