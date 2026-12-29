import { registrarGastosAutomaticos } from "@/lib/gastosAuto";
import { redirect } from "next/navigation";
import { AvisoUrl } from "@/components/Encabezado";
import { requerirSesion } from "@/lib/auth";
import { fechaLocal, lunesDe } from "@/lib/fechas";
import { libretaAnio, libretaBarberos, libretaMes, mesesConDatos, mesesDeDescarga } from "@/lib/libreta";
import { Descargas } from "./Descargas";
import { MisFinanzas } from "./MisFinanzas";
import { NavLibreta } from "./NavLibreta";
import { Periodo } from "./Periodo";
import { Semana } from "./Semana";
import { VentanaEquipo } from "./SemanaCliente";
import { liquidarAutomaticos } from "@/lib/pagosAuto";
import { asentarCitasPagadas } from "@/lib/pagos";

export const metadata = { title: "Finanzas" };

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
  return <Periodo se={se} hoy={hoy} pagina={pagina} v={{ tipo: "anio", anio, filas }} />;
}

async function Barberos({ se, anio, hoy, pagina }: { se: Sesion; anio: string; hoy: string; pagina: number }) {
  const datos = await libretaBarberos(se.barberia.id, anio, se.barberia.zonaHoraria);
  return <Periodo se={se} hoy={hoy} pagina={pagina} v={{ tipo: "barberos", anio, datos }} />;
}
