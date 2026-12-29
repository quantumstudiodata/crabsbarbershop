"use client";

import { createContext, useContext, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/Avatar";
import { Calendario, MenuAnioTitulo, MenuMesTitulo, MenuSemana } from "@/components/Calendario";
import { Icono } from "@/components/Icono";
import { Modal } from "@/components/ui";
import { lunesDe } from "@/lib/fechas";
import { formatoDinero } from "@/lib/money";
import { contenidoEquipo } from "./acciones";

const url = (lunes: string) => `/libreta?semana=${lunes}`;

/** La semana elegida, con su menú, y el calendario para ir a cualquier día. */
export function ElegirSemana({ lunes, hoy }: { lunes: string; hoy: string }) {
  const router = useRouter();
  return (
    <div className="fs-cab-top">
      <MenuSemana lunes={lunes} hoy={hoy} elegir={(l) => router.push(url(l), { scroll: false })} />
      <Calendario fecha={lunes} hoy={hoy} activo={false} texto="Calendario" clase="fs-cal" elegir={(f) => router.push(url(lunesDe(f)), { scroll: false })} />
    </div>
  );
}

/** El mes de la tarjeta de Mes, con su menú. */
export function ElegirMes({ mes, hoy, conDatos }: { mes: string; hoy: string; conDatos: string[] }) {
  const router = useRouter();
  return <div className="fs-cab-top"><MenuMesTitulo mes={mes} hoy={hoy} conDatos={conDatos} elegir={(m) => router.push(`/libreta?vista=mes&mes=${m}`, { scroll: false })} /></div>;
}

/** El año de la tarjeta de Año o de Por barbero, con su menú. */
export function ElegirAnio({ anio, hoy, vista }: { anio: string; hoy: string; vista: "anio" | "barberos" }) {
  const router = useRouter();
  return <div className="fs-cab-top"><MenuAnioTitulo anio={anio} hoy={hoy} etiqueta={vista === "anio" ? "Año" : "Por barbero"} elegir={(y) => router.push(`/libreta?vista=${vista}&anio=${y}`, { scroll: false })} /></div>;
}

export type DetallePersona = {
  id: string; nombre: string; avatar: string; dia: string; servicios: { nombre: string; precio: number }[]; vendido: number;
  comision: number; estado: "" | "pendiente" | "pagada"; /** Lo que falta de esta comisión cuando ya se pagó una parte. */ falta: number; modo: string; puedeFicha: boolean;
  /** En un mes o un año: sus servicios sumados por nombre, cuántos fueron y qué decir en lugar de su nombre. */
  grupos?: { nombre: string; veces: number; monto: number }[]; nServicios?: number; etiqueta?: string;
};

/** Una persona en un día del historial. Al tocarla se abre lo suyo de ese día. */
export function FilaPersona({ p }: { p: DetallePersona }) {
  const [abierto, setAbierto] = useState(false);
  const n = p.nServicios ?? p.servicios.length;
  return (
    <>
      <button type="button" className="fs-fila" onClick={() => setAbierto(true)}>
        <Avatar avatar={p.avatar} nombre={p.nombre} t={30} />
        <span className="fs-fila-t"><b>{p.etiqueta ?? p.nombre.split(" ")[0]}</b><small>{n ? `${n} ${n === 1 ? "servicio" : "servicios"}, vendió ${formatoDinero(p.vendido)}` : `Vendió ${formatoDinero(p.vendido)}`}</small></span>
        {p.comision > 0
          ? <span className="fs-fila-m"><b>−{formatoDinero(p.comision)}</b><small className={p.estado === "pendiente" ? "fuerte" : ""}>Comisión{p.falta ? `, faltan ${formatoDinero(p.falta)}` : p.estado ? `, ${p.estado}` : ""}</small></span>
          : <span className="fs-fila-m"><small>{p.modo}</small></span>}
      </button>
      <Modal abierto={abierto} cerrar={() => setAbierto(false)} etiqueta={p.dia} titulo={p.nombre}>
        <div className="fs-det">
          {p.comision > 0 && <div className="fs-det-m"><small>Le toca de comisión</small><b>{formatoDinero(p.comision)}</b>{p.estado && <em className={p.estado === "pendiente" ? "fuerte" : ""}>{p.falta ? `Se pagó una parte, faltan ${formatoDinero(p.falta)}` : p.estado === "pendiente" ? "Pendiente" : "Pagada"}</em>}</div>}
          <div className="fs-det-l">
            <div><span>Atendió</span><b>{n} {n === 1 ? "servicio" : "servicios"}</b></div>
            <div><span>Vendió</span><b>{formatoDinero(p.vendido)}</b></div>
            {p.modo && <div><span>Cómo se le paga</span><b>{p.modo}</b></div>}
          </div>
          {n > 0 && (
            <div className="fs-det-s">
              <span className="lab">Sus servicios</span>
              {p.grupos?.map((s) => <div key={s.nombre}><span>{s.nombre}{s.veces > 1 && <small className="muted">, {s.veces} veces</small>}</span><span className="num">{formatoDinero(s.monto)}</span></div>)}
              {p.servicios.map((s, i) => <div key={i}><span>{s.nombre}</span><span className="num">{formatoDinero(s.precio)}</span></div>)}
            </div>
          )}
          {p.puedeFicha && <VerFicha id={p.id} cerrar={() => setAbierto(false)} />}
        </div>
      </Modal>
    </>
  );
}

/** La ventana de Equipo en Finanzas: la lista del equipo y la ficha de cada quien, sin salir de la página. */
export const VentanaCtx = createContext<{ abrir: (id: string | null) => void }>({ abrir: () => {} });

export function VentanaEquipo({ inicio, children }: { inicio: { id: string | null } | null; children: React.ReactNode }) {
  const [estado, setEstado] = useState<{ id: string | null; desdeLista: boolean } | null>(null);
  const [nodo, setNodo] = useState<React.ReactNode>(null);
  const [cargando, iniciar] = useTransition();
  const abrir = (id: string | null, desdeLista = false) => {
    setEstado({ id, desdeLista });
    setNodo(null);
    iniciar(async () => setNodo(await contenidoEquipo(id)));
  };
  // ?equipo=1 o ?ficha=id (de los enlaces de Equipo) abren la ventana una vez y se quitan de la dirección.
  useEffect(() => {
    if (!inicio) return;
    abrir(inicio.id);
    try {
      const u = new URL(location.href);
      u.searchParams.delete("equipo"); u.searchParams.delete("ficha");
      history.replaceState(history.state, "", u.pathname + u.search + u.hash);
    } catch { /* sin historial */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const cerrar = () => { setEstado(null); setNodo(null); };
  return (
    <VentanaCtx.Provider value={{ abrir: (id) => abrir(id, !!estado && estado.id === null) }}>
      {children}
      <Modal abierto={!!estado} cerrar={cerrar} etiqueta="Equipo"
        titulo={estado?.id && estado.desdeLista
          ? <button type="button" className="fe-atras" onClick={() => abrir(null)}><Icono n="izquierda" />Tu equipo</button>
          : estado?.id ? "Ficha" : "Tu equipo"}>
        <VentanaCtx.Provider value={{ abrir: (id) => abrir(id, estado?.id === null || (!!estado && estado.id === id && estado.desdeLista)) }}>
          {cargando || !nodo ? <div className="fe-cargando" aria-busy="true"><i /><i /><i /></div> : nodo}
        </VentanaCtx.Provider>
      </Modal>
    </VentanaCtx.Provider>
  );
}

/** Abre la ficha de una persona en la ventana (o la lista del equipo, sin id). */
export function AbrirFicha({ id, clase, children }: { id: string | null; clase?: string; children: React.ReactNode }) {
  const { abrir } = useContext(VentanaCtx);
  return <button type="button" className={clase} onClick={() => abrir(id)}>{children}</button>;
}

/** Desde el día de una persona: cierra esa ventana y abre su ficha. */
function VerFicha({ id, cerrar }: { id: string; cerrar: () => void }) {
  const { abrir } = useContext(VentanaCtx);
  return <button type="button" className="bt sec fs-det-b" onClick={() => { cerrar(); abrir(id); }}>Ver su ficha<Icono n="derecha" /></button>;
}

