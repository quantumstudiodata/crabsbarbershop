import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { Ayuda } from "@/components/Ayuda";
import { Icono } from "@/components/Icono";
import { requerirSesion } from "@/lib/auth";
import { fechaLarga, sumarDias } from "@/lib/fechas";
import { finanzasSemana } from "@/lib/finanzasSemana";
import { formatoDinero } from "@/lib/money";
import { EntregarPendientes, RegistrarPago } from "../equipo/Pago";
import { pendientesEquipo } from "./pendientes";
import { AnularEnFicha } from "./AnularEnFicha";
import { AbrirFicha, ElegirSemana, FilaPersona, VentanaEquipo, type DetallePersona } from "./SemanaCliente";

const $ = (c: number) => formatoDinero(c);
const firma = (c: number) => (c < 0 ? `−${$(-c)}` : $(c));
const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const POR_PAGINA = 3;
const lista = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}` : xs[0] ?? "");
const corto = (n: string) => n.split(" ")[0];

/**
 * Finanzas de una semana: lo que te quedó con lo que entró y salió, lo pendiente con el equipo (y la renta por cobrar),
 * lo más destacado, los servicios y el historial de comisiones día por día, por páginas.
 */
/** Lo que solo aparece dentro de la ventana de Equipo (llega por una acción del servidor) tiene que estar en esta página para que el navegador lo tenga. */
export const usadosEnVentana = [AnularEnFicha];

export async function Semana({ se, lunes, hoy, pagina, inicio = null }: { se: Awaited<ReturnType<typeof requerirSesion>>; lunes: string; hoy: string; pagina: number; inicio?: { id: string | null } | null }) {
  const zona = se.barberia.zonaHoraria;
  const [f, pe] = await Promise.all([finanzasSemana(se.barberia.id, lunes, zona, hoy), pendientesEquipo(se, hoy)]);
  const verEquipo = se.puede("ventas.ver_todas") || se.puede("equipo.pagar");
  const ayer = sumarDias(hoy, -1);
  const nombreDia = (x: string) => (x === hoy ? "Hoy" : x === ayer ? "Ayer" : `${DIAS[new Date(`${x}T12:00:00Z`).getUTCDay()]} ${Number(x.slice(8))}`);

  // Comisión pendiente o pagada: lo que se le debe a cada quien cubre sus comisiones más recientes.
  const falta = new Map(pe.deben.map((d) => [d.id, d.debe]));
  // Si lo que se debe no cubre toda la comisión de ese día, se dice cuánto falta de ella.
  const estado = new Map<string, "pendiente" | "pagada">();
  const faltaDe = new Map<string, number>();
  for (const d of f.dias) for (const p of d.personas) {
    if (p.comision <= 0 || pe.rentas.some((r) => r.id === p.id)) continue;
    const r = falta.get(p.id) ?? 0;
    estado.set(`${d.fecha}:${p.id}`, r > 0 ? "pendiente" : "pagada");
    if (r > 0 && r < p.comision) faltaDe.set(`${d.fecha}:${p.id}`, r);
    falta.set(p.id, r - p.comision);
  }

  const comisionesDia = (dd: (typeof f.dias)[number]) => dd.personas.filter((p) => !pe.rentas.some((r) => r.id === p.id)).reduce((a, p) => a + p.comision, 0);
  const paginas = Math.max(1, Math.ceil(f.dias.length / POR_PAGINA));
  const pag = Math.min(Math.max(1, pagina), paginas);
  const dias = f.dias.slice((pag - 1) * POR_PAGINA, pag * POR_PAGINA);
  const urlPag = (n: number) => `/libreta?semana=${lunes}${n > 1 ? `&p=${n}` : ""}#historial`;

  const d = f.destacados;
  const otroAtendioMas = d.masServicios && d.mejor && d.masServicios.id !== d.mejor.id;
  const tiles: [string, string, string][] = [
    ...(d.mejor ? [["Primer lugar en ventas", d.mejor.nombre, `${$(d.mejor.vendido)} en la semana`] as [string, string, string]] : []),
    otroAtendioMas ? ["Más servicios atendidos", d.masServicios!.nombre, `${d.masServicios!.servicios} servicios`] : ["Ticket promedio", $(d.ticket), `${d.ventas} ${d.ventas === 1 ? "venta" : "ventas"} en la semana`],
    ...(d.top ? [["Servicio más vendido", d.top.nombre, `${d.top.veces} ${d.top.veces === 1 ? "vez" : "veces"}, ${$(d.top.monto)}`] as [string, string, string]] : []),
    ...(d.diaTop ? [["Día con más trabajo", nombreDia(d.diaTop.fecha), `${d.diaTop.servicios} servicios`] as [string, string, string]] : []),
  ];

  // Lo pendiente: lo que le debes al equipo y la renta que te deben.
  const deben = pe.deben.filter((x) => x.debe > 0);
  const pagar = !pe.puedePagar ? null
    : pe.auto ? (pe.pendEntrega.length ? <EntregarPendientes personas={pe.pendEntrega} cajaAbierta={pe.caja.abierta} efectivo={pe.caja.efectivo} negocio={pe.negocio} texto="Pagar" clase="fs-bt" /> : null)
    : <RegistrarPago filas={pe.filas.filter((x) => !x.renta)} regreso={`/libreta?semana=${lunes}`} texto="Pagar" clase="fs-bt" />;
  const rentas = pe.rentas;
  const debenRenta = rentas.filter((r) => r.deuda > 0);
  const hayEquipo = pe.deben.length > 0 || Object.keys(pe.modos).length > rentas.length;

  // La gráfica (solo en computadora): lo que quedó en las últimas semanas.
  const W = 460, H = 104, vs = f.semanas.map((x) => x.quedo);
  const lo = Math.min(0, ...vs), hi = Math.max(1, ...vs);
  const x = (i: number) => 24 + (i * (W - 48)) / (vs.length - 1);
  const y = (v: number) => 20 + ((hi - v) / (hi - lo || 1)) * (H - 34);
  const pts = vs.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const k = (v: number) => `${v < 0 ? "−" : ""}${Math.abs(v) >= 100000 ? `${(Math.abs(v) / 100000).toFixed(1)}k` : $(Math.abs(v))}`;

  return (
    <VentanaEquipo inicio={verEquipo ? inicio : null}>
    <div className="fs">
      <section className="glass fs-cab subir" aria-label="Lo que te quedó">
        <ElegirSemana lunes={lunes} hoy={hoy} />
        <div className="fs-cab-c">
          <div className="fs-cab-izq">
            <div className="fs-quedo"><span className="lab lab-ay">Te quedó esta semana<Ayuda titulo="Te quedó">Lo mismo que la Ganancia de Movimientos: lo que se vendió y las rentas de silla, menos los gastos y menos lo que le toca al equipo de lo que se vendió esta semana, aunque se le pague otro día. No es el dinero que hay en la caja ni en el banco.</Ayuda></span><b className="num">{firma(f.quedo)}</b></div>
            <div className="fs-cif">
              <span><small>Entró</small><b className="num">+{$(f.entro)}</b></span>
              <span><small>Al equipo</small><b className="num">{f.alEquipo > 0 ? "−" : ""}{$(f.alEquipo)}</b></span>
              <span><small>Gastos</small><b className="num">{f.gastos > 0 ? "−" : ""}{$(f.gastos)}</b></span>
            </div>
          </div>
          <div className="fs-graf" aria-hidden="true">
            <div className="entre"><span className="lab">Lo que quedó cada semana</span></div>
            <svg viewBox={`0 0 ${W} ${H}`}>
              <line x1="0" x2={W} y1={y(0)} y2={y(0)} className="fs-g-cero" />
              <polygon points={`${x(0)},${y(0)} ${pts} ${x(vs.length - 1)},${y(0)}`} className="fs-g-area" />
              <polyline points={pts} className="fs-g-linea" />
              {vs.map((v, i) => {
                const on = i === vs.length - 1;
                return <g key={i}><circle cx={x(i)} cy={y(v)} r={on ? 5 : 3.5} className={on ? "on" : ""} /><text x={x(i)} y={y(v) - 9} className={on ? "on" : ""}>{f.semanas[i].conDatos ? k(v) : ""}</text></g>;
              })}
            </svg>
            <div className="fs-g-ejes">{f.semanas.map((w, i) => <span key={w.lunes} className={i === vs.length - 1 ? "on" : ""} style={{ left: `${(x(i) / W) * 100}%` }}>Sem {w.numero}</span>)}</div>
          </div>
        </div>
        {(hayEquipo || debenRenta.length > 0) && (
          <div className={`fs-pend ${hayEquipo && debenRenta.length ? "dos" : ""}`}>
            {hayEquipo && (
              <div>
                {deben.length
                  ? <span className="fs-pend-t"><small>Le debes a tu equipo</small><span><b className="num">{$(pe.porPagar)}</b> de {lista(deben.map((x) => corto(x.nombre)))}</span></span>
                  : <span className="fs-pend-t"><small>Tu equipo</small><span><b>Al corriente</b></span></span>}
                {deben.length > 0 && (pagar ?? (pe.auto ? <small className="fs-pend-n">Se paga solo en su fecha</small> : null))}
              </div>
            )}
            {debenRenta.length > 0 && (
              <div>
                <span className="fs-pend-t"><small>Te deben de renta</small><span><b className="num">{$(pe.porCobrar)}</b> de {lista(debenRenta.map((r) => corto(r.nombre)))}</span></span>
                {verEquipo && <Link href="/equipo/rentas" className="fs-bt">Cobrar</Link>}
              </div>
            )}
          </div>
        )}
      </section>

      {(tiles.length > 0 || rentas.length > 0) && (
        <section className="glass fs-ren subir d1">
          {tiles.length > 0 && d.mejor && (
            <details className="fs-r">
              <summary>
                <span className="fs-r-t"><b>Lo más destacado</b><span><strong>{d.mejor.nombre}</strong> vendió más{d.diaTop ? <>, <strong>{nombreDia(d.diaTop.fecha)}</strong> fue el día con más trabajo</> : ""}</span></span>
                <span className="fs-r-d"><b className="num">{$(d.mejor.vendido)}</b><small>{d.mejor.nombre}</small></span><Icono n="abajo" />
              </summary>
              <div className="fs-tiles">{tiles.map(([a, b, c]) => <span key={a}><small>{a}</small><b>{b}</b><small>{c}</small></span>)}</div>
            </details>
          )}
          {f.servicios.length > 0 && (
            <details className="fs-r">
              <summary>
                <span className="fs-r-t"><b>Servicios de la semana</b><span>Más vendido: <strong>{f.servicios[0].nombre}</strong>, {f.servicios[0].veces} {f.servicios[0].veces === 1 ? "vez" : "veces"}</span></span>
                <span className="fs-r-d"><b className="num">{d.servicios}</b><small>{d.servicios === 1 ? "servicio" : "servicios"}</small></span><Icono n="abajo" />
              </summary>
              <div className="fs-serv">
                {f.servicios.map((s) => <div key={s.nombre}><span className="fs-serv-n"><b>{s.nombre}</b><small>Lo hizo más {s.quien}</small></span><b className="num">{s.veces}</b><span className="num">{$(s.monto)}</span></div>)}
              </div>
            </details>
          )}
          {rentas.length > 0 && (
            <details className="fs-r">
              <summary>
                <span className="fs-r-t"><b>Renta de silla</b><span>{rentas.map((r, i) => <span key={r.id}>{i ? ", " : ""}<strong>{corto(r.nombre)}</strong> {r.deuda > 0 ? `debe ${$(r.deuda)}` : "al corriente"}</span>)}</span></span>
                <span className="fs-r-d"><b className="num">{f.rentaCobrada > 0 ? "+" : ""}{$(f.rentaCobrada)}</b><small>cobrado</small></span><Icono n="abajo" />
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
      )}

      <div className="fs-tit" id="historial">
        <b>Historial de comisiones</b>
        <span>{f.dias.length ? <em>Toca a alguien para ver su día</em> : ""}{verEquipo && <AbrirFicha id={null} clase="fs-ver">Ver a tu equipo<Icono n="derecha" /></AbrirFicha>}</span>
      </div>
      {dias.length ? (
        <section className="glass fs-hist subir d2">
          {dias.map((dd) => (
            <div key={dd.fecha} className="fs-dia">
              <div className="fs-banda"><b>{nombreDia(dd.fecha)}</b><span>{dd.servicios} {dd.servicios === 1 ? "servicio" : "servicios"}{comisionesDia(dd) > 0 && <>, <b className="num">{$(comisionesDia(dd))}</b> en comisiones</>}</span></div>
              {dd.personas.map((p) => {
                // Quien renta silla no cobra comisión: lo suyo es suyo y paga su renta aparte.
                const renta = rentas.some((r) => r.id === p.id);
                const det: DetallePersona = { id: p.id, nombre: p.nombre, avatar: p.avatar, dia: fechaLarga(dd.fecha), servicios: p.servicios, vendido: p.vendido, comision: renta ? 0 : p.comision,
                  estado: renta ? "" : estado.get(`${dd.fecha}:${p.id}`) ?? "", falta: renta ? 0 : faltaDe.get(`${dd.fecha}:${p.id}`) ?? 0, modo: renta ? "Renta de silla" : pe.modos[p.id] ?? "", puedeFicha: verEquipo };
                return <FilaPersona key={p.id} p={det} />;
              })}
              {dd.pagos.map((x) => (
                <div key={x.id} className="fs-fila fs-pago">
                  <Avatar avatar={x.avatar} nombre={x.nombre} t={30} />
                  <span className="fs-fila-t"><b>{corto(x.nombre)}</b><small>{x.tipo === "renta" ? "Pagó su renta" : x.auto ? "Pago automático" : "Se le pagó"}{x.forma && !x.porEntregar ? `, ${x.forma.toLowerCase()}` : ""}</small></span>
                  <span className="fs-fila-m"><b>{x.tipo === "renta" ? `+${$(x.monto)}` : `−${$(x.monto)}`}</b><small className={x.porEntregar ? "fuerte" : ""}>{x.tipo === "renta" ? "Renta, cobrada" : x.porEntregar ? "Por entregar en el corte" : "Pago, entregado"}</small></span>
                </div>
              ))}
            </div>
          ))}
        </section>
      ) : <section className="glass fs-vacio">{lunes > hoy ? "Esta semana todavía no empieza." : "Esta semana no hubo servicios ni pagos al equipo."}</section>}
      {paginas > 1 && (
        <nav className="fs-pag" aria-label="Páginas del historial">
          {pag > 1 ? <Link href={urlPag(pag - 1)} scroll={false}><Icono n="izquierda" />Anterior</Link> : <span className="off"><Icono n="izquierda" />Anterior</span>}
          <span className="fs-pag-n">{Array.from({ length: paginas }, (_, i) => i + 1).map((n) => n === pag ? <b key={n} aria-current="page">{n}</b> : <Link key={n} href={urlPag(n)} scroll={false}>{n}</Link>)}</span>
          {pag < paginas ? <Link href={urlPag(pag + 1)} scroll={false}>Siguiente<Icono n="derecha" /></Link> : <span className="off">Siguiente<Icono n="derecha" /></span>}
        </nav>
      )}
    </div>
    </VentanaEquipo>
  );
}

