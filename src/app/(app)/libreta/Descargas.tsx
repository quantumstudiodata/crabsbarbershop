"use client";

import { useState } from "react";
import { BotonCajon } from "@/components/Cajon";
import { Icono } from "@/components/Icono";
import { MESES, mesDeArchivo } from "@/lib/periodo";

type Datos = {
  /** Mes que se está viendo (AAAA-MM). */
  mes: string;
  /** Mes en curso (AAAA-MM). */
  actual: string;
  conDatos: string[];
  /** Meses que se llevaron en Excel antes de la app: solo tienen totales, sin registros. */
  soloTotales: string[];
  verGanancia: boolean;
};

const may = (t: string) => t[0].toUpperCase() + t.slice(1);
const nombreDe = (m: string) => MESES[Number(m.slice(5, 7)) - 1];
const finDe = (m: string) => `${m}-${String(new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate()).padStart(2, "0")}`;

/** Descargas ordenadas por fechas: lo de un mes y lo de todos los años. */
export function Descargas(p: Datos) {
  return <BotonCajon className="chipf" texto={<><Icono n="descargar" />Descargas</>} titulo="Descargas"><Lista {...p} /></BotonCajon>;
}

function Lista({ mes: inicial, actual, conDatos, soloTotales, verGanancia }: Datos) {
  const [mes, setMes] = useState(inicial);
  const [otro, setOtro] = useState(false);
  const [anio, setAnio] = useState(Number(inicial.slice(0, 4)));
  // Sin permiso para ver la ganancia solo se bajan registros, y esos meses no los tienen.
  const sirve = (m: string) => m === actual || (conDatos.includes(m) && (verGanancia || !soloTotales.includes(m)));
  const anterior = [...conDatos].reverse().find((m) => m < actual && sirve(m));
  const rapidos = [actual, ...(anterior ? [anterior] : [])];
  const primero = Math.min(Number(actual.slice(0, 4)), ...conDatos.filter(sirve).map((m) => Number(m.slice(0, 4))));
  const conAnio = (m: string) => may(nombreDe(m)) + (m.slice(0, 4) === actual.slice(0, 4) ? "" : ` ${m.slice(0, 4)}`);
  const completo = mesDeArchivo(mes);
  const elegido = !rapidos.includes(mes);
  const elegir = (m: string) => { setMes(m); setOtro(false); };
  return (
    <div className="descargas-l">
      <span className="lab">Del mes</span>
      <div className="desc-meses" role="group" aria-label="Mes">
        {rapidos.map((m) => <button type="button" key={m} className={`chipf ${m === mes ? "on" : ""}`} aria-pressed={m === mes} onClick={() => elegir(m)}>{conAnio(m)}</button>)}
        <button type="button" className={`chipf ${elegido ? "on" : ""}`} aria-expanded={otro} onClick={() => { setAnio(Number(mes.slice(0, 4))); setOtro(!otro); }}>
          {elegido ? `${may(nombreDe(mes).slice(0, 3))} ${mes.slice(0, 4)}` : "Otro mes"}<Icono n="abajo" className={`ic flecha-bp ${otro ? "girada" : ""}`} />
        </button>
      </div>
      {otro && (
        <div className="desc-otro">
          <div className="entre">
            <button type="button" className="icb" onClick={() => setAnio(anio - 1)} disabled={anio <= primero} aria-label="Año anterior"><Icono n="izquierda" /></button>
            <b>{anio}</b>
            <button type="button" className="icb" onClick={() => setAnio(anio + 1)} disabled={anio >= Number(actual.slice(0, 4))} aria-label="Año siguiente"><Icono n="derecha" /></button>
          </div>
          <div className="rejilla-m">
            {MESES.map((t, i) => {
              const m = `${anio}-${String(i + 1).padStart(2, "0")}`;
              return <button type="button" key={m} className={m === mes ? "ext" : ""} disabled={!sirve(m)} title={sirve(m) || m > actual ? undefined : "Sin información"} onClick={() => elegir(m)}>{t.slice(0, 3)}</button>;
            })}
          </div>
        </div>
      )}
      {verGanancia && <Archivo href={`/api/libreta?tipo=mes&mes=${mes}`} titulo="Resultado del mes" archivo={`Resultado ${completo}.xlsx`}
        que={soloTotales.includes(mes) ? "Lo que dejó cada barbero, los gastos y lo que quedó" : "Lo que dejó cada barbero por día, los gastos y lo que quedó"} />}
      {soloTotales.includes(mes)
        ? <div className="desc-no"><Icono n="descargar" /><span><b>Registros del mes</b><small>Este mes se llevó en Excel, aquí solo están sus totales</small></span></div>
        : <Archivo href={`/api/exportar?tipo=todo&desde=${mes}-01&hasta=${finDe(mes)}`} titulo="Registros del mes" que="Cada venta, egreso, corte y pago, para el contador" archivo={`Registros ${completo}.xlsx`} />}
      {verGanancia && <>
        <span className="lab" style={{ marginTop: 16 }}>De todos los años</span>
        <Archivo href="/api/libreta?tipo=anual" titulo="Resultado por año" que="Lo que quedó mes por mes" archivo="Resultado anual.xlsx" />
        <Archivo href="/api/libreta?tipo=barberos" titulo="Lo que deja cada barbero" que="Lo que cada quien le dejó al negocio, mes por mes" archivo="Por barbero.xlsx" />
      </>}
    </div>
  );
}

function Archivo({ href, titulo, que, archivo }: { href: string; titulo: string; que: string; archivo: string }) {
  return <a href={href}><Icono n="descargar" /><span><b>{titulo}</b><small>{que}</small><small className="desc-n">{archivo}</small></span></a>;
}
