"use client";

import { useActionState, useEffect, useState } from "react";
import { Fl, Icono } from "@/components/Icono";
import { Modal } from "@/components/ui";
import { avisarGuardado, useUnEnvio } from "@/components/Envio";
import { formatoDinero, leerPesos } from "@/lib/money";
import { anularCorte, corregirFondo, modificarPagos, reabrirCorte } from "./actions";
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
  const difAntes = c.diferencia + (c.ajustado ?? 0), difAhora = difAntes + delta;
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

export type Correccion = "pagos" | "fondo" | "dinero" | "reabrir" | "anular";

/** "Corregir el corte": una sola puerta para lo que se puede corregir después de cerrar. */
export function ElegirCorreccion({ c, cerrar, elegir }: { c: Corte; cerrar: () => void; elegir: (x: Correccion) => void }) {
  const hayPagos = (c.reparto?.personas ?? []).some((p) => p.caja + p.transf + p.pendiente > 0);
  const ops: [Correccion, string, string, string, boolean][] = [
    ["pagos", "persona", "Modificar pagos", hayPagos ? "Lo que de verdad se le dio a cada quien, de la caja o por transferencia." : "No hubo pagos al equipo en este corte.", !hayPagos],
    ["fondo", "caja", "Corregir el fondo", `Con cuánto abrió de verdad la caja. Hoy dice ${$(c.fondo)}.`, false],
    ["dinero", "entrada", "Apareció o faltó dinero", "Después de cerrar se encontró dinero o faltó.", false],
    ["reabrir", "regresar", "Reabrir el corte", c.reabrir ? c.reabrir : "La caja vuelve a quedar abierta con sus ventas, como antes de cerrar. Luego se hace el corte otra vez.", c.reabrir !== ""],
    ["anular", "cerrar", "Anular el corte", c.anulado ? "Este corte ya está anulado." : c.vacio ? "No tuvo ventas ni movimientos. Se queda en el historial, tachado." : "Solo se anula un corte sin ventas, sin movimientos y sin diferencia.", !c.vacio || !!c.anulado],
  ];
  return (
    <Modal abierto cerrar={cerrar} etiqueta={`Corte ${c.folio}, ${c.dia}`} titulo="Corregir el corte">
      <div className="pila">
        <div className="mov-ops">
          {ops.map(([v, ic, t, d, apagada]) => (
            <button type="button" key={v} className="mov-op" disabled={apagada} onClick={() => elegir(v)}>
              <span className="mov-ic"><Icono n={ic} /></span><span><b>{t}</b><small>{d}</small></span><Icono n="derecha" />
            </button>
          ))}
        </div>
        <p className="ayuda-txt" style={{ margin: 0 }}>El corte original no se borra: cada corrección se guarda con tu nombre y el motivo.</p>
      </div>
    </Modal>
  );
}

/** Corregir el fondo con el que abrió: cambia lo que debía quedar y la diferencia del corte. */
export function CorregirFondo({ c, cerrar }: { c: Corte; cerrar: () => void }) {
  const [e, accion, guardando] = useActionState(corregirFondo, null);
  const unEnvio = useUnEnvio(guardando);
  const [fondo, setFondo] = useState("");
  useEffect(() => { if (e?.ok) { avisarGuardado(e.mensaje); cerrar(); } }, [e?.ok, e?.mensaje, cerrar]);
  const nuevo = fondo.trim() === "" ? null : leerPesos(fondo);
  const d = nuevo === null ? 0 : nuevo - c.fondo;
  const difAntes = c.diferencia + (c.ajustado ?? 0), difAhora = difAntes - d;
  return (
    <Modal abierto cerrar={cerrar} etiqueta={`Corte ${c.folio}, ${c.dia}`} titulo="Corregir el fondo">
      <form action={accion} onSubmit={unEnvio} className="pila mp-f">
        <input type="hidden" name="turnoId" value={c.id} />
        <p className="ct-ins">Escribe con cuánto abrió de verdad la caja. Lo registrado no se borra: queda en el historial.</p>
        <label className="campo"><span>Fondo con el que abrió</span>
          <input className="input grande" name="fondo" inputMode="decimal" placeholder={$(c.fondo)} value={fondo} onChange={(x) => setFondo(x.target.value)} required autoFocus />
        </label>
        {nuevo !== null && d !== 0 && (
          <div className="ct-hoja">
            <span className="cd-grp">La caja</span>
            <div className="ct-r"><span className="ct-t">Fondo con el que abrió<small>Antes {$(c.fondo)}</small></span><span className="ct-v num">{$(nuevo)}</span></div>
            <div className="ct-r"><span className="ct-t">Debía quedar<small>Antes {$(c.esperado)}</small></span><span className="ct-v num">{$(c.esperado + d)}</span></div>
            <div className="ct-r"><span className="ct-t">Se contó<small>{estado(difAntes)} pasa a {estado(difAhora).toLowerCase()}</small></span><span className="ct-v num">{$(c.contado)}</span></div>
          </div>
        )}
        <label className="campo"><span>¿Qué pasó?</span><input className="input" name="motivo" maxLength={160} placeholder="Ejemplo: se escribió mal al abrir" required /></label>
        {e?.error && <p className="aviso error">{e.error}</p>}
        <div className="acciones"><button className="bt" disabled={guardando || nuevo === null || d === 0}>{guardando ? "Guardando…" : "Guardar cambios"}<Fl /></button></div>
      </form>
    </Modal>
  );
}

/** Anular un corte vacío (se abrió la caja por error y se cerró sin usarla). No se borra: queda tachado en Cortes y en el historial. */
export function AnularCorte({ c, cerrar }: { c: Corte; cerrar: () => void }) {
  const [e, accion, guardando] = useActionState(anularCorte, null);
  const unEnvio = useUnEnvio(guardando);
  useEffect(() => { if (e?.ok) { avisarGuardado(e.mensaje); cerrar(); } }, [e?.ok, e?.mensaje, cerrar]);
  return (
    <Modal abierto cerrar={cerrar} etiqueta={`Corte ${c.folio}, ${c.dia}`} titulo="Anular el corte">
      <form action={accion} onSubmit={unEnvio} className="pila mp-f">
        <input type="hidden" name="turnoId" value={c.id} />
        <p className="ct-ins">Este corte no tuvo ventas ni movimientos: abrió y cerró con {$(c.fondo)}. Al anularlo ya no sale en Movimientos. No cambia ninguna cuenta y no se borra: se ve tachado en Cortes de caja y queda en Actividad.</p>
        <label className="campo"><span>¿Qué pasó?</span><input className="input" name="motivo" maxLength={160} placeholder="Ejemplo: se abrió la caja por error después del corte" required autoFocus /></label>
        {e?.error && <p className="aviso error">{e.error}</p>}
        <div className="acciones"><button className="bt" disabled={guardando}>{guardando ? "Anulando…" : "Anular corte"}<Fl /></button></div>
      </form>
    </Modal>
  );
}

/** Reabrir el último corte (si después no pasó nada): la caja vuelve a quedar abierta y luego se hace el corte otra vez. */
export function ReabrirCorte({ c, cerrar }: { c: Corte; cerrar: () => void }) {
  const [e, accion, guardando] = useActionState(reabrirCorte, null);
  const unEnvio = useUnEnvio(guardando);
  return (
    <Modal abierto cerrar={cerrar} etiqueta={`Corte ${c.folio}, ${c.dia}`} titulo="Reabrir el corte">
      <form action={accion} onSubmit={unEnvio} className="pila mp-f">
        <input type="hidden" name="turnoId" value={c.id} />
        <div className="ct-hoja">
          <div className="ct-r"><span className="ct-t">La caja vuelve a quedar abierta<small>{c.ventas === 1 ? "Con su venta" : `Con sus ${c.ventas} ventas`} y el fondo de {$(c.fondo)}, como antes de cerrar.</small></span></div>
          <div className="ct-r"><span className="ct-t">Lo que se repartió en el corte se deshace<small>Los pagos al equipo vuelven a quedar pendientes y lo del Negocio de este corte se calcula otra vez al cerrar.</small></span></div>
          <div className="ct-r"><span className="ct-t">Después se hace el corte otra vez<small>Desde Cobro, con el mismo folio {c.folio}.</small></span></div>
        </div>
        <p className="ayuda-txt" style={{ margin: 0 }}>No se borra nada: queda en Actividad quién lo reabrió, cuándo y por qué.</p>
        <label className="campo"><span>¿Qué pasó?</span><input className="input" name="motivo" maxLength={160} placeholder="Ejemplo: se registró mal un pago antes de cerrar" required autoFocus /></label>
        {e?.error && <p className="aviso error">{e.error}</p>}
        <div className="acciones"><button className="bt" disabled={guardando}>{guardando ? "Reabriendo…" : "Reabrir corte"}<Fl /></button></div>
      </form>
    </Modal>
  );
}
