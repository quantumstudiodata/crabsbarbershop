/**
 * Respuestas cortas por pantalla para el Centro de ayuda: lo que más se pregunta en cada lugar.
 * `guia` es el punto de la guía que enseña esa pantalla paso a paso.
 */
export type AyudaPantalla = { nombre: string; guia?: string; /** Una línea que se muestra las primeras veces que se abre la pantalla. */ intro?: string; preguntas: [string, string][] };

const PANTALLAS: [string, AyudaPantalla][] = [
  ["/cobrar", { nombre: "Cobro", guia: "cobro", intro: "Elige los servicios, quién los hizo y cómo pagó el cliente. La caja lleva la cuenta del efectivo hasta el corte.", preguntas: [
    ["¿Cómo divido un pago en dos?", "Agrega los servicios y toca Dividir pago. Escribe cuánto se paga con cada forma (por ejemplo, una parte en efectivo y otra con tarjeta). El total tiene que cuadrar para poder cobrar."],
    ["Me equivoqué en una venta", "Si acabas de cobrarla, puedes anularla desde Movimientos durante unos minutos. Después, quien administra la cancela o la corrige con un motivo; nada se borra, queda en el historial."],
    ["¿Cómo registro la propina?", "Al cobrar, elige la propina y cómo la pagó el cliente: en efectivo o con tarjeta o transferencia. Es de quien hizo el servicio y se entrega en el corte de caja, aparte de la caja."],
  ] }],
  ["/analitica/finanzas", { nombre: "Movimientos", guia: "ventas", intro: "Todo lo que pasó con el dinero, del más reciente al más viejo: ventas, cortes de caja, egresos y pagos al equipo.", preguntas: [
    ["¿Qué es un egreso y qué es un gasto de caja?", "Un egreso se pagó con transferencia o tarjeta y no toca la caja (renta, internet). Un gasto de caja se pagó con el efectivo de la caja y se descuenta en el corte. Sacar dinero para guardarlo no es gasto: es un retiro."],
    ["¿Qué significa Pago pendiente?", "Es una comisión que ya se calculó pero todavía no se entrega. Se le da a la persona en el próximo corte de caja, de la caja o por transferencia."],
    ["¿Cómo veo un corte de caja?", "Toca la tarjeta blanca del corte en la lista. Se abre su comprobante a un lado, con lo vendido, el efectivo, lo que se entregó al equipo y la diferencia. Desde ahí se imprime."],
  ] }],
  ["/equipo", { nombre: "Equipo", guia: "equipo", intro: "Lo que vende cada persona en el mes y lo que se le debe hoy. Toca a alguien para ver su ficha.", preguntas: [
    ["¿Qué es Por pagar?", "Lo que se le debe hoy a cada persona: lo que lleva en su periodo de pago más lo ya calculado que espera el corte de caja."],
    ["¿Por qué no coincide con lo que vendió?", "Ventas atendidas es lo que pagaron los clientes por sus servicios. Lo que se le paga es su comisión o sueldo sobre eso, según cómo se le paga."],
    ["¿Cómo cambio cómo se le paga a alguien?", "En Ajustes, Usuarios, abre a la persona y cambia Cómo se le paga. El cambio aplica desde ese día; lo anterior se queda como estaba."],
  ] }],
  ["/citas", { nombre: "Citas", guia: "citas", intro: "Tu agenda en Día, Semana o Mes, con la lista del día al lado. Toca una hora para agendar o bloquear; toca una cita para verla, cambiarla o marcar quién llegó.", preguntas: [
    ["¿Cómo agendo una cita?", "Toca la hora en la agenda y luego Nueva cita, o toca Nuevo, arriba. Elige el servicio y la hora. Puedes mandarle al cliente su comprobante por WhatsApp."],
    ["¿Cómo bloqueo unas horas o un día?", "Toca la hora en la agenda y elige Bloquear media hora, una hora o Cerrar el resto del día. En Nuevo, arriba, están también Hoy descanso, Vacaciones y Ver mis bloqueos."],
    ["El cliente no llegó", "En Inicio o en la agenda marca No vino. Se le puede escribir por WhatsApp con su enlace para elegir otra hora."],
    ["¿Cómo comparto mi enlace de reservas?", "En Inicio, Compartir enlace. Los clientes eligen servicio, persona y hora; la cita aparece sola en tu agenda."],
  ] }],
  ["/analitica", { nombre: "Reportes", guia: "analitica", intro: "Cómo va el negocio en las fechas que elijas: lo que se vendió, la meta y cómo va el equipo.", preguntas: [
    ["¿Qué es el resultado financiero?", "Lo que le quedó al negocio: lo vendido menos los gastos y menos lo que le toca al equipo, aunque todavía no se le pague. No es el dinero que hay en la caja. Solo lo ve quien tiene el permiso Ver la ganancia del negocio."],
    ["¿Cómo veo otro mes?", "Usa el selector de fechas de arriba. Puedes elegir un día, una semana, un mes o un rango."],
    ["¿Puedo descargar los datos?", "Sí, con el botón de descarga en Movimientos o en Descargas, dentro de Finanzas. Eliges el mes y sale en Excel; para el contador es Registros del mes."],
  ] }],
  ["/ajustes", { nombre: "Ajustes", guia: "ajustes", intro: "Aquí se configura el negocio: usuarios, servicios y precios, cobros, caja y citas.", preguntas: [
    ["¿Cómo agrego a alguien del equipo?", "En Usuarios, Agregar usuario. Escribe su nombre y elige su puesto; la app arma su usuario y una contraseña temporal que dura 30 minutos."],
    ["Alguien olvidó su contraseña", "Abre a la persona en Usuarios y toca Restablecer contraseña. Se genera una temporal; al entrar, elige una nueva."],
    ["¿Cómo cambio un precio?", "En Servicios, toca el precio del servicio y escribe el nuevo. Las ventas anteriores conservan el precio con el que se cobraron."],
  ] }],
  ["/libreta", { nombre: "Finanzas", guia: "libreta", intro: "Lo del mes o de la semana, lo pendiente con el equipo y sus comisiones día por día.", preguntas: [
    ["¿Qué hay aquí?", "Arriba eliges el mes, una semana o el año. Sale lo que entró, lo que le toca al equipo, los gastos y lo que te quedó. Abajo, lo más destacado, los servicios y el historial de comisiones. Quien no puede ver la ganancia ve lo que vendió el equipo en lugar de lo que quedó."],
    ["¿Por qué la semana sale en negativo si el mes va bien?", "Porque esa semana salió más de lo que entró, por ejemplo si se pagó la renta. Debajo dice cuánto va todo el mes, que es lo mismo que sale en Resumen y en Movimientos."],
    ["¿Cómo le pago al equipo?", "Si se le debe a alguien, sale arriba con el botón Pagar. Si alguien renta silla y debe, sale con Cobrar."],
    ["¿Qué pasa si toco a alguien en el historial?", "Se abre lo suyo de ese día: su comisión y si ya se pagó, lo que vendió, sus servicios y un enlace a su ficha."],
    ["¿Dónde quedó Equipo?", "Lo de pagos y comisiones está aquí. Para ver a cada persona, su ficha, sus reseñas o los archivados, toca Ver a tu equipo."],
    ["¿Qué es lo que cada barbero le dejó al negocio?", "Lo que cobró menos su comisión. Sale en Mes, en Año y en Por barbero, y es lo que traen los reportes de Descargas."],
  ] }],
  ["/", { nombre: "Inicio", guia: "acc", preguntas: [
    ["¿Qué son las acciones rápidas?", "Los botones de arriba para lo que más usas. Puedes elegir cuáles salen desde los tres puntos."],
    ["¿Qué es Llevas ganado?", "Lo que te toca en tu periodo de pago por los servicios que atendiste. Las propinas van aparte."],
    ["¿Qué hago con los pendientes?", "Son citas por registrar o cosas por configurar. Cada uno trae su botón para resolverlo en un toque."],
  ] }],
];

/** Finanzas de quien atiende: solo lo suyo. */
const MIS_FINANZAS: AyudaPantalla = { nombre: "Finanzas", intro: "Lo que ganaste, lo que vendiste y lo que ya te pagaron. Aquí solo sale lo tuyo.", preguntas: [
  ["¿Qué es Ganaste?", "Tu comisión de los servicios que hiciste en esas fechas, aunque todavía no te la paguen. Las propinas van aparte y salen en Lo más destacado."],
  ["¿Cuándo se actualiza?", "Con cada venta, en cuanto se cobra. No espera al corte de caja."],
  ["¿Por qué no coincide lo que gané con lo que me pagaron?", "Porque un pago puede ser de días anteriores. Lo que de verdad te falta recibir hoy sale abajo de la tarjeta."],
  ["Falta un servicio o un pago", "Toca el día para ver tus servicios. Si algo no está, avísale a quien administra: lo puede corregir y se actualiza aquí solo."],
] };

/** La ayuda de la pantalla en la que está la persona (la ruta más específica que coincida). Con `propias`, Finanzas es la de quien atiende. */
export function ayudaDe(ruta: string, propias = false): AyudaPantalla | null {
  if (propias && ruta === "/libreta") return MIS_FINANZAS;
  const hit = PANTALLAS.filter(([r]) => (r === "/" ? ruta === "/" : ruta === r || ruta.startsWith(r + "/"))).sort((a, b) => b[0].length - a[0].length)[0];
  return hit ? hit[1] : null;
}
