"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { EvidenciasCorte, type GrupoEvidencia } from "./EvidenciasCorte";
import { Fl, Icono } from "@/components/Icono";
import { Modal } from "@/components/ui";
import type { MovimientosTurno } from "@/lib/caja";
import { formatoDinero, leerPesos } from "@/lib/money";
import { esLlevoDuena } from "@/lib/caja";
import { abrirCaja, cerrarCaja, quitarPendiente, registrarDeposito, registrarGasto, registrarMovimiento, type EstadoCaja, type ResumenCorte } from "../caja/actions";
import { avisarGuardado, useUnEnvio } from "@/components/Envio";
import { PagoEquipo, type PendientePersona } from "../equipo/Pago";
import { Nuevo as NuevoEgreso, type OpcionesEgreso } from "../analitica/gastos/Egresos";

/** Movimiento registrado con la caja cerrada, que se suma cuando alguien la abra. */
export type PendienteVista = { id: string; tipo: string; monto: number; titulo: string; hora: string };
import { prepararArchivo } from "@/lib/archivo";
import { fechaLocal, sumarDias } from "@/lib/fechas";

export type Turno = {
  /** Si se sumaron movimientos de cuando la caja estaba cerrada: lo que se contó al abrir. */
  contadoAlAbrir?: number;
  desde: string; abrio: string; abrioAvatar: string; abiertoEn: string; dia: string; deOtroDia: boolean; abrioDia?: string; folioCorte: string; m: MovimientosTurno; esperado: number; ventas: number; ventasEfectivo?: number;
  propinas: number; otros: { metodo: string; total: number; ventas: number }[];
  /** Comisión de cada persona por las ventas de este turno (quien no ve al equipo, solo la suya). */
  comisiones?: { id: string; nombre: string; avatar: string; servicios: number; monto: number }[];
  /** Comisiones por entregar en efectivo: se deciden en el corte. */
  entregas?: { id: string; nombre: string; avatar: string; monto: number; detalle: string }[];
  verTodo?: boolean;
  /** Propinas del turno por persona, para entregarlas en el corte. */
  propinasEquipo?: { id: string; nombre: string; avatar: string; efectivo: number; otro: number }[];
  /** De los retiros del turno, lo que fueron pagos al equipo. */
  pagosEquipo?: number;
  /** Pagos al equipo anulados con la caja abierta: el dinero regresó. */
  pagosAnulados?: number;
  /** Depósitos de la caja anulados con la caja abierta (el efectivo regresó). */
  depositoAnulado?: number;
  /** Gastos de hoy pagados con transferencia o tarjeta: no tocan el efectivo, solo se informan. */
  otrosEgresos?: { concepto: string; metodo: string; monto: number }[];
  /** Cada gasto pagado con la caja y cada vez que se sacó o se puso dinero, para verlos en las cuentas. */
  detalle?: { gastos: { concepto: string; monto: number }[]; sacado: { concepto: string; monto: number }[]; puesto: { concepto: string; monto: number }[] };
  /** Lo que le toca al negocio de este turno: se acumula para la dueña al cerrar. */
  leToca?: number;
  /** Lo que ya se le debe a la dueña de cortes anteriores, con el corte de donde viene cada parte. */
  duena?: { saldo: number; desde: string; partes: { texto: string; monto: number }[] };
  /** Lo del negocio de la caja abierta que se puede depositar ya (sin pasar del efectivo que hay, sin tocar propinas). */
  depositoCaja?: number;
  /** Titular: es la única que puede sacar efectivo sin gastarlo ("Me llevo efectivo"). */
  esTitular?: boolean;
  /** Citas atendidas que siguen sin cobrar. */
  sinCobrar?: number;
};
type Vista = "movimiento" | "retiro" | "entrada" | "gasto" | "egreso" | "deposito" | "equipo" | "corte";

const abrir = (v: Vista) => window.dispatchEvent(new CustomEvent("crabs:caja", { detail: v }));
/** Abre "¿Qué pasó con el dinero?" desde otra pantalla (Movimientos, para quien no usa Cobro). */
export const abrirMovimientoCaja = () => abrir("movimiento");

/** Línea discreta arriba de Cobro mientras la caja está abierta. */
export function BarraCaja({ turno, folioVenta }: { turno: Turno; folioVenta: string }) {
  return (
    <>
    <CajaMovil turno={turno} />
    <div className="estado-c subir">
      <span className="vivo"><b>Caja abierta</b></span>
      <span className="meta-c">{turno.desde} - Abrió {turno.abrio} - Folio {folioVenta}</span>
      <span className="acc-c">
        <button type="button" className="fantasma" onClick={() => abrir("movimiento")}><Icono n="salida" />Movimientos</button>
        <button type="button" className="bt chico solo" onClick={() => abrir("corte")}><Icono n="candado" />Corte de caja</button>
      </span>
    </div>
    </>
  );
}

/** Teléfono: la caja en una sola línea, con Movimientos y Corte a la vista (con ícono y texto). */
function CajaMovil({ turno }: { turno: Turno }) {
  return (
    <div className="estado-m subir">
      <span className="vivo"><b>Caja abierta</b></span>
      <span className="muted em-hora">{turno.desde}</span>
      <span className="em-acc">
        <button type="button" className="em-b" onClick={() => abrir("movimiento")}><Icono n="salida" />Movimientos</button>
        <button type="button" className="em-b neg" onClick={() => abrir("corte")}><Icono n="candado" />Corte</button>
      </span>
    </div>
  );
}

/** Con la caja cerrada no se muestra nada de Cobro: solo abrirla (y registrar lo que pase mientras, que se suma al abrirla). */
export function CajaCerrada({ opera, sugerido, ultimo, pendientes = [], mover = false, cortadaHoy = false }: { opera: boolean; sugerido: number; ultimo?: { monto: number; dia: string }; pendientes?: PendienteVista[]; mover?: boolean; cortadaHoy?: boolean }) {
  // El aviso se pide en cuanto responde el servidor: al abrirse la caja esta pantalla desaparece y ya no alcanzaría a mostrarlo.
  const [e, accion, abriendo] = useActionState<EstadoCaja, FormData>(async (antes, datos) => {
    const r = await abrirCaja(antes, datos);
    if (r.ok) avisarGuardado(r.mensaje);
    return r;
  }, {});
  const unEnvio = useUnEnvio(abriendo);
  const [fondo, setFondo] = useState(sugerido ? String(sugerido / 100) : "");
  // Si se escribe otra cantidad de la que dejó el último corte, se pregunta antes de abrir (pasó que se abrió con $0 habiendo $240).
  const [revisar, setRevisar] = useState(false);
  const centavos = leerPesos(fondo);
  const distinto = !!ultimo && centavos !== null && centavos !== ultimo.monto;
  const enviar = (ev: React.FormEvent<HTMLFormElement>) => {
    if (distinto && !revisar) { ev.preventDefault(); setRevisar(true); return; }
    unEnvio(ev);
  };
  const hay = pendientes.length > 0;
  // Ya se hizo el corte de hoy: no se ofrece abrir de inmediato (pasaba que se abría por error y al otro día pedía otro corte).
  const [otraVez, setOtraVez] = useState(false);
  if (cortadaHoy && opera && !otraVez) return (
    <section className="caja-puerta subir">
      <span className="icono-caja"><Icono n="caja" /></span>
      <h1 className="titulo">Caja cerrada</h1>
      <p className="muted">El corte de hoy ya se hizo. Se abre el siguiente día.</p>
      <div className="caja-hecha-b">
        <button type="button" className="bt sec chico" onClick={() => setOtraVez(true)}>Abrir de nuevo</button>
        {mover && <button type="button" className="ac-link" onClick={abrirMovimientoCaja}><Icono n="salida" />Movimientos</button>}
      </div>
    </section>
  );
  return (
    <section className="caja-puerta subir">
      <span className="icono-caja"><Icono n="caja" /></span>
      <h1 className="titulo">La caja está cerrada</h1>
      {opera ? (
        <form action={accion} onSubmit={enviar} className="pila" style={{ width: "min(360px, 100%)" }}>
          {hay && (
            <div className="mov-pend">
              <span className="lab">Pasó mientras estaba cerrada</span>
              {pendientes.map((x) => <div key={x.id} className="mov-pend-r"><span><b>{x.titulo}</b><small>{x.hora}</small></span><span className="num">{x.monto < 0 ? "−" : "+"}{formatoDinero(Math.abs(x.monto))}</span></div>)}
            </div>
          )}
          <p className="muted">{hay ? "Cuenta el efectivo que hay ahora en la caja. Lo de arriba se suma solo al abrirla." : "Escribe el efectivo con que se abre para dar cambio."}</p>
          <input className="input grande" name="fondo" inputMode="decimal" placeholder="$0" value={fondo} onChange={(x) => { setFondo(x.target.value); setRevisar(false); }} required autoFocus aria-label="Fondo de apertura" style={{ textAlign: "center" }} />
          <div className="billetes" style={{ justifyContent: "center" }}>{[0, 50, 100, 200, 500].map((v) => <button type="button" key={v} onClick={() => { setFondo(String(v)); setRevisar(false); }}>{formatoDinero(v * 100)}</button>)}</div>
          {e.error && <p className="aviso error">{e.error}</p>}
          {revisar && distinto && ultimo && centavos !== null ? (
            <div className="aviso-fondo" role="alert">
              <p><b>{ultimo.dia} el corte dejó {formatoDinero(ultimo.monto)} en la caja.</b><br />¿Seguro que hay {formatoDinero(centavos)}?</p>
              <div className="aviso-fondo-b">
                <button type="button" className="bt sec" onClick={() => { setFondo(String(ultimo.monto / 100)); setRevisar(false); }}>Usar {formatoDinero(ultimo.monto)}</button>
                <button className="bt" disabled={abriendo}>{abriendo ? "Abriendo…" : `Sí, hay ${formatoDinero(centavos)}`}</button>
              </div>
            </div>
          ) : <button className="bt grande" disabled={abriendo}>{abriendo ? "Abriendo…" : "Abrir caja"}<Fl /></button>}
          {mover && <button type="button" className="ac-link" style={{ justifySelf: "center" }} onClick={abrirMovimientoCaja}><Icono n="salida" />Movimientos</button>}
        </form>
      ) : <p className="muted">Pide que la abran para poder cobrar.</p>}
    </section>
  );
}

/** Pasaron las 12 de la noche y la caja sigue abierta: hay que hacer el corte antes de seguir. */
export function CajaPendiente({ dia, opera }: { dia: string; opera: boolean }) {
  return (
    <section className="caja-puerta alerta subir">
      <span className="icono-caja"><Icono n="reloj" /></span>
      <span className="lab">Corte de caja</span>
      <h1 className="titulo">Tienes un corte de caja pendiente</h1>
      <p className="muted">La caja del {dia} aún no se ha cerrado.<br />Realiza el corte para registrar el efectivo y finalizar la jornada.</p>
      {opera ? <button type="button" className="bt grande" style={{ width: "min(360px, 100%)" }} onClick={() => abrir("corte")}>Realizar corte de caja<Fl /></button>
        : <p className="muted">Pide que hagan el corte.</p>}
    </section>
  );
}

function Resumen({ r, cerrar }: { r: ResumenCorte; cerrar: () => void }) {
  return (
    <Modal abierto cerrar={cerrar} etiqueta={`Folio ${r.folio}`} titulo="Corte guardado">
      <p className="muted" style={{ fontSize: 13 }}>{r.desde} a {r.hasta} - {r.ventas} {r.ventas === 1 ? "venta" : "ventas"}</p>
      <div className="resumen-c">
        {r.metodos.map((m) => <div key={m.metodo}><span>{m.metodo}</span><span className="num">{formatoDinero(m.total)}</span></div>)}
        <div className="total-c"><span>Total vendido</span><b>{formatoDinero(r.total)}</b></div>
      </div>
      <div className={`resultado-c ${r.diferencia === 0 ? "ok" : "dif"}`}>
        <span className="sello" aria-hidden="true">
          <svg viewBox="0 0 52 52">
            <circle className="aro" cx="26" cy="26" r="23" pathLength={1} />
            {r.diferencia === 0 ? <path className="trazo" d="M15 27l7 7 15-16" pathLength={1} /> : <path className="trazo" d="M26 14v15M26 37v1" pathLength={1} />}
          </svg>
          {r.diferencia === 0 && [0, 1, 2, 3, 4, 5].map((i) => <i key={i} style={{ rotate: `${i * 60}deg` }} />)}
        </span>
        <span>
          <b>{r.diferencia === 0 ? "El efectivo coincide con el sistema" : r.diferencia > 0 ? `Sobraron ${formatoDinero(r.diferencia)}` : `Faltaron ${formatoDinero(-r.diferencia)}`}</b>
          <span className="cifras-r"><span><small>Contado</small>{formatoDinero(r.contado)}</span><span><small>Esperado</small>{formatoDinero(r.esperado)}</span></span>
        </span>
      </div>
      <div className="acciones"><button type="button" className="bt" onClick={cerrar}>Listo<span className="fl" aria-hidden="true"><Icono n="palomita" /></span></button></div>
    </Modal>
  );
}

export function CajaModal({ inicial, turno, limiteDiferencia, categorias, evidencias = false, egresos = false, configurar = false, abierta = false, titular = false, duena: duenaFuera, enCobro = false, pendientes = [], mover = true, equipo, egreso }: { /** Para registrar un egreso (transferencia o tarjeta) aquí mismo, sin salir de la página. */ egreso?: { hoy: string; categorias: { id: string; nombre: string; activo: boolean }[]; opciones: OpcionesEgreso }; /** Comisiones pendientes del equipo, para registrar que ya se pagaron (de la caja o por transferencia). */ equipo?: { personas: PendientePersona[]; abierta: boolean; efectivo: number }; /** Lo registrado con la caja cerrada que se suma al abrirla. */ pendientes?: PendienteVista[]; /** Puede registrar gastos y entradas (con la caja cerrada quedan pendientes). */ mover?: boolean; /** La caja sí está abierta, pero los movimientos de esta persona se registran en Cobro. */ enCobro?: boolean; /** Lo pendiente de la dueña cuando no se tienen los datos del turno (Movimientos, o la caja cerrada). */ duena?: Turno["duena"]; /** Titular: puede sacar efectivo sin gastarlo ("Me llevo efectivo"). */ titular?: boolean; inicial: Vista | null; turno: Turno | null; limiteDiferencia: number; categorias: string[]; evidencias?: boolean; /** Puede registrar egresos en Movimientos. */ egresos?: boolean; /** Puede editar las categorías de gasto. */ configurar?: boolean; /** Fuera de Cobro: hay caja abierta aunque no se tengan sus datos (solo para movimientos, no para el corte). */ abierta?: boolean }) {
  const [vista, setVista] = useState<Vista | null>(inicial);
  const [eMov, accMov, guardandoMov] = useActionState<EstadoCaja, FormData>(registrarMovimiento, {});
  const [eGasto, accGasto, guardandoGasto] = useActionState<EstadoCaja, FormData>(registrarGasto, {});
  const [eDep, accDep, guardandoDep] = useActionState<EstadoCaja, FormData>(registrarDeposito, {});
  const [eCerrar, accCerrar, cerrando] = useActionState<EstadoCaja, FormData>(cerrarCaja, {});
  const [eQuitar, accQuitar, quitando] = useActionState<EstadoCaja, FormData>(quitarPendiente, {});
  // Un doble toque no manda el formulario dos veces.
  const unMov = useUnEnvio(guardandoMov), unGasto = useUnEnvio(guardandoGasto), unDep = useUnEnvio(guardandoDep), unQuitar = useUnEnvio(quitando);
  const [concepto, setConcepto] = useState("");
  const [categoria, setCategoria] = useState("");
  const [gasto, setGasto] = useState("");
  // Al elegir una categoría se llena "En qué se gastó" con su nombre, salvo que la persona ya haya escrito algo propio.
  const elegirCategoria = (c: string) => { setCategoria(c); setGasto((g) => (g === "" || categorias.includes(g) ? c : g)); };
  const [contado, setContado] = useState("");
  const [resumen, setResumen] = useState<ResumenCorte | null>(null);
  const [persona, setPersona] = useState<PendientePersona | null>(null);
  const router = useRouter();
  // Al abrir el corte o Movimientos (y al volver a la pestaña con la ventana abierta) se traen los datos al día:
  // si alguien registró algo desde otro dispositivo (por ejemplo un depósito), aquí ya se toma en cuenta.
  useEffect(() => {
    if (!vista) return;
    router.refresh();
    const ver = () => { if (document.visibilityState === "visible") router.refresh(); };
    document.addEventListener("visibilitychange", ver);
    return () => document.removeEventListener("visibilitychange", ver);
  }, [vista, router]);

  useEffect(() => {
    const f = (e: Event) => setVista((e as CustomEvent).detail as Vista);
    window.addEventListener("crabs:caja", f);
    // Un enlace a "Movimientos" hacia esta misma página no recarga nada: se abre la ventana aquí.
    const clic = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a[href*='caja=movimiento'], a[href*='caja=retiro']") as HTMLAnchorElement | null;
      if (!a || new URL(a.href, location.href).pathname !== location.pathname) return;
      e.preventDefault();
      setVista("movimiento");
    };
    document.addEventListener("click", clic);
    return () => { window.removeEventListener("crabs:caja", f); document.removeEventListener("click", clic); };
  }, []);
  // Al guardar se cierra la ventana y abajo aparece un aviso de que quedó guardado.
  useEffect(() => { if (eMov.ok) { setVista(null); setConcepto(""); avisarGuardado(eMov.mensaje); } }, [eMov.n, eMov.ok, eMov.mensaje]);
  useEffect(() => { if (eGasto.ok) { setVista(null); setGasto(""); setCategoria(""); avisarGuardado(eGasto.mensaje); } }, [eGasto.n, eGasto.ok, eGasto.mensaje]);
  useEffect(() => { if (eDep.ok) { setVista(null); avisarGuardado(eDep.mensaje); } }, [eDep.n, eDep.ok, eDep.mensaje]);
  useEffect(() => { if (eQuitar.ok) avisarGuardado(eQuitar.mensaje); }, [eQuitar.n, eQuitar.ok, eQuitar.mensaje]);
  useEffect(() => { if (eCerrar.ok && eCerrar.resumen) { setResumen(eCerrar.resumen); setVista(null); setContado(""); } }, [eCerrar.n, eCerrar.ok, eCerrar.resumen]);

  const cerrar = () => { setVista(null); setGasto(""); setCategoria(""); setPersona(null); };
  const hayEquipo = (equipo?.personas.length ?? 0) > 0;
  if (resumen) return <Resumen r={resumen} cerrar={() => setResumen(null)} />;
  if (!vista) return null;
  // Con la caja cerrada no hay dónde registrar el movimiento: se dice en lugar de no hacer nada.
  // Si hay algo pendiente de depositar a la dueña, sí se puede registrar el depósito (no toca la caja).
  if (!turno && !abierta && vista !== "corte" && !mover && !((duenaFuera?.saldo ?? 0) > 0) && !hayEquipo && !egresos) return (
    <Modal abierto cerrar={cerrar} etiqueta="Caja" titulo="La caja está cerrada">
      <div className="pila">
        <p className="muted" style={{ margin: 0 }}>Para sacar o poner dinero, o pagar algo con la caja, primero hay que abrirla en Cobro. Lo que se paga por transferencia o tarjeta se registra como egreso.</p>
        <div className="acciones"><button type="button" className="bt" onClick={cerrar}>Entendido</button></div>
      </div>
    </Modal>
  );
  const duena = turno?.duena ?? duenaFuera;
  // Lo del negocio de la caja que sigue abierta: se puede depositar ya (sale de la caja) o queda pendiente al cerrar.
  const vanHoy = turno?.leToca ?? 0;
  const deCaja = turno?.depositoCaja ?? 0;
  // Con la caja cerrada solo se puede registrar el depósito a la dueña (no toca la caja).
  const cerrada = !turno && !abierta && !enCobro;
  // Con la caja cerrada, lo que se registra se guarda como pendiente y se suma cuando alguien la abra.
  const comoPendiente = cerrada && mover;
  if (!turno && !((abierta || comoPendiente || (duena?.saldo ?? 0) > 0 || hayEquipo || egresos) && vista !== "corte")) return null;
  const notaCerrada = comoPendiente ? <p className="ayuda-txt" style={{ margin: 0 }}>La caja está cerrada: se guarda y se suma cuando alguien la abra.</p> : null;

  // Sacar efectivo sin gastarlo solo lo hace Titular; a los demás un enlace viejo de "retiro" les abre las opciones.
  const vistaReal: Vista = vista === "retiro" && !titular ? "movimiento" : vista;
  // Una sola puerta: la persona dice qué pasó y la app sabe cómo guardarlo.
  const atras = <button type="button" className="mov-atras" onClick={() => setVista("movimiento")}><Icono n="izquierda" />Elegir otra cosa</button>;
  if (vistaReal === "movimiento") {
    // Lo demás que sale de la caja (lo del equipo y lo de la dueña) se saca en el corte.
    const enCaja = !(enCobro || (cerrada && !mover));
    const ops: [Vista, string, string, string][] = [
      ...(enCaja ? [["gasto", "etiqueta", "Pagué algo con dinero de la caja", "Agua, limpieza, productos. Cuenta como gasto."] as [Vista, string, string, string]] : []),
      // No sale de la caja: se registra como egreso en Movimientos.
      ...(egresos ? [["egreso", "tarjeta", "Pagué algo con transferencia o tarjeta", "No salió de la caja. Se guarda como egreso en Movimientos."] as [Vista, string, string, string]] : []),
      ...(enCaja ? [["entrada", "entrada", "Puse más fondo en la caja", "Para tener cambio. No cuenta como venta."] as [Vista, string, string, string]] : []),
      // Siempre se ve, para que nadie piense que desapareció: si no hay nada pendiente, se dice y no se puede abrir.
      ...(duena ? [["deposito", "enviar", "Deposité al negocio", `${duena.saldo > 0 ? `Pendiente de depositar ${formatoDinero(duena.saldo)}, ${duena.desde}.` : vanHoy > 0 ? "" : "No hay nada pendiente de depositar."}${vanHoy > 0 ? `${duena.saldo > 0 ? " " : ""}${enVivo(vanHoy, deCaja > 0)}` : ""}`] as [Vista, string, string, string]] : []),
      // Pagos al equipo: de la caja o por transferencia desde la cuenta. Siempre se ve; sin nada pendiente, apagada y lo dice.
      ...(equipo ? [["equipo", "persona", "Le pagué a alguien del equipo", hayEquipo ? `Comisiones pendientes, ${formatoDinero(equipo.personas.reduce((a, x) => a + x.partes.reduce((b, y) => b + y.monto, 0), 0))}. De la caja o por transferencia.` : "No hay comisiones pendientes."] as [Vista, string, string, string]] : []),
      ...(titular && !enCobro && (!cerrada || mover) ? [["retiro", "salida", "Me llevé efectivo de la caja", "Lo tomé yo o alguien de mi parte. Se descuenta de lo del negocio."] as [Vista, string, string, string]] : []),
    ];
    return (
      <Modal abierto cerrar={cerrar} etiqueta="Caja" titulo="¿Qué pasó con el dinero?">
        <div className="mov-ops">
          {ops.map(([v, ic, t, d]) => (
            <button type="button" key={v} className="mov-op" disabled={(v === "deposito" && !((duena?.saldo ?? 0) + deCaja > 0)) || (v === "equipo" && !hayEquipo)} onClick={() => { if (v === "egreso" && !egreso) { window.location.assign("/analitica/finanzas?egreso=transferencia"); return; } if (v !== "gasto") setConcepto(""); setVista(v); }}>
              <span className="mov-ic"><Icono n={ic} /></span><span><b>{t}</b><small>{d}</small></span><Icono n="derecha" />
            </button>
          ))}
        </div>
        {enCobro && <p className="ayuda-txt" style={{ margin: "12px 0 0" }}>Para pagar un gasto o poner dinero, usa Movimientos en Cobro.</p>}
        {cerrada && <p className="ayuda-txt" style={{ margin: "12px 0 0" }}>{mover ? "La caja está cerrada. Lo que registres se guarda y se suma cuando alguien la abra." : "La caja está cerrada. Para pagar un gasto o poner dinero, primero hay que abrirla en Cobro."}</p>}
        {cerrada && pendientes.length > 0 && (
          <div className="mov-pend">
            <span className="lab">Se suman al abrir la caja</span>
            {pendientes.map((x) => (
              <form key={x.id} action={accQuitar} onSubmit={unQuitar} className="mov-pend-r">
                <input type="hidden" name="id" value={x.id} />
                <span><b>{x.titulo}</b><small>{x.hora}</small></span>
                <span className="num">{x.monto < 0 ? "−" : "+"}{formatoDinero(Math.abs(x.monto))}</span>
                {/* Un pago al equipo se anula desde Equipo, para que su comisión vuelva a quedar pendiente. */}
                {mover && !/^Pago de comisiones a /.test(x.titulo) && <button className="enlace" disabled={quitando}>Quitar</button>}
              </form>
            ))}
            {eQuitar.error && <p className="aviso error">{eQuitar.error}</p>}
          </div>
        )}
      </Modal>
    );
  }

  if (vistaReal === "retiro") {
    return (
      <Modal abierto cerrar={cerrar} etiqueta="Movimientos" titulo="Me llevé efectivo de la caja">
        <form action={accMov} onSubmit={unMov} className="pila">
          <input type="hidden" name="tipo" value="retiro" />
          {atras}
          {notaCerrada}
          <label className="campo"><span>¿Cuánto?</span><input className="input grande" name="monto" inputMode="decimal" placeholder="$0" required autoFocus aria-label="Monto" /></label>
          <label className="campo"><span>¿Quién lo recoge?</span><input className="input" name="quien" maxLength={80} placeholder="Si lo recoges tú, déjalo en blanco" aria-label="Quién lo recoge" /></label>
          <p className="ayuda-txt" style={{ margin: 0 }}>Se descuenta de lo del negocio de hoy. Si es más, se toma del fondo y el corte lo dice.</p>
          {eMov.error && <p className="aviso error">{eMov.error}</p>}
          <div className="acciones"><button className="bt" disabled={guardandoMov}>{guardandoMov ? "Guardando…" : "Guardar"}<Fl /></button></div>
        </form>
      </Modal>
    );
  }

  // Pagué algo con transferencia o tarjeta: el mismo formulario de egreso de Movimientos, aquí mismo.
  if (vistaReal === "egreso" && egreso) return <NuevoEgreso hoy={egreso.hoy} categorias={egreso.categorias} opciones={egreso.opciones} sinIntro cerrar={cerrar} otro={() => setVista("egreso")} />;
  if (vistaReal === "equipo" && equipo && hayEquipo) {
    const una = equipo.personas.length === 1 ? equipo.personas[0] : persona;
    return (
      <Modal abierto cerrar={cerrar} etiqueta="Pago al equipo" titulo={una ? una.nombre : "¿A quién le pagaste?"}>
        <div className="pila">
          {(!una || equipo.personas.length === 1) && atras}
          <PagoEquipo personas={equipo.personas} cajaAbierta={equipo.abierta} efectivo={equipo.efectivo} negocio={duena?.saldo ?? 0} cerrar={cerrar} elegida={persona} elegir={setPersona} />
        </div>
      </Modal>
    );
  }
  if (vistaReal === "deposito" && duena && duena.saldo + deCaja > 0) {
    return (
      <Modal abierto cerrar={cerrar} etiqueta="Movimientos" titulo="Deposité al negocio">
        <Deposito duena={duena} vanHoy={vanHoy} deCaja={deCaja} accion={accDep} unEnvio={unDep} guardando={guardandoDep} error={eDep.error} atras={atras} />
      </Modal>
    );
  }

  if (vistaReal === "entrada") {
    const sugeridos = ["Más cambio", "Reposición del fondo"];
    return (
      <Modal abierto cerrar={cerrar} etiqueta="Caja" titulo="Puse más fondo en la caja">
        <form action={accMov} onSubmit={unMov} className="pila">
          <input type="hidden" name="tipo" value="entrada" />
          {atras}
          {notaCerrada}
          <p className="ayuda-txt" style={{ margin: 0 }}>No es una venta. La caja tendrá más dinero y el corte lo toma en cuenta.</p>
          <input className="input grande" name="monto" inputMode="decimal" placeholder="$0" required autoFocus aria-label="Monto" />
          <div className="pila-chica">
            <div className="billetes">{sugeridos.map((x) => <button type="button" key={x} className={concepto === x ? "on" : ""} onClick={() => setConcepto(x)}>{x}</button>)}</div>
            <input className="input" name="concepto" value={concepto} onChange={(e) => setConcepto(e.target.value)} placeholder="¿Para qué?" required aria-label="Motivo" />
          </div>
          {eMov.error && <p className="aviso error">{eMov.error}</p>}
          <div className="acciones"><button className="bt" disabled={guardandoMov}>{guardandoMov ? "Guardando…" : "Guardar"}<Fl /></button></div>
        </form>
      </Modal>
    );
  }

  if (vistaReal === "gasto") {
    return (
      <Modal abierto cerrar={cerrar} etiqueta="Caja" titulo="Pagué algo con dinero de la caja">
        <form action={accGasto} onSubmit={unGasto} className="pila">
          {atras}
          {notaCerrada}
          <input type="hidden" name="categoria" value={categoria || (categorias.length ? "" : "Otros")} />
          {/* Primero qué se pagó (sin nada marcado de entrada), luego cuánto; el detalle es opcional. */}
          {categorias.length > 0 && <span className="lab gst-lab">¿Qué pagaste?</span>}
          <div className="billetes">{categorias.map((c) => <button type="button" key={c} className={categoria === c ? "on" : ""} onClick={() => elegirCategoria(c)}>{c}</button>)}
</div>
          {configurar && <a className="cat-conf" href="/ajustes/cobro"><Icono n="ajustes" />Editar categorías</a>}
          <span className="lab gst-lab">¿Cuánto?</span>
          <input className="input grande" name="monto" inputMode="decimal" placeholder="$0" required aria-label="Monto" />
          <input className="input" name="concepto" value={gasto === categoria ? "" : gasto} onChange={(e) => setGasto(e.target.value)} placeholder="Detalle, opcional. Ejemplo: garrafón" aria-label="Detalle" />
          <p className="ayuda-txt" style={{ margin: 0 }}>Es un gasto del negocio. La caja tendrá menos dinero y el corte lo toma en cuenta.</p>
          {eGasto.error && <p className="aviso error">{eGasto.error}</p>}
          <div className="acciones"><button className="bt" disabled={guardandoGasto || (categorias.length > 0 && !categoria)}>{guardandoGasto ? "Guardando…" : "Guardar"}<Fl /></button></div>
        </form>
      </Modal>
    );
  }

  if (!turno) return null;
  return <CortePasos turno={turno} accion={accCerrar} cerrando={cerrando} error={eCerrar.error} contado={contado} setContado={setContado} limiteDiferencia={limiteDiferencia} evidencias={evidencias} cerrar={cerrar} />;
}

const EN_LINEA = ["Pago con QR", "Anticipo en línea", "Pago en línea"];
const iconoDe = (m: string) => (m === "Efectivo" ? "efectivo" : EN_LINEA.includes(m) ? "cuadros" : /transfer/i.test(m) ? "enviar" : "tarjeta");

const MES_CORTO: Record<string, string> = { enero: "ene", febrero: "feb", marzo: "mar", abril: "abr", mayo: "may", junio: "jun", julio: "jul", agosto: "ago", septiembre: "sep", octubre: "oct", noviembre: "nov", diciembre: "dic" };
/** "del 10 de noviembre al 15 de noviembre" pasa a "del 10 al 15 nov", para que quepa en el renglón. */
const fechasCortas = (t: string) => t.replace(/ de ([a-záéíóú]+)/gi, (_, m: string) => ` ${MES_CORTO[m.toLowerCase()] ?? m}`).replace(/(\d+) (\w+) al (\d+) \2\b/, "$1 al $3 $2");

/** Un renglón de la cuenta de corridito: signo, concepto (con nota abajo) y monto. */
function Rg({ s, t, sub, v, cls = "", children }: { s?: string; t: React.ReactNode; sub?: React.ReactNode; v: React.ReactNode; cls?: string; children?: React.ReactNode }) {
  return (
    <div className={`ct-r ${cls}`}>
      <span className="ct-t">{t}{sub ? <small>{sub}</small> : null}{children}</span>
      <span className="ct-v num">{s === "-" ? "−" : s === "+" ? "+" : ""}{v}</span>
    </div>
  );
}

/**
 * Corte de caja de corridito: 1) lo que hay en la caja, 2) se saca lo de cada quien, 3) se cuenta lo que quedó.
 * Si el efectivo no alcanza, se da lo que haya y el resto queda para el próximo corte (o por transferencia).
 * Todo vive en un solo formulario; los pasos solo muestran u ocultan su parte.
 */
function CortePasos({ turno, accion, cerrando, error, contado, setContado, limiteDiferencia, evidencias, cerrar }: {
  turno: Turno; accion: (d: FormData) => void; cerrando: boolean; error?: string; contado: string; setContado: (v: string) => void;
  limiteDiferencia: number; evidencias: boolean; cerrar: () => void;
}) {
  const m = turno.m;
  const anulados = turno.pagosAnulados ?? 0;
  const det = turno.detalle ?? { gastos: [], sacado: [], puesto: [] };
  const grupos = turno.otros.filter((o) => o.total > 0).map((o) => ({ metodo: o.metodo, total: o.total, ventas: o.ventas, icono: iconoDe(o.metodo), enLinea: EN_LINEA.includes(o.metodo) }));
  const conComprobantes = evidencias && grupos.length > 0;
  const entregas = turno.entregas ?? [];
  const propinasEq = turno.propinasEquipo ?? [];
  // Las propinas en efectivo van aparte: se apartan antes de hacer cuentas y no se reparten de la caja.
  const propAparte = propinasEq.reduce((a, p) => a + p.efectivo, 0);
  const propOtras = Math.max(0, m.propinasEfectivo - propAparte);
  const enCaja = turno.esperado - propAparte;
  const pagosAntes = Math.max(0, (turno.pagosEquipo ?? 0) - anulados);
  const sacado = det.sacado.reduce((a, x) => a + x.monto, 0);
  const propYa = Math.max(0, m.retiros - (turno.pagosEquipo ?? 0) - sacado - (turno.depositoAnulado ?? 0));
  // A quién se le da hoy: su comisión (más propinas con tarjeta, que salen de la caja). Primero lo atrasado, luego lo más grande.
  const gente = [...new Set([...entregas.map((e) => e.id), ...propinasEq.filter((p) => p.otro > 0).map((p) => p.id)])].map((id) => {
    const e = entregas.find((x) => x.id === id), p = propinasEq.find((x) => x.id === id);
    const comision = e?.monto ?? 0, otro = p?.otro ?? 0;
    return { id, nombre: (e ?? p)!.nombre.split(" ")[0], comision, otro, total: comision + otro, detalle: e?.detalle ?? "", atrasado: !!e && e.detalle !== "de hoy" };
  }).sort((a, b) => Number(b.atrasado) - Number(a.atrasado) || b.total - a.total);
  const fondo = m.fondoInicial;
  const paraRepartir = Math.max(0, enCaja - fondo);
  const [resto, setResto] = useState<Record<string, "manana" | "transferencia">>({});
  // Cómo se le paga hoy a cada quien: de la caja (lo que alcance) o, si se decide así, todo en el próximo corte o por transferencia.
  const [modo, setModo] = useState<Record<string, "caja" | "manana" | "transferencia">>({});
  const [dados, setDados] = useState<Record<string, boolean>>({});
  const [cambiando, setCambiando] = useState<string | null>(null);
  const [origen, setOrigen] = useState<string | null>(null);
  // Cómo se le da a cada quien su propina con tarjeta: se pregunta, no se decide sola.
  const [propForma, setPropForma] = useState<Record<string, "caja" | "transferencia">>({});
  let queda = paraRepartir;
  const reparto = gente.map((x) => {
    // La propina con tarjeta se le da como la persona elija: en efectivo de la caja o por transferencia. La comisión, si se paga de la caja hoy.
    const deCajaHoy = (modo[x.id] ?? "caja") === "caja" || x.comision === 0;
    const propCaja = propForma[x.id] === "transferencia" ? 0 : x.otro;
    const ef = Math.min((deCajaHoy ? x.comision : 0) + propCaja, queda); queda -= ef;
    return { ...x, ef, falta: x.comision + propCaja - ef, propTransf: x.otro - propCaja, propDeCaja: Math.min(propCaja, ef) };
  });
  const saleDeCaja = reparto.reduce((a, x) => a + x.ef, 0);
  // Lo del negocio se descuenta solo al contar: sale de la caja lo que le toca (lo que alcance arriba del fondo) y se acumula para la dueña.
  // Si no alcanza, lo demás se le sigue debiendo. El depósito se registra aparte, en Movimientos.
  // Las propinas con tarjeta que se dan con efectivo de la caja ya le llegaron a la dueña al banco: se restan de lo que le toca.
  const propDeCaja = reparto.reduce((a, x) => a + x.propDeCaja, 0);
  const leToca = Math.max(0, (turno.leToca ?? 0) - propDeCaja);
  const negocio = Math.min(leToca, Math.max(0, queda));
  const seDebe = leToca - negocio;
  const esperado = enCaja - saleDeCaja - negocio;
  const deuda = (turno.duena?.saldo ?? 0) + leToca;
  const gruposComp: GrupoEvidencia[] = conComprobantes ? grupos : [];
  const hayComprobantes = gruposComp.length > 0;
  const nombres = ["caja", ...(reparto.length ? ["reparte"] : []), "cuenta", ...(hayComprobantes ? ["comprobantes"] : [])];
  const titulos: Record<string, string> = { caja: "Lo que hay en la caja", reparte: turno.verTodo ? "Saca lo de cada quien" : "Saca lo que te toca", comprobantes: "Comprobantes", cuenta: "Cuenta lo que quedó" };
  const botones: Record<string, string> = { reparte: "Repartir", comprobantes: "Comprobantes", cuenta: "Contar" };
  const pasos = nombres.length;
  const [paso, setPaso] = useState(1);
  const [faltan, setFaltan] = useState(() => gruposComp.filter((g) => !g.enLinea && g.total > 0).length);
  const [archivos, setArchivos] = useState(0);
  const c = leerPesos(contado);
  const dif = c === null ? null : c - esperado;
  const nombre = nombres[paso - 1];
  const esCierre = paso === pasos;
  const fueraCaja = grupos.filter((g) => !EN_LINEA.includes(g.metodo));
  const conDif = dif !== null && dif !== 0;
  // En el paso de contar no se avanza sin escribir cuánto se contó.
  // Antes de seguir, se elige cómo se le da a cada quien su propina con tarjeta.
  const faltaPropina = reparto.some((x) => x.otro > 0 && !propForma[x.id]);
  const puedeSeguir = (nombre !== "cuenta" || c !== null) && !(nombre === "reparte" && faltaPropina);
  return (
    <Modal abierto cerrar={cerrar} etiqueta={`Corte de caja, paso ${paso} de ${pasos}`} titulo={titulos[nombre]}>
      {/* Enter en un paso intermedio avanza al siguiente en lugar de cerrar la caja. */}
      <form className="pila ck ct" onSubmit={(e) => {
        e.preventDefault();
        if (!esCierre) { if (puedeSeguir) setPaso(paso + 1); return; }
        const datos = new FormData(e.currentTarget);
        startTransition(() => accion(datos));
      }}>
        <div className="ck-pasos" aria-hidden="true">{Array.from({ length: pasos }, (_, i) => <i key={i} className={i < paso ? "on" : ""} />)}</div>
        {reparto.map((x) => (
          <span key={`h${x.id}`} hidden>
            <input type="hidden" name={`efectivo:${x.id}`} value={x.ef} />
            <input type="hidden" name={`entrega:${x.id}`} value={(modo[x.id] ?? "caja") !== "caja" ? modo[x.id] : resto[x.id] ?? "manana"} />
            <input type="hidden" name={`propina:${x.id}`} value={propForma[x.id] === "transferencia" ? "transferencia" : "caja"} />
          </span>
        ))}

        <div className="pila-chica" hidden={nombre !== "caja"}>
          <p className="ct-ins">Esto debe haber en la caja ahora.<small className="ct-ins-sub">Se abrió {turno.abrioDia ? `el ${turno.abrioDia}` : turno.deOtroDia ? `el ${turno.dia}` : "hoy"} a las {turno.desde}.</small></p>
          <div className="ct-hoja">
            <Rg t="Fondo con el que abrió" sub={turno.contadoAlAbrir !== undefined ? `Al abrir se contaron ${formatoDinero(turno.contadoAlAbrir)}, ya con lo que pasó con la caja cerrada` : undefined} v={formatoDinero(m.fondoInicial)} />
            <Rg s="+" t="Cobrado en efectivo" sub={`${turno.ventasEfectivo ?? 0} ${(turno.ventasEfectivo ?? 0) === 1 ? "venta" : "ventas"}`} v={formatoDinero(m.cobrosEfectivo)} />
            {det.puesto.map((x, k) => <Rg key={`p${k}`} s="+" t={x.concepto} sub="Dinero que se puso" v={formatoDinero(x.monto)} />)}
            {propOtras > 0 && <Rg s="+" t="Propinas de otras personas" sub="Siguen en la caja" v={formatoDinero(propOtras)} />}
            {det.gastos.map((x, k) => <Rg key={`g${k}`} s="-" t={x.concepto} sub="Gasto de caja" v={formatoDinero(x.monto)} />)}
            {pagosAntes > 0 && <Rg s="-" t="Pagos al equipo" sub="Ya entregados hoy" v={formatoDinero(pagosAntes)} />}
            {det.sacado.map((x, k) => <Rg key={`s${k}`} s="-" t={x.concepto} sub={esLlevoDuena(x.concepto) ? "Cuenta como lo del negocio" : "Dinero que se sacó"} v={formatoDinero(x.monto)} />)}
            {propYa > 0 && <Rg s="-" t="Propinas ya entregadas" v={formatoDinero(propYa)} />}
            {m.devolucionesEfectivo > 0 && <Rg s="-" t="Devoluciones en efectivo" v={formatoDinero(m.devolucionesEfectivo)} />}
            <Rg s="=" t="En la caja" v={formatoDinero(enCaja)} cls="tot" />
          </div>
          {(fueraCaja.length > 0 || propAparte > 0) && (
            <p className="ct-nota">
              {fueraCaja.length > 0 && <>{fueraCaja.map((g) => `${g.metodo} ${formatoDinero(g.total)}`).join(" y ")} no {fueraCaja.length === 1 ? "entra" : "entran"} a la caja. </>}
              {propAparte > 0 && <>Las propinas en efectivo, {formatoDinero(propAparte)}, van aparte.</>}
            </p>
          )}
          {(turno.sinCobrar ?? 0) > 0 && (
            <a className="ck-aviso" href="/citas?vista=lista"><Icono n="reloj" /><span><b>{turno.sinCobrar === 1 ? "Hay una cita atendida sin cobrar" : `Hay ${turno.sinCobrar} citas atendidas sin cobrar`}</b><small>Cóbralas antes de cerrar para que el corte cuadre.</small></span><Icono n="derecha" /></a>
          )}
        </div>

        {reparto.length > 0 && (
          <div className="pila-chica" hidden={nombre !== "reparte"}>
            <p className="ct-ins">Saca este dinero de la caja y entrégalo. Palomea al darlo.</p>
            <div className="ct-hoja">
              <Rg t="En la caja" v={formatoDinero(enCaja)} />
              {fondo > 0 && <Rg s="-" t="Fondo para mañana" sub="Se queda en la caja" v={formatoDinero(Math.min(fondo, enCaja))} />}
              <Rg s="=" t="Para repartir" v={formatoDinero(paraRepartir)} cls="tot" />
              {reparto.map((x) => {
                const md = modo[x.id] ?? "caja";
                const r = md !== "caja" ? md : resto[x.id] ?? "manana";
                const quePaga = [x.comision ? (x.detalle === "de hoy" ? "Comisión de hoy" : `Comisión ${fechasCortas(x.detalle)}`) : "", x.otro ? `propinas con tarjeta ${formatoDinero(x.otro)}` : ""].filter(Boolean).join(" y ").replace(/^p/, "P");
                // "caja": lo que alcance y lo demás en el próximo corte; "cajaTransf": lo que alcance y lo demás por transferencia.
                const sel = md === "caja" ? (r === "transferencia" ? "cajaTransf" : "caja") : md;
                const elegir = (k: "caja" | "cajaTransf" | "manana" | "transferencia") => {
                  setModo((v) => ({ ...v, [x.id]: k === "cajaTransf" ? "caja" : k }));
                  setResto((v) => ({ ...v, [x.id]: k === "cajaTransf" || k === "transferencia" ? "transferencia" : "manana" }));
                  setCambiando(null);
                };
                const falta = md === "caja" && x.falta > 0;
                const ops: [typeof sel, string, string][] = [
                  ["caja", "De la caja", falta ? `Lo que alcanza hoy, ${formatoDinero(x.ef)}; lo demás en el próximo corte` : "Se le da hoy en efectivo"],
                  ...(falta ? [["cajaTransf", "De la caja y lo demás por transferencia", `Hoy ${formatoDinero(x.ef)}; ${formatoDinero(x.falta)} por transferencia`] as [typeof sel, string, string]] : []),
                  ["manana", "Todo en el próximo corte", "Se le da en efectivo en el siguiente cierre"],
                  // Sin "Todo por transferencia": si hay efectivo se paga de la caja; por transferencia solo va lo que no alcance,
                  // así no se queda en la caja dinero que ya se pagó desde el banco.
                ];
                return (
                  <div key={x.id} className={`ct-per ${x.ef === 0 ? "nada" : ""}`}>
                    <Rg s={x.ef > 0 ? "-" : undefined} v={formatoDinero(x.ef)} t={
                      <label className="ct-chk">
                        <input type="checkbox" checked={!!dados[x.id]} disabled={x.ef === 0} onChange={(e) => setDados((d) => ({ ...d, [x.id]: e.target.checked }))} />
                        <span>{x.nombre}</span>
                      </label>
                    } sub={<span className="ct-dale">{x.ef > 0 ? `Dale ${formatoDinero(x.ef)} de la caja` : md === "manana" ? "Se le da en el próximo corte" : "Hoy no alcanza el efectivo"}</span>}>
                      {/* Una sola cosa por persona: cuánto sacar. Lo demás, en chico; de qué días es, al tocar "De dónde sale". */}
                      {x.falta > 0 && (
                        <small className="ct-falta">Quedan {formatoDinero(x.falta)} {x.comision === 0 || r === "transferencia" ? "por transferencia" : "para el próximo corte"}</small>
                      )}
                      <button type="button" className="ct-cambiar" aria-expanded={origen === x.id} onClick={() => setOrigen((v) => (v === x.id ? null : x.id))}><Icono n="ayuda" />De dónde sale</button>
                      {origen === x.id && <small className="ct-origen">{quePaga}{x.comision ? `: le tocan ${formatoDinero(x.comision)}` : ""}.</small>}
                      {x.otro > 0 && (
                        <div className="ct-prop">
                          <span>Le dejaron {formatoDinero(x.otro)} de propina con tarjeta. ¿Cómo se le da?</span>
                          <div className="pg-formas" role="radiogroup" aria-label={`Propina de ${x.nombre}`}>
                            {([["caja", "En efectivo de la caja"], ["transferencia", "Por transferencia"]] as const).map(([k, tx]) => (
                              <button type="button" key={k} role="radio" aria-checked={propForma[x.id] === k} className={propForma[x.id] === k ? "on" : ""} onClick={() => setPropForma((v) => ({ ...v, [x.id]: k }))}>{tx}</button>
                            ))}
                          </div>
                        </div>
                      )}
                      {x.comision > 0 && <button type="button" className="ct-cambiar" aria-expanded={cambiando === x.id} onClick={() => setCambiando((v) => (v === x.id ? null : x.id))}><Icono n="editar" />Cambiar cómo se le paga</button>}
                      {cambiando === x.id && (
                        <div className="ct-menu" role="radiogroup" aria-label={`Cómo se le paga a ${x.nombre}`}>
                          <span>¿Cómo se le paga a {x.nombre}?</span>
                          {ops.map(([k, t, d]) => (
                            <button type="button" key={k} role="radio" aria-checked={sel === k} className={sel === k ? "on" : ""} onClick={() => elegir(k)}>
                              <span><b>{t}</b><small>{d}</small></span>{sel === k && <Icono n="palomita" />}
                            </button>
                          ))}
                        </div>
                      )}
                    </Rg>
                  </div>
                );
              })}
              {leToca > 0 && <Rg s={negocio > 0 ? "-" : undefined} t="Negocio" sub={seDebe === 0 ? "Pendiente de depositar al negocio" : `Le tocan ${formatoDinero(leToca)}. Pendiente de depositar al negocio`} v={formatoDinero(negocio)} cls="ct-neg" />}
              {propAparte > 0 && <Rg t="Propinas en efectivo" sub={`Aparte de la caja: ${propinasEq.filter((p) => p.efectivo > 0).map((p) => `${p.nombre.split(" ")[0]} ${formatoDinero(p.efectivo)}`).join(", ")}`} v={formatoDinero(propAparte)} cls="mu" />}
            </div>
          </div>
        )}

        <div className="pila-chica" hidden={nombre !== "cuenta"}>
          <p className="ct-ins">Cuenta el efectivo que quedó en la caja.</p>
          <div className="ct-hoja">
            <Rg t="En la caja" v={formatoDinero(enCaja)} />
            {reparto.filter((x) => x.ef > 0).map((x) => <Rg key={`c${x.id}`} s="-" t={x.nombre} v={formatoDinero(x.ef)} />)}
            {leToca > 0 && <Rg s={negocio > 0 ? "-" : undefined} t="Negocio" sub={seDebe === 0 ? "Pendiente de depositar al negocio" : `Le tocan ${formatoDinero(leToca)}. Pendiente de depositar al negocio`} v={formatoDinero(negocio)} />}
            <Rg s="=" t="Debe quedar" sub={esperado === fondo ? "El fondo para mañana" : esperado > fondo ? `El fondo y ${formatoDinero(esperado - fondo)} que se quedan en la caja` : undefined} v={formatoDinero(esperado)} cls="tot" />
          </div>
          {deuda > 0 && <p className="ct-duena"><i aria-hidden="true" />Con este corte, quedan pendientes de depositar al negocio <b>{formatoDinero(deuda)}</b>{turno.duena?.saldo ? `, ${turno.duena.desde}` : ""}. Cuando se deposite, se registra en Movimientos.</p>}
          <label className="campo">
            <span>¿Cuánto contaste?</span>
            <input className="input grande" name="contado" inputMode="decimal" placeholder="$0" autoComplete="off" value={contado} onChange={(e) => setContado(e.target.value)} required />
          </label>
          {dif !== null && <span className={`conteo-l ${dif === 0 ? "ok" : "dif"}`}><Icono n={dif === 0 ? "palomita" : "reloj"} />{dif === 0 ? "Cuadra" : dif > 0 ? `Sobran ${formatoDinero(dif)}` : `Faltan ${formatoDinero(-dif)}`}</span>}
          {conDif && (
            <label className="campo">
              <span>¿Qué pasó?</span>
              <textarea className="input" name="notas" placeholder={Math.abs(dif!) > limiteDiferencia ? "Hay diferencia. Escribe qué pasó." : "Opcional"} />
            </label>
          )}
          {dif !== null && dif < 0 && <p className="ayuda-txt" style={{ margin: 0 }}>Si falta dinero, se decide después quién lo cubre.</p>}
        </div>

        {hayComprobantes && (
          <div className="pila-chica" hidden={nombre !== "comprobantes"}>
            <p className="ct-ins">Fotos o PDF de lo que no es efectivo.</p>
            <EvidenciasCorte grupos={gruposComp} obligatorio cambio={(f, n) => { setFaltan(f); setArchivos(n); }} dinero={formatoDinero} />
            {faltan > 0 ? <small className="ct-falta">Falta {faltan === 1 ? "un comprobante" : `${faltan} comprobantes`} para poder cerrar.</small>
              : archivos > 0 && <small className="muted">{archivos} {archivos === 1 ? "comprobante listo" : "comprobantes listos"}.</small>}
          </div>
        )}

        {nombre === "reparte" && faltaPropina && <small className="ct-falta">Elige cómo se le da la propina con tarjeta para seguir.</small>}
        {error && <p className="aviso error">{error}</p>}
        <div className="ck-acc">
          {paso > 1 ? <button type="button" className="ck-atras" aria-label="Anterior" onClick={() => setPaso(paso - 1)}><Icono n="regresar" /></button> : <span />}
          {esCierre
            ? <button key="cerrar" type="submit" className="bt" disabled={cerrando || c === null || (hayComprobantes && faltan > 0)}>{cerrando ? "Cerrando…" : "Cerrar corte"}<Fl /></button>
            : <button key="seguir" type="button" className="bt" disabled={!puedeSeguir} onClick={() => setPaso(paso + 1)}>{botones[nombres[paso]] ?? "Continuar"}<Fl /></button>}
        </div>
      </form>
    </Modal>
  );
}

/**
 * Depósito a la dueña de lo acumulado del negocio. Se ve qué cortes cubre, de lo más viejo a lo más nuevo;
 * si se deposita menos, lo demás sigue pendiente. El comprobante es opcional.
 */
/** "Con la caja abierta van $X del negocio. Se pueden depositar ya." */
const enVivo = (n: number, puede: boolean) => `Con la caja abierta van ${formatoDinero(n)} del negocio.${puede ? " Se pueden depositar ya." : " Se suman cuando se cierre la caja."}`;

/** Lo que cubre un monto de lo pendiente del negocio, de lo más viejo a lo más nuevo (al final, lo de la caja abierta), y lo que queda. */
function LoQueCubre({ duena, centavos, deCaja = 0 }: { duena: NonNullable<Turno["duena"]>; centavos: number; deCaja?: number }) {
  let resta = centavos;
  const cubre = duena.partes.map((p) => { const usa = Math.max(0, Math.min(p.monto, resta)); resta -= usa; return { ...p, usa }; });
  if (deCaja > 0) cubre.push({ texto: "Hoy, de la caja abierta", monto: deCaja, usa: Math.max(0, Math.min(deCaja, resta)) });
  return (
    <div className="campo"><span>Lo que cubre, de lo más viejo a lo más nuevo</span>
      <div className="ct-hoja dp-cubre">
        {cubre.map((p, i) => <div key={i} className={`ct-r ${p.usa === 0 ? "mu" : ""}`}><span className="ct-t">{p.texto}{p.usa > 0 && p.usa < p.monto ? <small>{formatoDinero(p.usa)} de {formatoDinero(p.monto)}</small> : null}</span><span className="ct-v num">{formatoDinero(p.usa || p.monto)}</span></div>)}
        <div className="ct-r mu"><span className="ct-t">Queda por depositar</span><span className="ct-v num">{formatoDinero(Math.max(0, duena.saldo + deCaja - centavos))}</span></div>
      </div>
    </div>
  );
}

/**
 * Depósito a la dueña de lo acumulado del negocio. Se ve qué cortes cubre, de lo más viejo a lo más nuevo;
 * si se deposita menos, lo demás sigue pendiente. El comprobante es opcional.
 * Con la caja abierta también se puede depositar lo que va del negocio en ella: esa parte sale de la caja en ese momento.
 */
function Deposito({ duena, vanHoy = 0, deCaja = 0, accion, unEnvio, guardando, error, atras }: { duena: NonNullable<Turno["duena"]>; vanHoy?: number; deCaja?: number; accion: (d: FormData) => void; unEnvio: (e: React.FormEvent) => void; guardando: boolean; error?: string; atras: React.ReactNode }) {
  // Empieza vacío: siempre se escribe lo que de verdad se depositó (pasó que se guardó todo lo pendiente cuando se depositó menos).
  const [monto, setMonto] = useState("");
  // Si se olvidó registrarlo el día que se hizo, se puede poner la fecha real (hasta 30 días atrás).
  const hoy = fechaLocal();
  const ayer = sumarDias(hoy, -1);
  const [fecha, setFecha] = useState(hoy);
  const [otroDia, setOtroDia] = useState(false);
  const [archivo, setArchivo] = useState<{ datos: string; nombre: string } | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const centavos = Math.round((Number(monto.replace(/[$,\s]/g, "")) || 0) * 100);
  const tope = duena.saldo + deCaja;
  const salen = Math.max(0, Math.min(deCaja, centavos - duena.saldo));
  // Lo que sale de la caja abierta es de hoy: no se le puede poner otra fecha.
  const soloHoy = salen > 0;
  const elegir = async (f?: File) => {
    if (!f) return;
    setLeyendo(true);
    try { setArchivo({ datos: await prepararArchivo(f), nombre: f.name }); } finally { setLeyendo(false); }
  };
  const pesos = (n: number) => String(n / 100);
  return (
    <form action={accion} onSubmit={unEnvio} className="pila">
      {atras}
      <label className="campo"><span>¿Cuánto depositaste?</span>
        <input className="input grande" name="monto" inputMode="decimal" placeholder="$0" value={monto} onChange={(e) => setMonto(e.target.value)} required autoFocus aria-label="Monto del depósito" />
      </label>
      <div className="billetes">
        {duena.saldo > 0 && <button type="button" onClick={() => setMonto(pesos(duena.saldo))}>{deCaja > 0 ? "Lo de cortes anteriores" : "Todo lo pendiente"}, {formatoDinero(duena.saldo)}</button>}
        {deCaja > 0 && <button type="button" onClick={() => setMonto(pesos(tope))}>{duena.saldo > 0 ? "Con lo de hoy" : "Todo lo de hoy"}, {formatoDinero(tope)}</button>}
      </div>
      <LoQueCubre duena={duena} centavos={centavos} deCaja={deCaja} />
      {vanHoy > deCaja && <p className="ayuda-txt" style={{ margin: 0 }}>Con la caja abierta van {formatoDinero(vanHoy)} del negocio, pero en efectivo hay {formatoDinero(deCaja)} para depositar ahora (las propinas no se tocan).</p>}
      {salen > 0 && <p className="ayuda-txt" style={{ margin: 0 }}>Salen {formatoDinero(salen)} de la caja. El corte ya lo toma en cuenta.</p>}
      {centavos > tope && <p className="aviso error">Se pueden depositar hasta {formatoDinero(tope)}.</p>}
      <div className="campo"><span>¿Cuándo lo depositaste?</span>
        <div className="billetes">
          <button type="button" className={soloHoy || (!otroDia && fecha === hoy) ? "on" : ""} onClick={() => { setOtroDia(false); setFecha(hoy); }}>Hoy</button>
          <button type="button" disabled={soloHoy} className={!soloHoy && !otroDia && fecha === ayer ? "on" : ""} onClick={() => { setOtroDia(false); setFecha(ayer); }}>Ayer</button>
          <button type="button" disabled={soloHoy} className={!soloHoy && otroDia ? "on" : ""} onClick={() => { setOtroDia(true); if (fecha === hoy || fecha === ayer) setFecha(sumarDias(hoy, -2)); }}>Otro día</button>
        </div>
        {soloHoy && <small className="muted">Lo de la caja abierta se deposita con fecha de hoy.</small>}
        {!soloHoy && otroDia && <input className="input" type="date" value={fecha} min={sumarDias(hoy, -30)} max={hoy} onChange={(e) => setFecha(e.target.value || hoy)} aria-label="Día del depósito" />}
      </div>
      <input type="hidden" name="fecha" value={soloHoy ? hoy : fecha} />
      <div className="campo"><span>Comprobante del depósito (opcional)</span>
        <div className="dp-arch">
          <label className="bt sec chico"><Icono n="camara" />Foto<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => elegir(e.target.files?.[0])} /></label>
          <label className="bt sec chico"><Icono n="clip" />Archivo<input type="file" accept="image/*,application/pdf" hidden onChange={(e) => elegir(e.target.files?.[0])} /></label>
          {archivo && <small className="muted">{archivo.nombre}</small>}
          {leyendo && <small className="muted">Preparando…</small>}
        </div>
      </div>
      <input type="hidden" name="comprobante" value={archivo?.datos ?? ""} />
      <input type="hidden" name="comprobanteNombre" value={archivo?.nombre ?? ""} />
      {error && <p className="aviso error">{error}</p>}
      <div className="acciones"><button className="bt" disabled={guardando || leyendo || centavos <= 0 || centavos > tope}>{guardando ? "Guardando…" : "Guardar depósito"}<Fl /></button></div>
    </form>
  );
}
