import { lunesDe, sumarDias } from "./fechas";

// Semanas de lunes a domingo, para Finanzas. Sirve en el servidor y en el navegador.

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MES_CORTO = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const dia = (f: string) => Number(f.slice(8));
const mesDe = (f: string) => Number(f.slice(5, 7)) - 1;

/** La semana a la que pertenece una fecha. Cuenta para el mes de su jueves, como en un calendario de trabajo. */
export function semanaDe(f: string) {
  const lunes = lunesDe(f), domingo = sumarDias(lunes, 6), jueves = sumarDias(lunes, 3);
  const mismoMes = lunes.slice(0, 7) === domingo.slice(0, 7);
  return {
    lunes, domingo, mes: jueves.slice(0, 7), numero: Math.ceil(dia(jueves) / 7),
    titulo: `Semana ${Math.ceil(dia(jueves) / 7)} de ${MESES[mesDe(jueves)]}`,
    rango: mismoMes ? `Del ${dia(lunes)} al ${dia(domingo)}` : `Del ${dia(lunes)} ${MES_CORTO[mesDe(lunes)]} al ${dia(domingo)} ${MES_CORTO[mesDe(domingo)]}`,
  };
}

/** Las semanas de un mes (AAAA-MM), de la primera a la última. */
export function semanasDelMes(ym: string) {
  const xs: ReturnType<typeof semanaDe>[] = [];
  for (let l = lunesDe(sumarDias(`${ym}-01`, 3)); semanaDe(l).mes <= ym; l = sumarDias(l, 7)) if (semanaDe(l).mes === ym) xs.push(semanaDe(l));
  return xs;
}
