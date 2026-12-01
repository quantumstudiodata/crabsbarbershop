"use client";

import { zoomPagina } from "@/lib/zoom";
import { Fragment, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { Modal } from "@/components/ui";
import { Icono } from "@/components/Icono";
import { formatoDinero } from "@/lib/money";
import { DecidirFaltante } from "./DecidirFaltante";
import { Corregir } from "./Corregir";
import { CorregirFondo, ElegirCorreccion, ModificarPagos, type Correccion } from "./ModificarPagos";

/** La diferencia del corte con todo lo corregido después de cerrar (pagos, fondo y dinero que apareció o faltó). */
const difDe = (c: { diferencia: number; ajustado?: number }) => c.diferencia + (c.ajustado ?? 0);

/** Un corte por el que pasó un pendiente: al tocarlo se abre ese corte. */
export type PasoRecorrido = { id: string; texto: string; estado: string; monto: number };

export type Corte = {
  id: string; folio: string; horario: string; dia: string; fechaCorta: string;
  abrio: { nombre: string; avatar: string }; cerro: { nombre: string; avatar: string };
  metodos: { metodo: string; total: number }[]; total: number; ventas: number;
  fondo: number; ventasEfectivo: number; propinasEfectivo: number; entradas: number; retiros: number; /** Lo del negocio que salió de la caja (depositado, resguardado o que se llevó la dueña). */ negocio?: number; gastos: number; pagosEquipo: number; propinasEnt: number; otrosEgresos: { concepto: string; metodo: string; monto: number }[];
  esperado: number; contado: number; diferencia: number; ajustado?: number; notas: string | null;
  /** Se corrigió después de cerrar (pagos o fondo): cuánto cambia la diferencia, y el fondo que estaba registrado. */
  correccion?: { dif: number; fondoAntes?: number };
  movimientos: { hora: string; tipo?: string; titulo: string; detalle: string; monto: number; /** Se registró con la caja cerrada y se sumó al abrirla. */ cerrada?: boolean }[];
  /** Pagos decididos en el cierre que no salieron de la caja. */
  fueraCaja?: { nombre: string; monto: number; como: string; dias?: string; /** Corte donde se quedó pendiente. */ origen?: string; desdeTxt?: string; recorrido?: PasoRecorrido[]; final?: string }[];
  /** Lo del negocio en este corte: lo resguardado que sigue sin depositarse, o lo resguardado que aquí se depositó. */
  negocioRes?: { tipo: "pendiente"; monto: number; desdeTxt: string; recorrido: PasoRecorrido[] }[];
  ajustes: string[];
  /** Lo que se corrigió después de cerrar, cada cosa por separado: qué cambió (antes y ahora), quién, cuándo y por qué. */
  correcciones?: { t: number; titulo: string; monto?: string; cambios?: { que: string; antes: string; ahora: string }[]; quien: string; cuando: string; motivo?: string }[];
  /** Lo que le tocó a cada quien de lo vendido en este turno y cómo le llegó. */
  reparto?: {
    personas: { nombre: string; vendio: number; toca: number; caja: number; transf: number; pendiente: number; enTurno?: number; propEf?: number; propCaja?: number; propTransf?: number }[];
    negocio: { vendio: number; toca: number; recibido: number; gastos: number; llevo: number; pendiente: number; depositado: number; deMas: number; propCaja?: number; enCaja?: number; conCuenta?: boolean; gastosTxt?: string };
  };
  /** Lo de la dueña en los cortes recientes (hasta este): pendiente o saldado y por qué. */
  historialNeg?: { id: string; dia: string; folio: string; monto: number; pendiente: number; nota: string }[];
  /** Lo que quedó pendiente al equipo en este corte y si ya se saldó. */
  historialEq?: { nombre: string; monto: number; dias?: string; saldado: boolean; nota: string }[];
  /** Lo que falta depositarle a la dueña de este corte y los anteriores. */
  faltaNeg?: number;
  evidencias: { id: string; etiqueta: string; nombre: string; tipo: string }[];
  abrioId?: string;
  cobradores?: { id: string; nombre: string; avatar: string; efectivo: number }[];
  equipo?: { id: string; nombre: string; avatar: string }[];
};

const $ = formatoDinero;
const primer = (n: string) => n.split(" ")[0];

function Estado({ d }: { d: number }) {
  if (d === 0) return <span className="chip-p">Cuadró</span>;
  return <span className={`chip-p ${d < 0 ? "alerta" : ""}`}>{d < 0 ? "Faltaron" : "Sobraron"} {$(Math.abs(d))}</span>;
}

/** Cortes con faltante que nadie ha revisado. Solo aquí se marcan como revisados. */
export function NecesitaRevision({ cortes, puede }: { cortes: Corte[]; puede: boolean }) {
  const [ver, setVer] = useState<Corte | null>(null);
  const [decidir, setDecidir] = useState<Corte | null>(null);
  const [todos, setTodos] = useState(false);
  if (!cortes.length) return null;
  const visibles = todos ? cortes : cortes.slice(0, 3);
  return (
    <section className="glass revision-c subir">
      <div className="entre"><span className="lab">Necesita revisión</span><span className="muted chico-t">{cortes.length} {cortes.length === 1 ? "corte con faltante" : "cortes con faltante"}</span></div>
      {visibles.map((c) => (
        <div key={c.id} className="fila-rev">
          <button type="button" className="rev-l" onClick={() => setVer(c)}>
            <span className="folio">{c.folio}</span><span>{c.fechaCorta.replace(/ de (\p{L}{3})\p{L}*/u, " $1")}</span>
            <span className="quien"><Avatar avatar={c.cerro.avatar} nombre={c.cerro.nombre} t={24} />{primer(c.cerro.nombre)}</span>
            <Estado d={difDe(c)} />
          </button>
          {puede && <button type="button" className="bt sec chico" onClick={() => setDecidir(c)}>Decidir faltante</button>}
        </div>
      ))}
      {cortes.length > 3 && <button type="button" className="link-c ver-mas" onClick={() => setTodos(!todos)}>{todos ? "Ver menos" : `Ver los ${cortes.length}`}</button>}
      <Detalle c={ver} cerrar={() => setVer(null)} />
      {decidir && <DecidirFaltante c={decidir} cerrar={() => setDecidir(null)} />}
    </section>
  );
}

/** Lo que se entregó al cerrar, en renglones bajo la pastilla del corte. */
export type HijoCorte = { id: string; nombre: string; que: string; monto: string; aparte?: boolean; pend?: boolean };

/**
 * Un corte dentro de Movimientos: una pastilla sobre una línea con la hora, cómo quedó y lo vendido;
 * debajo, lo que se le dio a cada quien. Al tocar la pastilla se abre su detalle. Quien no puede ver cortes solo ve la pastilla.
 */
export function FilaCorte({ c, corregir, abrir, ver = true, hijos = [] }: { c: Corte; corregir: boolean; abrir?: boolean; ver?: boolean; hijos?: HijoCorte[] }) {
  const [abierto, setAbierto] = useState(!!abrir && ver);
  // Corregir el corte: primero se elige qué (pagos, fondo o dinero que apareció o faltó).
  const [modo, setModo] = useState<"elegir" | Correccion | null>(null);
  const hora = c.horario.split(" a ")[1] || c.horario;
  const dif = difDe(c);
  const estado = dif === 0 ? "cuadró" : `${dif < 0 ? "faltaron" : "sobraron"} ${$(Math.abs(dif))}`;
  // Lo que quedó pendiente en este corte va al final del desglose, juntado por persona, con un enlace a su recorrido.
  // Lo que ya se le pagó después (en Equipo o en Movimientos) ya no se muestra como pendiente.
  const saldado = (x: { nombre: string; dias?: string }) => (c.historialEq ?? []).some((h) => h.saldado && h.nombre === x.nombre && (h.dias ?? "") === (x.dias ?? ""));
  const pendientes = (c.fueraCaja ?? []).filter((x) => x.como === "para el próximo corte" && !saldado(x));
  const personas = [...new Set(pendientes.map((p) => p.nombre))].map((n) => {
    const items = pendientes.filter((p) => p.nombre === n);
    const viejo = items.filter((x) => x.desdeTxt).sort((a, b) => (b.recorrido?.length ?? 0) - (a.recorrido?.length ?? 0))[0];
    return { nombre: n, items, total: items.reduce((a, x) => a + x.monto, 0), desdeTxt: viejo?.desdeTxt ?? "" };
  });
  const [abiertoRec, setAbiertoRec] = useState<string | null>(null);
  const alternar = (k: string) => setAbiertoRec((v) => (v === k ? null : k));
  const contenido = <><span className="cp-txt">Corte {hora}, <span className={dif < 0 ? "cp-falta" : ""}>{ver ? estado : "cerrado"}</span></span>{ver && <small>{$(c.total)} vendido</small>}</>;
  return (
    <div className={`hist-fila t-corte ${abierto ? "abierta" : ""}`}>
      <div className="cp-div">
        <span className="cp-ln" />
        {ver ? <button type="button" className="cp-pill" aria-label={`Ver corte ${c.folio}`} onClick={() => setAbierto(true)}>{contenido}</button> : <span className="cp-pill">{contenido}</span>}
        <span className="cp-ln" />
      </div>
      {(hijos.length > 0 || personas.length > 0 || (c.negocioRes?.length ?? 0) > 0) && (
        <div className="cp-hijos">
          {hijos.map((h) => <div key={h.id} className={h.pend ? "cp-pe" : h.aparte ? "ap" : ""}><span>{h.pend && <i className="cp-pend" aria-label="Pendiente" />}{h.nombre} <small>{h.que}</small></span><span className="num">{h.monto}</span></div>)}
          {(c.negocioRes ?? []).map((n, i) => {
            const k = `neg${i}`;
            return (
              <Fragment key={k}>
                <div className="cp-pe">
                  <span><i className="cp-pend" aria-label="Pendiente" />Negocio <small>depósito pendiente{n.desdeTxt && <>{" "}<button type="button" className="cp-sub" aria-expanded={abiertoRec === k} onClick={() => alternar(k)}>{n.desdeTxt}</button></>}</small></span>
                  <span className="num">{$(n.monto)}</span>
                </div>
                {abiertoRec === k && n.desdeTxt && <Recorrido secciones={[{ pasos: n.recorrido }]} />}
              </Fragment>
            );
          })}
          {personas.map((p) => {
            const k = `p${p.nombre}`;
            const uno = p.items.length === 1 ? p.items[0] : null;
            return (
              <Fragment key={k}>
                <div className="cp-pe">
                  <span><i className="cp-pend" aria-label="Pendiente" />{p.nombre} <small>{uno ? `comisión${uno.dias ? ` ${atendido(uno.dias)}` : ""}, pendiente` : `${p.items.length} comisiones pendientes`}{" "}
                    {p.desdeTxt ? <button type="button" className="cp-sub" aria-expanded={abiertoRec === k} onClick={() => alternar(k)}>{p.desdeTxt}</button> : "para el próximo corte"}</small></span>
                  <span className="num">{$(p.total)}</span>
                </div>
                {abiertoRec === k && <Recorrido secciones={p.items.map((x) => ({ titulo: p.items.length > 1 ? `Comisión${x.dias ? ` ${atendido(x.dias)}` : ""}, ${$(x.monto)}` : undefined, pasos: x.recorrido ?? [], final: x.final }))} />}
              </Fragment>
            );
          })}
        </div>
      )}
      {ver && <Detalle c={abierto ? c : null} cerrar={() => setAbierto(false)} ajustar={corregir ? () => { setAbierto(false); setModo("elegir"); } : undefined} />}
      {modo === "elegir" && <ElegirCorreccion c={c} cerrar={() => setModo(null)} elegir={setModo} />}
      {modo === "dinero" && <Corregir id={c.id} dia={c.dia} folio={c.folio} diferencia={c.diferencia + (c.ajustado ?? 0)} abierto cerrar={() => setModo(null)} />}
      {modo === "pagos" && <ModificarPagos c={c} cerrar={() => setModo(null)} />}
      {modo === "fondo" && <CorregirFondo c={c} cerrar={() => setModo(null)} />}
    </div>
  );
}

/** "13 nov" pasa a "de lo atendido el 13 nov"; "10 al 15 nov", a "de lo atendido del 10 al 15 nov": los días en que se ganó la comisión. */
const atendido = (dias: string) => `de lo atendido ${dias.includes(" al ") ? "del" : "el"} ${dias}`;

/**
 * Por qué cortes ha pasado un pendiente. Cada corte es un enlace que lo abre. Si son muchos, se ven el primero
 * y el último, y los de en medio se despliegan.
 */
function Recorrido({ secciones }: { secciones: { titulo?: string; pasos: PasoRecorrido[]; final?: string }[] }) {
  const [todos, setTodos] = useState(false);
  const fila = (x: PasoRecorrido) => (
    <div key={x.id + x.estado} className="cr-p"><i aria-hidden="true" /><span><a href={`/analitica/finanzas?corte=${x.id}`}>{x.texto}</a> <small>{x.estado}</small></span><span className="num">{$(x.monto)}</span></div>
  );
  return (
    <div className="cr-rec">
      {secciones.map((sec, i) => {
        const ocultos = !todos && sec.pasos.length > 3 ? sec.pasos.length - 2 : 0;
        return (
          <div key={i} className="cr-sec">
            {sec.titulo && <b className="cr-t">{sec.titulo}</b>}
            {ocultos ? <>{fila(sec.pasos[0])}<button type="button" className="cr-mas" onClick={() => setTodos(true)}>Ver los {ocultos} cortes de en medio</button>{fila(sec.pasos[sec.pasos.length - 1])}</> : sec.pasos.map(fila)}
            {sec.final && <div className="cr-p fin"><i aria-hidden="true" /><span>{sec.final}</span><span /></div>}
          </div>
        );
      })}
    </div>
  );
}

/** Imprime solo el comprobante, con el ancho de un ticket. El archivo se llama "Corte de caja C-000012". */
function imprimir(folio: string) {
  const antes = document.title;
  document.title = `Corte de caja ${folio}`;
  document.body.classList.add("imprimiendo-ticket");
  // Rollo de 80 mm: la hoja mide lo mismo que el ticket, para que la impresora no avance papel en blanco.
  const papel = document.querySelector(".rc-papel");
  const mm = papel ? Math.ceil((papel.getBoundingClientRect().height / zoomPagina()) * 25.4 / 96) + 4 : 200;
  const hoja = document.createElement("style");
  hoja.textContent = `@page { size: 80mm ${mm}mm; margin: 0; }`;
  document.head.appendChild(hoja);
  const fin = () => { document.title = antes; document.body.classList.remove("imprimiendo-ticket"); hoja.remove(); window.removeEventListener("afterprint", fin); };
  window.addEventListener("afterprint", fin);
  window.print();
}

type Ev = Corte["evidencias"][number];

/** Evidencia dentro de la app, con botón de regresar: en la app instalada una pestaña nueva no tiene cómo volver. */
function Visor({ e, cerrar }: { e: Ev; cerrar: () => void }) {
  const pdf = e.tipo === "application/pdf";
  return (
    <div className="visor-ev" role="dialog" aria-modal="true" aria-label={e.nombre}>
      <div className="visor-cab">
        <button type="button" className="visor-atras" onClick={cerrar}><Icono n="izquierda" />Regresar</button>
        <span className="visor-t"><b>{e.etiqueta || "General"}</b><small>{e.nombre}</small></span>
      </div>
      <div className="visor-cuerpo">
        {pdf ? <iframe src={`/api/evidencia/${e.id}`} title={e.nombre} /> : <img src={`/api/evidencia/${e.id}`} alt={e.nombre} />}
      </div>
    </div>
  );
}

function Detalle({ c, cerrar, ajustar }: { c: Corte | null; cerrar: () => void; ajustar?: (c: Corte) => void }) {
  const [foto, setFoto] = useState<Ev | null>(null);
  if (!c) return null;
  const dif = difDe(c);
  const estado = dif === 0 ? "cuadró" : `${dif < 0 ? "faltaron" : "sobraron"} ${$(Math.abs(dif))}`;
  // Propinas con tarjeta que se pagaron con efectivo de la caja: lo que se entregó de más sobre las propinas en efectivo.
  const propDeCaja = c.propinasEnt - c.propinasEfectivo;
  const caja = c.movimientos.filter((m) => !/^Propinas entregadas/.test(m.titulo));
  // La caja, renglón por renglón, con palabras: "Menos lo de Berenice", "Menos el gasto: garrafón".
  const nombreDe = (m: Corte["movimientos"][number]) => m.titulo === "Pago al equipo" ? `Menos lo de ${m.detalle.replace(/^Comisión de /, "")}`
    : m.titulo.startsWith("Negocio, ") ? "Menos el efectivo para depositar" : m.titulo === "Retiro de efectivo del negocio" ? "Menos el retiro de efectivo"
    : m.titulo === "Gasto pagado con la caja" ? `Menos el gasto: ${m.detalle.toLowerCase()}` : m.titulo === "Pago anulado, el dinero regresó" ? "Más un pago anulado que regresó"
    : m.titulo === "Dinero que se puso" ? `Más dinero que se puso: ${m.detalle.toLowerCase()}` : m.titulo === "Devolución" ? `Menos la devolución: ${m.detalle.toLowerCase()}` : `Menos ${m.detalle.toLowerCase()}`;
  const subDe = (m: Corte["movimientos"][number]) => m.titulo === "Pago al equipo" ? "Comisión, de la caja" : m.titulo === "Gasto pagado con la caja" ? "Gasto pagado con la caja"
    : m.titulo.startsWith("Negocio, ") ? "Lo del negocio, pendiente de depositar a su cuenta" : m.titulo === "Retiro de efectivo del negocio" ? m.detalle.replace(/^La dueña se llevó efectivo,?\s*/, "").replace(/^./, (x) => x.toUpperCase()) || "Efectivo que sacó" : "Movimientos";

  // Cómo se le dio a cada quien: lo del equipo renglón por renglón y la cuenta de la dueña.
  const rep = c.reparto && (c.reparto.personas.length > 0 || c.reparto.negocio.toca > 0) ? c.reparto : null;
  const equipo: { t: string; sub: string; v: number; mu?: boolean }[] = [];
  for (const p of rep?.personas ?? []) {
    const fuera = (c.fueraCaja ?? []).filter((y) => y.nombre === p.nombre);
    const atendido = (d?: string) => (d ? `de lo atendido ${d.includes(" al ") ? "del" : "el"} ${d}` : "");
    if (p.caja) equipo.push({ t: p.nombre, sub: `Comisión, de la caja${p.vendio && p.caja > p.toca ? ". Incluye pagos pendientes de días anteriores" : !p.vendio ? ". Pagos pendientes de días anteriores" : ""}`, v: p.caja });
    for (const y of fuera.filter((y) => y.como === "por transferencia")) equipo.push({ t: `${p.nombre}, por transferencia`, sub: `Comisión ${atendido(y.dias)}`.trim(), v: y.monto });
    for (const y of fuera.filter((y) => y.como !== "por transferencia")) equipo.push({ t: `${p.nombre}, queda pendiente`, sub: `Comisión ${atendido(y.dias)}. Se le paga en el próximo corte`.replace("Comisión .", "Comisión."), v: y.monto, mu: true });
    if (p.enTurno) equipo.push({ t: `${p.nombre}, durante el turno`, sub: "Comisión, de la caja", v: p.enTurno });
    if (p.vendio && !p.caja && !fuera.length && !p.enTurno) equipo.push({ t: p.nombre, sub: "Su comisión de hoy se le paga en su fecha de pago", v: p.toca, mu: true });
    if (p.propEf) equipo.push({ t: `${p.nombre}, propina`, sub: "Se la dejaron en efectivo y se le dio aparte", v: p.propEf });
    if (p.propCaja) equipo.push({ t: `${p.nombre}, propina`, sub: "Se la dejaron con tarjeta; se le dio en efectivo de la caja", v: p.propCaja });
    if (p.propTransf) equipo.push({ t: `${p.nombre}, propina`, sub: "Se la dejaron con tarjeta; se le manda por transferencia", v: p.propTransf });
  }
  const duena: { t: string; sub?: string; v: number; am?: boolean }[] = [];
  if (rep) {
    const n = rep.negocio, prop = n.propCaja ?? 0, enCaja = n.enCaja ?? 0;
    if (n.recibido + prop) duena.push({ t: "Ya en la cuenta del negocio", sub: `Ventas con transferencia o tarjeta ${$(n.recibido)}${prop ? `, y ${$(prop)} de propinas con tarjeta, porque a quien se la dejaron se le pagó en efectivo de la caja` : ""}`, v: n.recibido + prop });
    if (n.deMas > 0) duena.push({ t: "De eso, es del equipo", sub: "A la cuenta llegó más de lo que le toca al negocio: se le paga al equipo por transferencia o en el próximo corte", v: n.deMas });
    if (n.gastos) duena.push({ t: "Menos los gastos", sub: `${n.gastosTxt ? `${n.gastosTxt.replace(/^./, (x) => x.toUpperCase())}, pagado` : "Pagados"} con la caja`, v: n.gastos });
    if (n.llevo) duena.push({ t: "Retiros de efectivo", sub: "Efectivo que se sacó de la caja durante el día", v: n.llevo });
    if (enCaja) duena.push({ t: "Efectivo para depositar", sub: "Sale de la caja y queda pendiente de depositar a la cuenta del negocio", v: enCaja, am: true });
    const debe = Math.max(0, n.pendiente - enCaja);
    const pagoAtrasado = rep.personas.some((p) => p.caja > p.toca);
    if (debe) duena.push({ t: "Falta por depositar, no hubo efectivo", sub: pagoAtrasado ? "El efectivo se usó para pagos pendientes del equipo" : "No alcanzó el efectivo de la caja", v: debe, am: true });
    // Cortes de antes de que se llevara la cuenta de lo de la dueña: lo demás se queda sin desglose.
    const resto = n.toca - (n.recibido + prop - n.deMas) - n.gastos - n.llevo - enCaja - debe;
    if (!n.conCuenta && resto > 0) duena.push({ t: "Lo demás", sub: "Este corte es de antes de que se llevara la cuenta de los depósitos", v: resto });
  }
  return (
    <Modal abierto cerrar={cerrar} etiqueta={`Folio ${c.folio}`} titulo={`Corte de caja, ${estado}`}>
      <div className="pila-chica cd">
        <p className="ct-ins">{c.dia}, {c.horario}.{c.cerro.nombre ? ` Cerró ${primer(c.cerro.nombre)}.` : ""}</p>
        <span className="cd-t">Lo que se vendió</span>
        <div className="ct-hoja">
          {c.metodos.filter((m) => m.total > 0 || m.metodo === "Efectivo").map((m) => <Rg key={m.metodo} t={m.metodo === "Efectivo" ? "En efectivo" : m.metodo} sub={m.metodo === "Efectivo" ? "Entró a la caja" : "Llegó a la cuenta del negocio"} v={$(m.total)} />)}
          <Rg t="Total vendido" v={$(c.total)} cls="tot" />
        </div>
        {rep && (
          <>
            <span className="cd-t">A quién le toca</span>
            <div className="ct-hoja">
              {rep.personas.filter((p) => p.vendio > 0).map((p) => <Rg key={p.nombre} t={p.nombre} sub={`${Math.round((p.toca / p.vendio) * 100)}% de lo que vendió, ${$(p.vendio)}`} v={$(p.toca)} />)}
              <Rg t="Negocio" sub="Lo que queda de lo vendido" v={$(rep.negocio.toca)} />
            </div>
            <span className="cd-t">Cómo recibió cada quien su parte</span>
            <div className="ct-hoja">
              {equipo.length > 0 && <span className="cd-grp">Equipo</span>}
              {equipo.map((x, i) => <Rg key={`e${i}`} t={x.t} sub={x.sub} v={$(x.v)} cls={x.mu ? "mu" : ""} />)}
              <span className="cd-grp">Negocio</span>
              {duena.map((x, i) => <Rg key={`d${i}`} t={x.t} sub={x.sub} v={x.am ? <span className="cd-am">{$(x.v)}</span> : $(x.v)} />)}
              <Rg t="Total del negocio" v={$(rep.negocio.toca)} cls="tot" />
            </div>
          </>
        )}
        <span className="cd-t">La caja</span>
        <div className="ct-hoja">
          {(() => {
            // Lo registrado con la caja cerrada ya estaba en lo que se contó al abrir: el fondo es lo de antes de esos movimientos.
            const antes = caja.filter((m) => m.cerrada).reduce((a, m) => a + m.monto, 0);
            const corregido = c.correccion?.fondoAntes !== undefined ? `Corregido, antes ${$(c.correccion.fondoAntes)}` : "";
            return <Rg t="Fondo con el que abrió" sub={[antes ? `Al abrir se contaron ${$(c.fondo + antes)}, ya con lo que pasó con la caja cerrada` : "", corregido].filter(Boolean).join(". ") || undefined} v={$(c.fondo)} />;
          })()}
          <Rg s="+" t="Más el efectivo vendido" v={$(c.ventasEfectivo)} />
          {caja.map((m, i) => <Rg key={i} s={m.monto < 0 ? "-" : "+"} t={nombreDe(m)} sub={`${subDe(m)}${m.cerrada ? ", con la caja cerrada" : ""}, ${m.hora}`} v={$(Math.abs(m.monto))} />)}
          {propDeCaja > 0 && <Rg s="-" t="Menos propinas con tarjeta" sub="Se dieron en efectivo de la caja" v={$(propDeCaja)} />}
          <Rg s="=" t="Debía quedar" v={$(c.esperado)} cls="tot" />
          {(() => {
            // Dinero que apareció o faltó después de cerrar (lo de pagos y fondo ya está en las cuentas de arriba).
            const otro = (c.ajustado ?? 0) - (c.correccion?.dif ?? 0);
            return otro ? <Rg t={otro < 0 ? "Faltó después del corte" : "Apareció después del corte"} sub="Se registró después, ver Correcciones abajo" v={$(Math.abs(otro))} /> : null;
          })()}
          <Rg t="Se contó" sub={dif === 0 ? "Cuadró" : estado.replace(/^./, (x) => x.toUpperCase())} v={$(c.contado)} />
        </div>
        {c.otrosEgresos.length > 0 && (
          <>
            <span className="cd-t">Egresos del día</span>
            <div className="ct-hoja">{c.otrosEgresos.map((g, i) => <Rg key={i} t={g.concepto} sub={`${g.metodo}, no sale de la caja`} v={$(g.monto)} />)}</div>
          </>
        )}
        {((c.historialNeg?.length ?? 0) > 0 || (c.historialEq?.length ?? 0) > 0) && (
          <>
            <span className="cd-t">Pendientes de los últimos días</span>
            <div className="ct-hoja">
              {(c.historialNeg?.length ?? 0) > 0 && <span className="cd-grp">Depósitos del negocio</span>}
              {c.historialNeg?.map((x) => <Rg key={x.id} cls={x.pendiente ? "" : "mu"} t={<>{x.dia} <span className="cd-fol">{x.folio}</span></>} sub={x.nota} v={x.pendiente ? <span className="cd-am">{$(x.pendiente)}</span> : $(x.monto)} />)}
              {(c.historialNeg?.length ?? 0) > 0 && <Rg t="Falta depositar" v={<span className="cd-am">{$(c.faltaNeg ?? 0)}</span>} cls="tot" />}
              {(c.historialEq?.length ?? 0) > 0 && <span className="cd-grp">Pagos al equipo</span>}
              {c.historialEq?.map((x, i) => <Rg key={`q${i}`} cls={x.saldado ? "mu" : ""} t={x.nombre} sub={`${x.dias ? `Comisión ${x.dias.includes(" al ") ? "del" : "del"} ${x.dias}. ` : ""}${x.nota}`} v={x.saldado ? $(x.monto) : <span className="cd-am">{$(x.monto)}</span>} />)}
            </div>
          </>
        )}
        {c.evidencias.length > 0 && (
          <>
            <span className="cd-t">Fotos de comprobantes</span>
            <div className="ct-hoja">{c.evidencias.map((e) => <Rg key={e.id} t={e.etiqueta || "General"} sub={e.nombre} v={<button type="button" className="enlace" onClick={() => setFoto(e)}>Ver</button>} />)}</div>
          </>
        )}
        {c.notas && (
          <>
            <span className="cd-t">Observaciones al cerrar</span>
            <div className="ct-hoja cd-obs"><p>{c.notas}</p></div>
          </>
        )}
        {(c.correcciones?.length ?? 0) > 0 && (
          <>
            <span className="cd-t">Correcciones después del corte</span>
            <div className="ct-hoja cd-corrs">
              {c.correcciones!.map((x, i) => (
                <div key={i} className="cd-corr">
                  <div className="cd-corr-h"><b>{x.titulo}</b>{x.monto && <span className="num">{x.monto}</span>}</div>
                  {x.cambios?.map((y, j) => (
                    <div key={j} className="cd-corr-c">
                      <span className="cd-corr-q">{y.que}</span>
                      {y.antes && <span className="cd-corr-a">Antes: <s>{y.antes}</s></span>}
                      <span className="cd-corr-n">Ahora: <b>{y.ahora}</b></span>
                    </div>
                  ))}
                  {x.motivo && <p className="cd-corr-m">Motivo: {x.motivo}</p>}
                  <small className="cd-corr-p">{x.quien}, {x.cuando}</small>
                </div>
              ))}
            </div>
          </>
        )}
        <div className="cd-acc">
          <button type="button" className="bt sec chico" onClick={() => imprimir(c.folio)}><Icono n="imprimir" />Imprimir</button>
          {ajustar && <button type="button" className="bt sec chico" onClick={() => ajustar(c)}><Icono n="editar" />Corregir el corte</button>}
        </div>
        <Ticket c={c} />
      </div>
      {foto && <Visor e={foto} cerrar={() => setFoto(null)} />}
    </Modal>
  );
}

/** Un renglón de la cuenta de corridito: signo, concepto (con nota abajo) y monto. */
function Rg({ s, t, sub, v, cls = "" }: { s?: string; t: React.ReactNode; sub?: React.ReactNode; v: React.ReactNode; cls?: string }) {
  return (
    <div className={`ct-r ${cls}`}>
      <span className="ct-t">{t}{sub ? <small>{sub}</small> : null}</span>
      <span className="ct-v num">{s === "-" ? "−" : s === "+" ? "+" : ""}{v}</span>
    </div>
  );
}

/** El ticket de 80 mm: solo se ve al imprimir. */
function Ticket({ c }: { c: Corte }) {
  return (
    <div className="rc-papel solo-imp">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="rc-logo" src="/logo-crabs.png" alt="Crabs" width={946} height={209} />
      <div className="recibo-c">
        <div className="rc-cab"><span className="rc-tit">Corte de caja {c.folio}</span><b>{c.dia}</b><small>{c.horario}</small><small>Abrió {primer(c.abrio.nombre) || "sin registro"}, cerró {primer(c.cerro.nombre) || "sin registro"}</small></div>
        <div className="rc-sec"><span className="lab">Cobros</span>
          {c.metodos.map((m) => <div key={m.metodo}><span>{m.metodo}</span><span className="num">{$(m.total)}</span></div>)}
          <div className="rc-tot"><span>Total vendido, {c.ventas} {c.ventas === 1 ? "venta" : "ventas"}</span><b className="num">{$(c.total)}</b></div>
        </div>
        <div className="rc-sec"><span className="lab">Efectivo</span>
          <div><span>Con lo que se abrió la caja</span><span className="num">{$(c.fondo)}</span></div>
          <div><span>Ventas en efectivo</span><span className="num">+{$(c.ventasEfectivo)}</span></div>
          {c.entradas > 0 && <div><span>Dinero que se puso en la caja</span><span className="num">+{$(c.entradas)}</span></div>}
          {c.gastos > 0 && <div><span>Gastos pagados con la caja</span><span className="num">−{$(c.gastos)}</span></div>}
          {c.pagosEquipo > 0 && <div><span>Pagos al equipo</span><span className="num">−{$(c.pagosEquipo)}</span></div>}
          {(c.negocio ?? 0) > 0 && <div><span>Lo del negocio</span><span className="num">−{$(c.negocio!)}</span></div>}
          {c.retiros > 0 && <div><span>Dinero que se sacó</span><span className="num">−{$(c.retiros)}</span></div>}
          <div><span>Debía haber</span><span className="num">{$(c.esperado)}</span></div>
          <div><span>Se contó</span><span className="num">{$(c.contado)}</span></div>
          <div className="rc-tot"><span>Diferencia</span><Estado d={difDe(c)} /></div>
        </div>
        {c.otrosEgresos.length > 0 && (
          <div className="rc-sec"><span className="lab">Egresos del turno</span>
            {c.otrosEgresos.map((g, i) => <div key={i}><span>{g.concepto}<small>{g.metodo}</small></span><span className="num">{$(g.monto)}</span></div>)}
          </div>
        )}
        {(c.notas || c.ajustes.length > 0) && (
          <div className="rc-sec"><span className="lab">Observaciones</span>{c.notas && <p>{c.notas}</p>}{c.ajustes.map((a, i) => <p key={i}>{a}</p>)}</div>
        )}
      </div>
    </div>
  );
}
