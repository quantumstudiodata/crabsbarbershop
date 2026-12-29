import { Avatar } from "@/components/Avatar";
import { Ayuda } from "@/components/Ayuda";
import { Icono } from "@/components/Icono";
import type { requerirSesion } from "@/lib/auth";
import { comisionesDespues, finanzasPeriodo, hastaDe } from "@/lib/finanzasPeriodo";
import type { FilaAnio, libretaBarberos, MesLibreta } from "@/lib/libreta";
import { finDeMes, lunesDe, sumarDias } from "@/lib/fechas";
import { formatoDinero } from "@/lib/money";
import { paginasDeGrupos } from "@/lib/paginas";
import { semanaDe } from "@/lib/semanas";
import { pendientesEquipo } from "./pendientes";
import { AbrirFicha, ElegirAnio, ElegirMes, FilaPersona, type DetallePersona } from "./SemanaCliente";
import { Banda, corto, firma, GraficaQuedo, LoDestacado, LoPendiente, Paginas, POR_PAGINA } from "./Piezas";

const $ = (c: number) => formatoDinero(c);
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MES_C = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const nomMes = (m: string) => { const t = MESES[Number(m.slice(5, 7)) - 1]; return t.charAt(0).toUpperCase() + t.slice(1); };

export type VistaPeriodo =
  | { tipo: "mes"; mes: string; libreta: MesLibreta; conDatos: string[] }
  | { tipo: "anio"; anio: string; filas: FilaAnio[] }
  | { tipo: "barberos"; anio: string; datos: Awaited<ReturnType<typeof libretaBarberos>> };

/**
 * Mes, Año y Por barbero con la misma forma que la semana: la tarjeta con lo que quedó y la gráfica, lo más destacado,
 * lo propio de cada vista (`children`: la hoja de la libreta o la tabla del año) y el historial de comisiones por páginas.
 */
export async function Periodo({ se, v, hoy, pagina, children }: { se: Awaited<ReturnType<typeof requerirSesion>>; v: VistaPeriodo; hoy: string; pagina: number; children?: React.ReactNode }) {
  const zona = se.barberia.zonaHoraria, bId = se.barberia.id;
  const desde = v.tipo === "mes" ? `${v.mes}-01` : `${v.anio}-01-01`;
  const hasta = hastaDe(v, hoy);
  const [f, pe, despues] = await Promise.all([finanzasPeriodo(bId, desde, hasta, zona, v.tipo === "mes" ? "semana" : "mes"), pendientesEquipo(se, hoy), comisionesDespues(bId, hasta, zona)]);
  const verEquipo = se.puede("ventas.ver_todas") || se.puede("equipo.pagar");
  const verGanancia = se.puede("reportes.ganancia");
  const elPeriodo = v.tipo === "mes" ? `en ${MESES[Number(v.mes.slice(5)) - 1]}` : `en ${v.anio}`;
  const numSemana = (lunes: string) => (v.tipo === "mes" ? v.libreta.semanas.find((x) => lunesDe(x.dias[0].fecha) === lunes)?.numero : undefined) ?? semanaDe(lunes).numero;
  const nombreGrupo = (k: string) => {
    if (v.tipo !== "mes") return nomMes(k);
    // Mismo número que en la hoja del mes, y solo con los días de este mes.
    const a = Number((k < desde ? desde : k).slice(8)), fin = sumarDias(k, 6), b = Number((fin > finDeMes(desde) ? finDeMes(desde) : fin).slice(8));
    return `Semana ${numSemana(k)}, ${a === b ? a : `${a} al ${b}`}`;
  };
  const nombreDia = (x: string) => `${DIAS[new Date(`${x}T12:00:00Z`).getUTCDay()]} ${Number(x.slice(8))} ${MES_C[Number(x.slice(5, 7)) - 1]}`;

  // Comisión pendiente o pagada: lo que se le debe a cada quien cubre sus comisiones más recientes.
  const esRenta = (id: string) => pe.rentas.some((r) => r.id === id);
  const falta = new Map(pe.deben.map((d) => [d.id, d.debe - (despues.get(d.id) ?? 0)]));
  const estado = new Map<string, { e: "pendiente" | "pagada"; falta: number }>();
  for (const g of f.grupos) for (const p of g.personas) {
    if (p.comision <= 0 || esRenta(p.id)) continue;
    const r = falta.get(p.id) ?? 0;
    estado.set(`${g.clave}:${p.id}`, { e: r > 0 ? "pendiente" : "pagada", falta: r > 0 && r < p.comision ? r : 0 });
    falta.set(p.id, r - p.comision);
  }
  const comisionesDe = (ps: { id: string; comision: number }[]) => ps.filter((p) => !esRenta(p.id)).reduce((a, p) => a + p.comision, 0);
  const detalle = (p: (typeof f.grupos)[number]["personas"][number], clave: string, etiqueta?: string): DetallePersona => {
    const renta = esRenta(p.id), e = renta ? undefined : estado.get(`${clave}:${p.id}`);
    return { id: p.id, nombre: p.nombre, avatar: p.avatar, dia: etiqueta ?? nombreGrupo(clave), servicios: [], grupos: p.lista, nServicios: p.servicios, vendido: p.vendido,
      comision: renta ? 0 : p.comision, estado: e?.e ?? "", falta: e?.falta ?? 0, modo: renta ? "Renta de silla" : pe.modos[p.id] ?? "", puedeFicha: verEquipo, etiqueta };
  };

  // Por barbero: el historial va por persona, y dentro de cada quien, mes por mes.
  type Grupo = { clave: string; titulo: string; servicios: number; comisiones: number; filas: React.ReactNode[] };
  const grupos: Grupo[] = v.tipo === "barberos"
    ? [...new Set(f.grupos.flatMap((g) => g.personas.map((p) => p.id)))]
      .map((id) => ({ id, meses: f.grupos.flatMap((g) => { const p = g.personas.find((x) => x.id === id); return p ? [{ g, p }] : []; }) }))
      .sort((a, b) => b.meses.reduce((t, m) => t + m.p.vendido, 0) - a.meses.reduce((t, m) => t + m.p.vendido, 0))
      .map(({ id, meses }) => ({
        clave: id, titulo: meses[0].p.nombre, servicios: meses.reduce((t, m) => t + m.p.servicios, 0), comisiones: esRenta(id) ? 0 : meses.reduce((t, m) => t + m.p.comision, 0),
        filas: meses.map(({ g, p }) => <FilaPersona key={g.clave} p={detalle(p, g.clave, nomMes(g.clave))} />),
      }))
    : f.grupos.map((g) => ({
      clave: g.clave, titulo: nombreGrupo(g.clave), servicios: g.servicios, comisiones: comisionesDe(g.personas),
      filas: [
        ...g.personas.map((p) => <FilaPersona key={p.id} p={detalle(p, g.clave)} />),
        ...g.pagos.map((x) => (
          <div key={`${x.persona}-${x.tipo}`} className="fs-fila fs-pago">
            <Avatar avatar={x.avatar} nombre={x.nombre} t={30} />
            <span className="fs-fila-t"><b>{corto(x.nombre)}</b><small>{x.tipo === "renta" ? "Pagó su renta" : "Se le pagó"}{x.veces > 1 ? `, ${x.veces} pagos` : ""}</small></span>
            <span className="fs-fila-m"><b>{x.tipo === "renta" ? `+${$(x.monto)}` : `−${$(x.monto)}`}</b><small>{x.tipo === "renta" ? "Renta, cobrada" : "Pago"}</small></span>
          </div>
        )),
      ],
    }));
  const { pagina: pag, paginas, grupos: enPagina } = paginasDeGrupos(grupos, (b) => b.filas.length + 1, pagina, POR_PAGINA);
  const base = v.tipo === "mes" ? `/libreta?vista=mes&mes=${v.mes}` : `/libreta?vista=${v.tipo}&anio=${v.anio}`;
  const urlPag = (n: number) => `${base}${n > 1 ? `&p=${n}` : ""}#historial`;

  const g = f.ganancia;
  // La cifra de la tarjeta. Un mes o un año con datos del Excel de antes no tiene lo vendido, solo lo que le tocó al negocio.
  const cifra = (() => {
    if (!verGanancia) return { titulo: `Vendió el equipo ${elPeriodo}`, monto: $(f.vendido), ayuda: null, partes: [["Servicios", String(f.destacados.servicios)], ["Comisiones", $(f.grupos.reduce((a, x) => a + comisionesDe(x.personas), 0))]], grafica: null };
    const resta = (n: number) => (n > 0 ? `−${$(n)}` : $(0));
    const quedo = "Lo que se vendió y las rentas de silla, menos los gastos del negocio y menos lo que le toca al equipo de lo que se vendió en esas fechas. No es el dinero que hay en la caja ni en el banco.";
    if (v.tipo === "mes") return {
      titulo: `Te quedó ${elPeriodo}`, monto: firma(v.libreta.utilidad), ayuda: quedo,
      partes: v.libreta.historico ? [["Le tocó al negocio", `+${$(v.libreta.total)}`], ["Gastos", resta(v.libreta.egresosTotal)]] : [["Entró", `+${$(g.entro)}`], ["Al equipo", resta(g.alEquipo)], ["Gastos", resta(g.egresos)]],
      grafica: v.libreta.historico ? null : { titulo: "Lo que quedó cada semana", puntos: f.semanas.map((x) => ({ texto: `Sem ${numSemana(x.clave)}`, v: x.quedo })) },
    };
    if (v.tipo === "anio") {
      const con = v.filas.filter((x) => x.origen !== "vacio"), t = (k: (x: FilaAnio) => number) => con.reduce((a, x) => a + k(x), 0);
      const sueldos = t((x) => x.sueldos);
      return { titulo: `Te quedó ${elPeriodo}`, monto: firma(t((x) => x.utilidad)), ayuda: quedo,
        partes: [["Le tocó al negocio", `+${$(t((x) => x.total + x.rentas + x.descontado))}`], ...(sueldos ? [["Sueldos", resta(sueldos)]] : []), ["Gastos", resta(t((x) => x.egresos))]],
        grafica: { titulo: "Lo que quedó cada mes", puntos: con.map((x) => ({ texto: MES_C[Number(x.mes.slice(5)) - 1], v: x.utilidad })) } };
    }
    const con = v.datos.meses.filter((m) => m.total);
    return { titulo: `Le dejaron los barberos al negocio ${elPeriodo}`, monto: $(v.datos.meses.reduce((a, m) => a + m.total, 0)), ayuda: "Lo que cobró cada barbero menos su comisión. Todavía no se le restan los gastos del negocio.",
      partes: v.datos.columnas.map((c) => [c.hoy ? `${c.nombre}, ${c.hoy}` : c.nombre, $(v.datos.meses.reduce((a, m) => a + (m.valores[c.clave] ?? 0), 0))]),
      grafica: { titulo: "Lo que dejaron cada mes", puntos: con.map((m) => ({ texto: MES_C[Number(m.mes.slice(5)) - 1], v: m.total })) } };
  })();

  return (
    <div className={`fs fs-${v.tipo}`}>
      <section className="glass fs-cab subir" aria-label={cifra.titulo}>
        {v.tipo === "mes" ? <ElegirMes key={v.mes} mes={v.mes} hoy={hoy} conDatos={v.conDatos} /> : <ElegirAnio anio={v.anio} hoy={hoy} vista={v.tipo} />}
        <div className="fs-cab-c">
          <div className="fs-cab-izq">
            <div className="fs-quedo"><span className={`lab ${cifra.ayuda ? "lab-ay" : ""}`}>{cifra.titulo}{cifra.ayuda && <Ayuda titulo={v.tipo === "barberos" ? "Lo que dejaron" : "Te quedó"}>{cifra.ayuda}</Ayuda>}</span><b className="num">{cifra.monto}</b></div>
            <div className="fs-cif">{cifra.partes.map(([t, m]) => <span key={t}><small>{t}</small><b className="num">{m}</b></span>)}</div>
          </div>
          {cifra.grafica && <GraficaQuedo titulo={cifra.grafica.titulo} puntos={cifra.grafica.puntos} />}
        </div>
        {v.tipo !== "barberos" && <LoPendiente se={se} pe={pe} regreso={base} />}
      </section>

      {v.tipo !== "barberos" && <LoDestacado d={f.destacados} servicios={f.servicios} rentas={g.rentas ? pe.rentas : []} rentaCobrada={g.rentas} verEquipo={verEquipo} nombreDia={nombreDia} elPeriodo={elPeriodo} delPeriodo={v.tipo === "mes" ? "del mes" : "del año"} />}
      {children}

      <div className="fs-tit" id="historial">
        <b>{v.tipo === "barberos" ? "Lo que vendió y ganó cada quien" : "Historial de comisiones"}</b>
        <span>{grupos.length ? <em>{v.tipo === "barberos" ? "Toca un mes para ver sus servicios" : "Toca a alguien para ver sus servicios"}</em> : ""}{verEquipo && <AbrirFicha id={null} clase="fs-ver">Ver a tu equipo<Icono n="derecha" /></AbrirFicha>}</span>
      </div>
      {enPagina.length ? (
        <section className="glass fs-hist subir d2">
          {enPagina.map((b) => <div key={b.clave} className="fs-dia"><Banda titulo={b.titulo} servicios={b.servicios} comisiones={b.comisiones} />{b.filas}</div>)}
        </section>
      ) : <section className="glass fs-vacio">No hay ventas registradas en la página {elPeriodo}.</section>}
      <Paginas pagina={pag} paginas={paginas} url={urlPag} />
    </div>
  );
}
