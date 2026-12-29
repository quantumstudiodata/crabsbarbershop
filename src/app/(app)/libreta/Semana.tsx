import { Avatar } from "@/components/Avatar";
import { Ayuda } from "@/components/Ayuda";
import { Icono } from "@/components/Icono";
import { requerirSesion } from "@/lib/auth";
import { fechaLarga, lunesDe, sumarDias } from "@/lib/fechas";
import { comisionesDespues } from "@/lib/finanzasPeriodo";
import { finanzasSemana } from "@/lib/finanzasSemana";
import { formatoDinero } from "@/lib/money";
import { paginasDeGrupos } from "@/lib/paginas";
import { semanaDe } from "@/lib/semanas";
import { pendientesEquipo } from "./pendientes";
import { AnularEnFicha } from "./AnularEnFicha";
import { AbrirFicha, ElegirSemana, FilaPersona, type DetallePersona } from "./SemanaCliente";
import { Banda, corto, firma, GraficaQuedo, LoDestacado, LoPendiente, Paginas, POR_PAGINA } from "./Piezas";

const $ = (c: number) => formatoDinero(c);
const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const MES_C = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Lo que solo aparece dentro de la ventana de Equipo (llega por una acción del servidor) tiene que estar en esta página para que el navegador lo tenga. */
export const usadosEnVentana = [AnularEnFicha];

/**
 * Finanzas de una semana: lo que quedó con lo que entró y salió, lo pendiente con el equipo (y la renta por cobrar),
 * lo más destacado, los servicios y el historial de comisiones día por día, que sigue con las semanas anteriores.
 * Sin permiso de ver la ganancia, en lugar de lo que quedó sale lo que vendió el equipo.
 */
export async function Semana({ se, lunes, hoy, pagina }: { se: Awaited<ReturnType<typeof requerirSesion>>; lunes: string; hoy: string; pagina: number }) {
  const zona = se.barberia.zonaHoraria;
  const domingo = sumarDias(lunes, 6);
  const [f, pe, despues] = await Promise.all([finanzasSemana(se.barberia.id, lunes, zona, hoy), pendientesEquipo(se, hoy), comisionesDespues(se.barberia.id, domingo, zona)]);
  const verEquipo = se.puede("ventas.ver_todas") || se.puede("equipo.pagar");
  const verGanancia = se.puede("reportes.ganancia");
  const ayer = sumarDias(hoy, -1);
  const nombreDia = (x: string) => (x === hoy ? "Hoy" : x === ayer ? "Ayer" : `${DIAS[new Date(`${x}T12:00:00Z`).getUTCDay()]} ${Number(x.slice(8))} ${MES_C[Number(x.slice(5, 7)) - 1]}`);
  const rentas = pe.rentas;
  const esRenta = (id: string) => rentas.some((r) => r.id === id);

  // Comisión pendiente o pagada: lo que se le debe a cada quien cubre sus comisiones más recientes.
  const falta = new Map(pe.deben.map((d) => [d.id, d.debe - (despues.get(d.id) ?? 0)]));
  // Si lo que se debe no cubre toda la comisión de ese día, se dice cuánto falta de ella.
  const estado = new Map<string, "pendiente" | "pagada">();
  const faltaDe = new Map<string, number>();
  for (const d of f.dias) for (const p of d.personas) {
    if (p.comision <= 0 || esRenta(p.id)) continue;
    const r = falta.get(p.id) ?? 0;
    estado.set(`${d.fecha}:${p.id}`, r > 0 ? "pendiente" : "pagada");
    if (r > 0 && r < p.comision) faltaDe.set(`${d.fecha}:${p.id}`, r);
    falta.set(p.id, r - p.comision);
  }
  const comisionesDia = (dd: (typeof f.dias)[number]) => dd.personas.filter((p) => !esRenta(p.id)).reduce((a, p) => a + p.comision, 0);
  const { pagina: pag, paginas, grupos: dias } = paginasDeGrupos(f.dias, (dd) => dd.personas.length + dd.pagos.length + 1, pagina, POR_PAGINA);
  const urlPag = (n: number) => `/libreta?semana=${lunes}${n > 1 ? `&p=${n}` : ""}#historial`;
  const mesN = MESES[Number(f.mes.clave.slice(5)) - 1];
  const deLaSemana = f.dias.filter((x) => x.fecha >= lunes);

  return (
    <div className="fs">
      <section className="glass fs-cab subir" aria-label={verGanancia ? "Lo que quedó" : "Lo que vendió el equipo"}>
        <ElegirSemana lunes={lunes} hoy={hoy} />
        <div className="fs-cab-c">
          <div className="fs-cab-izq">
            {verGanancia ? (
              <>
                <div className="fs-quedo">
                  <span className="lab lab-ay">Te quedó esta semana<Ayuda titulo="Te quedó">Lo mismo que la Ganancia de Movimientos: lo que se vendió y las rentas de silla, menos los gastos y menos lo que le toca al equipo de lo que se vendió esta semana, aunque se le pague otro día. No es el dinero que hay en la caja ni en el banco.</Ayuda></span>
                  <b className="num">{firma(f.quedo)}</b>
                  {f.quedo < 0 && f.mayorGasto && <small>Salió más de lo que entró. El gasto más grande fue {f.mayorGasto.categoria}, {$(f.mayorGasto.monto)}.</small>}
                  <small>En todo {mesN} {f.mes.clave === hoy.slice(0, 7) ? "van" : "quedaron"} <b className="num">{firma(f.mes.quedo)}</b></small>
                </div>
                <div className="fs-cif">
                  <span><small>Entró</small><b className="num">+{$(f.entro)}</b></span>
                  <span><small>Al equipo</small><b className="num">{f.alEquipo > 0 ? "−" : ""}{$(f.alEquipo)}</b></span>
                  <span><small>Gastos</small><b className="num">{f.gastos > 0 ? "−" : ""}{$(f.gastos)}</b></span>
                </div>
              </>
            ) : (
              <>
                <div className="fs-quedo"><span className="lab">Vendió el equipo esta semana</span><b className="num">{$(f.vendido)}</b></div>
                <div className="fs-cif">
                  <span><small>Servicios</small><b className="num">{f.destacados.servicios}</b></span>
                  <span><small>Comisiones</small><b className="num">{$(deLaSemana.reduce((a, d) => a + comisionesDia(d), 0))}</b></span>
                </div>
              </>
            )}
          </div>
          {verGanancia && <GraficaQuedo titulo="Lo que quedó cada semana" puntos={f.semanas.map((w) => ({ texto: `Sem ${w.numero}`, v: w.quedo, conDatos: w.conDatos }))} />}
        </div>
        <LoPendiente se={se} pe={pe} regreso={`/libreta?semana=${lunes}`} />
      </section>

      <LoDestacado d={f.destacados} servicios={f.servicios} rentas={rentas} rentaCobrada={f.rentaCobrada} verEquipo={verEquipo} nombreDia={nombreDia} elPeriodo="en la semana" delPeriodo="de la semana" />

      <div className="fs-tit" id="historial">
        <b>Historial de comisiones</b>
        <span>{f.dias.length ? <em>Toca a alguien para ver su día</em> : ""}{verEquipo && <AbrirFicha id={null} clase="fs-ver">Ver a tu equipo<Icono n="derecha" /></AbrirFicha>}</span>
      </div>
      {dias.length ? (
        <section className="glass fs-hist subir d2">
          {dias.map((dd, i) => {
            const w = semanaDe(dd.fecha);
            // Al pasar a otra semana se dice cuál es: lo de arriba es solo de la semana elegida.
            const cambia = i ? w.lunes !== lunesDe(dias[i - 1].fecha) : w.lunes !== lunes;
            return (
              <div key={dd.fecha} className="fs-dia">
                {cambia && <p className="fs-sem">{w.titulo}, {w.rango.toLowerCase()}</p>}
                <Banda titulo={nombreDia(dd.fecha)} servicios={dd.servicios} comisiones={comisionesDia(dd)} />
                {dd.personas.map((p) => {
                  // Quien renta silla no cobra comisión: lo suyo es suyo y paga su renta aparte.
                  const renta = esRenta(p.id);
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
            );
          })}
        </section>
      ) : <section className="glass fs-vacio">{lunes > hoy ? "Esta semana todavía no empieza." : "No hubo servicios ni pagos al equipo en estas semanas."}</section>}
      <Paginas pagina={pag} paginas={paginas} url={urlPag} />
      {pag === paginas && dias.length > 0 && <p className="fs-mas">Para ver días más viejos, elige otra semana arriba o ve a Mes.</p>}
    </div>
  );
}
