import { and, eq, inArray } from "drizzle-orm";
import { registrarGastosAutomaticos } from "@/lib/gastosAuto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BotonCajon } from "@/components/Cajon";
import { Icono } from "@/components/Icono";
import { AvisoUrl } from "@/components/Encabezado";
import { requerirSesion } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { desdeElDia, diaCortoDe, fechaLocal, finDeMes, horaCorta, lunesDe } from "@/lib/fechas";
import { libretaAnio, libretaBarberos, libretaMes, mesesConDatos } from "@/lib/libreta";
import { formatoDinero } from "@/lib/money";
import { NavLibreta } from "./NavLibreta";
import { Periodo } from "./Periodo";
import { Semana } from "./Semana";
import { VentanaEquipo } from "./SemanaCliente";
import { DeslizaSemana } from "./HojaSemana";
import { liquidarAutomaticos } from "@/lib/pagosAuto";
import { asentarCitasPagadas } from "@/lib/pagos";
import { cuentaDuena } from "@/lib/duena";

export const metadata = { title: "Finanzas" };

const $ = (c: number) => formatoDinero(c);
/** Montos de la hoja sin signo, como se anotan en la libreta. */
const n = (c: number) => formatoDinero(c).replace("$", "");

export default async function Libreta({ searchParams }: { searchParams: Promise<{ vista?: string; mes?: string; anio?: string; semana?: string; p?: string; equipo?: string; ficha?: string; aviso?: string; error?: string }> }) {
  const s = await requerirSesion();
  await registrarGastosAutomaticos(s.barberia.id);
  await liquidarAutomaticos(s.barberia.id);
  await asentarCitasPagadas(s.barberia.id);
  if (!s.puede("reportes.exportar")) redirect("/?aviso=sin-permiso");
  const q = await searchParams;
  const zona = s.barberia.zonaHoraria;
  const hoy = fechaLocal(new Date(), zona);
  // Lo que le queda al negocio (y los reportes que lo traen) es de quien tiene ese permiso; los demás ven lo vendido y lo del equipo.
  const verGanancia = s.puede("reportes.ganancia");
  // Semana es la vista principal.
  const vista = q.vista === "mes" || (verGanancia && (q.vista === "anio" || q.vista === "barberos")) ? q.vista : "semana";
  const lunes = /^20\d\d-\d\d-\d\d$/.test(q.semana ?? "") && q.semana! <= hoy ? lunesDe(q.semana!) : lunesDe(hoy);
  const mes = /^20\d\d-(0[1-9]|1[0-2])$/.test(q.mes ?? "") && q.mes! <= hoy.slice(0, 7) ? q.mes! : hoy.slice(0, 7);
  const anio = /^20\d\d$/.test(q.anio ?? "") && q.anio! <= hoy.slice(0, 4) ? q.anio! : hoy.slice(0, 4);
  const nombreMes = MESES[Number(mes.slice(5, 7)) - 1];
  const ini = `${mes}-01`, fin = finDeMes(ini);
  const descargas = (
    <div className="descargas-l">
      {verGanancia && <>
      <span className="lab">Reportes</span>
      <a href={`/api/libreta?tipo=mes&mes=${mes}`}><Icono n="descargar" /><span><b>{nombreMes[0].toUpperCase() + nombreMes.slice(1)}, semana por semana</b><small>Lo que cada barbero le dejó al negocio por día, con egresos y utilidad</small></span></a>
      <a href="/api/libreta?tipo=anual"><Icono n="descargar" /><span><b>Resumen del año</b><small>Lo que le tocó al negocio, egresos y utilidad de cada mes</small></span></a>
      <a href="/api/libreta?tipo=barberos"><Icono n="descargar" /><span><b>Por barbero</b><small>Lo que cada barbero le dejó al negocio mes por mes</small></span></a>
      </>}
      <span className="lab" style={{ marginTop: verGanancia ? 16 : 0 }}>Respaldo completo de {nombreMes}</span>
      <a href={`/api/exportar?tipo=todo&desde=${ini}&hasta=${fin}`}><Icono n="descargar" /><span><b>Todo en un archivo</b><small>Ventas, egresos, cortes, equipo, pagos y lo del negocio, una hoja por tema</small></span></a>
      <div className="hojas-l">
        {[["ventas", "Ventas"], ["gastos", "Egresos"], ["cortes", "Cortes"], ["pagos", "Pagos al equipo"], ["duena", "Lo del negocio"]].map(([k, t]) => <a key={k} className="hoja-b" href={`/api/exportar?tipo=${k}&desde=${ini}&hasta=${fin}`}>{t}</a>)}
      </div>
    </div>
  );

  const verEquipo = s.puede("ventas.ver_todas") || s.puede("equipo.pagar");
  const inicio = !verEquipo ? null : q.ficha && /^[0-9a-f-]{36}$/.test(q.ficha) ? { id: q.ficha } : q.equipo ? { id: null } : null;
  const pagina = Number(q.p) || 1;
  return (
    <>
      <AvisoUrl aviso={q.aviso} error={q.error} />
      <NavLibreta vista={vista} mes={mes} anio={anio} todas={verGanancia}
        descargas={<BotonCajon className="chipf" texto={<><Icono n="descargar" />Descargas</>} titulo="Descargas">{descargas}</BotonCajon>} />
      <VentanaEquipo inicio={inicio}>
        {vista === "semana" ? <Semana se={s} lunes={lunes} hoy={hoy} pagina={pagina} />
          : vista === "mes" ? <Mes se={s} mes={mes} hoy={hoy} semana={Number(q.semana) || undefined} pagina={pagina} />
          : vista === "anio" ? <Anio se={s} anio={anio} hoy={hoy} pagina={pagina} />
          : <Barberos se={s} anio={anio} hoy={hoy} pagina={pagina} />}
      </VentanaEquipo>
    </>
  );
}

type Sesion = Awaited<ReturnType<typeof requerirSesion>>;
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

async function Mes({ se, mes, hoy, semana, pagina }: { se: Sesion; mes: string; hoy: string; semana?: number; pagina: number }) {
  const zona = se.barberia.zonaHoraria, bId = se.barberia.id;
  const [m, conDatos] = await Promise.all([libretaMes(bId, mes, zona), mesesConDatos(bId, zona)]);
  const nombreMes = MESES[Number(mes.slice(5, 7)) - 1];
  const verGanancia = se.puede("reportes.ganancia");
  const dia = (f: string) => Number(f.slice(8, 10));
  const rango = (sem: { dias: { fecha: string }[] }) => { const a = dia(sem.dias[0].fecha), b = dia(sem.dias[sem.dias.length - 1].fecha); return `${a === b ? a : `${a} al ${b}`} ${nombreMes.slice(0, 3)}`; };
  const futuro = (f: string) => f > hoy;
  const elegida = m.semanas.find((x) => x.numero === semana);
  // La hoja abre en la semana pedida, si no en la de hoy, si no en la última con ventas.
  const enHoja = elegida ?? m.semanas.find((x) => x.dias.some((d) => d.fecha === hoy)) ?? [...m.semanas].reverse().find((x) => x.total > 0) ?? m.semanas[0];
  const iHoja = enHoja ? m.semanas.indexOf(enHoja) : -1;
  const url = (n?: number) => `/libreta?vista=mes&mes=${mes}${n ? `&semana=${n}` : ""}`;
  // Lo que aún no pasa se deja en blanco; "Sin ventas" es solo para lo que ya pasó sin cobros.
  const celda = (v: number | undefined, f: string) => (v !== undefined ? $(v) : futuro(f) ? "" : <span className="chip-p">Sin ventas</span>);
  return (
    <Periodo se={se} hoy={hoy} pagina={pagina} v={{ tipo: "mes", mes, libreta: m, conDatos }}>
      {verGanancia && m.historico && <p className="aviso-sutil">Este mes se llevó en Excel. Aquí solo están sus totales.</p>}
      {!m.historico && <LoDuena barberiaId={bId} mes={mes} zona={zona} nombreMes={nombreMes} />}

      {verGanancia && !m.historico && (
        <section className="glass tabla-l pivote-l subir d1 solo-escritorio">
          <div className="entre"><span className="lab">Lo que cada barbero le dejó al negocio</span><span className="muted chico-t">Toca una semana para abrir su hoja</span></div>
          <div className="desliza"><table>
            <thead><tr><th>Barbero</th>
              {m.semanas.map((sem) => <th key={sem.numero} className={sem.numero === enHoja?.numero ? "activa" : ""}><Link href={url(sem.numero)} scroll={false}>Semana {sem.numero}<small>{rango(sem)}</small></Link></th>)}
              <th className="tot">Total</th></tr></thead>
            <tbody>{m.columnas.map((c) => (
              <tr key={c.clave}><td className="f">{c.nombre}{c.sueldo && <small className="muted"> sueldo</small>}</td>
                {m.semanas.map((sem) => <td key={sem.numero} className={sem.numero === enHoja?.numero ? "activa" : ""}>{celda(sem.valores[c.clave], sem.dias[0].fecha)}</td>)}
                <td className="tot">{$(m.semanas.reduce((a, x) => a + (x.valores[c.clave] ?? 0), 0))}</td></tr>
            ))}</tbody>
            <tfoot><tr><td className="f">Total</td>{m.semanas.map((sem) => <td key={sem.numero}>{futuro(sem.dias[0].fecha) ? "" : $(sem.total)}</td>)}<td className="tot">{$(m.total)}</td></tr></tfoot>
          </table></div>
        </section>
      )}

      {verGanancia && !m.historico && enHoja && (
        <section className="glass lb subir d1" id="hoja" data-no-desliza aria-label={`Libreta de la semana ${enHoja.numero}`}>
          <div className="lb-cab">
            <span className="tx"><small>Lo que le dejaron al negocio</small><b>Semana {enHoja.numero}, {enHoja.dias.length > 1 ? "del " : ""}{rango(enHoja)}</b></span>
            <span className="lb-nav">
              {iHoja > 0 ? <Link href={url(m.semanas[iHoja - 1].numero)} scroll={false} aria-label="Semana anterior"><Icono n="izquierda" /></Link> : <span aria-hidden="true"><Icono n="izquierda" /></span>}
              {iHoja < m.semanas.length - 1 ? <Link href={url(m.semanas[iHoja + 1].numero)} scroll={false} aria-label="Semana siguiente"><Icono n="derecha" /></Link> : <span aria-hidden="true"><Icono n="derecha" /></span>}
            </span>
          </div>
          <DeslizaSemana anterior={iHoja > 0 ? url(m.semanas[iHoja - 1].numero) : undefined} siguiente={iHoja < m.semanas.length - 1 ? url(m.semanas[iHoja + 1].numero) : undefined}>
            <div className="lb-hoja"><div className="lb-desliza"><table className="lb-t">
              <thead><tr><th>Día</th>{m.columnas.map((c) => <th key={c.clave}>{c.nombre}{c.sueldo && <small>sueldo</small>}</th>)}<th className="tt">Total</th></tr></thead>
              <tbody>{enHoja.dias.map((d) => (
                <tr key={d.fecha} className={d.fecha === hoy ? "hoy" : ""}>
                  <td>{d.etiqueta.slice(0, 3)}<small>{dia(d.fecha)} {nombreMes.slice(0, 3)}</small></td>
                  {m.columnas.map((c) => { const v = d.valores[c.clave]; return futuro(d.fecha) ? <td key={c.clave} className="fu" /> : <td key={c.clave} className={v === undefined ? "v" : ""}>{v === undefined ? "Sin ventas" : n(v)}</td>; })}
                  <td className="tt">{futuro(d.fecha) ? "" : n(d.total)}</td>
                </tr>
              ))}</tbody>
              <tfoot><tr><td>Total</td>{m.columnas.map((c) => <td key={c.clave}>{n(enHoja.valores[c.clave] ?? 0)}</td>)}<td className="tt">{$(enHoja.total)}</td></tr></tfoot>
            </table></div></div>
          </DeslizaSemana>
          <div className="lb-pie"><span className="solo-movil">Desliza para cambiar de semana</span><span className="solo-escritorio">Usa las flechas para cambiar de semana</span>
            <span className="lb-dots">{m.semanas.map((x) => <Link key={x.numero} href={url(x.numero)} scroll={false} aria-label={`Semana ${x.numero}`} className={x.numero === enHoja.numero ? "on" : ""} />)}</span></div>
        </section>
      )}
    </Periodo>
  );
}

async function Anio({ se, anio, hoy, pagina }: { se: Sesion; anio: string; hoy: string; pagina: number }) {
  const filas = await libretaAnio(se.barberia.id, anio, se.barberia.zonaHoraria);
  const con = filas.filter((f) => f.origen !== "vacio");
  type C = [string, (f: (typeof filas)[number]) => number];
  // Subtotal, rentas y sueldos solo salen si ese año los hubo; así no se repite la misma cifra en dos columnas.
  const cols: C[] = [
    ...(con.some((f) => f.subtotal !== f.total) ? [["Subtotal", (f) => f.subtotal] as C] : []),
    ["Le tocó al negocio", (f) => f.total],
    ...(con.some((f) => f.rentas) ? [["Rentas", (f) => f.rentas] as C] : []),
    ...(con.some((f) => f.descontado) ? [["Faltantes", (f) => f.descontado] as C] : []),
    ...(con.some((f) => f.sueldos) ? [["Sueldos", (f) => f.sueldos] as C] : []),
    ["Gastos", (f) => f.egresos],
  ];
  const max = Math.max(1, ...con.map((f) => Math.abs(f.utilidad)));
  const t = (k: C[1]) => con.reduce((a, f) => a + k(f), 0);
  const neto = (f: (typeof filas)[number]) => f.utilidad;
  return (
    <Periodo se={se} hoy={hoy} pagina={pagina} v={{ tipo: "anio", anio, filas }}>
      <div className="glass tabla-l angosta subir d1">
        <span className="lab">Mes por mes</span>
        <div className="desliza"><table>
          <thead><tr><th>{anio}</th>{cols.map(([k]) => <th key={k}>{k}</th>)}<th>Quedó</th></tr></thead>
          <tbody>
            {filas.map((f, i) => (
              <tr key={f.mes} className={f.origen === "vacio" ? "vacia" : ""}>
                <td className="f">{f.nombre}{f.origen === "historico" && <small className="tag-x">Excel</small>}</td>
                {f.origen === "vacio" ? <td colSpan={cols.length + 1}>{f.mes > hoy.slice(0, 7) ? "" : <span className="chip-p">Sin ventas</span>}</td> : <>
                  {cols.map(([k, v]) => <td key={k}>{$(v(f))}</td>)}
                  <td className={`tot ${f.utilidad < 0 ? "neg" : ""}`}><span className="barra-n"><i style={{ width: `${(Math.max(0, f.utilidad) / max) * 100}%`, animationDelay: `${0.2 + i * 0.05}s` }} /></span>{$(f.utilidad)}</td>
                </>}
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td className="f">Total</td>{cols.map(([k, v]) => <td key={k}>{$(t(v))}</td>)}<td className="tot">{$(t(neto))}</td></tr></tfoot>
        </table></div>
        {cols[0][0] === "Subtotal" && <p className="ayuda-txt">Subtotal es lo de quienes trabajan a comisión. Lo que le tocó al negocio suma también lo de quien tiene sueldo fijo.</p>}
      </div>
    </Periodo>
  );
}

async function Barberos({ se, anio, hoy, pagina }: { se: Sesion; anio: string; hoy: string; pagina: number }) {
  const datos = await libretaBarberos(se.barberia.id, anio, se.barberia.zonaHoraria);
  const { columnas, meses } = datos;
  const futuro = (m: string) => m > hoy.slice(0, 7);
  const tot = (k: string) => meses.reduce((a, m) => a + (m.valores[k] ?? 0), 0);
  return (
    <Periodo se={se} hoy={hoy} pagina={pagina} v={{ tipo: "barberos", anio, datos }}>
      {columnas.length > 0 && (
        <div className="glass tabla-l angosta subir d1">
          <span className="lab">Lo que cada barbero le dejó al negocio</span>
          <div className="desliza"><table>
            <thead><tr><th>{anio}</th>{columnas.map((c) => <th key={c.clave}>{c.nombre}<small>{c.hoy}</small></th>)}<th className="tot">Total</th></tr></thead>
            <tbody>{meses.map((m) => <tr key={m.mes} className={m.total ? "" : "vacia"}><td className="f">{m.nombre.split(" ")[0]}</td>{columnas.map((c) => <td key={c.clave}>{m.valores[c.clave] !== undefined ? $(m.valores[c.clave]) : futuro(m.mes) ? "" : <span className="chip-p">Sin ventas</span>}</td>)}<td className="tot">{m.total ? $(m.total) : ""}</td></tr>)}</tbody>
            <tfoot><tr><td className="f">Total</td>{columnas.map((c) => <td key={c.clave}>{$(tot(c.clave))}</td>)}<td className="tot">{$(meses.reduce((a, m) => a + m.total, 0))}</td></tr></tfoot>
          </table></div>
          <p className="ayuda-txt">{columnas.map((c) => `${c.nombre}: ${c.nota}.`).join(" ")}</p>
        </div>
      )}
    </Periodo>
  );
}

/**
 * Lo del negocio para la dueña: lo que sigue pendiente de depositar y los depósitos del mes, con los días que cubrió cada uno.
 * El efectivo de la dueña no es gasto ni ingreso nuevo; aquí solo se lleva la cuenta de lo que se le ha entregado.
 */
async function LoDuena({ barberiaId, mes, zona, nombreMes }: { barberiaId: string; mes: string; zona: string; nombreMes: string }) {
  const c = await cuentaDuena(barberiaId);
  const hoy = fechaLocal(new Date(), zona);
  const enMes = c.depositos.filter((d) => fechaLocal(d.creadoEn, zona).startsWith(mes));
  const delMes = enMes.filter((d) => d.tipo === "deposito");
  // Lo que bajó lo pendiente sin depósito: pagos al equipo con ese dinero y lo que Titular dio por saldado.
  const sinDeposito = enMes.filter((d) => d.tipo !== "deposito").reduce((a, d) => a + d.monto, 0);
  if (!c.partes.length && !delMes.length) return null;
  const ids = [...new Set([...c.pendientes, ...delMes.flatMap((d) => d.cubre)].map((x) => x.turnoId).filter((x): x is string => !!x))];
  const turnos = ids.length ? await db.select({ id: schema.turnosCaja.id, fecha: schema.turnosCaja.fechaOperativa }).from(schema.turnosCaja)
    .where(and(eq(schema.turnosCaja.barberiaId, barberiaId), inArray(schema.turnosCaja.id, ids))) : [];
  const diaDe = (id: string | null) => turnos.find((t) => t.id === id)?.fecha;
  const primero = c.pendientes[0] ? diaDe(c.pendientes[0].turnoId) ?? fechaLocal(c.pendientes[0].creadoEn, zona) : null;
  const cubre = (d: (typeof delMes)[number]) => {
    const f = d.cubre.map((x) => diaDe(x.turnoId)).filter((x): x is string => !!x).sort();
    // Para el contador, siempre la fecha (nunca "Hoy").
    return f.length ? (f[0] === f[f.length - 1] ? diaCortoDe(f[0], "") : `${diaCortoDe(f[0], "")} al ${diaCortoDe(f[f.length - 1], "")}`) : "";
  };
  return (
    <section className="glass lb-duena subir d1">
      <div className="entre"><span className="lab">Lo del negocio</span>{c.saldo > 0 && primero && <span className="muted chico-t">{desdeElDia(primero, hoy).replace(/^./, (x) => x.toUpperCase())}</span>}</div>
      <div className="lb-duena-r"><span>Pendiente de depositar</span><b className={`num ${c.saldo > 0 ? "lb-duena-pend" : ""}`}>{$(c.saldo)}</b></div>
      <div className="lb-duena-r"><span>Depositado en {nombreMes}</span><b className="num">{$(delMes.reduce((a, d) => a + d.monto, 0))}</b></div>
      {sinDeposito > 0 && <div className="lb-duena-r"><span>Saldado sin depósito en {nombreMes}</span><b className="num">{$(sinDeposito)}</b></div>}
      {delMes.length > 0 && (
        <div className="lb-duena-l">
          {[...delMes].reverse().map((d) => (
            <div key={d.id}><span>{diaCortoDe(fechaLocal(d.creadoEn, zona), "")}, {horaCorta(d.creadoEn, zona)}<small>{cubre(d) ? `Cubre ${cubre(d)}` : ""}</small></span><span className="num">{$(d.monto)}</span></div>
          ))}
        </div>
      )}
    </section>
  );
}
