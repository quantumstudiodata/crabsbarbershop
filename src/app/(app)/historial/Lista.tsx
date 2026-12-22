"use client";

import Link from "next/link";
import { Vacio } from "@/components/Vacio";
import { useState } from "react";
import { Avatar } from "@/components/Avatar";
import { Icono } from "@/components/Icono";
import { Modal } from "@/components/ui";

export type FilaHistorial = {
  id: number; cuando: string; dia: string; diaTitulo: string; hora: string; exacto: string; nombre: string; usuario: string; avatar: string; categoria: string;
  titulo: string; objeto?: string; extra?: string; accion: string; antes?: string; ahora?: string; motivo?: string; folio?: string;
};

/** El hilo de un folio: todo lo que le pasó, de lo más viejo a lo más nuevo, con lo que cambió (antes tachado) a la vista. */
export function Hilo({ filas }: { filas: FilaHistorial[] }) {
  if (filas.length === 0) return <Vacio icono="historial" titulo="No hay registros de ese folio" texto="Revisa que el folio esté bien escrito." />;
  return (
    <ol className="glass hilo">
      {filas.map((f) => (
        <li key={f.id} className={`hilo-p c-${f.categoria}`}>
          <span className="hilo-punto" aria-hidden="true" />
          <div className="hilo-c">
            <div className="hilo-h"><b>{f.titulo}</b><span className="muted">{f.cuando}</span></div>
            {f.extra && f.extra !== f.motivo && <span className="hilo-x">{f.extra}</span>}
            {(f.antes || f.ahora) && (() => {
              const r = resumirCambio(f.antes, f.ahora);
              return r && <span className="hilo-cambio">{r.antes && <><s>{r.antes}</s><Icono n="derecha" /></>}<b>{r.ahora || "Sin dato"}</b></span>;
            })()}
            {f.motivo && <span className="hilo-m">Motivo: {f.motivo}</span>}
            <span className="hilo-q"><Avatar avatar={f.avatar} nombre={f.nombre} t={20} />{f.nombre}</span>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Lista({ filas }: { filas: FilaHistorial[] }) {
  const [abierta, setAbierta] = useState<FilaHistorial | null>(null);
  if (filas.length === 0) return <Vacio icono="historial" titulo="No hay eventos con esos filtros" texto="Aquí queda todo lo que se hace en la app: cobros, cortes, cambios y quién los hizo." />;
  return (
    <>
      <div className="glass historial">
        <div className="hist-scroll">
          {[...new Set(filas.map((f) => f.dia))].map((d) => {
            const delDia = filas.filter((f) => f.dia === d);
            return (
              <div key={d}>
                <div className="hist-dia"><span>{delDia[0].diaTitulo}</span><span className="muted" style={{ fontWeight: 500 }}>{delDia.length} {delDia.length === 1 ? "movimiento" : "movimientos"}</span></div>
                {delDia.map((f) => (
                  <div key={f.id} className={`hist-fila c-${f.categoria}`}>
                    <button type="button" className="hist-linea evento-l" onClick={() => setAbierta(f)}>
                      <span className="t">{f.hora}</span>
                      <span className="quien-h"><Avatar avatar={f.avatar} nombre={f.nombre} t={24} />{f.nombre.split(" ")[0]}</span>
                      <span className="srv">{f.titulo}{f.extra && <small>{f.extra}</small>}</span>
                      {f.objeto ? <span className="folio">{f.objeto}</span> : <span />}
                      <Icono n="derecha" />
                    </button>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
      {abierta && (
        <Modal abierto cerrar={() => setAbierta(null)} etiqueta={`Evento #${abierta.id}`} titulo={abierta.titulo}>
          <div className="det-h">
            <span><small>Quién</small><span className="persona"><Avatar avatar={abierta.avatar} nombre={abierta.nombre} t={26} />{abierta.nombre} <span className="muted" style={{ fontFamily: "var(--f-mono)", fontSize: 12 }}>{abierta.usuario}</span></span></span>
            <span><small>Cuándo</small>{abierta.exacto}</span>
            {abierta.objeto && <span><small>Sobre</small>{abierta.objeto}</span>}
            <span><small>Registro</small>{abierta.accion}</span>
            {abierta.motivo && <span><small>Motivo</small>{abierta.motivo}</span>}
          </div>
          {(abierta.antes || abierta.ahora) && (() => {
            const r = resumirCambio(abierta.antes, abierta.ahora);
            if (!r) return null;
            return (
              <div className="cambio-h">
                <div><small>Antes</small><span>{r.antes || "Sin dato"}</span></div>
                <Icono n="derecha" />
                <div className="nuevo"><small>Después</small><span>{r.ahora || "Sin dato"}</span></div>
                {r.resumido && <small className="cambio-nota">Solo lo que cambió.</small>}
              </div>
            );
          })()}
          {abierta.folio && <Link className="bt sec solo chico" href={`/historial?hilo=${abierta.folio}`} onClick={() => setAbierta(null)}><Icono n="historial" />Ver todo lo que pasó con {abierta.folio}</Link>}
        </Modal>
      )}
    </>
  );
}

/**
 * Antes y después, solo con lo que cambió. Al editar a alguien del equipo se guarda su ficha completa ("Nombre, Puesto, puede: a, b, c");
 * si es larga, se quitan las partes iguales y queda lo que se quitó (antes) y lo que se puso (después). Lo guardado no cambia.
 */
function resumirCambio(antes: string | null | undefined, ahora: string | null | undefined): { antes: string; ahora: string; resumido: boolean } | null {
  const a = antes ?? "", d = ahora ?? "";
  if (a.length + d.length <= 140 || !a || !d) return { antes: a, ahora: d, resumido: false };
  const partes = (txt: string) => {
    const xs: { t: string; puede: boolean }[] = [];
    let puede = false;
    for (const x of txt.split(/,\s+/)) {
      const m = /^puede:\s*(.*)$/i.exec(x);
      if (m) { puede = true; if (m[1]) xs.push({ t: m[1], puede }); } else xs.push({ t: x, puede });
    }
    return xs;
  };
  const pa = partes(a), pd = partes(d);
  const clave = (x: { t: string; puede: boolean }) => `${x.puede ? 1 : 0}|${x.t.toLowerCase()}`;
  const ca = new Set(pa.map(clave)), cd = new Set(pd.map(clave));
  const quitados = pa.filter((x) => !cd.has(clave(x))), puestos = pd.filter((x) => !ca.has(clave(x)));
  if (!quitados.length && !puestos.length) return null;
  const texto = (xs: { t: string; puede: boolean }[]) => {
    const datos = xs.filter((x) => !x.puede).map((x) => x.t), permisos = xs.filter((x) => x.puede).map((x) => x.t);
    return [...datos, ...(permisos.length ? [`puede: ${permisos.join(", ")}`] : [])].join(", ");
  };
  return { antes: texto(quitados) || "Nada", ahora: texto(puestos) || "Nada", resumido: true };
}
