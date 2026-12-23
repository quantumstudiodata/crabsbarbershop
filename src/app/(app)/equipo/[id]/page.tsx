import Link from "next/link";
import { Fragment } from "react";
import { Ayuda } from "@/components/Ayuda";
import { Vacio } from "../Vacio";
import { notFound, redirect } from "next/navigation";
import { Avatar } from "@/components/Avatar";
import { Icono } from "@/components/Icono";
import { formatoDinero } from "@/lib/money";
import { MesEquipo } from "../Partes";
import { mesElegido, sesionEquipo } from "../datos";
import { fichaDatos } from "../ficha";
import { EntregarPendientes, RegistrarPago } from "../Pago";

export const metadata = { title: "Equipo" };

export default async function Ficha({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ mes?: string }> }) {
  const se = await sesionEquipo();
  const { id } = await params;
  const q0 = await searchParams;
  // Quien ve Finanzas abre la ficha ahí, en una ventana.
  if (se.puede("reportes.exportar") && !q0.mes) redirect(`/libreta?ficha=${id}`);
  const m = mesElegido(q0, se.barberia.zonaHoraria);
  const d = await fichaDatos(se, id, m);
  if (!d) notFound();
  const { u, puesto, r, cuenta, res, renta, auto, puedePagar, enCurso, debe, cuando, desglose, entrega, delMes, enMes, sinActividad } = d;
  const q = m.mes === m.hoy.slice(0, 7) ? "" : `?mes=${m.mes}`;
  const pagar = enCurso && enCurso.fila.puedePagar && !auto ? <RegistrarPago filas={[enCurso.fila]} regreso={`/equipo/${u.id}${q}`} texto={renta ? "Registrar cobro" : "Registrar pago"} clase="eq2-pri eqa-bt" />
    : entrega ? <EntregarPendientes personas={[{ id: u.id, nombre: u.nombre, avatar: u.avatar, partes: entrega.partes }]} cajaAbierta={entrega.cajaAbierta} efectivo={entrega.efectivo} negocio={entrega.negocio} clase="eq2-pri eqa-bt" /> : null;
  const info = <dl className="fa-dl">{d.info.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>;
  const pagosRecientes = d.pagos.slice(0, 4);

  return (
    <div className="eq2 fa">
      <div className="eq2-tit fa-vol"><Link href={`/equipo${q}`} className="eq2-atr" aria-label="Volver a Equipo"><Icono n="izquierda" /></Link><span><small>Equipo</small></span></div>
      <div className="fa-grid">
        <aside className="glass fa-perfil">
          <div className="fa-id">
            <Avatar avatar={u.avatar} nombre={u.nombre} t={72} />
            <span><span className="eq2-nom"><h1>{u.nombre}</h1></span><small>{puesto}{!u.activo && ", archivada"}</small><small className="fa-forma">{d.forma}</small></span>
          </div>
          <ul className="fa-stats" aria-label={`Lo que lleva ${delMes}`}>
            <li><Icono n="efectivo" /><span><small>Ventas atendidas {delMes}</small><b className="num">{formatoDinero(r.vendido)}</b><em>{r.servicios} {r.servicios === 1 ? "servicio" : "servicios"}</em></span></li>
            {renta
              ? <li><Icono n="caja" /><span><small className="lab-ay">Renta {delMes}<Ayuda titulo="Renta de silla">Lo que esta persona paga al negocio por usar la silla. Lo que cobra por sus servicios es suyo.</Ayuda></small><b className="num">{formatoDinero(cuenta.renta)}</b></span></li>
              : <li><Icono n="chispa" /><span><small className="lab-ay">{cuenta.sueldo ? `Le corresponde ${delMes}` : `Comisión generada ${delMes}`}<Ayuda titulo="Comisión">Lo que le toca por los servicios que atendió, según cómo se le paga (porcentaje, sueldo o mixto). Las propinas no se incluyen: son suyas aparte.</Ayuda></small><b className="num">{formatoDinero(cuenta.corresponde)}</b></span></li>}
            {res.n > 0 && <li><Icono n="estrella" /><span><small>Calificación de clientes</small><b className="num">{res.prom.toFixed(1)}</b><em>{res.n} {res.n === 1 ? "reseña" : "reseñas"}</em></span></li>}
            {r.top[0] && <li><Icono n="lista" /><span><small>Lo más pedido</small><b>{r.top[0].nombre}</b><em>{r.top[0].veces} {r.top[0].veces === 1 ? "vez" : "veces"}</em></span></li>}
          </ul>
          <div className="fa-info solo-escritorio">{info}{se.puede("citas.horarios") && <Link href="/ajustes/citas?tab=horarios" className="eq2-link">Editar horario</Link>}</div>
        </aside>
        <div className="fa-main">
          <div className="entre fa-mes"><span className="lab">{m.nombre}</span><MesEquipo mes={m.mes} hoy={m.hoy} /></div>
          {sinActividad && !(enCurso && enCurso.saldo > 0) ? (
            <Vacio icono="calendario" titulo={`Sin actividad ${enMes}`} texto="No tiene servicios, pagos ni saldo pendiente en este mes. Elige otro mes para ver su historial." />
          ) : (
            <>
              {enCurso && !enCurso.sinRegla && (
                <section className="glass fa-debe">
                  <span className="lab">{renta ? "Por cobrar" : "Por pagar"}, {(enCurso.frecuencia ?? "").toLowerCase()}</span>
                  <b className="num">{formatoDinero(debe)}</b>
                  <small className="muted">{debe > 0 ? cuando : renta ? "Renta al corriente" : "No se le debe nada por ahora"}</small>
                  {desglose.length > 0 && debe > 0 && <div className="fa-desg">{desglose.map(([k, v]) => <div key={k}><span>{k}</span><b className="num">{v}</b></div>)}</div>}
                  {pagar}
                </section>
              )}
            </>
          )}
          <div className="fa-dos">
            <section className="glass fa-card">
              <div className="entre"><span className="lab">Servicios cobrados</span>{r.servicios > 0 && <small className="muted">{r.servicios} en total</small>}</div>
              {r.top.length ? (
                <div className="eq2-tabla fa-serv">
                  <div className="cab"><span>Servicio</span><span>Cantidad</span><span>Cobrado</span></div>
                  {r.top.map((t) => <div key={t.nombre}><span>{t.nombre}</span><b>{t.veces}</b><span className="num">{formatoDinero(t.monto)}</span></div>)}
                </div>
              ) : <Vacio icono="lista" titulo="Sin servicios este mes" texto="Cuando cobre su primer servicio del mes, aquí aparecerá con su cantidad." />}
            </section>
            <section className="glass fa-card">
              <div className="entre"><span className="lab">{auto ? "Comisiones liquidadas" : "Pagos"}</span>{(puedePagar || auto) && pagosRecientes.length > 0 && <Link className="eq2-link" href={`/equipo/pagos?persona=${u.id}`}>Ver todos</Link>}</div>
              {pagosRecientes.length ? <div className="eq2-tabla">{pagosRecientes.map((x) => <div key={x.id}><span>{x.fecha}{x.renta ? ", renta" : ""}</span><b>{formatoDinero(x.monto)}</b></div>)}</div> : <Vacio icono="efectivo" titulo={auto ? "Sin comisiones liquidadas" : "Sin pagos registrados"} texto={auto ? "Cada periodo liquidado aparecerá aquí con su fecha y monto." : "Cada pago que le registres aparecerá aquí con su fecha y monto."} />}
            </section>
          </div>
          <details className="eq2-mas solo-movil fa-det">
            <summary>Horario y forma de pago<Icono n="abajo" /></summary>
            {info}
            {se.puede("citas.horarios") && <Link href="/ajustes/citas?tab=horarios" className="eq2-link">Editar horario</Link>}
          </details>
        </div>
      </div>
    </div>
  );
}
