"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { pestanaActiva } from "@/lib/menu";

/** Dónde no se cambia de pestaña al deslizar: lo que ya se mueve de lado, los campos, las ventanas y la agenda. */
function seMueveDeLado(desde: EventTarget | null) {
  let e = desde instanceof Element ? desde : null;
  if (!e || e.closest("input, textarea, select, [role=dialog], .am, [data-no-desliza]")) return true;
  for (; e && !e.classList.contains("contenedor"); e = e.parentElement) {
    if (e.scrollWidth > e.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true;
  }
  return false;
}

const FORMA = '<div class="esq-sis"><span style="width:40%;height:28px"></span><span style="width:64%;height:14px"></span><span class="caja" style="height:140px"></span><span class="caja" style="height:220px"></span></div>';
const SALIDA = "transform .24s cubic-bezier(.22,.8,.24,1)";
const cargando = (m: Element) => !!m.querySelector(":scope > .esq-sis[aria-busy]");

/**
 * En el teléfono, las pestañas de una sección se cambian deslizando la página, como en una app: la página va pegada al dedo
 * y la otra pestaña entra a su lado. Se ve como estaba la última vez que se abrió (o su forma en gris, si no se ha abierto)
 * mientras llega la de verdad.
 */
export function useDeslizarPestanas(ruta: string, items: [string, string][] | undefined) {
  const router = useRouter();
  const vistas = useRef(new Map<string, HTMLElement>());
  const vecina = useRef<HTMLElement | null>(null);
  const rutas = items?.map(([h]) => h).join("|") ?? "";

  // Ya se abrió la otra pestaña: su página toma el lugar de la imagen en cuanto termina de cargar.
  useEffect(() => {
    const m = document.querySelector<HTMLElement>("main.contenedor"), v = vecina.current;
    if (!m || !v) return;
    // Ya entró deslizándose: lo de adentro no repite su entrada.
    setTimeout(() => m.classList.remove("ya-entro"), 1800);
    m.style.transition = ""; m.style.transform = "";
    const quitar = () => { obs.disconnect(); clearTimeout(tope); v.remove(); if (vecina.current === v) vecina.current = null; };
    const obs = new MutationObserver(() => { if (!cargando(m)) quitar(); });
    const tope = setTimeout(quitar, 6000);
    if (!cargando(m)) requestAnimationFrame(quitar); else obs.observe(m, { childList: true, subtree: true });
    return () => { obs.disconnect(); clearTimeout(tope); v.remove(); };
  }, [ruta]);

  useEffect(() => {
    const m = document.querySelector<HTMLElement>("main.contenedor");
    const hs = rutas ? rutas.split("|") : [];
    if (!m || hs.length < 2) return;
    const lista = hs.map((h) => [h, ""] as [string, string]);
    const i = hs.findIndex((h) => pestanaActiva(ruta, h, lista));
    if (i < 0) return;
    let x0 = 0, y0 = 0, eje: "" | "x" | "y" = "y", dx = 0, lado = 0, destino: string | undefined, saliendo = false;
    let puntos: [number, number][] = [], vuelta: ReturnType<typeof setTimeout> | undefined;
    const ancho = () => window.innerWidth;
    const quitarVecina = () => { vecina.current?.remove(); vecina.current = null; };

    /** Pone al lado la pestaña hacia la que se desliza. */
    const ponerVecina = (h: string, hacia: number) => {
      quitarVecina();
      const v = document.createElement("div");
      const arriba = Math.max(document.querySelector(".barra")?.getBoundingClientRect().bottom ?? 0, 0);
      v.className = "vecina"; v.inert = true; v.setAttribute("aria-hidden", "true");
      v.style.top = `${arriba}px`; v.style.left = `${hacia * 100}%`;
      const c = document.createElement("div");
      c.className = m.className;
      const guardada = vistas.current.get(h);
      if (guardada) c.append(...guardada.cloneNode(true).childNodes); else c.innerHTML = FORMA;
      v.append(c);
      document.body.append(v);
      vecina.current = v;
    };
    const mover = (x: number, suave: boolean) => {
      for (const e of [m, vecina.current]) if (e) { e.style.transition = suave ? SALIDA : "none"; e.style.transform = x ? `translate3d(${x}px,0,0)` : ""; }
    };
    const regresar = () => {
      mover(0, true);
      const v = vecina.current;
      setTimeout(() => { if (saliendo || eje === "x") return; m.style.transition = ""; if (vecina.current === v) quitarVecina(); }, 260);
    };

    const inicio = (e: TouchEvent) => {
      const t = e.touches[0];
      // La orilla es del teléfono (ahí se regresa a la página anterior).
      eje = saliendo || !window.matchMedia("(max-width: 760px)").matches || e.touches.length > 1 || t.clientX < 20 || t.clientX > ancho() - 20 || seMueveDeLado(e.target) ? "y" : "";
      x0 = t.clientX; y0 = t.clientY; dx = 0; lado = 0; puntos = [[e.timeStamp, x0]];
    };
    const mueve = (e: TouchEvent) => {
      if (eje === "y") return;
      const t = e.touches[0], ax = t.clientX - x0, ay = t.clientY - y0;
      if (!eje) {
        if (Math.abs(ax) < 6 && Math.abs(ay) < 6) return;
        eje = Math.abs(ax) > Math.abs(ay) * 1.15 ? "x" : "y";
        if (eje === "y") return;
        // Como se ve ahora, para cuando se regrese a esta pestaña.
        vistas.current.set(hs[i], m.cloneNode(true) as HTMLElement);
        // Solo se descuenta lo que tardó en saberse que iba de lado: un gesto corto también cuenta completo.
        x0 += Math.sign(ax) * 6;
      }
      if (e.cancelable) e.preventDefault();
      dx = t.clientX - x0;
      puntos = [...puntos.filter(([k]) => e.timeStamp - k < 90), [e.timeStamp, t.clientX]];
      const l = dx < 0 ? 1 : dx > 0 ? -1 : lado;
      if (l !== lado) { lado = l; destino = hs[i + l]; if (destino) { ponerVecina(destino, l); router.prefetch(destino); } else quitarVecina(); }
      mover(destino ? dx : dx * 0.18, false);
    };
    const fin = (e: TouchEvent) => {
      if (eje !== "x") return;
      eje = "y";
      const [k0, p0] = puntos[0] ?? [0, 0], [k1, p1] = puntos[puntos.length - 1] ?? [0, 0];
      const rapidez = k1 > k0 ? (p1 - p0) / (k1 - k0) : 0;
      // Pasa con menos de un quinto de pantalla, o con un movimiento corto y rápido hacia ese lado.
      const pasa = destino && e.type !== "touchcancel" && (Math.abs(dx) > ancho() * 0.18 ? rapidez * lado < 0.3 : Math.abs(dx) > 16 && -rapidez * lado > 0.15);
      if (!pasa || !destino) { regresar(); return; }
      saliendo = true;
      m.classList.add("ya-entro");
      mover(-lado * ancho(), !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
      router.push(destino);
      // Si no se pudo abrir (por ejemplo, sin internet), la página regresa a su lugar.
      vuelta = setTimeout(() => { saliendo = false; m.classList.remove("ya-entro"); regresar(); }, 7000);
    };
    // Al cambiar con el menú también se guarda cómo quedó, para verla igual al deslizar.
    const guardar = (e: Event) => { if ((e.target as Element | null)?.closest?.(".sub-m a") && !cargando(m)) vistas.current.set(hs[i], m.cloneNode(true) as HTMLElement); };
    m.addEventListener("touchstart", inicio, { passive: true });
    m.addEventListener("touchmove", mueve, { passive: false });
    m.addEventListener("touchend", fin);
    m.addEventListener("touchcancel", fin);
    document.addEventListener("pointerdown", guardar, { passive: true });
    return () => {
      clearTimeout(vuelta);
      m.style.transform = ""; m.style.transition = "";
      m.removeEventListener("touchstart", inicio); m.removeEventListener("touchmove", mueve);
      m.removeEventListener("touchend", fin); m.removeEventListener("touchcancel", fin);
      document.removeEventListener("pointerdown", guardar);
    };
  }, [ruta, rutas, router]);
}
