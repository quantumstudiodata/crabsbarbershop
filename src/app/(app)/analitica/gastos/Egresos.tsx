"use client";

import { Ayuda } from "@/components/Ayuda";
import Link from "next/link";
import { Vacio } from "@/components/Vacio";
import { prepararArchivo } from "@/lib/archivo";
import { useActionState, useEffect, useState, useTransition } from "react";
import { Calendario } from "@/components/Calendario";
import { Fl, Icono } from "@/components/Icono";
import { Modal, Selector, sinReinicio } from "@/components/ui";
import { formatoDinero, leerPesos } from "@/lib/money";
import { cancelarEgreso, type EstadoGasto, registrarEgreso } from "./actions";
import { avisarGuardado } from "@/components/Envio";

export type FilaEgreso = { id: string; concepto: string; categoria: string; metodo: string; monto: number; cancelado: boolean; puedeCancelar: boolean; detalle: [string, string][]; comprobante?: { id: string; nombre: string } };
export type DiaEgresos = { fecha: string; titulo: string; total: number; filas: FilaEgreso[] };
type Categoria = { id: string; nombre: string; activo: boolean };

export function Egresos({ dias, hoy, cajaAbierta, puede, categorias, resumen, etiqueta, opciones, ajustes }: {
  dias: DiaEgresos[]; hoy: string; cajaAbierta: boolean; puede: boolean; categorias: Categoria[];
  resumen: { total: number; efectivo: number; transferencia: number; tarjeta: number; movimientos: number; comprobantes: number };
  etiqueta: string; opciones: OpcionesEgreso; ajustes: boolean;
}) {
  const [nuevo, setNuevo] = useState(0);
  const [cancelar, setCancelar] = useState<FilaEgreso | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const metodos: [string, string, number][] = [["Efectivo", "cm-e", resumen.efectivo], ["Transferencia", "cm-t", resumen.transferencia], ["Tarjeta", "cm-k", resumen.tarjeta]];
  return (
    <>
      <div className="entre" style={{ flexWrap: "wrap", gap: 12 }}>
        <h1 className="titulo">Egresos</h1>
        {puede && (
          <div className="fila" style={{ gap: 8 }}>
            {ajustes && <Link className="bt sec solo" href="/ajustes/cobro">Conceptos frecuentes</Link>}
            <button type="button" className="bt" onClick={() => setNuevo((n) => n + 1)}>Registrar egreso<span className="fl"><Icono n="mas" /></span></button>
          </div>
        )}
      </div>

      <section className="glass cab-egr subir">
        <div>
          <span className="lab">Egresos, {etiqueta.toLowerCase()}</span>
          <b className="big-mv num">{formatoDinero(resumen.total)}</b>
          <small className="muted">{resumen.movimientos} {resumen.movimientos === 1 ? "registro" : "registros"}{resumen.comprobantes ? `, ${resumen.comprobantes} con comprobante` : ""}</small>
        </div>
        <div className="tiles-egr">
          {metodos.map(([n, c, m], i) => (
            <div key={n} style={{ animationDelay: `${0.1 + i * 0.06}s` }}>
              <span className={`chip-m ${c}`}>{n}</span>
              <b className="num">{formatoDinero(m)}</b>
              <small className="muted">{pct(m, resumen.total)} del total</small>
            </div>
          ))}
        </div>
      </section>

      <section className="subir d1">
        <div className="glass historial">
          {dias.length === 0 ? <Vacio icono="archivo" titulo="No hay egresos en estas fechas" texto="Registra la renta, la luz o cualquier gasto del negocio y aparecerá aquí." /> : (
            <div className="hist-scroll">
              {dias.map((d) => (
                <div key={d.fecha}>
                  <div className="hist-dia"><span>{d.titulo}</span><b className="num">{formatoDinero(d.total)}</b></div>
                  {d.filas.map((f) => (
                    <div key={f.id} className={`hist-fila ${f.cancelado ? "cancelada" : ""} ${abierta === f.id ? "abierta" : ""}`}>
                      <button type="button" className="hist-linea egreso-l" aria-expanded={abierta === f.id} onClick={() => setAbierta(abierta === f.id ? null : f.id)}>
                        <span className="srv">{f.concepto}<small>{f.categoria}{f.comprobante ? ", con comprobante" : ""}</small></span>
                        <span className={`met-tag ${f.metodo}`}>{f.metodo === "transferencia" ? "Transferencia" : f.metodo === "tarjeta" ? "Tarjeta" : "Efectivo"}</span>
                        <span className="num">{formatoDinero(f.monto)}</span>
                        <Icono n="abajo" />
                      </button>
                      {abierta === f.id && (
                        <div className="hist-det" style={{ paddingLeft: 14 }}>
                          {f.detalle.map(([k, v]) => <span key={k}><small>{k}</small>{v}</span>)}
                          {f.comprobante && <span><small>Comprobante</small><a className="enlace" href={`/api/comprobante/${f.comprobante.id}`} target="_blank" rel="noreferrer">{f.comprobante.nombre}</a></span>}
                          {f.puedeCancelar && (
                            <span className="anular"><span className="fila" style={{ gap: 8 }}>
                              <span className="muted">Si se registró por error, cancélalo. No se borra: queda tachado con su motivo.</span>
                              <button type="button" className="icb peligro" onClick={() => setCancelar(f)} aria-label={`Cancelar ${f.concepto}`} title="Cancelar"><Icono n="basura" /></button>
                            </span></span>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {nuevo > 0 && <Nuevo key={nuevo} hoy={hoy} categorias={categorias.filter((c) => c.activo)} cerrar={() => setNuevo(0)} otro={() => setNuevo((n) => n + 1)} opciones={opciones} />}
      {cancelar && <Cancelar f={cancelar} cerrar={() => setCancelar(null)} />}
    </>
  );
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "0%");

export type Frecuente = { id: string; concepto: string; categoria: string; monto: number; metodo: string; periodicidad: string };
export type OpcionesEgreso = { /** Dónde se registra lo que sale de la caja; null si la persona no puede. */ cajaHref?: string | null; periodicidad: boolean; comprobantes: boolean; obligatorio?: boolean; frecuentes: Frecuente[]; /** Concepto ya usado y su categoría, para sugerirla. */ sugeridas?: [string, string][]; metodos: string[] };
const PERIODOS: [string, string][] = [["unica", "Una vez"], ["diaria", "Diaria"], ["semanal", "Semanal"], ["quincenal", "Quincenal"], ["mensual", "Mensual"]];

export function Nuevo({ hoy, categorias, cerrar, otro, opciones, sinIntro = false }: { hoy: string; categorias: Categoria[]; cerrar: () => void; otro: () => void; opciones: OpcionesEgreso; /** Ya se eligió "Pagué algo con transferencia o tarjeta": no se repite la explicación. */ sinIntro?: boolean }) {
  const [e, accion, guardando] = useActionState<EstadoGasto, FormData>(registrarEgreso, {});
  const [metodo, setMetodo] = useState<"efectivo" | "transferencia" | "tarjeta">((["transferencia", "tarjeta"].find((x) => opciones.metodos.includes(x)) ?? "transferencia") as "transferencia");
  const [concepto, setConcepto] = useState("");
  const [monto, setMonto] = useState("");
  const [periodo, setPeriodo] = useState("unica");
  const [archivo, setArchivo] = useState<{ datos: string; nombre: string } | null>(null);
  const [errArchivo, setErrArchivo] = useState<string | null>(null);
  const usar = (f: Frecuente) => {
    setConcepto(f.concepto); setMonto(f.monto ? String(f.monto / 100) : ""); setCategoria(f.categoria);
    if (opciones.metodos.includes(f.metodo)) setMetodo(f.metodo as "efectivo");
    setPeriodo(f.periodicidad || "unica");
  };
  const [fecha, setFecha] = useState(hoy);
  const [categoria, setCategoria] = useState(categorias[0]?.nombre ?? "");
  // Categoría sugerida: si el concepto ya se usó antes, se propone la misma categoría (se puede cambiar).
  const [eligioCategoria, setEligioCategoria] = useState(false);
  const [sugerida, setSugerida] = useState(false);
  const normal = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const escribirConcepto = (t: string) => {
    setConcepto(t);
    if (eligioCategoria || t.trim().length < 3) return;
    const n = normal(t);
    const hallada = (opciones.sugeridas ?? []).find(([c]) => normal(c) === n) ?? (opciones.sugeridas ?? []).find(([c]) => normal(c).startsWith(n) || n.startsWith(normal(c)));
    if (hallada && categorias.some((c) => c.nombre === hallada[1])) { setCategoria(hallada[1]); setSugerida(true); }
  };
  const [seguir, setSeguir] = useState(false);
  useEffect(() => { if (e.ok) { avisarGuardado(e.mensaje ?? "Egreso guardado."); if (seguir) otro(); else cerrar(); } }, [e.ok, e.n, e.mensaje, seguir, otro, cerrar]);
  // En efectivo no se adjunta comprobante: la evidencia es el efectivo.
  const conComprobante = opciones.comprobantes && metodo !== "efectivo";
  const faltaComprobante = conComprobante && !!opciones.obligatorio && !archivo;
  const [paso, setPaso] = useState(1);
  // Antes del formulario se explica qué es un egreso; quien ya lo leyó puede pedir que no vuelva a salir.
  const [intro, setIntro] = useState(() => { if (sinIntro) return false; try { return localStorage.getItem("crabs-egreso-intro") !== "visto"; } catch { return true; } });
  const [noMostrar, setNoMostrar] = useState(false);
  const total = 3;
  const valido = paso === 1 ? concepto.trim().length > 0 : paso === 2 ? (leerPesos(monto) ?? 0) > 0 : !faltaComprobante;
  const nombres = ["Qué se pagó", "Monto y forma de pago", conComprobante ? "Comprobante y detalle" : "Detalle"];
  return (
    intro ? (
      <Modal abierto cerrar={cerrar} etiqueta="Egresos" titulo="Registrar egreso">
        <div className="pila eg-intro">
          <p style={{ margin: 0 }}>Aquí se registran los pagos del negocio hechos <b>con transferencia o con tarjeta</b>: renta, luz, internet, productos.</p>
          <p style={{ margin: 0 }}>Si pagaste <b>en efectivo con dinero de la caja</b>, no es aquí: regístralo en {opciones.cajaHref
            ? <a className="enlace" href={opciones.cajaHref}>Movimientos</a>
            : <u>Movimientos</u>}{opciones.cajaHref === null ? ", o pide a quien opera la caja que lo registre" : ""}.</p>
          <label className="eg-nomas"><input type="checkbox" checked={noMostrar} onChange={(x) => setNoMostrar(x.target.checked)} />No volver a mostrar</label>
          <div className="acciones"><button type="button" className="bt" onClick={() => { if (noMostrar) { try { localStorage.setItem("crabs-egreso-intro", "visto"); } catch { /* sin almacenamiento */ } } setIntro(false); }}>Continuar<Fl /></button></div>
        </div>
      </Modal>
    ) :
    <Modal abierto cerrar={cerrar} etiqueta={`Paso ${paso} de ${total}`} titulo="Registrar egreso">
      <form onSubmit={(x) => { if (paso < total) { x.preventDefault(); if (valido) setPaso(paso + 1); return; } sinReinicio(accion)(x); }} className="pila ck">
        <input type="hidden" name="metodo" value={metodo} />
        <input type="hidden" name="fecha" value={fecha} />
        <input type="hidden" name="categoria" value={categoria} />
        {/* Lo que sale de la caja se registra solo en Movimientos: aquí nunca, para no tener dos caminos para lo mismo. */}
        <input type="hidden" name="deCaja" value="no" />
        <input type="hidden" name="periodicidad" value={periodo} />
        {archivo && conComprobante && <><input type="hidden" name="comprobante" value={archivo.datos} /><input type="hidden" name="comprobanteNombre" value={archivo.nombre} /></>}
        <div className="ck-pasos" aria-hidden="true">{Array.from({ length: total }, (_, i) => <i key={i} className={i < paso ? "on" : ""} />)}</div>
        <span className="ck-lab">{nombres[paso - 1]}</span>

        <div className="pila" hidden={paso !== 1}>
          {opciones.frecuentes.length > 0 && (
            <div className="pila-chica">
              <span className="lab">Gastos frecuentes</span>
              <div className="chips-cat">{opciones.frecuentes.map((f) => <button key={f.id} type="button" className={`chip-cat ${concepto === f.concepto ? "on" : ""}`} onClick={() => usar(f)}><Icono n="historial" /><span>{f.concepto}</span>{f.monto ? <b>{formatoDinero(f.monto)}</b> : null}</button>)}</div>
            </div>
          )}
          <label className="campo"><span>Concepto</span><input className="input" name="concepto" value={concepto} onChange={(x) => escribirConcepto(x.target.value)} placeholder="Ejemplo: Recibo de luz de octubre" required maxLength={120} /></label>
          <div className="campo"><span>Categoría{sugerida && !eligioCategoria && <small className="muted" style={{ marginLeft: 8, textTransform: "none", letterSpacing: 0 }}>sugerida por egresos anteriores</small>}</span><Selector etiqueta="Categoría" valor={categoria} onChange={(c) => { setCategoria(c); setEligioCategoria(true); }} opciones={categorias.map((c) => ({ valor: c.nombre, texto: c.nombre }))} /></div>
        </div>

        <div className="pila" hidden={paso !== 2}>
          <div className="fila-eg">
            <label className="campo"><span>Cantidad</span><input className="input grande" name="monto" value={monto} onChange={(x) => setMonto(x.target.value)} inputMode="decimal" placeholder="$0" required /></label>
            <div className="campo"><span>Fecha</span><Calendario fecha={fecha} hoy={hoy} elegir={setFecha} /></div>
          </div>
          <div className="campo"><span>Forma de pago</span>
            <div className="seg metodos-eg" role="radiogroup" aria-label="Forma de pago">
              {(opciones.metodos.includes("transferencia") || !opciones.metodos.some((m) => m !== "efectivo")) && <button type="button" className={metodo === "transferencia" ? "on" : ""} onClick={() => setMetodo("transferencia")}><Icono n="enviar" />Transferencia</button>}
              {(opciones.metodos.includes("tarjeta") || !opciones.metodos.some((m) => m !== "efectivo")) && <button type="button" className={metodo === "tarjeta" ? "on" : ""} onClick={() => setMetodo("tarjeta")}><Icono n="tarjeta" />Tarjeta</button>}
            </div>
          </div>
          <p className="ayuda-txt" style={{ margin: 0 }}>Pagado con {metodo}: no toca la caja.</p>
          {opciones.periodicidad && <div className="campo"><span>Cada cuánto se repite</span><Selector etiqueta="Periodicidad del gasto" valor={periodo} onChange={setPeriodo} opciones={PERIODOS.map(([k, t]) => ({ valor: k, texto: t }))} /></div>}
        </div>

        <div className="pila" hidden={paso !== 3}>
          {conComprobante && (
            <div className="campo">
              <span className="lab-ay">Comprobante{opciones.obligatorio ? "" : " (opcional)"}<Ayuda titulo="Comprobante">Foto del ticket, factura o captura de la transferencia. Sirve para que el contador cuadre los gastos sin preguntar.</Ayuda></span>
              <label className="subir-arch">
                <input type="file" accept="image/*,application/pdf" onChange={async (x) => {
                  const f = x.target.files?.[0]; setErrArchivo(null);
                  if (!f) { setArchivo(null); return; }
                  if (f.type === "application/pdf" && f.size > 2_000_000) { setErrArchivo("El PDF debe pesar menos de 2 MB."); return; }
                  try { setArchivo({ datos: await prepararArchivo(f), nombre: f.name.slice(0, 100) }); } catch { setErrArchivo("No se pudo leer ese archivo."); }
                }} />
                <Icono n={archivo ? "palomita" : "camara"} />{archivo ? archivo.nombre : "Tomar foto o elegir archivo"}
              </label>
              {errArchivo && <small style={{ color: "#a0525a" }}>{errArchivo}</small>}
            </div>
          )}
          {metodo === "efectivo" && opciones.comprobantes && <p className="ayuda-txt" style={{ margin: 0 }}>Pagado en efectivo: no necesita comprobante.</p>}
          <label className="campo"><span>Descripción (opcional)</span><textarea className="input" name="descripcion" rows={2} maxLength={500} placeholder="Algún detalle que ayude a recordarlo" /></label>
          <div className="ck-con">
            <div><span>{concepto || "Sin concepto"}</span><b className="num">{formatoDinero(leerPesos(monto) ?? 0)}</b></div>
            <div><span className="muted">{categoria}, {metodo}</span><span className="muted">{fecha === hoy ? "Hoy" : fecha.split("-").reverse().join("/")}</span></div>
          </div>
        </div>

        {e.error && <p className="aviso error">{e.error}</p>}
        {/* Posible duplicado: se avisa una vez; si se vuelve a guardar, se guarda. */}
        {e.duplicado && <><p className="aviso">{e.duplicado}</p><input type="hidden" name="duplicadoOk" value="1" /></>}
        <div className="ck-acc">
          {paso > 1 ? <button key="ant" type="button" className="ck-atras" aria-label="Anterior" onClick={() => setPaso(paso - 1)}><Icono n="regresar" /></button> : <span />}
          {paso < total
            ? <button key="sig" type="button" className="bt" disabled={!valido} onClick={() => setPaso(paso + 1)}>Siguiente<Fl /></button>
            : <span className="ck-fin">
                <button key="otro" type="submit" className="bt sec solo" disabled={guardando || !valido} onClick={() => setSeguir(true)}>Guardar y otro</button>
                <button key="guardar" type="submit" className="bt" disabled={guardando || !valido} onClick={() => setSeguir(false)}>{guardando ? "Guardando…" : "Guardar"}<Fl /></button>
              </span>}
        </div>
      </form>
    </Modal>
  );
}

export function Cancelar({ f, cerrar }: { f: FilaEgreso; cerrar: () => void }) {
  const [e, accion, guardando] = useActionState<EstadoGasto, FormData>(cancelarEgreso, {});
  useEffect(() => { if (e.ok) cerrar(); }, [e.ok, e.n, cerrar]);
  return (
    <Modal abierto cerrar={cerrar} etiqueta="Cancelar egreso" titulo={`¿Cancelar ${f.concepto}?`}>
      <form onSubmit={sinReinicio(accion)} className="pila">
        <input type="hidden" name="id" value={f.id} />
        <p className="muted">{formatoDinero(f.monto)}. No se borra: queda tachado, con tu nombre y el motivo, y deja de contar.</p>
        <label className="campo"><span>Motivo</span><input className="input" name="motivo" placeholder="Ejemplo: se registró dos veces" required autoFocus /></label>
        {e.error && <p className="aviso error">{e.error}</p>}
        <div className="acciones">
          <button className="bt peligro" disabled={guardando}>Sí, cancelar<Fl /></button>
        </div>
      </form>
    </Modal>
  );
}
