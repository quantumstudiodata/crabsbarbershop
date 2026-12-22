"use client";

import { useActionState, useEffect, useState } from "react";
import { Modal } from "@/components/ui";
import { anularDeposito, corregirDeposito, restaurarDeposito, type EstadoCaja } from "../../caja/actions";
import { Vacio } from "@/components/Vacio";
import { Icono } from "@/components/Icono";
import { FilaVentaVista, type FilaVenta } from "@/components/HistorialVentas";
import { FilaCorte, type Corte, type HijoCorte } from "../cortes/HistorialCortes";
import type { Opciones } from "../ventas/ModificarVenta";
import { formatoDinero } from "@/lib/money";
import { Cancelar, type FilaEgreso, Nuevo, type OpcionesEgreso } from "../gastos/Egresos";
import { avisarGuardado, useUnEnvio } from "@/components/Envio";

export type Movimiento = {
  id: string; tipo: "egreso" | "pago" | "renta" | "caja" | "propina" | "gasto" | "deposito" | "anticipo"; titulo: string; sub: string; monto: number; hora: string; cancelado?: boolean; /** Liquidado pero sin entregar todavía. */ pendiente?: boolean;
  detalle: [string, string][]; comprobante?: { id: string; nombre: string; url?: string }; egreso?: FilaEgreso; /** Depósito a la dueña que se puede anular. */ deposito?: string; /** Lo que Titular dio por saldado: solo se puede anular. */ saldado?: string; /** Depósito anulado que se puede volver a contar. */ restaurar?: string;
};
/** Todo lo que pasó en el negocio, en un solo historial: ventas, cortes de caja y movimientos de dinero. */
/** `corte`: el corte de caja al que pertenece (propinas y pagos que se entregaron al cerrar); se muestra justo debajo de ese corte. */
export type ItemHistorial = { t: number; corte?: string; /** Pago pendiente que se dejó en ese corte. */ pend?: boolean } & ({ k: "venta"; f: FilaVenta } | { k: "corte"; c: Corte; ver: boolean } | { k: "mov"; m: Movimiento });
export type DiaHistorial = { fecha: string; titulo: string; total: number; sinTotal?: boolean; items: ItemHistorial[] };
type Categoria = { id: string; nombre: string; activo: boolean };

const firma = (c: number) => `${c < 0 ? "−" : "+"}${formatoDinero(Math.abs(c))}`;
const ETIQUETA: Record<Movimiento["tipo"], string> = { egreso: "Egreso", pago: "Pago al equipo", renta: "Renta", caja: "Caja", propina: "Propina", gasto: "Gasto de caja", deposito: "Negocio", anticipo: "Pago al reservar" };
/** Cada tipo lleva un tono de gris azulado distinto, sutil, para distinguirlos de un vistazo. */
const TONO: Record<Movimiento["tipo"], string> = { egreso: "t-egreso", pago: "t-equipo", renta: "t-equipo", propina: "t-equipo", caja: "t-caja", gasto: "t-caja", deposito: "t-caja", anticipo: "t-anticipo" };

/** Historial de movimientos: ventas, cortes de caja, egresos, pagos al equipo y dinero que entró o salió de la caja, el más reciente arriba. */
export function Movimientos({ dias, registrar, hoy, cajaAbierta, categorias, opciones, filtros, abrirEgreso, egresoSinIntro, botonCaja, regreso, opcionesVenta, conteo, corregir, abrirCorte }: {
  corregir: boolean; abrirCorte?: string;
  abrirEgreso?: boolean; /** Se llegó desde "Pagué algo con transferencia o tarjeta": sin la explicación inicial. */ egresoSinIntro?: boolean; botonCaja?: React.ReactNode; dias: DiaHistorial[]; registrar: boolean; hoy: string; cajaAbierta: boolean; categorias: Categoria[];
  opciones: OpcionesEgreso; filtros: React.ReactNode; regreso: string; opcionesVenta?: Opciones; conteo?: string;
}) {
  const [abierto, setAbierto] = useState<string | null>(null);
  const [nuevo, setNuevo] = useState(abrirEgreso && registrar ? 1 : 0);
  const [cancelar, setCancelar] = useState<FilaEgreso | null>(null);
  return (
    <>
      <div className="tit-fuera tit-mov" id="historial">
        <span className="lab">Historial{conteo ? <span className="muted" style={{ textTransform: "none", letterSpacing: 0, marginLeft: 8 }}>{conteo}</span> : null}</span>
        <span className="fila" style={{ gap: 8 }}>
          {botonCaja}
          {/* El egreso se registra desde Movimientos ("Pagué algo con transferencia o tarjeta"): no hay otro botón para lo mismo. */}
        </span>
      </div>
      {nuevo > 0 && <Nuevo key={nuevo} hoy={hoy} categorias={categorias.filter((c) => c.activo)} cerrar={() => setNuevo(0)} otro={() => setNuevo((n) => n + 1)} opciones={opciones} sinIntro={!!egresoSinIntro && nuevo === 1} />}
      {cancelar && <Cancelar f={cancelar} cerrar={() => setCancelar(null)} />}
      <section className="glass panel-hist subir d1">
        {filtros}
        {dias.length === 0
          ? <Vacio icono="archivo" titulo="No hay movimientos con esos filtros" texto="Aquí aparecen las ventas, los cortes de caja y todo el dinero que entra o sale. Prueba con otras fechas u otro filtro." />
          : (
            <div className="historial sin-marco">
              <div className="hist-scroll movs-f" data-lista-mov>
                {dias.map((d) => {
                  // Lo que se entregó al cerrar un corte va en renglones cortos bajo su pastilla, no como filas sueltas.
                  const cortes = new Set(d.items.flatMap((x) => (x.k === "corte" ? [x.c.id] : [])));
                  const esHijo = (x: ItemHistorial) => x.k === "mov" && !!x.corte && !x.pend && cortes.has(x.corte) && (x.m.tipo === "pago" || x.m.tipo === "propina") && !x.m.cancelado;
                  // Cada venta deja su comisión; en el corte se ve un solo renglón por persona y forma de pago.
                  const hijosDe = (id: string) => {
                    const juntos = new Map<string, Movimiento>();
                    for (const x of d.items) {
                      if (!esHijo(x) || x.corte !== id) continue;
                      const m = (x as { m: Movimiento }).m, h = hijo(m), k = `${h.nombre}|${h.que}`, ya = juntos.get(k);
                      juntos.set(k, ya ? { ...ya, monto: ya.monto + m.monto } : m);
                    }
                    return [...juntos.values()].map(hijo).sort((a, b) => Number(/transferencia|aparte/.test(a.que)) - Number(/transferencia|aparte/.test(b.que)));
                  };
                  return (
                  <div key={d.fecha}>
                    <div className={`hist-dia ${d.sinTotal ? "pend-dia" : ""}`}><span>{d.titulo}</span>{!d.sinTotal && <b className="num">{formatoDinero(d.total)}</b>}</div>
                    {d.items.filter((x) => !esHijo(x)).map((it) => it.k === "corte" ? <FilaCorte key={it.c.id} c={it.c} ver={it.ver} corregir={corregir} abrir={abrirCorte === it.c.id} hijos={hijosDe(it.c.id)} />
                      : it.k === "venta" ? <FilaVentaVista key={it.f.id} f={it.f} abierta={abierto === it.f.id} alternar={() => setAbierto(abierto === it.f.id ? null : it.f.id)} regreso={regreso} opciones={opcionesVenta} />
                      : <FilaMov key={it.m.id} m={it.m} abierto={abierto === it.m.id} alternar={() => setAbierto(abierto === it.m.id ? null : it.m.id)} cancelar={setCancelar} />)}
                  </div>
                  );
                })}
              </div>
            </div>
          )}
      </section>
    </>
  );
}

/** "Pago a Ana" pasa a "Ana, comisión, de la caja"; las propinas en efectivo van aparte de la caja. */
function hijo(m: Movimiento): HijoCorte {
  const nombre = m.titulo.replace(/^(Pago a|Propinas para|Propina por transferencia a)\s+/i, "").split(" ")[0];
  if (m.tipo === "propina") {
    const transf = /transferencia/i.test(m.titulo + m.sub);
    return { id: m.id, nombre, que: transf ? "propinas, por transferencia" : "propinas, aparte de la caja", monto: formatoDinero(Math.abs(m.monto)), aparte: !transf };
  }
  return { id: m.id, nombre, que: /transferencia/i.test(m.sub) ? "comisión, por transferencia" : "comisión, de la caja", monto: firma(m.monto) };
}

/** Un movimiento de dinero con el mismo formato que una venta: hora, qué fue, de qué tipo y cuánto. */
function FilaMov({ m, abierto, alternar, cancelar }: { m: Movimiento; abierto: boolean; alternar: () => void; cancelar: (f: FilaEgreso) => void }) {
  const [anular, setAnular] = useState(false);
  const [corregir, setCorregir] = useState(false);
  const [restaurar, setRestaurar] = useState(false);
  return (
    <>
    {restaurar && m.restaurar && <RestaurarDeposito id={m.restaurar} monto={Math.abs(m.monto)} cerrar={() => setRestaurar(false)} />}
    {anular && (m.deposito || m.saldado) && <AnularDeposito id={(m.deposito || m.saldado)!} saldado={!!m.saldado} monto={Math.abs(m.monto)} cerrar={() => setAnular(false)} />}
    {corregir && m.deposito && <CorregirDeposito id={m.deposito} monto={Math.abs(m.monto)} cerrar={() => setCorregir(false)} />}
    <div className={`hist-fila mov-h ${m.tipo} ${TONO[m.tipo]} ${m.pendiente ? "pendiente" : ""} ${m.cancelado ? "cancelada" : ""} ${abierto ? "abierta" : ""}`}>
      <button type="button" className="hist-linea mov-fila" aria-expanded={abierto} onClick={alternar}>
        <span className="t">{m.hora}</span>
        <span className="mov-tp"><i />{m.pendiente ? "Pendiente" : ETIQUETA[m.tipo]}</span>
        <span className="srv"><span>{m.titulo}</span>{m.sub && <small className="mov-sub">{m.sub}</small>}</span>
        <span className={`num ${m.pendiente ? "muted" : ""}`}>{m.cancelado || m.pendiente ? formatoDinero(Math.abs(m.monto)) : firma(m.monto)}</span>
        <Icono n="abajo" />
      </button>
      {abierto && (
        <div className="hist-det">
          {m.detalle.map(([k, v], i) => <span key={i}><small>{k}</small>{v}</span>)}
          {m.comprobante && <span><small>Comprobante</small><a className="enlace" href={m.comprobante.url ?? `/api/comprobante/${m.comprobante.id}`} target="_blank" rel="noreferrer">{m.comprobante.nombre}</a></span>}
          {m.egreso?.puedeCancelar && <span className="anular"><button type="button" className="bt sec solo chico" onClick={() => cancelar(m.egreso!)}>Cancelar egreso</button></span>}
          {m.deposito && !m.cancelado && <span className="anular dp-acc">
            <button type="button" className="bt sec chico" onClick={() => setCorregir(true)}><Icono n="editar" />Corregir el monto</button>
            <button type="button" className="bt sec solo chico" onClick={() => setAnular(true)}>Anular depósito</button>
          </span>}
          {m.restaurar && m.cancelado && <span className="anular"><button type="button" className="bt sec chico" onClick={() => setRestaurar(true)}><Icono n="regresar" />Deshacer anulación</button></span>}
          {m.saldado && !m.cancelado && <span className="anular"><button type="button" className="bt sec solo chico" onClick={() => setAnular(true)}>Anular</button></span>}
        </div>
      )}
    </div>
    </>
  );
}

/** Corregir un depósito que se registró con otra cantidad: se escribe lo que de verdad se depositó y el motivo. */
function CorregirDeposito({ id, monto, cerrar }: { id: string; monto: number; cerrar: () => void }) {
  const [e, accion, guardando] = useActionState<EstadoCaja, FormData>(corregirDeposito, {});
  const unEnvio = useUnEnvio(guardando);
  useEffect(() => { if (e.ok) { avisarGuardado(e.mensaje); cerrar(); } }, [e.ok, e.n, e.mensaje, cerrar]);
  return (
    <Modal abierto cerrar={cerrar} etiqueta="Depósito al negocio" titulo={`Corregir depósito de ${formatoDinero(monto)}`}>
      <form action={accion} onSubmit={unEnvio} className="pila">
        <input type="hidden" name="id" value={id} />
        <p className="ayuda-txt" style={{ margin: 0 }}>Escribe cuánto se depositó de verdad. Se queda con la misma fecha y hora, y lo pendiente de depositar se recalcula solo.</p>
        <label className="campo"><span>¿Cuánto se depositó?</span><input className="input grande" name="monto" inputMode="decimal" placeholder="$0" required autoFocus /></label>
        <label className="campo"><span>¿Por qué se corrige?</span><input className="input" name="motivo" maxLength={200} required placeholder={`Ejemplo: se registró ${formatoDinero(monto)} y se transfirió menos`} /></label>
        {e.error && <p className="aviso error">{e.error}</p>}
        <div className="acciones"><button className="bt" disabled={guardando}>{guardando ? "Guardando…" : "Guardar corrección"}</button></div>
      </form>
    </Modal>
  );
}

/** Deshacer la anulación de un depósito: vuelve a contar con su fecha y lo pendiente de depositar baja. */
function RestaurarDeposito({ id, monto, cerrar }: { id: string; monto: number; cerrar: () => void }) {
  const [e, accion, guardando] = useActionState<EstadoCaja, FormData>(restaurarDeposito, {});
  const unEnvio = useUnEnvio(guardando);
  useEffect(() => { if (e.ok) { avisarGuardado(e.mensaje); cerrar(); } }, [e.ok, e.n, e.mensaje, cerrar]);
  return (
    <Modal abierto cerrar={cerrar} etiqueta="Depósito al negocio" titulo={`Deshacer la anulación de ${formatoDinero(monto)}`}>
      <form action={accion} onSubmit={unEnvio} className="pila">
        <input type="hidden" name="id" value={id} />
        <p className="ayuda-txt" style={{ margin: 0 }}>Úsalo si este depósito sí se hizo y se anuló por error. El depósito vuelve a contar con su misma fecha y lo pendiente de depositar baja {formatoDinero(monto)}. Se actualiza solo en el corte, en Movimientos y en Inicio. La caja no cambia. En el historial queda que se anuló y que se deshizo.</p>
        <label className="campo"><span>¿Por qué se deshace?</span><input className="input" name="motivo" maxLength={200} required placeholder="Ejemplo: se anuló por error, el depósito sí se hizo" /></label>
        {e.error && <p className="aviso error">{e.error}</p>}
        <div className="acciones"><button className="bt" disabled={guardando}>{guardando ? "Guardando…" : "Deshacer anulación"}</button></div>
      </form>
    </Modal>
  );
}

/** Anular un depósito a la dueña mal registrado: pide el motivo y lo pendiente vuelve a subir. */
function AnularDeposito({ id, monto, saldado = false, cerrar }: { id: string; monto: number; saldado?: boolean; cerrar: () => void }) {
  const [e, accion, guardando] = useActionState<EstadoCaja, FormData>(anularDeposito, {});
  const unEnvio = useUnEnvio(guardando);
  useEffect(() => { if (e.ok) { avisarGuardado(e.mensaje); cerrar(); } }, [e.ok, e.n, e.mensaje, cerrar]);
  return (
    <Modal abierto cerrar={cerrar} etiqueta={saldado ? "Dado por saldado" : "Depósito al negocio"} titulo={saldado ? `Anular lo saldado, ${formatoDinero(monto)}` : `Anular depósito de ${formatoDinero(monto)}`}>
      <form action={accion} onSubmit={unEnvio} className="pila">
        <input type="hidden" name="id" value={id} />
        <p className="ayuda-txt" style={{ margin: 0 }}>{saldado ? "Lo pendiente de depositar al negocio vuelve a subir." : `Úsalo si el depósito no se hizo o se registró mal. Los ${formatoDinero(monto)} vuelven a quedar pendientes de depositar al negocio y se actualiza solo en el corte, en Movimientos y en Inicio. Si una parte salió de la caja y sigue abierta, esa parte regresa a la caja. Si te equivocas, lo puedes deshacer.`}</p>
        <label className="campo"><span>¿Por qué se anula?</span><input className="input" name="motivo" maxLength={200} required placeholder="Ejemplo: se registró dos veces" /></label>
        {e.error && <p className="aviso error">{e.error}</p>}
        <div className="acciones"><button className="bt" disabled={guardando}>{guardando ? "Anulando…" : saldado ? "Anular" : "Anular depósito"}</button></div>
      </form>
    </Modal>
  );
}
