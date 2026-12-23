"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/Avatar";
import { Calendario, MenuSemana } from "@/components/Calendario";
import { Icono } from "@/components/Icono";
import { Modal } from "@/components/ui";
import { lunesDe } from "@/lib/fechas";
import { formatoDinero } from "@/lib/money";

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

export type DetallePersona = {
  id: string; nombre: string; avatar: string; dia: string; servicios: { nombre: string; precio: number }[]; vendido: number;
  comision: number; estado: "" | "pendiente" | "pagada"; /** Lo que falta de esta comisión cuando ya se pagó una parte. */ falta: number; modo: string; puedeFicha: boolean;
};

/** Una persona en un día del historial. Al tocarla se abre lo suyo de ese día. */
export function FilaPersona({ p }: { p: DetallePersona }) {
  const [abierto, setAbierto] = useState(false);
  const n = p.servicios.length;
  return (
    <>
      <button type="button" className="fs-fila" onClick={() => setAbierto(true)}>
        <Avatar avatar={p.avatar} nombre={p.nombre} t={30} />
        <span className="fs-fila-t"><b>{p.nombre.split(" ")[0]}</b><small>{n ? `${n} ${n === 1 ? "servicio" : "servicios"}, vendió ${formatoDinero(p.vendido)}` : `Vendió ${formatoDinero(p.vendido)}`}</small></span>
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
              {p.servicios.map((s, i) => <div key={i}><span>{s.nombre}</span><span className="num">{formatoDinero(s.precio)}</span></div>)}
            </div>
          )}
          {p.puedeFicha && <Link href={`/equipo/${p.id}`} className="bt sec fs-det-b">Ver su ficha<Icono n="derecha" /></Link>}
        </div>
      </Modal>
    </>
  );
}
