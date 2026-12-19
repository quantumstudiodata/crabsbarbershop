import { describe, expect, it } from "vitest";
import { aplicarPromos, conPromosDeCita, vigente, type Promo } from "@/lib/promociones";

const promo: Promo = {
  id: "p1", nombre: "Deluxe en $500", descripcion: "", tipo: "precio", valor: 50000, servicioIds: ["deluxe"], categorias: [],
  desde: "2026-12-01", hasta: "2026-12-15", dias: [0, 1, 2, 3, 4, 5, 6], horaDesde: null, horaHasta: null,
  aplicacion: "auto", codigo: null, enCobro: false, enLinea: true, limiteUsos: null, usos: 0, pausada: false,
};
const linea = [{ servicioId: "deluxe", categoria: "Paquetes", precio: 60000 }];

describe("promociones por día de reserva", () => {
  it("se respeta si se reservó antes de que terminara, aunque la cita sea después", () => {
    expect(vigente(promo, { fecha: "2026-12-17", dia: 4, hora: "12:00" })).toBe(false);
    expect(vigente(promo, { fecha: "2026-12-17", dia: 4, hora: "12:00", reserva: "2026-12-14" })).toBe(true);
    expect(aplicarPromos([promo], linea, { fecha: "2026-12-17", dia: 4, hora: "12:00", reserva: "2026-12-14" }, "", "linea").porLinea[0]?.descuento).toBe(10000);
  });
  it("no aplica si se reservó después de que terminó", () => {
    expect(vigente(promo, { fecha: "2026-12-17", dia: 4, hora: "12:00", reserva: "2026-12-16" })).toBe(false);
  });
  it("una cita en línea acepta promociones en línea al cobrarla", () => {
    const m = { fecha: "2026-12-17", dia: 4, hora: "12:00", reserva: "2026-12-14" };
    expect(aplicarPromos([promo], linea, m, "", "cobro").porLinea[0]).toBeNull();
    expect(aplicarPromos([promo], linea, m, "", "ambos").porLinea[0]?.descuento).toBe(10000);
  });
  it("al cobrar se respeta el descuento que se guardó en la cita", () => {
    const ap = aplicarPromos([], linea, { fecha: "2026-12-17", dia: 4, hora: "12:00" }, "");
    const r = conPromosDeCita(ap, linea, [{ servicioId: "deluxe", descuento: 10000, promocionId: "p1" }]);
    expect(r.porLinea[0]).toEqual({ promocionId: "p1", descuento: 10000 });
    expect(r.usadas).toEqual(["p1"]);
  });
});
