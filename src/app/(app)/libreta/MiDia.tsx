"use client";

import { useState } from "react";
import { Modal } from "@/components/ui";
import { formatoDinero as $ } from "@/lib/money";
import type { ServicioMio } from "@/lib/finanzasPersona";

export type MiDiaDatos = { titulo: string; dia: string; servicios: ServicioMio[]; vendido: number; comision: number; estado: "" | "pendiente" | "pagada"; /** Lo que falta cuando ya se pagó una parte. */ falta: number; renta: boolean };

/** Un día en las finanzas de quien atiende. Al tocarlo se abren sus servicios de ese día, con lo que le tocó de cada uno. */
export function MiDia({ d }: { d: MiDiaDatos }) {
  const [abierto, setAbierto] = useState(false);
  const n = d.servicios.length, conComision = d.comision > 0;
  const cuantos = `${n} ${n === 1 ? "servicio" : "servicios"}`;
  return (
    <>
      <button type="button" className="fs-fila" onClick={() => setAbierto(true)}>
        <span className="fs-fila-t"><b>{d.titulo}</b><small>{conComision ? `${cuantos}, vendiste ${$(d.vendido)}` : cuantos}</small></span>
        {conComision
          ? <span className="fs-fila-m"><b className="fuerte">{$(d.comision)}</b><small className={d.estado === "pendiente" ? "fuerte" : ""}>{d.falta ? `Faltan ${$(d.falta)}` : d.estado === "pendiente" ? "Por recibir" : "Pagada"}</small></span>
          : <span className="fs-fila-m"><b className="fuerte">{$(d.vendido)}</b><small>{d.renta ? "Cobraste" : "Vendiste"}</small></span>}
      </button>
      <Modal abierto={abierto} cerrar={() => setAbierto(false)} etiqueta="Tu día" titulo={d.dia}>
        <div className="fs-det">
          <div className="fs-det-m"><small>{conComision ? "Te toca de comisión" : d.renta ? "Cobraste" : "Vendiste"}</small><b>{$(conComision ? d.comision : d.vendido)}</b>
            {conComision && <em className={d.estado === "pendiente" ? "fuerte" : ""}>{d.falta ? `Ya te pagaron una parte, faltan ${$(d.falta)}` : d.estado === "pendiente" ? "Por recibir" : "Ya te la pagaron"}</em>}</div>
          {conComision && <div className="fs-det-l"><div><span>Vendiste</span><b>{$(d.vendido)}</b></div></div>}
          <div className="fs-det-s">
            <span className="lab">{cuantos}{conComision ? ", precio y lo que te toca" : ""}</span>
            {d.servicios.map((s, i) => <div key={i}><span>{s.nombre}</span><span className="num">{conComision ? <><small className="muted">{$(s.precio)}</small> <b className="fs-mio">{$(s.comision)}</b></> : $(s.precio)}</span></div>)}
          </div>
        </div>
      </Modal>
    </>
  );
}
