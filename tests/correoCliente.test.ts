import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/db", () => ({ db: {}, schema: {} }));
import { correoValido, leerCorreoCliente } from "../src/lib/agenda";
import { correoComprobante, remitente, type DatosCorreoCliente } from "../src/lib/correoCliente";

const base: DatosCorreoCliente = {
  sitio: "https://www.crabsbarber.shop", negocio: "Crabs Barbería", cliente: "Mariana López", saludo: "", nota: "Puedes cambiar tu cita hasta 2 horas antes.",
  fecha: "Sábado 20 de diciembre", hora: "11:30", hasta: "12:10", atiende: "Cualquiera disponible",
  servicios: [{ nombre: "Corte clásico", precio: 15000 }, { nombre: "Barba", precio: 10000 }], total: 25000, pagado: 0, transferencia: 0,
  folio: "CIT-000123", enlace: "https://www.crabsbarber.shop/reservar/crabs/cita/abc", reservar: "https://www.crabsbarber.shop/reservar/crabs", direccion: "Av. Primero de Mayo 801, Tampico", mapa: "",
  redes: { instagram: "crabs", facebook: "", tiktok: "", whatsapp: "8331234567" },
};

describe("comprobante por correo al cliente", () => {
  it("arma asunto, saludo, filas y pie", () => {
    const c = correoComprobante(base);
    expect(c.asunto).toBe("Tu cita en Crabs Barbería: sábado 20 de diciembre, 11:30");
    expect(c.html).toContain("Hola Mariana, te esperamos");
    expect(c.html).toContain("Total, pagas en el local");
    expect(c.html).toContain("$250");
    expect(c.html).toContain("Puedes cambiar tu cita hasta 2 horas antes. Folio CIT-000123.");
    expect(c.html).toContain("/correo/instagram.png");
    expect(c.html).toContain("/correo/whatsapp.png");
    expect(c.html).toContain("/correo/mapa.png");
    expect(c.html).not.toContain("/correo/facebook.png");
    expect(c.texto).toContain("Te atiende: Cualquiera disponible");
  });
  it("muestra cómo queda el pago", () => {
    expect(correoComprobante({ ...base, pagado: 25000 }).html).toContain("Total, ya pagado");
    const parcial = correoComprobante({ ...base, pagado: 5000 }).texto;
    expect(parcial).toContain("Pagado en línea: $50");
    expect(parcial).toContain("Pagas en el local: $200");
    const tr = correoComprobante({ ...base, transferencia: 25000 });
    expect(tr.texto).toContain("Por transferencia: $250");
    expect(tr.html).toContain("Ver mi cita o mandar comprobante");
  });
  it("no deja pasar HTML del cliente y usa el saludo del negocio", () => {
    const c = correoComprobante({ ...base, cliente: "<b>Ana</b>", saludo: "gracias por reservar" });
    expect(c.html).not.toContain("<b>Ana</b>");
    expect(c.html).toContain("Hola &lt;b&gt;Ana&lt;/b&gt;, gracias por reservar");
  });
  it("avisa un cambio de horario con lo de antes tachado", () => {
    const c = correoComprobante(base, { tipo: "cambio", antes: "Viernes 19 de diciembre, 17:00" });
    expect(c.asunto).toBe("Tu cita en Crabs Barbería cambió: sábado 20 de diciembre, 11:30");
    expect(c.html).toContain("Cita cambiada");
    expect(c.html).toContain("Hola Mariana, tu cita cambió");
    expect(c.html).toContain("Antes: <s>Viernes 19 de diciembre, 17:00</s>");
    expect(c.html).toContain("Ver o cambiar mi cita");
    expect(c.texto).toContain("Antes: Viernes 19 de diciembre, 17:00");
  });
  it("avisa una cancelación sin cobros y con enlace para reservar otra vez", () => {
    const c = correoComprobante(base, { tipo: "cancelada", antes: "" });
    expect(c.asunto).toBe("Tu cita en Crabs Barbería se canceló");
    expect(c.html).toContain("Hola Mariana, tu cita se canceló");
    expect(c.html).toContain("Reservar otra vez");
    expect(c.html).toContain('href="https://www.crabsbarber.shop/reservar/crabs"');
    expect(c.html).not.toContain("Total, pagas en el local");
    expect(c.html).not.toContain("Ver o cambiar mi cita");
  });
  it("limpia correo y configuración", () => {
    expect(correoValido(" Ana@Correo.MX ")).toBe("ana@correo.mx");
    expect(correoValido("ana@correo")).toBe("");
    expect(leerCorreoCliente(undefined)).toEqual({ activo: true, saludo: "", nota: "" });
    expect(remitente("Crabs Barbería")).toMatch(/^Crabs Barbería <.+@.+>$/);
  });
});
