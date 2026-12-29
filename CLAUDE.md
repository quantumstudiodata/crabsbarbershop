# Crabs Barbería: contexto para Claude

Lee esto completo antes de trabajar. Resume los gustos de la usuaria, el negocio, la lógica del dinero, lo que se ha decidido y lo pendiente.

## La usuaria y cómo responderle

- Responde siempre en **español**, **breve y concreto**: primero qué se hizo o qué pasa, luego lo mínimo necesario. Nada de explicaciones largas salvo que las pida.
- Usa **lenguaje neutro de género** (ni "el barbero" ni "la barbera" cuando se pueda: "la persona", "quien atiende", "Titular"). En ejemplos y mockups usa "Titular", no "Dueña".
- Cuando reporte un bug: investiga en el código y en los registros, reprodúcelo, corrígelo, verifica con capturas y súbelo. Si algo no se puede comprobar (por ejemplo, porque haría falta leer la base real), dilo claro y dile cómo puede revisarlo ella en la app.
- Cuando pide "propuestas" u "opciones": haz mockups/capturas para elegir (opciones con letra A, B, C…), no implementes directo. Suele elegir una y pedir combinar partes de otras.
- Cuando pide "auditoría": primero documenta sin cambiar código y espera autorización. Cuando dice "sigue auditando hasta que no quede nada", corrige y vuelve a buscar.
- Cuando dice **"no hagas modificaciones todavía"** o **"dime qué opinas"**: solo opina e implica (qué cambia, riesgos, recomendación) y espera.
- Pregunta mucho **de dónde sale cada número**. Explica con ejemplos concretos y cuentas que cuadren. No uses jerga contable.
- No inventes resultados: si una prueba no se hizo, dilo.
- Frases suyas que son regla: "No quiero cosas repetidas", "Aprovecha la estructura existente", "Nunca eliminar ni alterar registros históricos", "No quiero que el usuario tenga que interpretar demasiados números", "No quiero que simplemente reduzcas lo de escritorio para meterlo en el celular", "No quiero que cambies toda la estructura de la página" (cuando pide un ajuste puntual).

## Proyecto técnico

- Repositorio `quantumstudiodata/crabsbarbershop`, carpeta local `/home/user/crabsbarbershop`.
- **Next.js 15 (App Router, server actions), React 19, drizzle + Postgres (postgres-js, `prepare:false`, `max:5`, `idle_timeout:20`, `max_lifetime:600`)**, Supabase en producción, Vercel para desplegar (plan Hobby: los logs de runtime solo duran 1 hora).
- Dinero en **centavos**. Zona horaria **America/Monterrey** (misma hora que Tampico).
- Ramas: en el remoto existen `main` (Vercel despliega `www.crabsbarber.shop` desde ahí) y `claudio/sleepy-cray-34t3tp` (rama de trabajo de la sesión). Ya no existe `rediseno` en `origin`. Publicar a `main` solo cuando la usuaria lo pida. Evitar muchos despliegues seguidos.
- Firma de commits:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: <enlace de la sesión actual>
  ```
- Nunca poner el identificador del modelo en commits, PR o código. No crear PR salvo que lo pida.
- Vercel: proyecto `prj_1DbBygU6ZhoomqBBam7IQ3ZljKhm`, equipo `team_cSIGPDpqX95jlWYuLl0kBVRb`. Para errores de producción usar `get_runtime_errors` y `get_runtime_logs`.
- Errores de versión vieja en producción ("reading 'call'", "Load failed", ChunkLoadError) recargan la página una vez sola (`global-error.tsx` y `(app)/error.tsx`).

### Base de datos y SQL

- Cambios de esquema: generar `crabs_actualizar_00XX.sql` **idempotente** en la raíz del repo (con su migración de drizzle y el hash en `__drizzle_migrations`), mandarlo a la usuaria y **esperar "listo sql"** antes de subir código que dependa de él. Último aplicado: **0038** (rol `recepcion`, migración drizzle 0037, 22 dic). Antes: **0036** (`resenas_pagina` con `calificacion`, migraciones drizzle 0034 y 0035). **0037** (`citas_vistas`, migración drizzle 0036) se mandó el 14 dic; el código funciona sin él (solo no marca NUEVO). 0035 fue `movimientos_pendientes`.
- Configuración que no necesita columnas nuevas va en JSON (`citasConfig`, etc.).
- **Nunca leer la base de producción.** Nunca borrar o reiniciar negocios reales.
- Archivos que no se suben ni se comparten: `crabs_preparar_base.sql`, `crabs_vercel_DATABASE_URL.txt`, `/home/pgtest/deploy/secreto.json`. `crabs_*` y `capturas-guia/` están en `.git/info/exclude`.
- No guardar números de tarjeta ni CVV. Respetar roles y permisos. Nunca pedir que pegue secretos.

### Entorno local (si existe en la sesión)

- Postgres local puerto 5433 (base `crabs`, usuario `postgres`). Se cae seguido. Para levantarlo (sin comodines en el `rm`, porque la verificación de seguridad los bloquea):
  `rm -f /tmp/.s.PGSQL.5433 /tmp/.s.PGSQL.5433.lock /home/pgtest/data/postmaster.pid; su pgtest -c "/usr/lib/postgresql/16/bin/pg_ctl -D /home/pgtest/data -l /home/pgtest/log.txt -o '-p 5433 -k /tmp' start"`
- Servidor de prueba: `pkill -f "next-server|next start"`, `npm run build` y `npx next start -p 3100` (reiniciar después de cada build).
- Usuarios de prueba (contraseña `demo1234`): `DPRUEBA` titular, `APRUEBA` soporte de plataforma, `KRUIZ` barbero, `JLOPEZ` contador/administrador, `AMARTINEZ` encargada. Negocio `crabs-barberia` (una caja abierta y más de 100 cortes cerrados); negocios de prueba "Barbería Demo".
- Antes de pruebas que guardan datos: `pg_dump -Fc` de respaldo y `pg_restore` al terminar. Si la restauración choca con `movimientos_pendientes`, borrar esa tabla antes y volver a correr el SQL 0035.
- Verificar con Playwright (Chromium ya instalado) en **390×844, 360×800, 768×1024 y 1440×900**; laptops también 1366×650. Revisar capturas, no solo que "cargue". Login: `/entrar`, campos `usuario` y `contrasena`, botón "Entrar".
- Pruebas unitarias: `npx vitest run` (35 pasan). Tipos: `npx tsc --noEmit`.

## El negocio

- **Crabs Barbería**, Tampico, Tamaulipas, México (Av. Primero de Mayo 801). La app es un sistema para barberías (pensado como SaaS multi-negocio, con una cuenta de **Soporte de plataforma**).
- Puestos: Titular, Administrador, Encargada, Barbero, Contador, Recepcionista y Soporte técnico, más puestos personalizados con permisos. En el código el rol de Titular se llama `duena`.
- Módulos: Inicio, **Cobro**, **Caja** (apertura con fondo, Movimiento de caja, corte), **Citas y agenda** + **página pública de reservas** `/reservar/[slug]`, **Equipo** (comisiones automáticas, sueldos, renta de silla, faltantes, reseñas), **Reportes/Analítica** (Resumen, Movimientos/Finanzas, Equipo, Cortes), **Datos/Libreta** para el contador, **Historial**, **Ajustes**, **Soporte**, guía de primer uso por puesto y encuesta de servicio.
- Reglas del negocio ya decididas:
  - Pago en línea (Stripe Connect): **la comisión la paga el cliente**, `cargoEnLinea` = 3.6% + $3 + IVA. El cliente no debe ver una comparación de precios.
  - En reservas la **transferencia se ofrece siempre**, sin importar la hora de la cita. Se puede subir comprobante o compartir por WhatsApp.
  - En Cobro el **total grande incluye la propina** y abajo va el desglose ("$290 de servicios + $29 de propina").
  - Contraseña temporal dura 30 min y se muestra la hora en que vence.
  - Gasto (sale de la caja, afecta el corte) vs. Egreso (Finanzas, no sale de caja) vs. Retiro (sacar efectivo, no es gasto). "Me llevo efectivo de la caja" solo lo hace Titular y se descuenta de lo del negocio.
  - Las propinas no son ventas y no son del negocio: "lo de propinas no se toca".
- Contexto laboral: los barberos tienen horario e instrucciones, así que legalmente es relación laboral. Se hicieron dos contratos en Word (laboral a comisión y servicios independientes/renta de silla) en `capturas-guia/`. Recomendar siempre revisión con abogado o contador.

## Lógica del dinero (fundamental, no romper)

- **Turno de caja**: se abre con fondo contado y se cierra con el **corte en 3 pasos de corrido** (repartir, contar, cerrar). Cada corte tiene folio `C-000012`. Cada venta tiene folio `CRB-001201`.
- **Comisiones automáticas** por venta (`comisionesDeTurno`). En el corte se le paga a cada persona su comisión con efectivo de la caja; si no alcanza, lo que falta queda **pendiente** y se entrega después (Equipo, `entregarPendiente`).
- **Propina con tarjeta o transferencia**: en el corte se pregunta por persona si se le da **en efectivo de la caja** o **por transferencia**. Si sale de la caja, ese dinero ya es del negocio (le llegó al banco), por eso se descuenta de lo del negocio (`propinasDeCaja`).
- **Lo que le toca al negocio** (`leTocaAlNegocio` en `src/lib/duena.ts`): `max(0, ventas − comisiones − cobrado por transferencia/tarjeta/QR − gastos de caja − lo que Titular se llevó − propinas con tarjeta dadas de la caja)`. Se calcula **solo al cerrar** y se guarda en `negocio_duena` como `acumulado`.
- **Depósitos al negocio**: se registran en Movimiento de caja ("Deposité al negocio"), comprobante **opcional**, cubren primero lo más viejo (FIFO), se pueden anular con motivo (lo pendiente vuelve a subir). La opción siempre se ve; si no hay nada pendiente aparece apagada con "No hay nada pendiente de depositar". Si una venta se cancela o modifica después del corte, `recalcularNegocio` ajusta lo pendiente.
- **Efectivo usable** (`efectivoUsable` en `src/lib/caja.ts`) = efectivo esperado − propinas en efectivo sin entregar. Es el tope para gastos, "Me llevo" y Registrar pago en efectivo.
- **Pagos al equipo (30 nov, reemplaza la "opción A")**: en Movimiento de caja está "Le pagué a alguien del equipo" (mismo formulario que "Registrar pago" en Equipo). Por **transferencia** se registra siempre, con la caja abierta o cerrada, hasta lo que se debe (no toca la caja). En **efectivo**: con la caja abierta sale de ella (tope: efectivo usable); con la caja cerrada se guarda en `movimientos_pendientes` y se descuenta del fondo al abrir (no se puede "Quitar": se anula desde Equipo). Lo registra quien tenga equipo.pagar, caja.retiros o caja.operar; no hay rol especial para transferencias. Sin comprobante (la Titular no lo quiere obligatorio; guardarlo requeriría SQL).
- **Corregir el corte** (un solo botón en el detalle del corte, solo caja.corregir) abre 3 opciones: Modificar pagos, Corregir el fondo y Apareció o faltó dinero (el ajuste de antes). **Corregir el fondo**: se escribe con cuánto abrió de verdad; se guarda en `historial` (`detalle.fondoCorregido`) más un ajuste automático "Por el fondo corregido"; el detalle muestra "Fondo con el que abrió $X, corregido, antes $Y", el nuevo "Debía quedar" y la diferencia. Los ajustes automáticos no se repiten en Observaciones.
- **Modificar pagos** (dentro de Corregir el corte): por persona, lo que de verdad se le dio de la caja y por transferencia. Lo que no se dio vuelve a pendiente; no se borra nada (los pagos quedan con nota "modificado"); si cambia el efectivo que salió, la diferencia se guarda como ajuste del corte (`ajustes_cierre`, "Por los pagos modificados") y el detalle muestra "Debía quedar" y la diferencia con el cambio. El cambio se guarda en `historial` con `detalle.pagosModificados` y `armarCortes` lo aplica al mostrar el corte. Origen: corte C-000013 (sáb 28 nov) que registró $620 a Leonardo de la caja cuando en realidad Berenice se llevó $310 y Leonardo $250 + $780 por transferencia.
- **Movimiento con la caja cerrada**: se guarda en `movimientos_pendientes` y se suma al abrir la siguiente caja (fondo = contado + gastos/retiros − entradas). Se ve la lista con "Quitar". Decisión final: se queda así.
- **Protección contra doble toque**: en el cliente `useUnEnvio` y un freno global de 1.5 s por formulario y texto de botón (`src/components/Envio.tsx`); en el servidor, revisión de repetidos de 30 s en gasto, movimiento, depósito, entrega de pendiente y corrección de cierre. Al guardar sale un aviso arriba (`avisarGuardado`).
- **Ganancia (Finanzas)**: devengada = ventas + rentas − egresos − (comisiones generadas − faltantes) − sueldos pagados.
- **Meta del mes** = **ganancia que se quiere** (ya libre del equipo y de los gastos del mes). Ventas necesarias = meta + gastos del mes (fijos si hay, si no el promedio de egresos) + sueldos − rentas, repartido por esquema de cada barbero (`metaDelNegocio`, `metasDelMes`). Resumen compara lo vendido contra las ventas necesarias; Inicio muestra la meta diaria por barbero.
- **Faltantes de caja**: no se vuelven deuda en automático; pasan por 3 etapas y no siempre se asignan a una persona.
- **Historial/Finanzas**: al menos 2 días por página, solo turnos cerrados, el corte al final de cada día, pendientes con su origen ("Sáb 21 nov, corte C-000010").

## Gustos de diseño (respetar siempre)

- Paleta: **gris vidrio, negro y gris azulado**. **Sin énfasis verde, rojo ni naranja** (no letra naranja en montos, no subrayados naranjas, no fondos beige). Excepción: el **ámbar solo para alertas de dinero** (corte pendiente, faltantes, por depositar). Los montos negativos siguen en rojo (pendiente confirmar si los quiere en gris).
- **Sin "·"** en textos, **sin emojis**, **nada de líneas punteadas**, sin texto curvo, sin estrellas ni rayones decorativos, sin manchas tipo tie dye, sin diseños cargados ni tarjetas innecesarias, sin "recuadros predeterminados" ni diseños "muy básicos".
- Estilo: **entre minimalista y moderno**. **Listas** compactas antes que mosaicos ("nunca me ha gustado lo que está en mosaico"). Encabezados que destacan pero **no encabezados oscuros/negros** (los ha rechazado varias veces; preferir gris tenue).
- Controles que le gustan: **interruptores**, **menús desplegables propios**, opciones seleccionables, **botones de relleno negro cuando están seleccionados**, botones de sugerencia (no deslizadores). No botones como texto subrayado. Íconos o ícono + texto (el engrane de editar con texto). Formularios largos **paso a paso** (Nueva cita, corte, promociones).
- **Primero celular**, pero sin sacrificar escritorio. Nada encimado, cortado ni apilado sin necesidad; botones horizontales cuando caben. En escritorio no abarcar tanto espacio horizontal; se vale explorar tamaños distintos de recuadros. Filtros sencillos y **paginación por fuera** de la lista. Sin barras de desplazamiento visibles.
- **Los modales se cierran solo con la X** (tocar fuera no los cierra). Escape sí los cierra. Con un modal abierto el fondo no se mueve. Vistas previas en grande.
- **Nada repetido**: si una acción ya existe en otro lado (por ejemplo "Pagué algo con dinero de la caja"), no duplicarla; si un dato ya se explica ("Cómo se llegó"), no repetirlo.
- App interna: fondo de un solo tono `#e4e9ee`. En laptops (≥1024 px de ancho, ≤820 px de alto, con mouse) la app se dibuja al **90%** (`html[data-zoom="ok"]`). Las ventanas flotantes dividen sus coordenadas entre `zoomPagina()`.
- Páginas del cliente (reservas, comprobante de cita, encuesta, página no encontrada) en **tema grafito oscuro**: fondo `#0c0d0f` con polvo fino y grano, tarjetas `#202329`, acento `#eef1f5`, letra Geist. Cangrejo pequeño animado (solo tenazas y parpadeo, no hombros) asomándose en las tarjetas o en el botón. Bienvenida de primer uso sí con muchas animaciones y solo el ícono del cangrejo (sin logo de texto).
- Animaciones discretas en la app: entradas cortas, nada de flotados lentos infinitos.
- Textos claros, sin frases de anuncio, títulos sencillos. En el corte y el dinero: decir **"Negocio"** (no "dueña"), "Pendiente de depositar" (no "acumulado" ni "apartado"), "Menos los gastos" (no "Se fue"). Evitar frases como "Ya se llevó" o "Se sacaron de la caja para depositarle".

### Diseños aprobados (patrones que se repiten)

- Menú superior "D" y barra inferior con **Cobrar al centro**; Cobro oculta el menú al bajar.
- Inicio de administración "lista tranquila": aviso de corte pendiente arriba (ámbar), Hoy llevan con meta, acciones rápidas personalizables (citas reservadas o pagadas primero si existen), Equipo hoy, **Últimos movimientos** (8) con "Ver todos los movimientos". Sin "Semana pasada". Inicio de barbero nunca vacío.
- Equipo: lista tranquila, Resumen a la izquierda en escritorio; ficha con datos del mes; reseñas por barbero.
- Citas: línea del tiempo con línea de la hora actual (menos en Lista), bloquear horarios junto a "Agregar cita", Nueva cita paso a paso.
- Cortes: lista con detalle lateral; detalle del corte en **"lectura de corrido"** (Lo que se vendió, A quién le toca, Cómo recibió cada quien, La caja, Egresos del día, Pendientes de los últimos días con saldados). No le gustaron chips de pasos, acordeones, pestañas ni recuadros "1 venta, 2 le toca…".
- Comprobante/ticket de corte que parezca ticket real; PDF llamado "Corte de caja C-000012".
- Resumen: tarjeta principal de lo vendido con anillo de meta, actividad de ventas, resultado financiero, "Requiere atención".
- Finanzas: "ese diseño ya me gustaba", no tocar sin que lo pida.

## Cómo funciona la plataforma (flujo diario)

- **Acceso**: cada persona entra con usuario y contraseña en `/entrar`. Titular o Administrador crean usuarios desde Ajustes > Usuarios con puesto (plantilla de permisos) y permisos individuales; se genera una contraseña temporal de 30 min que la persona cambia al entrar. Hay guía de primer uso según permisos y una bienvenida animada la primera vez. Soporte de plataforma puede "cambiar experiencia" (ver como Titular, Administrador, etc.) sin salir de la página y tiene su Centro de soporte (solicitudes, negocios, actividad e incidencias, vista previa a pantalla completa; acciones reales solo en negocios de prueba).
- **Abrir caja** (Cobro): se cuenta el fondo; si había movimientos registrados con la caja cerrada, se suman y se avisa. Con caja individual cada quien tiene la suya; con caja compartida es una sola.
- **Cobrar**: se eligen servicios/productos por categoría, quién atendió, promociones o descuento (con autorización si pasa el límite), propina y forma de pago (efectivo, transferencia, tarjeta, QR de Stripe, dividir pago). Las ventas quedan en el turno. La venta y la propina se atribuyen a **quien realizó el servicio**, no a quien registró el cobro. Se puede cancelar o modificar una venta con permiso; si el corte ya cerró, se recalcula lo del negocio.
- **Movimiento de caja** (Cobro, menú, Inicio con caja abierta), en este orden (30 nov): 1) "Pagué algo con dinero de la caja" (gasto), 2) "Pagué algo con transferencia o tarjeta" (abre Registrar egreso en Movimientos sin la explicación inicial, `?egreso=transferencia`), 3) "Puse más fondo en la caja" (entrada, para cambio), 4) "Deposité al negocio" (no toca la caja), 5) "Le pagué a alguien del equipo", 6) "Me llevé efectivo de la caja" (solo Titular). Se quitó el texto subrayado "Regístralo aquí".
- **Corte de caja** (3 pasos): 1) repartir: se ve lo vendido por forma de pago, a quién le toca (comisión de cada persona y lo del negocio), cómo se le da a cada quien (efectivo de la caja, pendiente, propina con tarjeta en efectivo o por transferencia); 2) contar el efectivo y comparar con lo que debía quedar (diferencia permitida configurable, evidencias y observaciones si se activan); 3) cerrar: se registran los pagos al equipo como salidas de caja, lo del negocio queda "pendiente de depositar" y sale el resumen/ticket del corte. Si un día no se cerró, Inicio avisa "Tienes un corte de caja pendiente".
- **Después del corte**: lo pendiente al equipo se entrega desde Equipo (efectivo de la caja abierta o transferencia solo por lo que no alcance); lo del negocio se deposita desde Movimiento de caja con comprobante opcional; los faltantes se revisan en Equipo.
- **Equipo**: lista de personas con lo que llevan y lo pendiente, ficha con datos del mes, esquemas de pago (comisión, sueldo con periodicidad y día de pago, renta de silla), descanso rotativo, faltantes, reseñas de la encuesta.
- **Citas**: agenda en línea del tiempo/semana/lista, bloquear horarios, Nueva cita paso a paso. Página pública `/reservar/[slug]` con pago en línea o transferencia; anticipación mínima configurable (la Titular pidió 2 horas); **no hay reembolsos**, solo reagendar; si el cliente llega tarde lo atiende quien esté libre o espera. Las citas reservadas o pagadas salen primero en acciones rápidas.
- **Reportes**: Resumen (vendido, meta, actividad, resultado financiero, requiere atención), Movimientos/Finanzas (historial por día con cortes, egresos, depósitos y ganancia), Equipo, Cortes (lista con detalle lateral, marcar revisado solo en "Necesita revisión"). **Datos/Libreta** para el contador con descargas a Excel (ventas, egresos, cortes, pagos al equipo, lo del negocio).
- **Ajustes > Configuración del negocio**: cobros y métodos de pago, caja (apertura con fondo, fondo sugerido, diferencia permitida, modelo de caja), metas (ganancia que se busca al mes), egresos y finanzas (categorías, gastos frecuentes, pagos al equipo automáticos), funciones opcionales con interruptores.
- **Notificaciones e Historial** filtrados por rol y permisos. El Barbero solo ve lo suyo (sus ventas, su meta diaria, su historial).

## Problemas reales con las personas que la usan

- **La Titular tiene otro trabajo** y no puede hacer todo en la app: casi todo lo opera la Encargada. La app debe hacer los cálculos sola y la Encargada se basa en ellos para pagar.
- **Preocupación de que no se registren pagos**: la Encargada puede no ser constante con los registros. Por eso los registros deben ser rápidos, con pocos pasos y avisos de lo que falta (corte pendiente, por depositar), sin depender de que alguien recuerde.
- **Cuesta entender el corte**: la usuaria y la Titular han batallado para entender de dónde sale cada número (cuánto le tocaba a cada barbero, por qué "no alcanzó", qué se depositó y de qué días). De ahí salieron: detalle de corrido, pendientes con día y folio, saldados visibles y textos en lenguaje simple. Cualquier cifra nueva debe decir de dónde sale.
- **Confusión de conceptos**: gasto vs egreso vs retiro, "resguardar efectivo", "sacar/meter" (sonaba a albur). Se simplificó a frases de lo que pasó ("Pagué algo con dinero de la caja", "Puse dinero en la caja").
- **Registros que la persona no reconoce**: la Encargada dijo que no registró un "Negocio depositado a la dueña"; un pago en línea aparecía como registrado por la Titular y a la hora en que se abrió la app, no a la del pago. Regla: cada registro dice quién lo hizo de verdad y a qué hora real, y los automáticos se distinguen.
- **No encuentran opciones**: la Encargada dijo que ya no le salía "depositar al negocio" (solo aparecía con saldo pendiente). Regla: no desaparecer opciones sin explicar; mostrarlas apagadas con el motivo.
- **Comprobantes**: los empleados no tienen acceso a la cuenta de la Titular, así que solo pueden comprobar transferencias con la foto del comprobante; subirlos no debe quitarles tiempo (agrupados por categoría, sin orden obligatorio). Con QR de Stripe no hace falta comprobante.
- **Errores en sus celulares**: pantallas de error por versión vieja o mala señal ("reading 'call'" en Inicio, "Load failed" en Cobro); ahora recargan solas una vez.
- **Dobles toques** en celular que duplicaban registros: resuelto con frenos.
- La política de comisiones definitiva sigue pendiente de confirmación de la Titular.

## Cambios del 1 dic 2026

- "Dueña" pasó a "Negocio" en todos los textos visibles (registros viejos se muestran con `sinDuena` en `lib/eventos.ts`, sin modificarlos; los conceptos guardados en la base no cambian).
- "Movimiento de caja" se llama **"Movimientos"** en todos lados.
- Cobro en celular: botones "Movimientos" y "Corte" a la vista (sin menú de tres puntos). (U2)
- Corte paso 1: "Esto debe haber en la caja ahora. Se abrió hoy/el {día} a las {hora}". (U12)
- Corte paso 2: una línea por persona ("Dale $X de la caja" o "Hoy no alcanza el efectivo"), "Quedan $X para el próximo corte" en chico y "De dónde sale" desplegable; fechas de comisión en orden; la fila del Negocio conserva su descripción (la Titular no quiere que parezca que se deposita desde el corte). Paso 3 **sin cambios** (ella quiere el desglose "para tontos"). (U3, U11, U14; U6 descartado)
- Gasto de la caja: primero "¿Qué pagaste?" (sin categoría marcada), luego "¿Cuánto?", detalle opcional (si no se escribe, se usa la categoría; sin categorías, "Otros"). (U7)
- Avisos al guardar: uno solo para todo (negro, arriba, con palomita, 4 s); los de URL (?aviso=guardado) se muestran igual. Gasto y entrada dicen "En la caja quedan $X". "Apareció o faltó dinero" ya no cambia de página. (U13)
- "Pagué algo con transferencia o tarjeta" abre el formulario de egreso ahí mismo (Cobro o Movimientos), sin salir de la página.
- Paginación de Movimientos se queda en la lista (`#historial`). Encabezado "Historial de movimientos" en celular: título arriba y los dos botones del mismo ancho.
- Corte: "Correcciones después del corte" en bloques (qué cambió, antes tachado y ahora, motivo, quién y cuándo); "Observaciones al cerrar" aparte. "Necesita revisión" usa la diferencia ya corregida.
- Actividad: "Ver todo lo que pasó con…" abre el hilo del folio (`/historial?hilo=`), de lo más viejo a lo más nuevo, con botón Regresar, antes tachado y estado de la venta (monto tachado si se canceló). El corte y sus correcciones ahora guardan el folio en el registro.
- Decidido: **no** hacer "pago de más o adelanto". U5 (corte de otro día) le pareció innecesario. U9 (Equipo) y U4 (palabras) no le gustan: seguir explorando.

## Cambios del 2 dic 2026 (enlace de reservas)

- **Servicios** (carta clásica; título solo "Servicios", con el logo arriba, sin "pesos mexicanos" ni nombre en texto): en el inicio de `/reservar/[slug]` un recuadro corto con lo más pedido (lo más cobrado en 90 días, mínimo 3 veces; si no hay, los primeros 2) y "Ver todos los servicios", que abre la carta en ventana (X o Escape; portal a `.fx-raiz`). Tocar un servicio empieza la reserva con él.
- **Compartir precios**: el enlace `/reservar/[slug]/servicios` abre la página de reservas con la carta ya abierta (misma página, `vista.tsx`; vista previa de WhatsApp "Servicios y precios de…"). Al cerrarla, la dirección vuelve a `/reservar/[slug]` y no se vuelve a abrir sola. Se comparte desde el botón Compartir de la carta o desde la agenda: Compartir > "Servicios y precios" (enlace, QR y WhatsApp). `?servicio=id` abre la reserva con ese servicio. Ya no hay página aparte de la carta.
- **Redes**: Instagram y Facebook en Ajustes > Citas y agenda > Reservaciones en línea (`citasConfig.instagram/facebook`, solo el usuario). Salen como botones en el inicio y en la carta.
- Datos públicos en `src/app/reservar/[slug]/datos.ts` (`cargarCarta`), componente `Carta.tsx`.
- **Reseñas de Google** (3 dic): fijas en el código, `src/app/reservar/[slug]/resenasGoogle.ts` (solo slugs `crabs`, el real, y `crabs-barberia`, el de prueba). Solo las de 5 estrellas, nombre + inicial, sin fotos ni fechas, sin emojis. Se ven 3 y "Ver N reseñas más"; "Ver todas en Google" abre la ficha. No se actualizan solas ni se editan desde Ajustes (ella lo pidió así).
- **Pendiente**: fotos de trabajos. Necesita SQL (recomendado: Storage de Supabase, no base64 en la base). Esperando que diga si se hace.

## Cambios del 12 dic 2026 (página de reservas)

- Orden del inicio: encabezado, redes, ubicación, horario, servicios, horarios libres, fotos y reseñas.
- Redes en una fila (Instagram, Facebook, TikTok, WhatsApp, Messenger), en `Ubicacion.tsx`; TikTok en Ajustes (`citasConfig.tiktok`), fijo `crabs.barbershop` para los slugs de Crabs.
- **Deja tu reseña**: ventana con estrellas (obligatorias), nombre, comentario y 12 emojis pixel blanco y negro (`emojisPixel.ts`, `Resena.tsx`); se guardan como emoji Unicode. Tabla `resenas_pagina`. Entran **por revisar** (ella lo confirmó) y se publican u ocultan en Clientes > Reseñas. En la página salen con estrellas y fecha, antes que las de Google; emojis de 12 px.

## Cambios del 13 dic 2026 (depósito con la caja abierta)

- "Deposité al negocio" con fecha (Hoy, Ayer, Otro día) y, con la caja abierta, muestra en vivo lo que va del negocio.
- **Se puede depositar sin cerrar la caja**: primero cubre lo pendiente de cortes anteriores; lo demás sale de la caja abierta en ese momento (retiro `CONCEPTO_DEPOSITO_CAJA`, cuenta como `llevo`, baja lo que debe haber y lo que le toca al negocio al cerrar). Tope: min(lo que va del negocio, efectivo usable). Esa parte va con fecha de hoy. En `negocio_duena` el depósito guarda `enCaja` y `turnoId`; `cuentaDuena` solo descuenta `monto − enCaja`. Anularlo: si la caja sigue abierta, esa parte regresa a la caja (entrada `CONCEPTO_DEPOSITO_CAJA_ANULADO`, resta de `llevo` y no se ve como "dinero que se puso"); si ya se cerró, vuelve a quedar pendiente (fila acumulado). No se puede "corregir" un depósito con parte de caja: se anula y se registra otra vez.
- Detalle del corte: Negocio "Depositado de la caja, antes del corte" y en La caja "Menos lo que se depositó al negocio".

## Avisos de reservaciones nuevas (13 dic 2026)

- Cuando un cliente reserva en línea, la cola `notificaciones_cita` (tipo `nueva_reserva`, para `negocio`) ahora se envía de verdad: WhatsApp del negocio por **CallMeBot** (gratis; el número se da de alta en callmebot.com y da una clave) y correo por **Resend** (`RESEND_API_KEY` en Vercel; sin dominio verificado solo envía al correo de la cuenta de Resend; remitente `AVISOS_CORREO_DE` = "Crabs Barbería <avisos@crabsbarber.shop>"; dominio verificado en Resend el 13 dic, DNS en Spaceship). Con pago en línea sale cuando entra el pago (`lib/pagos.ts`).
- `src/lib/avisosNegocio.ts` (`enviarAvisosNegocio`, `avisarAlNegocio` con `after`). Solo avisos de las últimas 2 horas; si no sale por ningún medio vuelve a pendiente y se reintenta con la siguiente reservación.
- Ajustes > Citas y agenda > Reservaciones en línea > "Avisos de reservaciones nuevas": WhatsApp, clave de CallMeBot (no se muestra una vez guardada), correo y "Mandar aviso de prueba". Se guarda en `citasConfig.avisos` (sin SQL).
- (14 dic) La opción de no elegir persona se llama **"Cualquiera disponible"** en todos lados (reservas, comprobante, Nueva cita, agenda, Ajustes); el comprobante no muestra a quién se asignó. (15 dic) Tampoco la app: el detalle de la cita dice "Atiende: Cualquiera disponible", la agenda "cualquiera disponible", y Pendientes, recordatorios y avisos "quien esté disponible" (la cita sigue asignada a alguien por dentro para apartar el horario).
- **Comprobante por correo al cliente** (14 dic, diseño B "claro limpio": fondo gris azulado, tarjeta blanca, hora en grande, botón negro "Ver o cambiar mi cita", dirección y redes abajo con íconos PNG en `public/correo/`). Al reservar hay un campo "Correo" opcional (solo si está activo y hay `RESEND_API_KEY`). Sin SQL: el correo viaja en `notificaciones_cita` (tipo `comprobante_correo`, para `cliente`, `destino` = correo). Sale con `avisarAlNegocio` (`src/lib/correoCliente.ts`, `enviarCorreosCliente`); con pago en línea espera a que entre el pago; cita cancelada o vencida se omite. Remitente: nombre del negocio + dirección de `AVISOS_CORREO_DE`; responder va al correo de avisos. Ajustes > Reservaciones en línea > "Comprobante por correo al cliente": interruptor, saludo (después de "Hola Mariana,"), nota y "Mandarme un ejemplo" (llega al correo de avisos). `citasConfig.correoCliente`; si dejan el texto de siempre se guarda vacío.
- (15 dic) El detalle de la cita muestra "Correo" (leído de `notificaciones_cita` tipo `comprobante_correo`) con si el comprobante se envió, no salió o está por mandar; en citas en línea desde que existe el campo sin correo dice "No dejó correo".
- (15 dic) **Correo de cambio y de cancelación** al cliente que dejó correo (si el comprobante por correo está activo): al cambiar el día u hora (desde la app o el cliente) sale "Tu cita cambió" con lo de antes tachado; al cancelar, "Tu cita se canceló" con "Reservar otra vez". Tipos `correo_cambio` y `correo_cancelada` en `notificaciones_cita` (`encolarCorreoCambio`; `mensaje` guarda el día y hora de antes). El detalle de la cita muestra el último correo. Al negocio ahora también le llegan (WhatsApp y correo) los cambios y cancelaciones que hace el cliente (`cita_modificada`, `cita_cancelada`). Cambiar horario con la misma persona conserva "Cualquiera disponible".
- Recordatorios automáticos al cliente por WhatsApp: se platicó usar la API de Meta (de pago). Pendiente, ella dijo "eso luego".

## Agenda nueva, igual que Gestaly (14 dic 2026)

- Citas y agenda se copió de Gestaly (`quantumstudiodata/gestaly-app`, `src/app/(sistema)/(app)/citas`): `Agenda.tsx` (Día, Semana y Mes; abre en Mes; la lista del día "En vivo" a la derecha en computadora y abajo en celular), `MenuBloqueo.tsx` (un solo botón Nuevo: Nueva cita, Bloquear unas horas, Hoy descanso, Vacaciones, Ver mis bloqueos, Compartir enlace). Tocar una hora vacía abre opciones (Nueva cita a esa hora, bloquear media hora o una hora). Estilos `.am-*` y `.mb-*` al final de `globals.css` (sin bordes punteados).
- `PantallaCitas.tsx` ya solo guarda piezas compartidas (DetalleCita, Chip, Compartir, Flotante, editores de horario). Los enlaces viejos `?vista=lista|linea|calendario` abren Día.
- NUEVO: citas creadas en las últimas 48 h por otra persona o por el cliente, hasta que quien ve la agenda la abre (`marcarVista`, tabla `citas_vistas`). Se actualiza sola con `useVivo` (cada 15 s) y avisa arriba con "Ver".
- No se copió: Reseñas de Gestaly (usa columnas que Crabs no tiene), "Pedir reseña" del plan Agenda ni los atajos del editor de horario.

## Modificar una venta después del corte (15 dic 2026)

- Ya se puede cambiar cómo se pagó una venta aunque su corte esté cerrado (Modificar venta). El efectivo que cambia se aparta con lo del negocio de ese mismo corte: sube o baja "Para depositar" y la caja sigue cuadrando ("Debía quedar" no cambia). Nada se mueve de día.
- Con la caja cerrada y cambio de efectivo, solo se cambia la forma de pago (precio y persona en otro guardado). Bloquea si el corte no lleva la cuenta del negocio (`acumulado`), si al bajar el efectivo ya se depositó lo de ese corte o si no se apartó tanto efectivo (`puedeCambiarEfectivo` en `lib/duena.ts`). `negocio_duena.en_caja` del acumulado sube o baja igual.
- El detalle del corte lo muestra en "Correcciones después del corte" (venta antes tachada y ahora, más "Para depositar al negocio" antes y ahora), con `detalle.efectivoCorte`, `negocioAntes`, `negocioAhora` en el historial.
- Caso real: venta del lunes de $220 que fue $200 efectivo + $20 transferencia; el corte C-000026 pasa a $1,210 para depositar.
- Al guardar sale el aviso "Venta CRB-… modificada" (con lo de antes y ahora por depositar si cambió el efectivo). Si los pagos no suman lo de la venta, sale en ámbar "Faltan/Sobran $X. Así no se puede guardar" y el botón dice "Revisa los pagos" (apagado). Causa real del 15 dic: puso $200 en vez de $220.
- 15 dic: en producción Madeleine cambió por error CRB-000125, que ya era efectivo ($1,010 → $990). La Titular dice que al regresarla no se guarda y no sale mensaje; no se pudo reproducir localmente (allá sí guarda). Pendiente confirmar con el aviso nuevo.
- **Deshacer anulación de un depósito** (`restaurarDeposito` en `caja/actions.ts`; antes se llamaba "Volver a contar", le pareció confuso): en Movimientos, el depósito anulado tiene "Deshacer anulación" con motivo. No toca el anulado: crea uno nuevo con el mismo monto, fecha y persona (historial `depositoRestaurado`). Solo si lo pendiente alcanza; si al anularlo una parte regresó a una caja que sigue abierta, pide registrarlo otra vez. El nuevo dice "Anulación deshecha" con quién anuló y quién la deshizo. Anular o deshacer actualiza solo el corte, Movimientos e Inicio (todo sale de `cuentaDuena`).
- Detalle del corte (15 dic): "Correcciones después del corte" agrupa por venta (folio una vez, qué se vendió y debajo cada cambio: antes tachado, ahora, "Para depositar ~~antes~~ ahora", y motivo + quién + cuándo en una línea chica; `grupo` en `datos.ts`, `gruposCorr` en `HistorialCortes.tsx`). "2. Cómo se repartió" tiene columna Vendió y renglón Total (opción D).
- **"Falta cobrar" en Inicio** (`pendientes.ts`): si la cita se cobró aparte desde Cobro, se oculta sola cuando hay una venta pagada del mismo día, misma persona y mismo total sin cita ligada. Si no coincide, "Ya se cobró" muestra las ventas sueltas de ese día de esa persona y liga la elegida (`ligarVentaCita` en `citas/actions.ts`, no cambia la venta ni el dinero).

## Promociones y citas (15 dic 2026)

- La fecha de una promoción (desde/hasta) cuenta desde el **día en que se reserva**: si estaba vigente ese día se respeta aunque la cita caiga después de que termine. Días de la semana y horario siguen contando con los de la cita (`Momento.reserva` en `lib/promociones.ts`, `serviciosDeCita`).
- Al **cobrar una cita**, Cobro usa el día en que se creó la cita (`reserva`), respeta el descuento que se le guardó (`conPromosDeCita`) y, si se reservó en línea, acepta promociones "en línea" además de las de cobro (canal `ambos`). Caso real: A-00004 de Carlos Vargas (Paquete deluxe, guardada en $600) se cobra con la promoción porque reservó antes del 15 dic.

## Ajustes como en Gestaly (16 dic 2026)

- En celular el menú de Ajustes es una fila que se desliza, con nombres cortos ("Negocio" para Configuración del negocio) y la pestaña elegida en negro; se centra sola (`NavAjustes.tsx`, `.aj-corto`/`.aj-largo`).
- Usuarios se queda como pestaña propia (ella no quiso moverlo a Configuración del negocio como en Gestaly).

## Caja vacía de otro día y caja cerrada después del corte (21 dic 2026)

- Caso real: el vie 18 se abrió la caja a las 20:37 justo después del corte; el sáb tuvo que hacer un corte de $0 (C-000031) para poder cobrar.
- **A**: una caja abierta de un día anterior **sin ventas ni movimientos** (ventas, movimientos_caja, gastos, negocio_duena con su turno) pasa sola a hoy (`cajaVaciaAlDia` en `turnoAbierto`, `lib/datos.ts`) y no pide corte. `abiertoEn` no cambia; queda en el historial (Sistema, `detalle.cajaAlDia`). El paso 1 del corte dice el día real en que se abrió (`abrioDia`).
- Cobro (guardar venta) usa la misma regla que el aviso (`debeAvisarCorte`); antes mostraba el formulario y al guardar decía "La caja de ayer no se cerró".
- **B**: si el corte de hoy ya se hizo, Cobro muestra "Caja cerrada. El corte de hoy ya se hizo. Se abre el siguiente día." con "Abrir de nuevo" (chico) y Movimientos.
- Pastilla del corte en Movimientos: se nombra con su **folio**, no con la hora ("Corte C-000030, cuadró $1,480 vendido"); si se cerró otro día, "Corte C-000032 el lun 21, cuadró" (o "hoy"), y en celular esa no muestra lo vendido para quedar angosta (no le gustó la pastilla ancha). El detalle dice "Sábado 19 de diciembre, 11:54 a 15:29 del lunes 21 de diciembre" (`cerroEl` y `horario` en `cortes/datos.ts`).
- **Anular el corte** (21 dic): 4a opción en "Corregir el corte" (caja.corregir), activa solo si el corte no tuvo ventas (ni canceladas), movimientos, gastos, depósitos, ajustes, faltantes ni diferencia; si no, apagada con el motivo. Pide motivo; se guarda en `historial` (`detalle.corteAnulado`), no se borra nada ni cambia cuentas. Ya no sale en "Todos los movimientos"; en el filtro "Cortes de caja" se ve "~~Corte C-000031~~, anulado" y el detalle dice quién, cuándo y por qué (`anularCorte` en `cortes/actions.ts`, `vacio`/`anulado` en `cortes/datos.ts`). Para C-000031 (vie 18, $0). Con cortes con ventas no se ofrece: se usan las correcciones.
- **Reabrir el corte** (22 dic): opción en "Corregir el corte" (caja.corregir), solo para el **último corte** y solo si después no pasó nada: otra caja, depósitos, movimientos con caja cerrada, pagos o entregas en Equipo, correcciones, ajustes o faltantes, ni cualquier registro de alguien después del cierre (si no, apagada con el motivo). La caja vuelve a quedar abierta con sus ventas: los pagos del corte regresan a "Por entregar", se quitan las salidas que generó el cierre, el acumulado del Negocio se anula y luego se hace el corte otra vez con el mismo folio. Todo lo quitado se copia en `historial` (`detalle.corteReabierto`); el detalle del corte dice "Se reabrió y se volvió a cerrar" con motivo, quién y cuándo. Para saber qué deshacer, `cerrarCaja` guarda `detalle.cierre` (pagos tocados, pagos nuevos y movimientos); los cortes cerrados antes del 22 dic no tienen ese dato y no se pueden reabrir. `src/lib/reabrir.ts` (`porQueNoReabrir`), `reabrirCorte` en `cortes/actions.ts`, lleva a Cobro con `?aviso=reabierto`.
- Pendiente proponer: el texto de Actividad "Se registró automáticamente un pago" cuando el corte se hace al día siguiente (en realidad queda pendiente de entregar en el corte).

## Último cambio (30 nov 2026)

- Pagos al equipo desde Movimiento de caja, transferencia sin tope por caja y Modificar pagos (ver Lógica del dinero). Falta que la Titular registre lo del sábado 28 con Modificar pagos (Berenice $310 de la caja; Leonardo $250 de la caja y $780 por transferencia).
- Supabase: el proyecto real es "Crabs barber shop" (organización Crabs Barber Shop, plan gratis, 31 MB de 500). El "crabs" inactivo de la organización "scenya" no se usa. Fotos de comprobantes se guardan dentro de la base (base64): son lo que más la hace crecer.
- Propuestas de la auditoría del registro diario (Inicio "Lo de hoy" A/B, corte paso 2 y 3 simplificados, gasto sin Renta marcada, etc.): esperando que elija.

## Dónde nos quedamos (3 dic 2026)

- Último commit en `main`: `7a08ce7` ("Notas: el negocio está en Tampico"). Antes: `00b6ddc` (reseñas de Google en el inicio), `fabbbea` (enlace de servicios) y `9a1bfb3` (carta "Servicios" con logo).
- Vercel (5 dic): el despliegue de producción está READY, sin errores de runtime en 24 h.
- Lo siguiente de abajo (fotos de trabajos, Excel, Equipo, textos con "dueña") no se ha confirmado con la usuaria desde estas fechas. Antes de tomarlo, preguntar.

## Pendientes anteriores al 3 dic (24 nov 2026, sin confirmar si siguen abiertos)

- Último código de entonces: `962448d` ("Deposité al negocio" siempre visible, apagada si no hay pendiente). Antes: `d3ccd3d` (meta como ganancia real) y `63e1bdf` (Inicio sin Semana pasada, Últimos movimientos, historial de 2 días, comprobante de depósito opcional, recarga ante errores).
- Conversación abierta:
  1. Excel en una sola hoja: espera que elija A, B, C o D para el bloque del corte.
  2. "Hoy va $X" de lo del negocio con la caja abierta: se le explicó qué implica y se recomendó solo informativo; espera su decisión. **No modificar hasta que diga.**
  3. Encargada sin opción de depositar: se le dijo que no se puede saber sin ver la base real y cómo revisarlo en Datos; pidió no hacer más cambios por ahora.
- Lo de la caja cerrada se quedó como está (los movimientos se guardan y se suman al abrir).

## Pendiente o por decidir

- **Excel de movimientos (una sola hoja)**: le gustó "todo en una hoja", pero el bloque del corte no se entendía. Se le enviaron 4 opciones (A corte de arriba a abajo, B resumen del corte arriba de cada día, C tabla de cortes arriba y movimientos abajo, D la caja como saldo). **Esperando que elija**. Generador del mockup en el scratchpad (`xl2/gen.cjs`), puede perderse.
- **Lo del negocio con la caja abierta**: notó que mientras no se cierra la caja solo sale lo pendiente de cortes anteriores. Se le propuso mostrar "Hoy va $X, se suma cuando se cierre la caja" como dato informativo (puede bajar si al cerrar se dan propinas con tarjeta de la caja) y que el depósito siga aplicando solo a cortes cerrados. **Esperando su respuesta, no implementar todavía.**
- **Duda de la Encargada**: dijo que no le salía "depositar al negocio". El código solo la mostraba con saldo pendiente; no se pudo confirmar en producción. Ya se publicó que la opción siempre se vea (apagada si no hay pendiente). Ella iba a revisar en Datos si había saldo; si quiere regresar al comportamiento anterior, revertir el commit 962448d.
- **Diseños nuevos del detalle del corte desde cero**: pidió empezar de nuevo; por mientras se aplicó la lectura de corrido. Sin respuesta sobre las propuestas N1 a N3.
- **G5**: en escritorio, Ventas, Cortes, Finanzas e Historial viven en un recuadro con su propio scroll. Propuesta: quitar el recuadro y dejar la lista completa con sus páginas. Esperando autorización.
- Detalles de la segunda auditoría sin hacer: ticket de 80 mm al imprimir (sin fondo ni margen), nombres de puestos neutros, alinear tarjetas de puesto en Agregar usuario, ejemplo de motivo al anular comisión, quitar verdes/rojos que quedan en Cobro y en el cierre de corte, misma flecha en los pasos del corte, categorías de gasto duplicadas ("Papelería2").
- Textos con "dueña" que siguen visibles: Datos ("Lo de la dueña"), exportar a Excel, Finanzas ("Depósito a la dueña"), detalle de movimientos de caja y avisos del corte. Ella pidió "Negocio" en el detalle del corte; confirmar antes de cambiar el resto.
- Por probar en dispositivo real: cobro con QR, Apple Pay y Google Pay, Safari en iPhone, impresión en impresora térmica.
- Ofrecido: pasar `/pagar` a tema oscuro; comprobantes por correo (Resend, prefiere correo propio de Crabs, recordárselo al final); aviso de "No vino" en la encuesta (requiere proveedor de mensajes).
- Para instalar como app en iPhone: agregar desde **www.crabsbarber.shop** (sin www redirige y muestra la barra de Safari) y con "Abrir como app web" encendido.

## Auditorías hechas y cómo se resolvieron (noviembre)

- Doble toque guardaba duplicados (pago de $900 tres veces, gastos, depósitos): freno en cliente y en servidor.
- Se aceptaba un gasto de $99,999: tope con efectivo usable (sin tocar propinas).
- Anular "Pago de comisiones a…" no regresaba el efectivo: ahora se reconocen ambos textos.
- Reparto del día con etiquetas engañosas (pagos anulados contados, pendientes atribuidos a hoy): reescrito para decir solo hechos del corte.
- A la Titular se le contaban dos veces las propinas con tarjeta pagadas con la caja: se descuentan.
- Ganancia contaba dos veces comisiones en vistas diarias: fórmula devengada.
- El freno global de doble envío bloqueaba pasos del corte: ahora se identifica por texto del botón.
- El aviso de guardado tapaba el botón Cobrar en escritorio: se movió arriba.
- Todos los cortes de prueba "cuadró"; las cuentas de lo del negocio se verificaron (ej. 366 = 187 en banco + 179 pendiente).

## Incidente (14 nov)

Páginas colgadas 300 s en producción (Soporte, Inicio) después de muchos despliegues seguidos y de "Empezar de cero". Se corrigió: conexiones que se cierran solas, `maxDuration = 60` en el layout de la app, `global-error.tsx` con botón Recargar, recarga automática si la pestaña tiene una versión vieja, y SQL 0031 con timeouts. Si vuelve a pasar, revisar `get_runtime_logs` de Vercel y evitar publicar muchas versiones seguidas.

## Permisos, menú e Inicio como Gestaly (22 dic 2026)

- Permisos de Gestaly sin `panel.acceso`: paquetes `atencion.cobro`/`atencion.agenda`, caja separada (ver, abrir, ingresos, retiros, movimientos, corte), REQUIERE, SOLO_TITULAR, puesto Recepcionista. Listas viejas se normalizan en `expandirPermisos`.
- Diferencia con Gestaly (ella lo pidió): **Barbero sin `reportes.ver` ni `ventas.ver_todas`** (no ve Resumen, ganancia ni ventas de otros; sí registra egresos y movimientos). Recepcionista sin `reportes.ver`.
- Menú: Movimientos (Movimientos, Actividad), Reportes (Resumen, Datos, Equipo). Inicio: corte pendiente como franja negra arriba de Hoy llevan; en celular acciones al pie de la tarjeta.

## Finanzas por semana, sin pestaña Equipo (23 dic 2026)

- Datos se llama **Finanzas** y abre en la Semana (de Gestaly 440a098): "Te quedó" (`gananciaEntre` en `lib/ganancia.ts`, la misma cuenta que la Ganancia de Movimientos, con rentas), Le debes a tu equipo (Pagar) y Te deben de renta (Cobrar), lo destacado, servicios, historial de comisiones (3 días por página; si ya se pagó una parte dice "faltan $X"). Mes, Año y Por barbero siguen. Archivos: `libreta/Semana.tsx`, `SemanaCliente.tsx`, `pendientes.ts`, `lib/finanzasSemana.ts`, `lib/semanas.ts`, `MenuSemana` en `Calendario.tsx`, CSS `.fs-*` (sin línea punteada).
- Reportes: Resumen y Finanzas. La pestaña Equipo solo sale a quien tiene equipo y no ve Finanzas; /equipo se abre con "Ver a tu equipo" y deja marcada Finanzas.

## Reportes con lo que le deja cada barbero, y quién ve la ganancia (29 dic 2026)

- **"Lo que cada barbero le dejó al negocio"** = lo que cobró menos su comisión (a sueldo o mixto: todo lo que cobró, y su sueldo se resta al final; renta de silla: sin columna, su renta va aparte). Reemplaza a lo vendido en los Excel de mes, anual y por barbero, y en Mes, Año y Por barbero de Finanzas. Cada Excel dice arriba "Qué refleja este documento"; sin ventas dice "Sin ventas" (días futuros en blanco); egresos sin pagos al equipo (van aparte, informativos); sin Subtotal en el mes, y en el anual solo si alguien tiene sueldo. Años del más reciente al más antiguo.
- **Una sola cuenta de la ganancia**: `cuentaGanancia` en `lib/ganancia.ts` para Resumen, Movimientos, Finanzas y los Excel. Si se cambia, se cambia ahí. Antes Resumen usaba otra (pagos por fecha de pago).
- **Barbero 1, 2, 3** (`lib/columnasBarbero.ts`): quien sustituye a alguien sigue en su columna. En Crabs, fijo en código: Barbero 1 = A del Excel anterior y Leonardo (desde nov 2026); Barbero 2 = B y Berenice. Los datos históricos no se tocan; se asume que ya eran lo que le tocó al negocio (por confirmar con ella).
- **Permiso `reportes.ganancia`** ("Ver la ganancia del negocio"): Titular, Administrador y Soporte. Encargada, Barbero y Recepcionista no. Sin él: Resumen sin Resultado financiero (en celular Equipo sale abierto), Movimientos sin el recuadro Ganancia, Finanzas solo Semana y Mes con lo que vendió el equipo, sin los 3 reportes (`/api/libreta` da 403). Se enciende por persona en Ajustes > Usuarios.
- Finanzas: Mes, Año y Por barbero con la forma de Gestaly (`Periodo.tsx`, `Piezas.tsx`, `lib/finanzasPeriodo.ts`). El historial de Semana sigue con las 4 semanas anteriores, 14 renglones por página. Semana dice cuánto va todo el mes y, si es negativa, el gasto más grande.
- **Deslizar en celular** cambia de pestaña dentro de la sección (`components/deslizarPestanas.ts`, de Gestaly). Lo que se mueve de lado lleva `data-no-desliza`.
- El aviso de corte pendiente sale desde las 12:00 y no por una caja vacía que se abrió después del corte.
- **Descargas por fechas** (eligió la B, `libreta/Descargas.tsx`): "Del mes" (mes en curso, el anterior u Otro mes) con Resultado del mes y Registros del mes; "De todos los años" con Resultado por año y Lo que deja cada barbero. Archivos: `Resultado diciembre 2026.xlsx`, `Registros diciembre 2026.xlsx`, `Resultado anual.xlsx`, `Por barbero.xlsx` (sin ñ ni acentos en el nombre). En meses que solo están en el Excel de antes, Registros sale apagado con el motivo. Ya no hay hojas sueltas: vienen todas en Registros del mes. Sin permiso de ganancia solo sale Registros.

## Finanzas para cada barbero (29 dic 2026)

- Quien atiende y no puede ver las finanzas del negocio (Barbero) tiene su propia **Finanzas** en el menú, en la misma dirección `/libreta` (ella pidió que se llame "Finanzas", no "Mis finanzas"). Solo lo suyo: Semana, Mes y Año. A comisión: Ganaste, Vendiste, Te pagaron, "Te falta recibir hoy" (el mismo número que en Inicio, `ganadoDe`) y día por día con lo que ya se pagó. Sueldo más comisión: la comisión, el sueldo aparte. Sueldo fijo: lo que le pagaron. Renta de silla: lo que cobró, la renta pagada y lo que debe.
- Archivos: `lib/finanzasPersona.ts` (todo se busca con su id), `libreta/MisFinanzas.tsx`, `libreta/MiDia.tsx`. Quien tiene `reportes.exportar` (Titular, Administrador, Encargada) sigue viendo la del negocio. Los Excel no se le abren.
- **Finanzas abre en el Mes** (eligió la A, para que no abra con la semana en negativo por la renta): pestañas Mes, Semana, Año, Por barbero; igual en la de cada barbero. La Semana no cambió. `?semana=AAAA-MM-DD` o `?vista=semana` abren la semana.
- Lo que gana cada barbero se suma **con cada venta** (la comisión se guarda en el concepto al cobrar); no espera al corte.
- **Mes igual que en Gestaly** (29 dic): se quitaron de Finanzas > Mes "Lo del negocio" (depósitos), la hoja por día y la tabla por semanas ("esto no está en Gestaly"). Los depósitos se ven en Movimientos y en cada corte; lo de cada día, en Descargas > Resultado del mes. También se quitaron las tablas de Año ("Mes por mes") y de Por barbero (ella dijo que sí): están en Descargas > De todos los años.
