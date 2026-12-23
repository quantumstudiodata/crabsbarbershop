import "server-only";
import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { Ayuda } from "@/components/Ayuda";
import { Icono } from "@/components/Icono";
import { ventasEntre } from "@/lib/datos";
import { rendimiento } from "@/lib/equipo";
import { fechaCorta } from "@/lib/fechas";
import { formatoDinero } from "@/lib/money";
import { cuentasEnCurso, mesElegido, personasEquipo, type sesionEquipo } from "../equipo/datos";
import { fichaDatos } from "../equipo/ficha";
import { EntregarPendientes, RegistrarPago } from "../equipo/Pago";
import { AbrirFicha } from "./SemanaCliente";
import { AnularEnFicha } from "./AnularEnFicha";

type Se = Awaited<ReturnType<typeof sesionEquipo>>;
const $ = formatoDinero;

/** La lista del equipo dentro de la ventana de Finanzas: lo que vendió cada quien en el mes y lo que se le debe hoy. */
export async function ListaEquipo({ se }: { se: Se }) {
  const zona = se.barberia.zonaHoraria;
  const m = mesElegido({}, zona);
  const personas = await personasEquipo(se.barberia.id);
  const activas = personas.filter((p) => p.activo), archivadas = personas.filter((p) => !p.activo);
  const [{ ventas }, cuentas] = await Promise.all([
    ventasEntre(se.barberia.id, m.desde, m.hasta, { zona }),
    cuentasEnCurso(se.barberia.id, zona, activas, se.puede("equipo.pagar")),
  ]);
  const auto = se.barberia.pagosEquipoAuto;
  const filas = activas.map((p) => ({ ...p, r: rendimiento(ventas, p.id), c: cuentas.find((c) => c.id === p.id) })).sort((a, b) => b.r.vendido - a.r.vendido);
  const pend = (c: (typeof filas)[number]["c"]) => !c || c.sinRegla ? "" : c.renta ? (c.saldo > 0 ? `${$(c.saldo)} de renta por cobrar` : "")
    : c.debe > 0 ? `Por pagar ${$(c.debe)}${auto ? (c.porEntregar > 0 || c.pago === m.hoy ? ", en el corte de caja" : `, el ${fechaCorta(c.pago)}`) : ""}` : "";
  return (
    <div className="fe">
      <p className="fe-nota">Lo que vendió cada quien en {m.nombre.toLowerCase().split(" ")[0]}. Toca a alguien para ver su ficha.</p>
      <div className="fe-lista">
        {filas.map((p) => (
          <AbrirFicha key={p.id} id={p.id} clase="fe-fila">
            <Avatar avatar={p.avatar} nombre={p.nombre} t={34} />
            <span className="fe-t"><b>{p.nombre}</b><small>{!p.c || p.c.sinRegla ? "Falta definir cómo se le paga" : `${p.c.modalidad}, ${p.c.frecuencia.toLowerCase()}`}</small>{pend(p.c) && <small className="fe-pend">{pend(p.c)}</small>}</span>
            <span className="fe-m"><b className="num">{$(p.r.vendido)}</b><small>{p.r.servicios} {p.r.servicios === 1 ? "servicio" : "servicios"}</small></span>
            <Icono n="derecha" />
          </AbrirFicha>
        ))}
        {!filas.length && <p className="fe-nota">Todavía no hay personas que atiendan. Dalas de alta en Ajustes, Usuarios.</p>}
      </div>
      {archivadas.length > 0 && (
        <details className="fe-arch">
          <summary>Archivados ({archivadas.length})<Icono n="abajo" /></summary>
          <div className="fe-lista">
            {archivadas.map((p) => (
              <AbrirFicha key={p.id} id={p.id} clase="fe-fila">
                <Avatar avatar={p.avatar} nombre={p.nombre} t={30} />
                <span className="fe-t"><b>{p.nombre}</b><small>Archivada</small></span>
                <span />
                <Icono n="derecha" />
              </AbrirFicha>
            ))}
          </div>
        </details>
      )}
      <div className="fe-links">
        <Link href="/equipo/resenas">Reseñas del equipo<Icono n="derecha" /></Link>
      </div>
    </div>
  );
}

/** La ficha de una persona dentro de la ventana de Finanzas, en una sola columna. */
export async function FichaCorta({ se, id }: { se: Se; id: string }) {
  const m = mesElegido({}, se.barberia.zonaHoraria);
  const d = await fichaDatos(se, id, m);
  if (!d) return <p className="fe-nota">No se encontró a esta persona.</p>;
  const { u, r, cuenta, res, renta, auto, enCurso, debe, cuando, desglose, entrega, delMes } = d;
  const regreso = `/libreta?ficha=${u.id}`;
  const puedeAnular = se.puede("equipo.pagar");
  const pagar = enCurso && enCurso.fila.puedePagar && !auto ? <RegistrarPago filas={[enCurso.fila]} regreso={regreso} texto={renta ? "Registrar cobro" : "Registrar pago"} clase="fs-bt" />
    : entrega ? <EntregarPendientes personas={[{ id: u.id, nombre: u.nombre, avatar: u.avatar, partes: entrega.partes }]} cajaAbierta={entrega.cajaAbierta} efectivo={entrega.efectivo} negocio={entrega.negocio} texto="Pagar" clase="fs-bt" /> : null;
  return (
    <div className="fe fe-ficha">
      <div className="fe-id">
        <Avatar avatar={u.avatar} nombre={u.nombre} t={48} />
        <span><b>{u.nombre}</b><small>{[d.puesto, !u.activo ? "archivada" : ""].filter(Boolean).join(", ")}</small>{d.forma && <small>{d.forma}</small>}</span>
      </div>
      {enCurso && !enCurso.sinRegla && (
        <div className="fe-debe">
          <span className="fe-debe-t">
            <small>{renta ? "Por cobrar" : "Por pagar"}</small>
            <b className="num">{$(debe)}</b>
            <em>{debe > 0 ? cuando : renta ? "Renta al corriente" : "No se le debe nada por ahora"}</em>
          </span>
          {debe > 0 && pagar}
          {desglose.length > 0 && debe > 0 && <div className="fe-desg">{desglose.map(([k, v]) => <div key={k}><span>{k}</span><span className="num">{v}</span></div>)}</div>}
        </div>
      )}
      <div className="fe-dl">
        <div><span>Ventas atendidas {delMes}</span><b className="num">{$(r.vendido)}<small>{r.servicios} {r.servicios === 1 ? "servicio" : "servicios"}</small></b></div>
        {renta
          ? <div><span className="lab-ay">Renta {delMes}<Ayuda titulo="Renta de silla">Lo que esta persona paga al negocio por usar la silla. Lo que cobra por sus servicios es suyo.</Ayuda></span><b className="num">{$(cuenta.renta)}</b></div>
          : <div><span className="lab-ay">{cuenta.sueldo ? `Le corresponde ${delMes}` : `Comisión ${delMes}`}<Ayuda titulo="Comisión">Lo que le toca por los servicios que atendió, según cómo se le paga. Las propinas no se incluyen: son suyas aparte.</Ayuda></span><b className="num">{$(cuenta.corresponde)}</b></div>}
        {res.n > 0 && <div><span>Calificación de clientes</span><b className="num">{res.prom.toFixed(1)}<small>{res.n} {res.n === 1 ? "reseña" : "reseñas"}</small></b></div>}
      </div>
      {r.top.length > 0 && (
        <details className="fe-sec">
          <summary><span>Servicios cobrados</span><small>{r.servicios}</small><Icono n="abajo" /></summary>
          <div className="fe-tabla">{r.top.map((t) => <div key={t.nombre}><span>{t.nombre}</span><small>{t.veces}</small><span className="num">{$(t.monto)}</span></div>)}</div>
        </details>
      )}
      <details className="fe-sec">
        <summary><span>{auto ? "Comisiones liquidadas" : "Pagos"}</span><small>{d.pagos.length ? `últimos ${d.pagos.length}` : "ninguno"}</small><Icono n="abajo" /></summary>
        <div className="fe-tabla pagos">
          {d.pagos.map((x) => (
            <div key={x.id} className={x.anulado ? "anulado" : ""}>
              <span>{x.fecha}{x.renta ? ", renta" : ""}{x.anulado ? ", anulado" : ""}</span>
              <span className="num">{$(x.monto)}</span>
              {puedeAnular && !x.anulado && x.monto > 0 ? <AnularEnFicha id={x.id} persona={u.id} texto={`${x.renta ? `Cobro de renta a ${u.nombre}` : `Pago a ${u.nombre}`} por ${$(x.monto)}, ${x.fecha.toLowerCase()}`} /> : <span />}
            </div>
          ))}
          {!d.pagos.length && <p className="fe-nota">Cada {auto ? "comisión liquidada" : "pago"} aparecerá aquí con su fecha y monto.</p>}
        </div>
      </details>
      <details className="fe-sec">
        <summary><span>Horario y forma de pago</span><small /><Icono n="abajo" /></summary>
        <div className="fe-tabla dos">{d.info.map(([k, v]) => <div key={k}><span>{k}</span><span>{v}</span></div>)}</div>
        {se.puede("citas.horarios") && <Link className="fe-mas" href="/ajustes/citas?tab=horarios">Editar horario<Icono n="derecha" /></Link>}
      </details>
    </div>
  );
}
