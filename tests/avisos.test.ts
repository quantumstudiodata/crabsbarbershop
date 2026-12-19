import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/db", () => ({ db: {}, schema: {} }));
import { leerAvisos } from "../src/lib/agenda";
import { cuerpoCorreo, telefonoInternacional, urlWhatsApp } from "../src/lib/avisosNegocio";

describe("avisos de reservaciones nuevas", () => {
  it("limpia el teléfono, la clave y el correo", () => {
    expect(leerAvisos({ whatsapp: "833 123 4567", clave: " 123456 ", correo: " Ana@Correo.com " })).toEqual({ whatsapp: "8331234567", clave: "123456", correo: "ana@correo.com" });
    expect(leerAvisos({ whatsapp: "123", clave: "con espacio", correo: "sin-arroba" })).toEqual({ whatsapp: "", clave: "", correo: "" });
    expect(leerAvisos(undefined)).toEqual({ whatsapp: "", clave: "", correo: "" });
  });
  it("arma el número internacional y la dirección de CallMeBot", () => {
    expect(telefonoInternacional("8331234567")).toBe("+528331234567");
    expect(telefonoInternacional("528331234567")).toBe("+528331234567");
    const u = new URL(urlWhatsApp({ whatsapp: "8331234567", clave: "123456" }, "Nueva reservación de Ana: Corte"));
    expect(u.host).toBe("api.callmebot.com");
    expect(u.searchParams.get("phone")).toBe("+528331234567");
    expect(u.searchParams.get("apikey")).toBe("123456");
    expect(u.searchParams.get("text")).toBe("Nueva reservación de Ana: Corte");
  });
  it("arma el correo", () => {
    const c = cuerpoCorreo("ana@correo.com", "Nueva reservación de Ana", "texto");
    expect(c.to).toEqual(["ana@correo.com"]);
    expect(c.subject).toBe("Nueva reservación de Ana");
  });
});
