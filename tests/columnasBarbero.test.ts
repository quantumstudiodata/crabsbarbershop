import { describe, expect, it } from "vitest";
import { columnasDeBarberos, sustituyeDe, type Ocupante } from "@/lib/columnasBarbero";

const p = (nombre: string, desde: string, activo = true): Ocupante => ({ id: nombre, nombre, desde, activo });
const quienes = (cols: ReturnType<typeof columnasDeBarberos>) => cols.map((c) => c.personas.map((x) => x.nombre));

describe("columnas de barberos", () => {
  it("en Crabs, Leonardo sigue en la columna del barbero A y Berenice en la B", () => {
    const cols = columnasDeBarberos(["B", "A"], [p("Berenice López", "2026-11"), p("Leonardo Ruiz", "2026-11")], sustituyeDe("crabs"));
    expect(cols.map((c) => c.numero)).toEqual([1, 2]);
    expect(quienes(cols)).toEqual([["Leonardo Ruiz"], ["Berenice López"]]);
  });
  it("quien entra cuando están ocupadas abre Barbero 3", () => {
    const cols = columnasDeBarberos(["A", "B"], [p("Berenice", "2026-11"), p("Leonardo", "2026-11"), p("Ana", "2027-02")], sustituyeDe("crabs"));
    expect(quienes(cols)).toEqual([["Leonardo"], ["Berenice"], ["Ana"]]);
  });
  it("quien sustituye a alguien que ya no está ocupa su columna", () => {
    const cols = columnasDeBarberos(["A", "B"], [p("Berenice", "2026-11"), p("Leonardo", "2026-11", false), p("Ana", "2027-02")], sustituyeDe("crabs"));
    expect(quienes(cols)).toEqual([["Leonardo", "Ana"], ["Berenice"]]);
  });
  it("sin Excel de antes ni notas, cada quien en su columna", () => {
    expect(quienes(columnasDeBarberos([], [p("Ana", "2026-10"), p("Luis", "2026-10")], sustituyeDe(null)))).toEqual([["Ana"], ["Luis"]]);
  });
});
