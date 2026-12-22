"use client";

import { zoomPagina } from "@/lib/zoom";
import { Fragment, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { Modal } from "@/components/ui";
import { Icono } from "@/components/Icono";
import { formatoDinero } from "@/lib/money";
import { DecidirFaltante } from "./DecidirFaltante";
import { Corregir } from "./Corregir";
import { AnularCorte, CorregirFondo, ReabrirCorte, ElegirCorreccion, ModificarPagos, type Correccion } from "./ModificarPagos";

/** La diferencia del corte con todo lo corregido después de cerrar (pagos, fondo y dinero que apareció o faltó). */
const difDe = (c: { diferencia: number; ajustado?: number }) => c.diferencia + (c.ajustado ?? 0);

/** Un corte por el que pasó un pendiente: al tocarlo se abre ese corte. */
export type PasoRecorrido = { id: string; texto: string; estado: string; monto: number };

export type Corte = {
  id: string; folio: string; horario: string; cerroEl?: string; dia: string; fechaCorta: string;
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
  correcciones?: { t: number; titulo: string; monto?: string; /** Correcciones de una misma venta: se muestran juntas bajo su folio. */ grupo?: { folio: string; desc: string }; cambios?: { que: string; antes: string; ahora: string }[]; quien: string; cuando: string; motivo?: string }[];
  /** Lo que le tocó a cada quien de lo vendido en este turno y cómo le llegó. */
  reparto?: {
    personas: { nombre: string; vendio: number; toca: number; caja: number; transf: number; pendiente: number; enTurno?: number; /** Lo que tomó del fondo (dinero para depositar al negocio). */ fondo?: number; propEf?: number; propCaja?: number; propTransf?: number }[];
    negocio: { vendio: number; toca: number; recibido: number; gastos: number; llevo: number; depCaja?: number; pendiente: number; depositado: number; deMas: number; propCaja?: number; enCaja?: number; conCuenta?: boolean; gastosTxt?: string };
  };
  /** Lo de la dueña en los cortes recientes (hasta este): pendiente o saldado y por qué. */
  historialNeg?: { id: string; dia: string; folio: string; monto: number; pendiente: number; nota: string }[];
  /** Lo que quedó pendiente al equipo en este corte y si ya se saldó. */
  historialEq?: { nombre: string; monto: number; dias?: string; saldado: boolean; nota: string }[];
  /** Lo que falta depositarle a la dueña de este corte y los anteriores. */
  faltaNeg?: number;
  /** Lo que falta depositar, día por día, y lo que ya se bajó de esos días. */
  negLineas?: { t: string; s?: string; v: number }[];
  evidencias: { id: string; etiqueta: string; nombre: string; tipo: string }[];
  /** Sin ventas, movimientos ni diferencia: se puede anular. */
  vacio?: boolean;
  /** Corte vacío anulado: no se borra, se ve tachado y no sale en Movimientos. */
  anulado?: { motivo: string; quien: string; cuando: string };
  /** Por qué no se puede reabrir ("" = sí se puede). */
  reabrir?: string;
  /** Veces que se reabrió el corte (y se volvió a cerrar). */
  reabierto?: { motivo: string; quien: string; cuando: string }[];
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

/** Junta las correcciones de una misma venta (en el orden en que pasaron); las demás van cada una sola. */
function gruposCorr(cs: NonNullable<Corte["correcciones"]>) {
  const out: { grupo?: { folio: string; desc: string }; items: typeof cs }[] = [];
  for (const x of cs) {
    const ya = x.grupo?.folio ? out.find((g) => g.grupo?.folio === x.grupo!.folio) : undefined;
    if (ya) { ya.items.push(x); if (!ya.grupo!.desc && x.grupo!.desc) ya.grupo!.desc = x.grupo!.desc; }
    else out.push({ grupo: x.grupo, items: [x] });
  }
  return out;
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
  // Se nombra con su folio; si se cerró otro día, se dice cuál ("Corte C-000032 el lun 21").
  const hora = `${c.folio || c.horario.split(" a ")[1] || c.horario}${c.cerroEl ? ` ${c.cerroEl}` : ""}`;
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
  const pill = c.cerroEl ? "cp-pill otro-dia" : "cp-pill";
  const contenido = c.anulado ? <span className="cp-txt"><s>Corte {hora}</s>, anulado</span>
    : <><span className="cp-txt">Corte {hora}, <span className={dif < 0 ? "cp-falta" : ""}>{ver ? estado : "cerrado"}</span></span>{ver && <small>{$(c.total)} vendido</small>}</>;
  return (
    <div className={`hist-fila t-corte ${abierto ? "abierta" : ""}`}>
      <div className="cp-div">
        <span className="cp-ln" />
        {ver ? <button type="button" className={pill} aria-label={`Ver corte ${c.folio}`} onClick={() => setAbierto(true)}>{contenido}</button> : <span className={pill}>{contenido}</span>}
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
      {modo === "anular" && <AnularCorte c={c} cerrar={() => setModo(null)} />}
      {modo === "reabrir" && <ReabrirCorte c={c} cerrar={() => setModo(null)} />}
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
  // Lo que se apartó para el negocio se junta en un solo renglón.
  const cajaRen: { s: string; t: string; sub?: string; v: number }[] = [];
  for (const m of caja) {
    const cerrada = m.cerrada ? "Con la caja cerrada" : undefined;
    if (m.titulo.startsWith("Negocio, ")) {
      // Con signo: una venta corregida después del corte puede subir o bajar lo apartado.
      const ya = cajaRen.find((x) => x.t === "Menos lo del negocio");
      if (ya) { ya.v -= m.monto; continue; }
      cajaRen.push({ s: "-", t: "Menos lo del negocio", sub: "Para depositar", v: -m.monto });
      continue;
    }
    const t = m.titulo === "Pago al equipo" ? `Menos lo de ${m.detalle.replace(/^Comisión de /, "")}` : m.titulo === "Depósito al negocio desde la caja" ? "Menos lo que se depositó al negocio" : m.titulo === "Retiro de efectivo del negocio" ? "Menos el efectivo que se sacó"
      : m.titulo === "Gasto pagado con la caja" ? "Menos un gasto" : m.titulo === "Pago anulado, el dinero regresó" ? "Más un pago anulado que regresó"
      : m.titulo === "Depósito anulado, el dinero regresó" ? "Más un depósito anulado que regresó"
      : m.titulo === "Dinero que se puso" ? "Más dinero que se puso" : m.titulo === "Devolución" ? "Menos una devolución" : `Menos ${m.detalle.toLowerCase()}`;
    const sub = m.titulo === "Depósito al negocio desde la caja" ? `Antes del corte, a las ${m.hora}` : m.titulo === "Gasto pagado con la caja" || m.titulo === "Dinero que se puso" || m.titulo === "Devolución" ? m.detalle.replace(/^./, (x) => x.toUpperCase())
      : m.titulo === "Retiro de efectivo del negocio" ? m.detalle.replace(/^La dueña se llevó efectivo,?\s*/, "").replace(/^./, (x) => x.toUpperCase()) || undefined : undefined;
    cajaRen.push({ s: m.monto < 0 ? "-" : "+", t, sub: [sub, cerrada].filter(Boolean).join(". ") || undefined, v: Math.abs(m.monto) });
  }

  // Cómo se repartió: a cada quien cuánto le toca, cuánto recibió y cuánto falta, con un renglón por cada forma en que lo recibió.
  const rep = c.reparto && (c.reparto.personas.length > 0 || c.reparto.negocio.toca > 0) ? c.reparto : null;
  type Linea = { t: string; v?: number; col?: "rec" | "falta" };
  const filas: { n: string; vendio?: number; toca: number; rec: number; falta: number; lineas: Linea[] }[] = [];
  const yaPagado: { t: string; sub: string; v: number }[] = [];
  const saldadoEq = (nombre: string, dias?: string) => (c.historialEq ?? []).some((h) => h.saldado && h.nombre === nombre && (h.dias ?? "") === (dias ?? ""));
  const delDia = (d?: string) => (d ? ` del ${d}` : "");
  for (const p of rep?.personas ?? []) {
    const pend = (c.fueraCaja ?? []).filter((y) => y.nombre === p.nombre && y.como === "para el próximo corte" && (!y.origen || y.origen === c.id));
    const pendHoy = pend.filter((y) => !saldadoEq(y.nombre, y.dias)).reduce((a, y) => a + y.monto, 0);
    const despues = pend.filter((y) => saldadoEq(y.nombre, y.dias)).reduce((a, y) => a + y.monto, 0);
    const fuentes: [string, number][] = [["De la caja", p.caja], ["Por transferencia", p.transf], ["Durante el turno, de la caja", p.enTurno ?? 0], ["Del dinero del fondo", p.fondo ?? 0]];
    const lineas: Linea[] = [];
    if (p.vendio > 0) {
      const falta = Math.min(p.toca, pendHoy), rec = p.toca - falta;
      // Lo que se le dio de más que su parte de hoy son pagos pendientes de días anteriores.
      let sobra = Math.max(0, fuentes.reduce((a, x) => a + x[1], 0) + despues - rec);
      for (const [t, v] of fuentes) {
        const viejo = Math.min(v, sobra); sobra -= viejo;
        if (v - viejo > 0) lineas.push({ t, v: v - viejo });
        if (viejo > 0) yaPagado.push({ t: p.nombre, sub: `Pendiente de días anteriores. ${t.replace("Del dinero del fondo", "Del fondo")}`, v: viejo });
      }
      if (despues) lineas.push({ t: "Se le pagó después", v: despues });
      if (falta) lineas.push({ t: "Se le paga después", v: falta, col: "falta" });
      // Si no quedó ningún registro de cómo se le dio una parte, no se da por recibida.
      const explicado = lineas.reduce((a, l) => a + (l.col === "falta" ? 0 : l.v ?? 0), 0);
      const sinRegistro = Math.max(0, rec - explicado);
      // En cortes de antes de llevar la cuenta no se guardaba cómo se le daba a cada quien.
      const antes = !rep?.negocio.conCuenta;
      if (sinRegistro) lineas.push(antes ? { t: "Sin detalle, de antes de llevar la cuenta", v: sinRegistro } : { t: "No quedó registrado cómo se le dio", v: sinRegistro, col: "falta" });
      const hueco = antes ? 0 : sinRegistro;
      filas.push({ n: p.nombre, vendio: p.vendio, toca: p.toca, rec: rec - hueco, falta: falta + hueco, lineas });
    } else {
      for (const [t, v] of fuentes) if (v > 0) yaPagado.push({ t: p.nombre, sub: `Pendiente de días anteriores. ${t.replace("Del dinero del fondo", "Del fondo")}`, v });
    }
    if (p.propEf) (p.vendio > 0 ? lineas : []).push({ t: `Propina en efectivo, aparte: ${$(p.propEf)}` });
    if (p.propCaja) (p.vendio > 0 ? lineas : []).push({ t: `Propina con tarjeta, se le dio de la caja: ${$(p.propCaja)}` });
    if (p.propTransf) (p.vendio > 0 ? lineas : []).push({ t: `Propina con tarjeta, por transferencia: ${$(p.propTransf)}` });
  }
  for (const y of (c.fueraCaja ?? []).filter((y) => y.como === "para el próximo corte" && y.origen === c.id && saldadoEq(y.nombre, y.dias)))
    if (!filas.some((f) => f.n === y.nombre)) yaPagado.push({ t: y.nombre, sub: `Comisión${delDia(y.dias)}. Se le pagó después`, v: y.monto });
  if (rep) {
    const n = rep.negocio, prop = n.propCaja ?? 0, enCaja = n.enCaja ?? 0;
    const debe = Math.max(0, n.pendiente - enCaja);
    const quedo = enCaja + debe;
    // Lo que sigue sin depositarse de este corte (si ya se depositó, se dice).
    const falta = Math.min(quedo, c.historialNeg?.find((x) => x.id === c.id)?.pendiente ?? quedo);
    const banco = n.recibido + prop - n.deMas;
    const lineas: Linea[] = [];
    if (banco > 0) lineas.push({ t: "Ya en el banco", v: banco });
    if (n.deMas > 0) {
      // Se dice el nombre solo si lo que le faltó a esa persona (o se le dio del fondo) es justo lo que llegó de más.
      const suyo = (f: (typeof filas)[number]) => f.lineas.filter((l) => l.t === "Del dinero del fondo" || l.col === "falta").reduce((a, l) => a + (l.v ?? 0), 0);
      const quienes = filas.filter((f) => suyo(f) > 0);
      const nombre = quienes.length === 1 && suyo(quienes[0]) === n.deMas ? quienes[0].n : null;
      lineas.push({ t: `Llegaron ${$(n.recibido + prop)}, pero ${$(n.deMas)} ${nombre ? `eran de ${nombre}` : "eran del equipo"}` });
    }
    if (n.gastos) lineas.push({ t: "Gastos pagados con la caja", v: n.gastos });
    if (n.llevo) lineas.push({ t: "Efectivo que se sacó de la caja", v: n.llevo });
    if (n.depCaja) lineas.push({ t: "Depositado de la caja, antes del corte", v: n.depCaja });
    if (quedo - falta > 0) lineas.push({ t: "Ya depositado", v: quedo - falta });
    if (falta > 0) lineas.push({ t: debe && !enCaja ? "Por depositar, no hubo efectivo" : "Para depositar", v: falta, col: "falta" });
    const resto = n.toca - banco - n.gastos - n.llevo - (n.depCaja ?? 0) - quedo;
    if (!n.conCuenta && resto > 0) lineas.push({ t: "Lo demás, de antes de llevar la cuenta", v: resto });
    filas.push({ n: "Negocio", toca: n.toca, rec: n.toca - falta, falta, lineas });
  }
  const porPagar = (c.fueraCaja ?? []).filter((y) => y.como === "para el próximo corte" && !saldadoEq(y.nombre, y.dias));
  const totPagar = porPagar.reduce((a, y) => a + y.monto, 0);
  const Num = ({ v, am }: { v: number; am?: boolean }) => <span className={`cd-x num ${v === 0 ? "cero" : ""} ${am && v ? "cd-am" : ""}`}>{$(v)}</span>;
  return (
    <Modal abierto cerrar={cerrar} etiqueta={`Folio ${c.folio}`} titulo={`Corte de caja, ${c.anulado ? "anulado" : estado}`}>
      <div className="pila-chica cd">
        <p className="ct-ins">{c.dia}, {c.horario}.{c.cerro.nombre ? <><br />Cerró {primer(c.cerro.nombre)}.</> : ""}</p>
        {(c.reabierto ?? []).map((x, i) => <p key={i} className="cd-anulado">Se reabrió y se volvió a cerrar. &quot;{x.motivo}&quot;. {x.quien}, {x.cuando}.</p>)}
        {c.anulado && <p className="cd-anulado">Se anuló porque no tuvo ventas ni movimientos. &quot;{c.anulado.motivo}&quot;. {c.anulado.quien}, {c.anulado.cuando}.</p>}
        <span className="cd-t">1. Lo que se vendió</span>
        <div className="ct-hoja">
          {c.metodos.filter((m) => m.total > 0 || m.metodo === "Efectivo").map((m) => <Rg key={m.metodo} t={m.metodo === "Efectivo" ? "En efectivo" : m.metodo === "Transferencia" ? "Por transferencia" : m.metodo} sub={m.metodo === "Efectivo" ? "A la caja" : "Al banco"} v={$(m.total)} />)}
          <Rg t="Total vendido" v={$(c.total)} cls="tot" />
        </div>
        {rep && (
          <>
            <span className="cd-t">2. Cómo se repartió</span>
            <div className="ct-hoja">
              <div className="cd-tb">
                <span /><span className="cd-hh">Vendió</span><span className="cd-hh">Le toca</span><span className="cd-hh">Recibió</span><span className="cd-hh">Falta</span>
                {filas.map((f) => (
                  <div key={f.n} className="cd-fl">
                    <b className="cd-n">{f.n}</b><span className="cd-x num">{f.vendio !== undefined ? $(f.vendio) : ""}</span><span className="cd-x num">{$(f.toca)}</span><span className="cd-x num">{$(f.rec)}</span><Num v={f.falta} am />
                    {f.lineas.map((l, i) => l.v === undefined
                      ? <span key={i} className="cd-li cd-li-t">{l.t}</span>
                      : <span key={i} className="cd-li"><span>{l.t}</span>{l.col === "falta" ? <><span /><b className="num">{$(l.v)}</b></> : <><b className="num">{$(l.v)}</b><span /></>}</span>)}
                  </div>
                ))}
                {/* Lo vendido es el total del corte; lo que le toca a todos junto debe sumar lo mismo. */}
                <div className="cd-fl cd-tot">
                  <b className="cd-n">Total</b><span className="cd-x num">{$(c.total)}</span><span className="cd-x num">{$(filas.reduce((a, f) => a + f.toca, 0))}</span>
                  <span className="cd-x num">{$(filas.reduce((a, f) => a + f.rec, 0))}</span><span className="cd-x num">{$(filas.reduce((a, f) => a + f.falta, 0))}</span>
                </div>
              </div>
            </div>
          </>
        )}
        <span className="cd-t">{rep ? "3." : "2."} La caja</span>
        <div className="ct-hoja">
          {(() => {
            // Lo registrado con la caja cerrada ya estaba en lo que se contó al abrir: el fondo es lo de antes de esos movimientos.
            const antes = caja.filter((m) => m.cerrada).reduce((a, m) => a + m.monto, 0);
            const corregido = c.correccion?.fondoAntes !== undefined ? `Corregido, antes ${$(c.correccion.fondoAntes)}` : "";
            return <Rg t="Abrió con" sub={[antes ? `Al abrir se contaron ${$(c.fondo + antes)}, ya con lo que pasó con la caja cerrada` : "", corregido].filter(Boolean).join(". ") || undefined} v={$(c.fondo)} />;
          })()}
          <Rg s="+" t="Más el efectivo vendido" v={$(c.ventasEfectivo)} />
          {cajaRen.map((m, i) => <Rg key={i} s={m.s} t={m.t} sub={m.sub} v={$(m.v)} />)}
          {propDeCaja > 0 && <Rg s="-" t="Menos propinas con tarjeta" sub="Se dieron en efectivo de la caja" v={$(propDeCaja)} />}
          <Rg t="Debía quedar" v={$(c.esperado)} cls="tot" />
          {(() => {
            // Dinero que apareció o faltó después de cerrar (lo de pagos y fondo ya está en las cuentas de arriba).
            const otro = (c.ajustado ?? 0) - (c.correccion?.dif ?? 0);
            return otro ? <Rg t={otro < 0 ? "Faltó después del corte" : "Apareció después del corte"} sub="Se registró después, ver Correcciones abajo" v={$(Math.abs(otro))} /> : null;
          })()}
          <Rg t="Se contó" sub={dif === 0 ? "Cuadró" : estado.replace(/^./, (x) => x.toUpperCase())} v={$(c.contado)} cls="mu" />
        </div>
        {c.otrosEgresos.length > 0 && (
          <>
            <span className="cd-t">Egresos del día</span>
            <div className="ct-hoja">{c.otrosEgresos.map((g, i) => <Rg key={i} t={g.concepto} sub={`${g.metodo}, no sale de la caja`} v={$(g.monto)} />)}</div>
          </>
        )}
        {rep && (
          <>
            <span className="cd-t">4. Lo que queda pendiente</span>
            <div className="ct-hoja">
              {c.faltaNeg !== undefined && (
                <div className="cd-blk">
                  <Rg t="Por depositar al negocio" v={c.faltaNeg ? <span className="cd-am">{$(c.faltaNeg)}</span> : $(0)} cls={c.faltaNeg ? "" : "mu"} />
                  {c.faltaNeg ? (c.negLineas ?? []).map((l, i) => <span key={i} className="cd-li2"><span>{l.t}{l.s && <small>{l.s}</small>}</span><b className="num">{l.v < 0 ? "−" : ""}{$(Math.abs(l.v))}</b></span>)
                    : <span className="cd-li2"><span>No hay nada pendiente</span></span>}
                </div>
              )}
              <div className="cd-blk">
                <Rg t="Por pagar al equipo" v={totPagar ? <span className="cd-am">{$(totPagar)}</span> : $(0)} cls={totPagar ? "" : "mu"} />
                {totPagar ? porPagar.map((y, i) => <span key={i} className="cd-li2"><span>{y.nombre}, comisión{delDia(y.dias)}</span><b className="num">{$(y.monto)}</b></span>)
                  : <span className="cd-li2"><span>Nadie tiene pendiente</span></span>}
                {totPagar > 0 && <span className="cd-li2"><span>En el próximo corte o por transferencia</span></span>}
              </div>
              {yaPagado.length > 0 && (
                <div className="cd-blk">
                  <Rg t="Ya pagado" v={$(yaPagado.reduce((a, y) => a + y.v, 0))} cls="mu" />
                  {yaPagado.map((y, i) => <span key={i} className="cd-li2"><span>{y.t}<small>{y.sub}</small></span><b className="num">{$(y.v)}</b></span>)}
                </div>
              )}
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
              {gruposCorr(c.correcciones!).map((g, i) => (
                <div key={i} className="cd-corr">
                  {g.grupo
                    ? <div className="cd-corr-h"><span><b>{g.grupo.folio ? `Venta ${g.grupo.folio}` : g.items[0].titulo}</b>{g.grupo.desc && <small>{g.grupo.desc}</small>}</span></div>
                    : <div className="cd-corr-h"><b>{g.items[0].titulo}</b>{g.items[0].monto && <span className="num">{g.items[0].monto}</span>}</div>}
                  {g.items.map((x, k) => (
                    <div key={k} className="cd-corr-u">
                      {x.cambios?.map((y, j) => {
                        const corto = /^\$[\d,.]+$/.test(y.antes) && /^\$[\d,.]+$/.test(y.ahora);
                        if (corto) return <span key={j} className="cd-corr-r"><span>{y.que.replace(/ al negocio$/, "")}</span><span className="num"><s>{y.antes}</s> {y.ahora}</span></span>;
                        // En una venta agrupada no se repite lo que se vendió si no cambió: solo cómo se pagó.
                        const pre = (t: string) => t.split(". Pago: ")[0];
                        const soloPago = g.grupo && y.que.startsWith("Venta ") && y.antes && pre(y.antes) === pre(y.ahora) && y.ahora.includes(". Pago: ");
                        const txt = (t: string) => (soloPago ? t.split(". Pago: ")[1] : t);
                        return (
                          <div key={j} className="cd-corr-c">
                            {!(g.grupo && y.que.startsWith("Venta ")) && <span className="cd-corr-q">{y.que}</span>}
                            {y.antes && <s className="cd-corr-a">{txt(y.antes)}</s>}
                            <span className="cd-corr-n">{txt(y.ahora)}</span>
                          </div>
                        );
                      })}
                      <small className="cd-corr-p">{x.motivo ? `"${x.motivo}". ` : ""}{x.quien}, {x.cuando}</small>
                    </div>
                  ))}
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
