import { describe, expect, it } from "vitest";
import { compararConteo, efectivoEsperado, requiereExplicacion } from "@/lib/caja";
import { comisionDeServicio, elegirRegla, resumenSemana, type Regla } from "@/lib/comisiones";
import { contrasenaTemporal, problemaContrasena, sugerirUsuario } from "@/lib/cuentas";
import { diaDeSemana, esFechaValida, fechaLocal, finDeMes, lunesDe, sumarDias } from "@/lib/fechas";
import { detectarFranjas, fechasComerciales, pascua } from "@/lib/ideas";
import { diasHabilesDelMes, metaDelNegocio } from "@/lib/metas";
import { cambio, formatoDinero, leerPesos } from "@/lib/money";
import { permisosDe, rolesAsignables } from "@/lib/permisos";

describe("dinero", () => {
  it("lee montos escritos de varias formas", () => {
    expect(leerPesos("150")).toBe(15000);
    expect(leerPesos("$1,250")).toBe(125000);
    expect(leerPesos("12.5")).toBe(1250);
    expect(leerPesos("12,5")).toBe(1250);
    expect(leerPesos("0")).toBe(0);
    expect(leerPesos("-5")).toBeNull();
    expect(leerPesos("abc")).toBeNull();
    expect(leerPesos("1.234")).toBeNull();
  });
  it("muestra montos sin decimales cuando son pesos cerrados", () => {
    expect(formatoDinero(285000)).toBe("$2,850");
    expect(formatoDinero(1250)).toBe("$12.50");
    expect(formatoDinero(-5000)).toBe("−$50");
  });
  it("calcula el cambio entre periodos", () => {
    expect(cambio(112, 100)).toBe(12);
    expect(cambio(5, 0)).toBeNull();
  });
});

describe("caja", () => {
  const m = { fondoInicial: 50000, cobrosEfectivo: 132000, propinasEfectivo: 7000, entradas: 0, retiros: 15000, gastosDeCaja: 10000, devolucionesEfectivo: 0 };
  it("efectivo esperado = fondo + cobros + propinas + entradas − retiros − gastos − devoluciones", () => {
    expect(efectivoEsperado(m)).toBe(164000);
    expect(efectivoEsperado({ ...m, devolucionesEfectivo: 22000, entradas: 1000 })).toBe(143000);
  });
  it("compara el conteo y dice si cuadra, sobra o falta", () => {
    expect(compararConteo(164000, 164000, formatoDinero).estado).toBe("cuadro");
    const f = compararConteo(164000, 159000, formatoDinero);
    expect(f).toMatchObject({ estado: "falta", diferencia: -5000, texto: "Faltan $50." });
    expect(compararConteo(164000, 165000, formatoDinero).texto).toBe("Sobran $10.");
    expect(requiereExplicacion(-5000, 5000)).toBe(false);
    expect(requiereExplicacion(-5001, 5000)).toBe(true);
  });
});

describe("comisiones", () => {
  const base = { servicioId: null, porcentaje: 0, montoFijo: 0, montoSemanal: 0, vigenteDesde: new Date("2026-01-01"), vigenteHasta: null };
  it("calcula por tipo de regla y nunca sobre propinas", () => {
    expect(comisionDeServicio({ tipo: "porcentaje", porcentaje: 4000, montoFijo: 0, montoSemanal: 0 }, 22000)).toBe(8800);
    expect(comisionDeServicio({ tipo: "fijo", porcentaje: 0, montoFijo: 6000, montoSemanal: 0 }, 22000)).toBe(6000);
    expect(comisionDeServicio({ tipo: "fijo", porcentaje: 0, montoFijo: 6000, montoSemanal: 0 }, 5000)).toBe(5000);
    expect(comisionDeServicio({ tipo: "sueldo", porcentaje: 0, montoFijo: 0, montoSemanal: 150000 }, 22000)).toBe(0);
    expect(comisionDeServicio({ tipo: "renta", porcentaje: 0, montoFijo: 0, montoSemanal: 80000 }, 22000)).toBe(22000);
    expect(comisionDeServicio(null, 22000)).toBe(0);
  });
  it("prefiere la regla del servicio y respeta la vigencia", () => {
    const reglas: Regla[] = [
      { ...base, barberoId: "ana", tipo: "porcentaje", porcentaje: 4000 },
      { ...base, barberoId: "ana", servicioId: "barba", tipo: "fijo", montoFijo: 5000 },
      { ...base, barberoId: "ana", tipo: "porcentaje", porcentaje: 3000, vigenteHasta: new Date("2026-01-01") },
    ];
    const cuando = new Date("2026-10-27");
    expect(elegirRegla(reglas, "ana", "barba", cuando)?.tipo).toBe("fijo");
    expect(elegirRegla(reglas, "ana", "corte", cuando)?.porcentaje).toBe(4000);
    expect(elegirRegla(reglas, "luz", "corte", cuando)).toBeNull();
  });
  it("resume la semana con sueldo, pagos y renta", () => {
    const k = resumenSemana({ reglaGeneral: { tipo: "mixto", porcentaje: 2000, montoFijo: 0, montoSemanal: 150000 }, servicios: 16, vendido: 310000, propinas: 0, comisiones: 62000, pagado: 150000, rentaPagada: 0 });
    expect(k.leToca).toBe(212000);
    expect(k.pendiente).toBe(62000);
    const l = resumenSemana({ reglaGeneral: { tipo: "renta", porcentaje: 0, montoFijo: 0, montoSemanal: 80000 }, servicios: 27, vendido: 524000, propinas: 0, comisiones: 524000, pagado: 0, rentaPagada: 80000 });
    expect(l.renta).toBe(80000);
    expect(l.rentaPendiente).toBe(0);
    expect(l.leToca).toBe(524000);
  });
});

describe("cuentas", () => {
  it("arma el usuario con iniciales y primer apellido", () => {
    expect(sugerirUsuario("María Paulette Whitaker Nava")).toBe("MPWHITAKER");
    expect(sugerirUsuario("Ana Martínez López")).toBe("AMARTINEZ");
    expect(sugerirUsuario("Luz Hernández")).toBe("LHERNANDEZ");
    expect(sugerirUsuario("Ana Martínez López", ["AMARTINEZ"])).toBe("AMARTINEZ2");
    expect(sugerirUsuario("José Ñúñez de la Peña")).toBe("JNUNEZ");
  });
  it("contraseña temporal: iniciales más 3 dígitos", () => {
    expect(contrasenaTemporal("María Paulette Whitaker Nava", () => 0.931)).toBe("MPWN931");
    expect(contrasenaTemporal("Karla Ruiz Pérez", () => 0.004)).toBe("KRP004");
  });
  it("pide contraseñas propias razonables", () => {
    expect(problemaContrasena("corta1", "AMARTINEZ")).not.toBeNull();
    expect(problemaContrasena("solamenteletras", "AMARTINEZ")).not.toBeNull();
    expect(problemaContrasena("amartinez2024", "AMARTINEZ")).not.toBeNull();
    expect(problemaContrasena("tijeras2024", "AMARTINEZ")).toBeNull();
  });
});

describe("permisos", () => {
  it("cada rol empieza con lo de su plantilla", () => {
    // Quien atiende cobra (también lo de otros), maneja la caja y la agenda.
    const b = permisosDe("barbera");
    for (const p of ["ventas.registrar", "ventas.registrar_otros", "caja.abrir", "caja.corte", "citas.modificar", "resenas.responder", "cortes.ver"] as const) expect(b.has(p)).toBe(true);
    // Registra egresos y movimientos, pero no ve las finanzas ni las ventas de los demás.
    for (const p of ["gastos.registrar", "caja.movimientos"] as const) expect(b.has(p)).toBe(true);
    for (const p of ["reportes.ver", "ventas.ver_todas", "reportes.exportar", "gastos.ver"] as const) expect(b.has(p)).toBe(false);
    expect(permisosDe("recepcion").has("reportes.ver")).toBe(false);
    // Los descuentos mayores al límite, personas y configuración son solo de la Titular.
    expect(permisosDe("barbera", ["ventas.descuento", "usuarios.editar"]).has("ventas.descuento")).toBe(false);
    expect(permisosDe("encargada").has("configuracion.cobros")).toBe(false);
    expect(permisosDe("encargada").has("equipo.pagar")).toBe(true);
    expect(permisosDe("contador").has("ventas.registrar")).toBe(false);
    expect(permisosDe("contador").has("reportes.exportar")).toBe(true);
    // La ganancia del negocio solo la ven Titular y Administrador, salvo que se le encienda a alguien.
    for (const r of ["encargada", "barbera", "recepcion"] as const) expect(permisosDe(r).has("reportes.ganancia")).toBe(false);
    for (const r of ["duena", "contador"] as const) expect(permisosDe(r).has("reportes.ganancia")).toBe(true);
    expect(permisosDe("encargada").has("reportes.ver")).toBe(true);
    expect(permisosDe("encargada", ["reportes.ganancia"]).has("reportes.ganancia")).toBe(true);
    expect(permisosDe("barbera", ["reportes.ganancia"]).has("reportes.ganancia")).toBe(false);
    expect(permisosDe("recepcion").has("caja.corte")).toBe(true);
    // Todos ven la lista de servicios.
    expect(permisosDe("contador").has("servicios.ver")).toBe(true);
    expect(rolesAsignables("duena")).toContain("admin");
    expect(rolesAsignables("duena")).toContain("recepcion");
    expect(rolesAsignables("duena", true)).toEqual(["contador", "barbera", "recepcion"]);
  });

  it("interruptores, paquetes y lo que se necesita", () => {
    // Sin el sistema de cobro no se cobra ni se abre la caja.
    const sinCobro = permisosDe("barbera", [], ["atencion.cobro"]);
    expect(sinCobro.has("ventas.registrar")).toBe(false);
    expect(sinCobro.has("caja.abrir")).toBe(false);
    // Registrar egresos se hace desde Movimientos: sin el listado no se puede.
    expect(permisosDe("barbera", [], ["caja.movimientos"]).has("gastos.registrar")).toBe(false);
    expect(permisosDe("barbera", [], ["caja.movimientos"]).has("cortes.ver")).toBe(false);
  });

  it("puestos y permisos guardados antes", () => {
    // Abrir y cerrar caja de antes trae el cobro, la caja y Movimientos.
    const c = permisosDe("contador", ["caja.operar"]);
    expect(c.has("caja.retiros")).toBe(true);
    expect(c.has("caja.corte")).toBe(true);
    expect(c.has("caja.movimientos")).toBe(true);
    // Un puesto viejo con cobrar y consultar citas lleva los interruptores nuevos.
    const r = permisosDe("barbera", [], [], ["ventas.registrar", "citas.ver"]);
    expect(r.has("atencion.cobro")).toBe(true);
    expect(r.has("atencion.agenda")).toBe(true);
    // A quien antes se le quitó abrir y cerrar caja, sigue sin poder.
    const q = permisosDe("barbera", [], ["caja.operar"]);
    expect(q.has("caja.corte")).toBe(false);
    expect(q.has("ventas.registrar")).toBe(true);
    // La Titular puede quitarse permisos sin perder los demás.
    const t = permisosDe("duena", [], ["reportes.ver"]);
    expect(t.has("reportes.ver")).toBe(false);
    expect(t.has("usuarios.editar")).toBe(true);
  });
});

describe("fechas", () => {
  it("usa la hora de Tampico, también cerca de medianoche", () => {
    expect(fechaLocal(new Date("2026-10-28T05:30:00Z"))).toBe("2026-10-27");
    expect(fechaLocal(new Date("2026-10-28T06:30:00Z"))).toBe("2026-10-28");
  });
  it("calcula semanas y meses", () => {
    expect(lunesDe("2026-10-27")).toBe("2026-10-26");
    expect(lunesDe("2026-11-01")).toBe("2026-10-26");
    expect(sumarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(finDeMes("2028-02-10")).toBe("2028-02-29");
    expect(diaDeSemana("2026-10-27")).toBe(2);
    expect(esFechaValida("2026-02-30")).toBe(false);
    expect(esFechaValida("2026-02-28")).toBe(true);
  });
});

describe("ideas", () => {
  it("espera 8 semanas de datos antes de sugerir horarios", () => {
    const r = detectarFranjas([{ fecha: "2026-10-20", hora: 12 }], "2026-10-27");
    expect(r.listo).toBe(false);
  });
  it("detecta los martes al mediodía como horario tranquilo", () => {
    const servicios: { fecha: string; hora: number }[] = [];
    let f = "2026-08-31"; // lunes
    while (f <= "2026-10-25") {
      for (let h = 10; h < 20; h++) {
        const martesMediodia = diaDeSemana(f) === 2 && h >= 12 && h < 15;
        const n = martesMediodia ? 0 : diaDeSemana(f) === 5 ? 4 : 2;
        for (let i = 0; i < n; i++) servicios.push({ fecha: f, hora: h });
      }
      f = sumarDias(f, 1);
    }
    // Unas ventas sueltas de noche no deben volver "tranquilas" las horas en que el local está cerrado.
    servicios.push({ fecha: "2026-10-24", hora: 23 }, { fecha: "2026-10-24", hora: 22 });
    const r = detectarFranjas(servicios, "2026-10-27");
    expect(r.listo).toBe(true);
    if (r.listo) {
      expect(r.flojas).toHaveLength(1);
      expect(r.flojas[0]).toMatchObject({ dia: 2, desde: 12, hasta: 15 });
      expect(r.picos[0].dia).toBe(5);
    }
  });
  it("lista fechas comerciales próximas en orden", () => {
    const fs = fechasComerciales("2026-10-28", 30);
    expect(fs[0]).toMatchObject({ fecha: "2026-10-31", titulo: "Día de Muertos" });
    expect(fs.some((x) => x.titulo === "Buen Fin")).toBe(true);
  });
  it("calcula Semana Santa con la fecha de Pascua", () => {
    expect(pascua(2026)).toBe("2026-04-05");
    expect(pascua(2027)).toBe("2027-03-28");
    expect(fechasComerciales("2027-03-01", 30).find((x) => x.titulo === "Semana Santa")?.fecha).toBe("2027-03-21");
  });
});

describe("metas", () => {
  it("usa la asignada, la inicial o la calculada", async () => {
    const { calcularMeta, META_INICIAL } = await import("@/lib/metas");
    expect(calcularMeta(500000, [100]).monto).toBe(500000);
    expect(calcularMeta(0, [0, 300000]).monto).toBe(META_INICIAL);
    // promedio 350,000 centavos ($3,500) más 10% = $3,850, redondeado a $3,900
    expect(calcularMeta(0, [300000, 400000, 0])).toEqual({ monto: 390000, origen: "calculada" });
  });
});


describe("meta mensual del negocio", () => {
  it("reparte la meta en partes iguales entre quienes tienen meta", () => {
    const r = metaDelNegocio(2000000, 1000000, [
      { id: "a", nombre: "Ana", tipo: "porcentaje", porcentaje: 5000, montoFijo: 0, mensual: 0, peso: 1, ticket: 15000 },
      { id: "b", nombre: "Beto", tipo: "sueldo", porcentaje: 0, montoFijo: 0, mensual: 600000, peso: 1, ticket: 15000 },
      { id: "c", nombre: "Ceci", tipo: "renta", porcentaje: 0, montoFijo: 0, mensual: 300000, peso: 1, ticket: 15000 },
    ], 26);
    // Cubrir: 20,000 de ganancia + 10,000 de gastos + 6,000 de sueldo - 3,000 de renta = 33,000.
    expect(r.cubrir).toBe(3300000);
    const ana = r.porBarbero.find((x) => x.id === "a")!;
    const beto = r.porBarbero.find((x) => x.id === "b")!;
    // A cada uno le toca la mitad (16,500). Ana cobra con comisión del 50%, así que habría que vender 33,000; con Beto, 16,500.
    // Se promedia para que los dos tengan la misma meta: 24,750.
    expect(ana.mensual).toBe(2475000);
    expect(beto.mensual).toBe(2475000);
    expect(r.porBarbero.find((x) => x.id === "c")!.aplica).toBe(false);
    expect(ana.diaria).toBe(Math.round(2475000 / 26 / 100) * 100);
    expect(ana.diaria).toBe(beto.diaria);
  });
  it("con dos barberos a comisión del 50%, 20,000 al mes en 25 días son 1,600 diarios de venta", () => {
    const r = metaDelNegocio(2000000, 0, [
      { id: "a", nombre: "Andrea", tipo: "porcentaje", porcentaje: 5000, montoFijo: 0, mensual: 0, peso: 1, ticket: 15000 },
      { id: "b", nombre: "Berenice", tipo: "porcentaje", porcentaje: 5000, montoFijo: 0, mensual: 0, peso: 1, ticket: 15000 },
    ], 25);
    expect(r.diaria).toBe(160000);
  });
  it("cuenta lunes a sábado", () => {
    expect(diasHabilesDelMes("2026-10")).toBe(27);
    expect(diasHabilesDelMes("2026-02")).toBe(24);
  });
});
