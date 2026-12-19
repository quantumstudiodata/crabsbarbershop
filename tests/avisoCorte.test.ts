import { describe, expect, it } from "vitest";
import { avisaCorte } from "../src/lib/caja";

const base = { fechaOperativa: "2026-12-18", hoy: "2026-12-19", hora: 13, dejadaParaManana: false };

describe("avisaCorte", () => {
  it("avisa desde las 12 si la caja de un día anterior sigue abierta", () => {
    expect(avisaCorte(base)).toBe(true);
    expect(avisaCorte({ ...base, hora: 12 })).toBe(true);
  });
  it("no avisa antes de las 12 del día siguiente", () => {
    expect(avisaCorte({ ...base, hora: 11 })).toBe(false);
    expect(avisaCorte({ ...base, hora: 0 })).toBe(false);
  });
  it("no avisa de la caja del mismo día", () => {
    expect(avisaCorte({ ...base, fechaOperativa: "2026-12-19", hora: 20 })).toBe(false);
  });
  it("no avisa si la caja se dejó para mañana (corte del mismo día, sin ventas)", () => {
    expect(avisaCorte({ ...base, dejadaParaManana: true })).toBe(false);
  });
});
