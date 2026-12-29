import { registrarGastosAutomaticos } from "@/lib/gastosAuto";
import { redirect } from "next/navigation";
import { AvisoUrl } from "@/components/Encabezado";
import { requerirSesion } from "@/lib/auth";
import { fechaLocal, lunesDe } from "@/lib/fechas";
import { libretaAnio, libretaBarberos, libretaMes, mesesConDatos, mesesDeDescarga } from "@/lib/libreta";
import { formatoDinero } from "@/lib/money";
import { Descargas } from "./Descargas";
import { MisFinanzas } from "./MisFinanzas";
import { NavLibreta } from "./NavLibreta";
import { Periodo } from "./Periodo";
import { Semana } from "./Semana";
import { VentanaEquipo } from "./SemanaCliente";
import { liquidarAutomaticos } from "@/lib/pagosAuto";
import { asentarCitasPagadas } from "@/lib/pagos";

export const metadata = { title: "Finanzas" };

const $ = (c: number) => formatoDinero(c);

export default async function Libreta({ searchParams }: { searchParams: Promise<{ vista?: string; mes?: string; anio?: string; semana?: string; p?: string; equipo?: string; ficha?: string; aviso?: string; error?: string }> }) {
  const s = await requerirSesion();
  await registrarGastosAutomaticos(s.barberia.id);
  await liquidarAutomaticos(s.barberia.id);
  await asentarCitasPagadas(s.barberia.id);
  // Quien atiende y no ve las finanzas del negocio tiene aquí las suyas.
  const propias = !s.puede("reportes.exportar");
  if (propias && s.usuario.rol !== "barbera" && s.usuario.rol !== "encargada") redirect("/?aviso=sin-permiso");
  const q = await searchParams;
  const zona = s.barberia.zonaHoraria;
  const hoy = fechaLocal(new Date(), zona);
  // Lo que le queda al negocio (y los reportes que lo traen) es de quien tiene ese permiso; los demás ven lo vendido y lo del equipo.
  const verGanancia = s.puede("reportes.ganancia");
  // Abre en el mes: una sola semana puede salir negativa solo porque ahí se pagó la renta. Con ?semana=AAAA-MM-DD se abre esa semana.
  const conSemana = /^20\d\d-\d\d-\d\d$/.test(q.semana ?? "");
  const porSemana = q.vista === "semana" || (!q.vista && conSemana);
  const vista = porSemana ? "semana" : verGanancia && (q.vista === "anio" || q.vista === "barberos") ? q.vista : "mes";
  const lunes = conSemana && q.semana! <= hoy ? lunesDe(q.semana!) : lunesDe(hoy);
  const mes = /^20\d\d-(0[1-9]|1[0-2])$/.test(q.mes ?? "") && q.mes! <= hoy.slice(0, 7) ? q.mes! : hoy.slice(0, 7);
  const anio = /^20\d\d$/.test(q.anio ?? "") && q.anio! <= hoy.slice(0, 4) ? q.anio! : hoy.slice(0, 4);
  if (propias) return <><AvisoUrl aviso={q.aviso} error={q.error} /><MisFinanzas se={s} vista={porSemana ? "semana" : q.vista === "anio" ? "anio" : "mes"} lunes={lunes} mes={mes} anio={anio} hoy={hoy} pagina={Number(q.p) || 1} /></>;
  const { conDatos, soloTotales } = await mesesDeDescarga(s.barberia.id, zona);

  const verEquipo = s.puede("ventas.ver_todas") || s.puede("equipo.pagar");
  const inicio = !verEquipo ? null : q.ficha && /^[0-9a-f-]{36}$/.test(q.ficha) ? { id: q.ficha } : q.equipo ? { id: null } : null;
  const pagina = Number(q.p) || 1;
  return (
    <>
      <AvisoUrl aviso={q.aviso} error={q.error} />
      <NavLibreta vista={vista} mes={mes} anio={anio} todas={verGanancia}
        descargas={<Descargas mes={mes} actual={hoy.slice(0, 7)} conDatos={conDatos} soloTotales={soloTotales} verGanancia={verGanancia} />} />
      <VentanaEquipo inicio={inicio}>
        {vista === "semana" ? <Semana se={s} lunes={lunes} hoy={hoy} pagina={pagina} />
          : vista === "mes" ? <Mes se={s} mes={mes} hoy={hoy} pagina={pagina} />
          : vista === "anio" ? <Anio se={s} anio={anio} hoy={hoy} pagina={pagina} />
          : <Barberos se={s} anio={anio} hoy={hoy} pagina={pagina} />}
      </VentanaEquipo>
    </>
  );
}

type Sesion = Awaited<ReturnType<typeof requerirSesion>>;

async function Mes({ se, mes, hoy, pagina }: { se: Sesion; mes: string; hoy: string; pagina: number }) {
  const zona = se.barberia.zonaHoraria, bId = se.barberia.id;
  const [m, conDatos] = await Promise.all([libretaMes(bId, mes, zona), mesesConDatos(bId, zona)]);
  return (
    <Periodo se={se} hoy={hoy} pagina={pagina} v={{ tipo: "mes", mes, libreta: m, conDatos }}>
      {se.puede("reportes.ganancia") && m.historico && <p className="aviso-sutil">Este mes se llevó en Excel. Aquí solo están sus totales.</p>}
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
