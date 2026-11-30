"use client";

import { useActionState, useEffect, useState } from "react";
import { Fl } from "@/components/Icono";
import { Modal } from "@/components/ui";
import { avisarGuardado, useUnEnvio } from "@/components/Envio";
import { formatoDinero, leerPesos } from "@/lib/money";
import { modificarPagos } from "./actions";
import type { Corte } from "./HistorialCortes";

const $ = formatoDinero;
const pesos = (c: number) => (c ? String(c / 100) : "");
const centavos = (t: string) => (t.trim() === "" ? 0 : leerPesos(t));
const estado = (d: number) => (d === 0 ? "Cuadró" : `${d < 0 ? "Faltaron" : "Sobraron"} ${$(Math.abs(d))}`);

/**
 * Modificar pagos de un corte cerrado: lo que de verdad se le dio a cada quien, de la caja o por transferencia.
 * Lo que no se le dio queda pendiente. Lo registrado no se borra.
 */
export function ModificarPagos({ c, cerrar }: { c: Corte; cerrar: () => void }) {
  const personas = (c.reparto?.personas ?? []).filter((p) => p.caja + p.transf + p.pendiente > 0);
  const [e, accion, guardando] = useActionState(modificarPagos, null);
  const unEnvio = useUnEnvio(guardando);
  const [montos, setMontos] = useState(() => Object.fromEntries(personas.map((p) => [p.nombre, { caja: pesos(p.caja), transf: pesos(p.transf) }])));
  useEffect(() => { if (e?.ok) { avisarGuardado(e.mensaje); cerrar(); } }, [e?.ok, e?.mensaje, cerrar]);
  const poner = (nombre: string, k: "caja" | "transf", v: string) => setMontos((m) => ({ ...m, [nombre]: { ...m[nombre], [k]: v } }));
  // Cuánto cambia lo que salió de la caja, para ver cómo queda el corte antes de guardar.
  const filas = personas.map((p) => {
    const caja = centavos(montos[p.nombre].caja), transf = centavos(montos[p.nombre].transf);
    const debe = p.caja + p.transf + p.pendiente;
    return { p, caja, transf, debe, mal: caja === null || transf === null || caja + transf > debe };
  });
  const delta = filas.reduce((a, x) => a + (x.caja ?? x.p.caja) - x.p.caja, 0);
  const cambio = filas.some((x) => x.caja !== x.p.caja || x.transf !== x.p.transf);
  const debiaAntes = c.esperado, debiaAhora = c.esperado - delta;
  const difAntes = c.diferencia + (c.pagosMod?.delta ?? 0), difAhora = difAntes + delta;
  return (
    <Modal abierto cerrar={cerrar} etiqueta={`Corte ${c.folio}, ${c.dia}`} titulo="Modificar pagos">
      <form action={accion} onSubmit={unEnvio} className="pila mp-f">
        <input type="hidden" name="turnoId" value={c.id} />
        <p className="ct-ins">Escribe lo que de verdad se le dio a cada quien. Lo que no se le dio queda pendiente. Lo registrado no se borra: queda en el historial.</p>
        {filas.map(({ p, caja, transf, debe, mal }) => {
          const queda = debe - (caja ?? 0) - (transf ?? 0);
          return (
            <div key={p.nombre} className="ct-hoja mp-per">
              <div className="ct-r"><span className="ct-t"><b>{p.nombre}</b></span><span className="ct-v num">Le tocaba {$(debe)}</span></div>
              <div className="mp-grid">
                <label className="campo"><span>De la caja</span><input className="input" name={`caja:${p.nombre}`} inputMode="decimal" placeholder="$0" value={montos[p.nombre].caja} onChange={(x) => poner(p.nombre, "caja", x.target.value)} /></label>
                <label className="campo"><span>Transferencia</span><input className="input" name={`transf:${p.nombre}`} inputMode="decimal" placeholder="$0" value={montos[p.nombre].transf} onChange={(x) => poner(p.nombre, "transf", x.target.value)} /></label>
              </div>
              <small className={`mp-res ${mal ? "mal" : queda > 0 ? "pend" : ""}`}>{mal ? `Es más de lo que le tocaba (${$(debe)})` : queda > 0 ? `Queda pendiente ${$(queda)}` : "Pagado completo"}</small>
            </div>
          );
        })}
        {delta !== 0 && (
          <div className="ct-hoja">
            <span className="cd-grp">La caja</span>
            <div className="ct-r"><span className="ct-t">Debía quedar<small>Antes {$(debiaAntes)}</small></span><span className="ct-v num">{$(debiaAhora)}</span></div>
            <div className="ct-r"><span className="ct-t">Se contó<small>{estado(difAntes)} pasa a {estado(difAhora).toLowerCase()}</small></span><span className="ct-v num">{$(c.contado)}</span></div>
          </div>
        )}
        <label className="campo"><span>¿Qué pasó?</span><input className="input" name="motivo" maxLength={160} placeholder="Ejemplo: a Leonardo se le transfirió" required /></label>
        {e?.error && <p className="aviso error">{e.error}</p>}
        <div className="acciones"><button className="bt" disabled={guardando || !cambio || filas.some((x) => x.mal)}>{guardando ? "Guardando…" : "Guardar cambios"}<Fl /></button></div>
      </form>
    </Modal>
  );
}
