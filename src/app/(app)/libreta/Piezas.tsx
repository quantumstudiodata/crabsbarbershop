import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { Icono } from "@/components/Icono";
import { formatoDinero } from "@/lib/money";
import type { requerirSesion } from "@/lib/auth";
import { EntregarPendientes, RegistrarPago } from "../equipo/Pago";
import type { pendientesEquipo } from "./pendientes";

// Lo que comparten Semana, Mes, Año y Por barbero en Finanzas.

const $ = (c: number) => formatoDinero(c);
export const firma = (c: number) => (c < 0 ? `−${$(-c)}` : $(c));
export const lista = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}` : xs[0] ?? "");
export const corto = (n: string) => n.split(" ")[0];
/** Renglones del historial que caben en una página. */
export const POR_PAGINA = 14;

type Pendientes = Awaited<ReturnType<typeof pendientesEquipo>>;
type Sesion = Awaited<ReturnType<typeof requerirSesion>>;

/** Lo pendiente de hoy: lo que se le debe al equipo y la renta por cobrar. */
export function LoPendiente({ se, pe, regreso }: { se: Sesion; pe: Pendientes; regreso: string }) {
  const verEquipo = se.puede("ventas.ver_todas") || se.puede("equipo.pagar");
  const deben = pe.deben.filter((x) => x.debe > 0);
  const debenRenta = pe.rentas.filter((r) => r.deuda > 0);
  const hayEquipo = pe.deben.length > 0 || Object.keys(pe.modos).length > pe.rentas.length;
  if (!hayEquipo && !debenRenta.length) return null;
  const pagar = !pe.puedePagar ? null
    : pe.auto ? (pe.pendEntrega.length ? <EntregarPendientes personas={pe.pendEntrega} cajaAbierta={pe.caja.abierta} efectivo={pe.caja.efectivo} negocio={pe.negocio} texto="Pagar" clase="fs-bt" /> : null)
    : <RegistrarPago filas={pe.filas.filter((x) => !x.renta)} regreso={regreso} texto="Pagar" clase="fs-bt" />;
  return (
    <div className={`fs-pend ${hayEquipo && debenRenta.length ? "dos" : ""}`}>
      {hayEquipo && (
        <div>
          {deben.length
            ? <span className="fs-pend-t"><small>Se le debe hoy al equipo</small><span><b className="num">{$(pe.porPagar)}</b> de {lista(deben.map((x) => corto(x.nombre)))}</span></span>
            : <span className="fs-pend-t"><small>El equipo</small><span><b>Al corriente</b></span></span>}
          {deben.length > 0 && (pagar ?? (pe.auto ? <small className="fs-pend-n">Se paga solo en su fecha</small> : null))}
        </div>
      )}
      {debenRenta.length > 0 && (
        <div>
          <span className="fs-pend-t"><small>Renta por cobrar</small><span><b className="num">{$(pe.porCobrar)}</b> de {lista(debenRenta.map((r) => corto(r.nombre)))}</span></span>
          {verEquipo && <Link href="/equipo/rentas" className="fs-bt">Cobrar</Link>}
        </div>
      )}
    </div>
  );
}

/** La gráfica de la tarjeta (solo en computadora). */
export function GraficaQuedo({ titulo, puntos }: { titulo: string; puntos: { texto: string; v: number; conDatos?: boolean }[] }) {
  const W = 460, H = 104, vs = puntos.map((x) => x.v);
  if (vs.length < 2) return null;
  const lo = Math.min(0, ...vs), hi = Math.max(1, ...vs);
  const x = (i: number) => 24 + (i * (W - 48)) / (vs.length - 1);
  const y = (v: number) => 20 + ((hi - v) / (hi - lo || 1)) * (H - 34);
  const pts = vs.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const k = (v: number) => `${v < 0 ? "−" : ""}${Math.abs(v) >= 100000 ? `${(Math.abs(v) / 100000).toFixed(1)}k` : $(Math.abs(v))}`;
  const u = vs.length - 1;
  return (
    <div className="fs-graf" aria-hidden="true">
      <div className="entre"><span className="lab">{titulo}</span></div>
      <svg viewBox={`0 0 ${W} ${H}`}>
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} className="fs-g-cero" />
        <polygon points={`${x(0)},${y(0)} ${pts} ${x(u)},${y(0)}`} className="fs-g-area" />
        <polyline points={pts} className="fs-g-linea" />
        {vs.map((v, i) => <g key={i}><circle cx={x(i)} cy={y(v)} r={i === u ? 5 : 3.5} className={i === u ? "on" : ""} /><text x={x(i)} y={y(v) - 9} className={i === u ? "on" : ""}>{puntos[i].conDatos === false ? "" : k(v)}</text></g>)}
      </svg>
      <div className="fs-g-ejes">{puntos.map((w, i) => <span key={w.texto} className={i === u ? "on" : ""} style={{ left: `${(x(i) / W) * 100}%` }}>{w.texto}</span>)}</div>
    </div>
  );
}

type Destacados = { mejor: { id: string; nombre: string; vendido: number } | null; masServicios: { id: string; nombre: string; servicios: number } | null; ticket: number; ventas: number; servicios: number; top: { nombre: string; veces: number; monto: number } | null; diaTop: { fecha: string; servicios: number } | null };

/** Lo más destacado, los servicios y la renta de silla de esas fechas. */
export function LoDestacado({ d, servicios, rentas, rentaCobrada, verEquipo, nombreDia, elPeriodo, delPeriodo }: {
  d: Destacados; servicios: { nombre: string; veces: number; monto: number; quien: string }[]; rentas: Pendientes["rentas"]; rentaCobrada: number;
  verEquipo: boolean; nombreDia: (f: string) => string; /** "en la semana" */ elPeriodo: string; /** "de la semana" */ delPeriodo: string;
}) {
  const otroAtendioMas = d.masServicios && d.mejor && d.masServicios.id !== d.mejor.id;
  if (!d.mejor && !rentas.length) return null;
  const tiles: [string, string, string][] = d.mejor ? [
    ["Primer lugar en ventas", d.mejor.nombre, `${$(d.mejor.vendido)} ${elPeriodo}`],
    otroAtendioMas ? ["Más servicios atendidos", d.masServicios!.nombre, `${d.masServicios!.servicios} servicios`] : ["Ticket promedio", $(d.ticket), `${d.ventas} ${d.ventas === 1 ? "venta" : "ventas"} ${elPeriodo}`],
    ...(d.top ? [["Servicio más vendido", d.top.nombre, `${d.top.veces} ${d.top.veces === 1 ? "vez" : "veces"}, ${$(d.top.monto)}`] as [string, string, string]] : []),
    ...(d.diaTop ? [["Día con más trabajo", nombreDia(d.diaTop.fecha), `${d.diaTop.servicios} servicios`] as [string, string, string]] : []),
  ] : [];
  return (
    <section className="glass fs-ren subir d1">
      {d.mejor && (
        <details className="fs-r">
          <summary>
            <span className="fs-r-t"><b>Lo más destacado</b><span><strong>{d.mejor.nombre}</strong> vendió más{d.diaTop ? <>, <strong>{nombreDia(d.diaTop.fecha)}</strong> fue el día con más trabajo</> : ""}</span></span>
            <span className="fs-r-d"><b className="num">{$(d.mejor.vendido)}</b><small>{d.mejor.nombre}</small></span><Icono n="abajo" />
          </summary>
          <div className="fs-tiles">{tiles.map(([a, b, c]) => <span key={a}><small>{a}</small><b>{b}</b><small>{c}</small></span>)}</div>
        </details>
      )}
      {servicios.length > 0 && (
        <details className="fs-r">
          <summary>
            <span className="fs-r-t"><b>Servicios {delPeriodo}</b><span>Más vendido: <strong>{servicios[0].nombre}</strong>, {servicios[0].veces} {servicios[0].veces === 1 ? "vez" : "veces"}</span></span>
            <span className="fs-r-d"><b className="num">{d.servicios}</b><small>{d.servicios === 1 ? "servicio" : "servicios"}</small></span><Icono n="abajo" />
          </summary>
          <div className="fs-serv">
            {servicios.map((s) => <div key={s.nombre}><span className="fs-serv-n"><b>{s.nombre}</b><small>Lo hizo más {s.quien}</small></span><b className="num">{s.veces}</b><span className="num">{$(s.monto)}</span></div>)}
          </div>
        </details>
      )}
      {rentas.length > 0 && (
        <details className="fs-r">
          <summary>
            <span className="fs-r-t"><b>Renta de silla</b><span>{rentas.map((r, i) => <span key={r.id}>{i ? ", " : ""}<strong>{corto(r.nombre)}</strong> {r.deuda > 0 ? `debe ${$(r.deuda)}` : "al corriente"}</span>)}</span></span>
            <span className="fs-r-d"><b className="num">{rentaCobrada > 0 ? "+" : ""}{$(rentaCobrada)}</b><small>cobrado</small></span><Icono n="abajo" />
          </summary>
          <div className="fs-serv fs-rentas">
            {rentas.map((r) => (
              <div key={r.id}>
                <span className="fs-serv-n fs-quien"><Avatar avatar={r.avatar} nombre={r.nombre} t={26} /><span><b>{corto(r.nombre)}</b><small>{r.trato}, {r.frecuencia.toLowerCase()}</small></span></span>
                {r.deuda > 0
                  ? <span className="fs-renta-d"><span><b className="num">{$(r.deuda)}</b><small className="fuerte">Debe</small></span>{verEquipo && <Link href="/equipo/rentas" className="fs-bt">Cobrar</Link>}</span>
                  : <span className="fs-renta-d"><span><b>Al corriente</b>{r.pagado > 0 && <small>Pagó {$(r.pagado)}</small>}</span></span>}
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}

/** El encabezado de cada día, semana, mes o persona en el historial. */
export function Banda({ titulo, servicios, comisiones }: { titulo: string; servicios: number; comisiones: number }) {
  return <div className="fs-banda"><b>{titulo}</b><span>{servicios > 0 && <i>{servicios} {servicios === 1 ? "servicio" : "servicios"}{comisiones > 0 ? ", " : ""}</i>}{comisiones > 0 && <><b className="num">{$(comisiones)}</b> en comisiones</>}</span></div>;
}

export function Paginas({ pagina, paginas, url }: { pagina: number; paginas: number; url: (n: number) => string }) {
  if (paginas < 2) return null;
  // Con muchas páginas, solo las cercanas y las orillas, para que siempre quepan.
  const numeros = [...new Set([1, pagina - 1, pagina, pagina + 1, paginas])].filter((n) => n >= 1 && n <= paginas).sort((a, b) => a - b);
  return (
    <nav className="fs-pag" aria-label="Páginas del historial">
      {pagina > 1 ? <Link href={url(pagina - 1)} scroll={false}><Icono n="izquierda" />Anterior</Link> : <span className="off"><Icono n="izquierda" />Anterior</span>}
      <span className="fs-pag-n">{numeros.flatMap((n, i) => [i && n - numeros[i - 1] > 1 ? <em key={`s${n}`} aria-hidden="true">…</em> : null, n === pagina ? <b key={n} aria-current="page">{n}</b> : <Link key={n} href={url(n)} scroll={false}>{n}</Link>])}</span>
      {pagina < paginas ? <Link href={url(pagina + 1)} scroll={false}>Siguiente<Icono n="derecha" /></Link> : <span className="off">Siguiente<Icono n="derecha" /></span>}
    </nav>
  );
}
