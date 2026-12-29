import ExcelJS from "exceljs";
import type { ColumnaAnual, FilaAnio, MesLibreta } from "./libreta";

// Los reportes para el contador, con fórmulas para que pueda seguir editándolos. Cada archivo dice arriba qué refleja.

const SIN = "Sin ventas";
const MONEDA = '_-"$"* #,##0.00_-;-"$"* #,##0.00_-;_-"$"* "-"??_-;_-@_-';
/** Para lo vendido: un total en cero dice "Sin ventas" en lugar de un guion. */
const MONEDA_SIN = `_-"$"* #,##0.00_-;-"$"* #,##0.00_-;"${SIN}";@`;
const pesos = (centavos: number) => centavos / 100;
const letra = (n: number) => { let s = ""; for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s; return s; };
const BORDE: Partial<ExcelJS.Borders> = { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } };
const RELLENO: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9E1F2" } };
const GRIS = { argb: "FF6B7780" };

function encabezado(h: ExcelJS.Worksheet, fila: number, col: number, textos: string[]) {
  textos.forEach((t, i) => {
    const c = h.getCell(fila, col + i);
    c.value = t; c.font = { bold: true }; c.fill = RELLENO; c.border = BORDE; c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  });
}
/** Un monto (en centavos) o una fórmula con su resultado, para que también se vea en la vista previa del celular. */
function dinero(c: ExcelJS.Cell, v: number | { formula: string; result: number }, fmt = MONEDA, negrita = false) {
  c.value = typeof v === "number" ? pesos(v) : { formula: v.formula, result: pesos(v.result) };
  c.numFmt = fmt; c.border = BORDE;
  if (fmt === MONEDA_SIN) c.alignment = { horizontal: "right" };
  if (negrita) c.font = { bold: true };
}
/** Lo de una persona: su monto, "Sin ventas" si ya pasó y no hubo, o en blanco si todavía no llega. */
function deQuien(c: ExcelJS.Cell, v: number | undefined, futuro: boolean) {
  if (v !== undefined) { dinero(c, v); return; }
  c.border = BORDE;
  if (!futuro) { c.value = SIN; c.font = { color: GRIS }; c.alignment = { horizontal: "right" }; }
}
function texto(c: ExcelJS.Cell, t: string, negrita = false) { c.value = t; c.border = BORDE; if (negrita) c.font = { bold: true }; }

/** El título y, debajo, qué refleja el archivo. Regresa la fila donde sigue lo demás. */
function presentacion(h: ExcelJS.Worksheet, col: number, titulo: string, lineas: string[]) {
  const c = h.getCell(1, col);
  c.value = titulo; c.font = { bold: true, size: 14 };
  const q = h.getCell(2, col); q.value = "Qué refleja este documento"; q.font = { bold: true };
  lineas.forEach((t, i) => {
    const f = 3 + i;
    h.mergeCells(f, col, f, col + 5);
    const x = h.getCell(f, col);
    x.value = t; x.font = { color: GRIS }; x.alignment = { wrapText: true, vertical: "top" };
    h.getRow(f).height = 15.5 * Math.ceil(t.length / 78);
  });
  return 3 + lineas.length + 1;
}

/** Hoja del mes: una tabla por semana, el resumen de semanas, los egresos y la utilidad. */
export async function excelMes(negocio: string, m: MesLibreta) {
  const libro = new ExcelJS.Workbook();
  const h = libro.addWorksheet(m.titulo);
  const cols = m.columnas, colTot = 2 + cols.length;
  const cabeza = [...cols.map((c) => c.nombre), "Total"];
  h.columns = Array.from({ length: Math.max(colTot, 6) }, (_, i) => ({ width: i === 0 ? 18 : i === 4 ? 24 : 15 }));
  let f = presentacion(h, 1, `${negocio.toUpperCase()} ${m.titulo}`, m.historico ? [
    "Los totales de un mes que se llevó en el Excel anterior, tal como estaban: lo que le tocó al negocio, los gastos y lo que quedó. No hay detalle por día.",
  ] : [
    "Lo que cada barbero le dejó al negocio cada día: lo que cobró menos su comisión. No es lo que vendió ni lo que ganó el barbero.",
    `"${SIN}" es un día en que esa persona no cobró nada. Los días que todavía no llegan van en blanco.`,
    "En Egresos solo van los gastos del negocio. Los pagos al equipo van aparte y no se restan, porque a cada monto ya se le quitó la comisión.",
    ...(cols.some((c) => c.sueldo) ? ["De quien gana sueldo se pone todo lo que cobró, y su sueldo se resta al final."] : []),
    "Utilidad es lo que le quedó al negocio en el mes, igual que \"Te quedó\" en Finanzas de la página.",
  ]);

  let filaTotal = 0;
  if (m.historico) {
    // Solo sus totales, abajo.
  } else {
    const totalesSemana: { fila: number; valores: Record<string, number>; total: number; futura: boolean }[] = [];
    for (const s of m.semanas) {
      encabezado(h, f, 1, ["Fecha", ...cabeza]);
      const ini = f + 1;
      for (const d of s.dias) {
        f++;
        const futuro = d.fecha > m.hoy;
        texto(h.getCell(f, 1), d.etiqueta);
        cols.forEach((c, i) => deQuien(h.getCell(f, 2 + i), d.valores[c.clave], futuro));
        if (futuro) h.getCell(f, colTot).border = BORDE;
        else dinero(h.getCell(f, colTot), { formula: `SUM(B${f}:${letra(colTot - 1)}${f})`, result: d.total }, MONEDA_SIN);
      }
      const futura = s.dias.every((d) => d.fecha > m.hoy);
      f++;
      texto(h.getCell(f, 1), "TOTAL:", true);
      for (let c = 2; c <= colTot; c++) {
        if (futura) { h.getCell(f, c).border = BORDE; continue; }
        dinero(h.getCell(f, c), { formula: `SUM(${letra(c)}${ini}:${letra(c)}${f - 1})`, result: c === colTot ? s.total : s.valores[cols[c - 2].clave] ?? 0 }, MONEDA_SIN, true);
      }
      totalesSemana.push({ fila: f, valores: s.valores, total: s.total, futura });
      f += 3;
    }
    // Resumen por semana
    encabezado(h, f, 1, ["Semana", ...cabeza]);
    const iniSem = f + 1;
    totalesSemana.forEach((t, i) => {
      f++;
      const c0 = h.getCell(f, 1); c0.value = i + 1; c0.border = BORDE; c0.alignment = { horizontal: "center" };
      for (let c = 2; c <= colTot; c++) {
        if (t.futura) { h.getCell(f, c).border = BORDE; continue; }
        dinero(h.getCell(f, c), { formula: `${letra(c)}${t.fila}`, result: c === colTot ? t.total : t.valores[cols[c - 2].clave] ?? 0 }, MONEDA_SIN);
      }
    });
    f++;
    filaTotal = f;
    texto(h.getCell(f, 1), "TOTAL:", true);
    for (let c = 2; c <= colTot; c++) {
      const v = c === colTot ? m.total : totalesSemana.reduce((a, t) => a + (t.valores[cols[c - 2].clave] ?? 0), 0);
      dinero(h.getCell(f, c), { formula: `SUM(${letra(c)}${iniSem}:${letra(c)}${f - 1})`, result: v }, MONEDA_SIN, true);
    }
    f += 2;
  }

  // Egresos a la izquierda y la utilidad a la derecha.
  encabezado(h, f, 2, ["Egreso", "Cantidad"]);
  encabezado(h, f, 5, ["Resumen del mes", "Total"]);
  const iniEg = f + 1;
  const egresos = m.egresos.length ? m.egresos : [{ concepto: "Sin egresos", monto: 0 }];
  egresos.forEach((e, i) => { texto(h.getCell(iniEg + i, 2), e.concepto); dinero(h.getCell(iniEg + i, 3), e.monto); });
  const filaEg = iniEg + egresos.length;
  texto(h.getCell(filaEg, 2), "TOTAL:", true);
  dinero(h.getCell(filaEg, 3), { formula: `SUM(C${iniEg}:C${filaEg - 1})`, result: m.egresosTotal }, MONEDA, true);
  let r = iniEg;
  const renglon = (t: string, v: number | { formula: string; result: number }, negrita = false) => { texto(h.getCell(r, 5), t, negrita); dinero(h.getCell(r, 6), v, MONEDA, negrita); return r++; };
  const mas = [renglon("Le tocó al negocio", filaTotal ? { formula: `${letra(colTot)}${filaTotal}`, result: m.total } : m.total)];
  if (m.rentas) mas.push(renglon("Rentas de silla", m.rentas));
  if (m.descontado) mas.push(renglon("Faltantes descontados", m.descontado));
  const menos = [renglon("Menos egresos", { formula: `C${filaEg}`, result: m.egresosTotal })];
  if (m.sueldos) menos.push(renglon("Menos sueldos pagados", m.sueldos));
  renglon("Utilidad", { formula: `${mas.map((x) => `F${x}`).join("+")}${menos.map((x) => `-F${x}`).join("")}`, result: m.utilidad }, true);
  if (!m.historico) {
    r++;
    encabezado(h, r, 5, ["Aparte, no se resta", "Total"]); r++;
    renglon("Pagos al equipo", m.pagosEquipo);
  }
  return libro.xlsx.writeBuffer();
}

/** Hoja anual: un bloque por año, del más reciente al más antiguo, con lo que le tocó al negocio, los egresos y la utilidad. */
export async function excelAnual(negocio: string, anios: { anio: string; filas: FilaAnio[] }[], hoy: string) {
  const libro = new ExcelJS.Workbook();
  const h = libro.addWorksheet("Anual");
  h.columns = [{ width: 4 }, { width: 14 }, ...Array.from({ length: 7 }, () => ({ width: 16 }))];
  const conSubtotal = anios.some((a) => a.filas.some((x) => x.subtotal !== x.total));
  let f = presentacion(h, 2, `${negocio.toUpperCase()}, RESUMEN DE CADA AÑO`, [
    "Lo que le tocó al negocio cada mes (lo que se cobró menos la comisión de cada barbero), los gastos y lo que quedó.",
    ...(conSubtotal ? ["Subtotal es solo lo de quienes trabajan a comisión. El total suma también lo de quien tiene sueldo fijo."] : []),
    "En Egresos solo van los gastos del negocio, sin los pagos al equipo.",
    "Los meses anteriores a la página salen del Excel que se llevaba antes, tal como estaban.",
  ]);
  type Col = { t: string; v: (x: FilaAnio) => number; signo: 1 | -1 | 0; siempre?: boolean };
  const posibles: Col[] = [
    { t: "Subtotal", v: (x) => x.subtotal, signo: 0 },
    { t: "Le tocó al negocio", v: (x) => x.total, signo: 1, siempre: true },
    { t: "Rentas de silla", v: (x) => x.rentas, signo: 1 },
    { t: "Faltantes descontados", v: (x) => x.descontado, signo: 1 },
    { t: "Sueldos", v: (x) => x.sueldos, signo: -1 },
    { t: "Egresos", v: (x) => x.egresos, signo: -1, siempre: true },
  ];
  for (const { anio, filas } of anios) {
    const cols = posibles.filter((c) => c.siempre || (c.signo === 0 ? filas.some((x) => x.subtotal !== x.total) : filas.some((x) => c.v(x))));
    const colU = 3 + cols.length;
    encabezado(h, f, 2, [anio, ...cols.map((c) => c.t), "Utilidad"]);
    const ini = f + 1;
    for (const x of filas) {
      f++;
      texto(h.getCell(f, 2), x.nombre);
      if (x.origen === "vacio") { for (let c = 3; c <= colU; c++) deQuien(h.getCell(f, c), undefined, x.mes > hoy.slice(0, 7) || c > 3); continue; }
      cols.forEach((c, i) => dinero(h.getCell(f, 3 + i), c.v(x)));
      dinero(h.getCell(f, colU), { formula: cols.map((c, i) => (c.signo ? `${c.signo > 0 ? "+" : "-"}${letra(3 + i)}${f}` : "")).join("").replace(/^\+/, ""), result: x.utilidad });
    }
    f++;
    texto(h.getCell(f, 2), "TOTAL:", true);
    for (let c = 3; c <= colU; c++) {
      const v = filas.reduce((a, x) => a + (c === colU ? x.utilidad : cols[c - 3].v(x)), 0);
      dinero(h.getCell(f, c), { formula: `SUM(${letra(c)}${ini}:${letra(c)}${f - 1})`, result: v }, MONEDA, true);
    }
    f += 3;
  }
  return libro.xlsx.writeBuffer();
}

/** Hoja por barbero: lo que cada quien le dejó al negocio por mes, del año más reciente al más antiguo. */
export async function excelBarberos(negocio: string, anios: { anio: string; columnas: ColumnaAnual[]; meses: { mes: string; nombre: string; valores: Record<string, number>; total: number }[] }[], hoy: string) {
  const libro = new ExcelJS.Workbook();
  const h = libro.addWorksheet("Por barbero");
  h.columns = [{ width: 4 }, { width: 18 }, ...Array.from({ length: Math.max(5, ...anios.map((a) => a.columnas.length + 1)) }, () => ({ width: 16 }))];
  // Quién es cada barbero: como quedó en el año más reciente en que aparece.
  const quien = new Map<string, string>();
  for (const a of anios) for (const c of a.columnas) if (!quien.has(c.nombre)) quien.set(c.nombre, c.nota);
  let f = presentacion(h, 2, `${negocio.toUpperCase()}, POR BARBERO`, [
    "Lo que cada barbero le dejó al negocio cada mes: lo que cobró menos su comisión. No es lo que vendió ni lo que ganó.",
    ...[...quien].sort(([a], [b]) => a.localeCompare(b, "es", { numeric: true })).map(([n, t]) => `${n}: ${t}.`),
    "Los meses anteriores a la página salen del Excel que se llevaba antes, tal como estaban.",
  ]);
  for (const { columnas, meses } of anios) {
    const colTot = 3 + columnas.length;
    encabezado(h, f, 2, ["Mes/año", ...columnas.map((c) => c.nombre), "Total"]);
    const ini = f + 1;
    for (const m of meses) {
      f++;
      const futuro = m.mes > hoy.slice(0, 7);
      texto(h.getCell(f, 2), m.nombre);
      columnas.forEach((c, i) => deQuien(h.getCell(f, 3 + i), m.valores[c.clave], futuro));
      if (futuro) h.getCell(f, colTot).border = BORDE;
      else dinero(h.getCell(f, colTot), { formula: `SUM(C${f}:${letra(colTot - 1)}${f})`, result: m.total }, MONEDA_SIN);
    }
    f++;
    texto(h.getCell(f, 2), "TOTAL:", true);
    for (let c = 3; c <= colTot; c++) {
      const v = meses.reduce((a, m) => a + (c === colTot ? m.total : m.valores[columnas[c - 3].clave] ?? 0), 0);
      dinero(h.getCell(f, c), { formula: `SUM(${letra(c)}${ini}:${letra(c)}${f - 1})`, result: v }, MONEDA_SIN, true);
    }
    f += 3;
  }
  return libro.xlsx.writeBuffer();
}
