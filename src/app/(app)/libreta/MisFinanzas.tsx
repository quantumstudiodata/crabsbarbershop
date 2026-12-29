import Link from "next/link";
import { Ayuda } from "@/components/Ayuda";
import { Icono } from "@/components/Icono";
import type { requerirSesion } from "@/lib/auth";
import { describirRegla } from "@/lib/comisiones";
import { fechaCorta, fechaLarga, finDeMes, lunesDe, sumarDias } from "@/lib/fechas";
import { comisionesDespues } from "@/lib/finanzasPeriodo";
import { finanzasPersona, mesesPersona, type DiaMio } from "@/lib/finanzasPersona";
import { formatoDinero } from "@/lib/money";
import { paginasDeGrupos } from "@/lib/paginas";
import { semanaDe } from "@/lib/semanas";
import { ganadoDe } from "../Ganado";
import { MiDia } from "./MiDia";
import { NavLibreta } from "./NavLibreta";
import { firma, GraficaQuedo, Paginas, POR_PAGINA } from "./Piezas";
import { ElegirAnio, ElegirMes, ElegirSemana } from "./SemanaCliente";

const $ = (c: number) => formatoDinero(c);
const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const mesN = (m: string) => MESES[Number(m.slice(5, 7)) - 1];
const mayus = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * Finanzas de quien atiende: solo lo suyo. A comisión: lo que ganó, lo que vendió, lo que ya le pagaron y lo que le falta recibir.
 * Con sueldo fijo no hay comisión que contar: sale lo que le pagaron. Con renta de silla: lo que cobró, lo que pagó de renta y lo que le quedó.
 * Siempre es la cuenta de quien tiene la sesión.
 */
export async function MisFinanzas({ se, vista, lunes, mes, anio, hoy, pagina }: {
  se: Awaited<ReturnType<typeof requerirSesion>>; vista: "semana" | "mes" | "anio"; lunes: string; mes: string; anio: string; hoy: string; pagina: number;
}) {
  const zona = se.barberia.zonaHoraria, bId = se.barberia.id, yo = se.usuario.id;
  const desde = vista === "semana" ? lunes : vista === "mes" ? `${mes}-01` : `${anio}-01-01`;
  const fin = vista === "semana" ? sumarDias(lunes, 6) : vista === "mes" ? finDeMes(`${mes}-01`) : `${anio}-12-31`;
  const hasta = fin > hoy ? hoy : fin;
  // La semana también trae las cinco anteriores: para la gráfica y para que el historial no se quede en uno o dos días.
  const leer = vista === "semana" ? sumarDias(lunes, -35) : desde;
  const [f, cuenta, despues, meses] = await Promise.all([
    finanzasPersona(bId, yo, leer, hasta, zona), ganadoDe(se, zona, hoy), comisionesDespues(bId, hasta, zona), vista === "mes" ? mesesPersona(bId, yo, zona) : [],
  ]);
  const t = f.entre(desde, hasta);
  const { renta } = f, tipo = f.regla?.tipo;
  const modo: "renta" | "sueldo" | "comision" = renta ? "renta" : tipo === "sueldo" ? "sueldo" : "comision";
  const cifra = (x: ReturnType<typeof f.entre>) => (modo === "renta" ? x.vendido - x.pagado : modo === "sueldo" ? x.pagado : x.comision);

  const actual = vista === "semana" ? lunes === lunesDe(hoy) : vista === "mes" ? mes === hoy.slice(0, 7) : anio === hoy.slice(0, 4);
  const cuando = vista === "semana" ? (actual ? "esta semana" : "esa semana") : vista === "mes" ? `en ${mesN(mes)}` : `en ${anio}`;
  const ayer = sumarDias(hoy, -1);
  const nombreDia = (x: string) => (x === hoy ? "Hoy" : x === ayer ? "Ayer" : `${DIAS[new Date(`${x}T12:00:00Z`).getUTCDay()]} ${Number(x.slice(8))} ${mesN(x).slice(0, 3)}`);

  // La gráfica: cada semana, o cada mes en el año.
  const puntos: { texto: string; v: number; conDatos?: boolean }[] = [];
  if (vista === "semana") for (let l = leer; l <= lunes; l = sumarDias(l, 7)) { const x = f.entre(l, sumarDias(l, 6)); puntos.push({ texto: `Sem ${semanaDe(l).numero}`, v: cifra(x), conDatos: x.conDatos }); }
  else if (vista === "mes") for (let l = lunesDe(desde); l <= hasta; l = sumarDias(l, 7)) { const a = l < desde ? desde : l, b = sumarDias(l, 6) < hasta ? sumarDias(l, 6) : hasta; puntos.push({ texto: `Del ${Number(a.slice(8))} al ${Number(b.slice(8))}`, v: cifra(f.entre(a, b)) }); }
  const porMes = vista !== "anio" ? [] : MESES.map((nombre, i) => { const m = `${anio}-${String(i + 1).padStart(2, "0")}`; return { m, nombre: mayus(nombre), x: f.entre(`${m}-01`, finDeMes(`${m}-01`)) }; }).filter((x) => x.x.conDatos);
  for (const x of porMes) puntos.push({ texto: x.nombre.slice(0, 3).toLowerCase(), v: cifra(x.x) });

  // Lo que le falta recibir cubre sus comisiones más recientes, igual que en las finanzas del negocio.
  let falta = (cuenta && !cuenta.renta ? cuenta.debe : 0) - (despues.get(yo) ?? 0);
  const estado = new Map<string, { estado: "" | "pendiente" | "pagada"; falta: number }>();
  for (const d of f.dias) {
    if (d.comision <= 0) continue;
    estado.set(d.fecha, { estado: falta > 0 ? "pendiente" : "pagada", falta: falta > 0 && falta < d.comision ? falta : 0 });
    falta -= d.comision;
  }

  const base = vista === "semana" ? `/libreta?semana=${lunes}` : `/libreta?vista=mes&mes=${mes}`;
  const { pagina: pag, paginas, grupos: dias } = paginasDeGrupos(vista === "anio" ? [] : f.dias, (d) => (d.servicios.length ? 1 : 0) + d.pagos.length, pagina, POR_PAGINA);

  // Lo más destacado y los servicios de esas fechas.
  const diaTop = [...t.dias].sort((a, b) => b.servicios.length - a.servicios.length)[0];
  const porServicio = new Map<string, { nombre: string; veces: number; monto: number }>();
  for (const x of t.dias.flatMap((d) => d.servicios)) { const g = porServicio.get(x.nombre) ?? { nombre: x.nombre, veces: 0, monto: 0 }; g.veces++; g.monto += x.precio; porServicio.set(x.nombre, g); }
  const servicios = [...porServicio.values()].sort((a, b) => b.veces - a.veces || b.monto - a.monto);
  const nServicios = (n: number) => `${n} ${n === 1 ? "servicio" : "servicios"}`;
  const paga = cuenta ? (cuenta.hoy ? "hoy" : `el ${fechaCorta(cuenta.pago)}`) : "";

  const filaPago = (p: DiaMio["pagos"][number], dia: string) => (
    <div key={p.id} className="fs-fila fs-pago">
      <span className="fs-fila-t"><b>{p.renta ? "Pagaste tu renta" : "Te pagaron"}</b><small>{dia}{p.forma ? `, ${p.forma.toLowerCase()}` : ""}</small></span>
      <span className="fs-fila-m"><b>{p.renta ? "−" : "+"}{$(p.monto)}</b><small>{p.renta ? "Renta" : "Recibido"}</small></span>
    </div>
  );

  return (
    <>
      <NavLibreta vista={vista} mes={mes} anio={anio} propias />
      <div className="fs">
        <section className="glass fs-cab subir" aria-label="Tus finanzas">
          {vista === "semana" ? <ElegirSemana lunes={lunes} hoy={hoy} /> : vista === "mes" ? <ElegirMes key={mes} mes={mes} hoy={hoy} conDatos={meses} /> : <ElegirAnio anio={anio} hoy={hoy} vista="anio" />}
          <div className="fs-cab-c">
            <div className="fs-cab-izq">
              <div className="fs-quedo">
                <span className="lab lab-ay">{modo === "renta" ? "Te quedó" : modo === "sueldo" ? "Te pagaron" : tipo === "mixto" ? "Ganaste de comisión" : "Ganaste"} {cuando}
                  <Ayuda titulo={modo === "renta" ? "Te quedó" : modo === "sueldo" ? "Te pagaron" : "Ganaste"}>{modo === "renta" ? "Lo que cobraste por tus servicios menos la renta de silla que pagaste en esas fechas."
                    : modo === "sueldo" ? "Los pagos de tu sueldo que ya se registraron en esas fechas."
                    : `Tu comisión de los servicios que hiciste en esas fechas, aunque todavía no te la paguen.${tipo === "mixto" ? " Tu sueldo va aparte." : ""} Las propinas tampoco se suman aquí. "Te pagaron" es lo que recibiste en esas fechas y puede ser de días anteriores.`}</Ayuda></span>
                <b className="num">{firma(cifra(t))}</b>
                {f.regla && <small>{describirRegla(f.regla, formatoDinero)}</small>}
              </div>
              <div className="fs-cif">
                <span><small>{renta ? "Cobraste" : "Vendiste"}</small><b className="num">{$(t.vendido)}</b></span>
                {modo !== "sueldo" && <span><small>{renta ? "Renta pagada" : "Te pagaron"}</small><b className="num">{renta && t.pagado > 0 ? "−" : ""}{$(t.pagado)}</b></span>}
                <span><small>Servicios</small><b className="num">{t.servicios}</b></span>
              </div>
            </div>
            <GraficaQuedo titulo={`${modo === "renta" ? "Lo que te quedó" : modo === "sueldo" ? "Lo que te pagaron" : "Lo que ganaste"} ${vista === "anio" ? "cada mes" : "cada semana"}`} puntos={puntos} />
          </div>
          {cuenta && (
            <div className="fs-pend"><div>
              <span className="fs-pend-t"><small>{renta ? "Debes hoy de renta" : "Te falta recibir hoy"}</small>
                <span>{cuenta.debe > 0 ? <b className="num">{$(cuenta.debe)}</b> : <b>{renta ? "Nada, vas al corriente" : "Nada, ya te pagaron todo"}</b>}</span></span>
              {cuenta.debe > 0 && <small className="fs-pend-n">{renta ? `Se paga ${paga}` : `Se te paga ${paga}`}</small>}
            </div></div>
          )}
        </section>

        {t.servicios > 0 && (
          <section className="glass fs-ren subir d1">
            <details className="fs-r">
              <summary>
                <span className="fs-r-t"><b>Lo más destacado</b><span><strong>{nombreDia(diaTop.fecha)}</strong> fue tu día con más trabajo</span></span>
                <span className="fs-r-d"><b className="num">{diaTop.servicios.length}</b><small>{diaTop.servicios.length === 1 ? "servicio" : "servicios"}</small></span><Icono n="abajo" />
              </summary>
              <div className="fs-tiles">
                <span><small>Tus propinas</small><b>{$(t.propinas)}</b><small>Aparte de lo que ganas</small></span>
                <span><small>Por cliente</small><b>{$(Math.round(t.vendido / t.clientes / 100) * 100)}</b><small>En promedio, {t.clientes} {t.clientes === 1 ? "cliente" : "clientes"}</small></span>
              </div>
            </details>
            <details className="fs-r">
              <summary>
                <span className="fs-r-t"><b>Tus servicios</b><span>El que más hiciste: <strong>{servicios[0].nombre}</strong>, {servicios[0].veces} {servicios[0].veces === 1 ? "vez" : "veces"}</span></span>
                <span className="fs-r-d"><b className="num">{t.servicios}</b><small>{t.servicios === 1 ? "servicio" : "servicios"}</small></span><Icono n="abajo" />
              </summary>
              <div className="fs-serv">{servicios.map((x) => <div key={x.nombre}><span className="fs-serv-n"><b>{x.nombre}</b></span><b className="num">{x.veces}</b><span className="num">{$(x.monto)}</span></div>)}</div>
            </details>
          </section>
        )}

        <div className="fs-tit" id="historial"><b>{vista === "anio" ? "Mes por mes" : "Día por día"}</b><span><em>{vista === "anio" ? "Toca un mes para ver sus días" : "Toca un día para ver tus servicios"}</em></span></div>
        {vista === "anio" ? (porMes.length ? (
          <section className="glass fs-hist subir d2"><div className="fs-dia">
            {[...porMes].reverse().map(({ m, nombre, x }) => (
              <Link key={m} href={`/libreta?vista=mes&mes=${m}`} className="fs-fila">
                <span className="fs-fila-t"><b>{nombre}</b><small>{nServicios(x.servicios)}{modo === "sueldo" ? "" : renta ? `, renta ${$(x.pagado)}` : `, te pagaron ${$(x.pagado)}`}</small></span>
                <span className="fs-fila-m"><b className="fuerte">{firma(cifra(x))}</b><small>{renta ? "Cobraste" : "Vendiste"} {$(x.vendido)}</small></span>
              </Link>
            ))}
          </div></section>
        ) : <section className="glass fs-vacio">No tienes ventas ni pagos en {anio}.</section>)
        : dias.length ? (
          <section className="glass fs-hist subir d2"><div className="fs-dia">
            {dias.map((d, i) => {
              const w = semanaDe(d.fecha);
              // Al pasar a otra semana se dice cuál es.
              const cambia = i ? w.lunes !== lunesDe(dias[i - 1].fecha) : vista === "mes" || w.lunes !== lunes;
              return [
                cambia && <p key={`w${d.fecha}`} className="fs-sem">{w.titulo}, {w.rango.toLowerCase()}</p>,
                d.servicios.length > 0 && <MiDia key={d.fecha} d={{ titulo: nombreDia(d.fecha), dia: fechaLarga(d.fecha), servicios: d.servicios, vendido: d.vendido, comision: d.comision, renta, ...(estado.get(d.fecha) ?? { estado: "" as const, falta: 0 }) }} />,
                ...d.pagos.map((p) => filaPago(p, nombreDia(d.fecha))),
              ];
            })}
          </div></section>
        ) : <section className="glass fs-vacio">No tienes servicios ni pagos {vista === "semana" ? "en estas semanas" : cuando}.</section>}
        {vista !== "anio" && <Paginas pagina={pag} paginas={paginas} url={(n) => `${base}${n > 1 ? `&p=${n}` : ""}#historial`} />}
      </div>
    </>
  );
}
