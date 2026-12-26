# Hito 3: clientes y solicitudes de servicio

| Creado | Inicio | Fin | Puntos |
|---|---|---|---|
| 2026-12-20 | 2026-12-26 | | 35 |

**Objetivo:** que un cliente pueda registrarse, pedir un servicio desde la ficha de un profesional y seguirlo hasta que termine, y que el profesional pueda presupuestarlo, confirmarlo y cerrarlo.
**Fuera de alcance:** valoraciones y reseñas (ampliación 2), pagos, chat o mensajería, que el administrador vea las solicitudes, caducidad de solicitudes y búsqueda por distancia.
**Rama:** `hito-3`, la única del hito. Se queda en local y se sube al terminarlo, con un solo PR
**Contexto:** cambia el apartado 8 de la especificación del Sprint 2, que dejaba fuera la cuenta del particular. Afecta a D-17 (reactivar cuentas), D-34 (Google), D-36 (enlace caducado), RNF-10 (texto escapado) y RNF-11 (privacidad). Hace falta una decisión nueva en `docs/decisiones.md` para el rol cliente y otra para las solicitudes.

**Interfaz:** este documento fija qué hace el sistema, no los nombres de rutas, funciones ni tablas. Antes de lanzar al tester de cada tarea, el orquestador propone la interfaz (rutas, entradas, salidas, errores y cambios en la base de datos) y Jesús la aprueba.

## Bucle por tarea

Para gastar menos sin perder control donde un fallo sale caro, no todas las tareas pasan por el mismo bucle. Lo que diga esta tabla manda sobre la regla general del orquestador.

| Bucle | Tareas | Agentes |
|---|---|---|
| **Completo** | 3.1, 3.1.1, 3.1.2, 3.4, 3.5, 3.7 y 3.8 | tester → programador → revisor en Opus |
| **Ligero** | 3.2, 3.3 y 3.6 | tester → programador → revisor en Sonnet |

**Seguridad entra una sola vez, al final del hito**, no en cada tarea:
1. Cuando las 10 tareas estén aprobadas por el revisor, el orquestador lanza a seguridad sobre todos los cambios del hito, desde el commit en que empezó la rama `hito-3` (`git merge-base main hito-3`).
2. Le pasa las reglas comunes y los criterios de las tareas 3.1, 3.1.1, 3.1.2, 3.4, 3.5, 3.7 y 3.8, que son las sensibles, aunque puede señalar cualquier tarea.
3. Si devuelve fallos graves, el orquestador los corrige como una tarea más, **3.9**, con tester, programador y revisor en Opus. Después seguridad vuelve a revisar solo esos cambios. Máximo 3 vueltas, como el resto.
4. El hito no está terminado hasta que seguridad lo aprueba.

- En el bucle ligero, el orquestador lanza al revisor indicando el modelo Sonnet. Si no puede cambiarle el modelo, lo lanza con el suyo y lo anota en el registro.
- Si el revisor detecta en una tarea ligera algo de seguridad (permisos, datos personales, inyección), la devuelve y la tarea pasa al bucle completo, con revisor en Opus. Se anota en la tarea.
- Lo que diga esta sección manda sobre la regla general del orquestador de pasar cada tarea sensible por seguridad.

## Registro

Una fila por tarea. De aquí salen las gráficas de la memoria, así que no se cambian las columnas ni el formato.

| ID | Tarea | Responsable | Puntos | Creada | Inicio | Aprobada | Integrada | Vueltas | PR |
|---|---|---|---|---|---|---|---|---|---|
| 3.1 | Cuentas de cliente y selector de tipo | agentes | 5 | 2026-12-20 | 2026-12-26 | 2026-12-26 | | 1 | |
| 3.1.1 | Reactivar una cuenta solo si no ha cambiado | agentes | 2 | 2026-12-26 | 2026-12-26 | 2026-12-26 | | 3 | |
| 3.1.2 | Deshacer y activar cuentas solo si no han cambiado | agentes | 2 | 2026-12-26 | 2026-12-26 | 2026-12-26 | | 1 | |
| 3.2 | Perfil del cliente | agentes | 3 | 2026-12-20 | 2026-12-26 | 2026-12-26 | | 1 | |
| 3.3 | Límite de registros por conexión | agentes | 2 | 2026-12-20 | 2026-12-26 | 2026-12-26 | | 1 | |
| 3.4 | Pedir un servicio | agentes | 5 | 2026-12-20 | 2026-12-26 | 2026-12-26 | | 2 | |
| 3.5 | Presupuesto, aceptación y rechazos | agentes | 5 | 2026-12-20 | | | | 0 | |
| 3.6 | Confirmar, cambiar fechas, cancelar y terminar | agentes | 5 | 2026-12-20 | | | | 0 | |
| 3.7 | Listados y detalle de solicitudes | agentes | 3 | 2026-12-20 | | | | 0 | |
| 3.8 | Servicios y cuentas que desaparecen | agentes | 3 | 2026-12-20 | | | | 0 | |

- **Puntos:** 1 = trivial, 2 = pequeña, 3 = media, 5 = grande, 8 = hay que dividirla. Se fijan antes de empezar y no se cambian después.
- **Creada:** cuando se escribe. **Inicio:** al lanzar el primer agente. **Aprobada:** al terminar el bucle. **Integrada:** al entrar en `main`, que es la fecha en la que queda implementada.
- Todas las tareas de un hito entran en `main` con el mismo PR. Para ver el avance día a día en las gráficas se usa «Aprobada».
- **Fin del hito:** la última fecha de «Integrada».

## Reglas comunes a todas las tareas

**Estados de una solicitud**

| Estado | Quién la deja así | Desde |
|---|---|---|
| Pendiente | El cliente, al enviarla | — |
| Presupuestada | El profesional, al dar precio | Pendiente |
| Aceptada | El cliente, al aceptar el precio | Presupuestada |
| Confirmada | El profesional, al poner el rango de fechas | Aceptada |
| Terminada | El profesional | Confirmada |
| Rechazada por el profesional | El profesional | Pendiente |
| Rechazada por el cliente | El cliente | Presupuestada |
| Cancelada | El cliente desde Pendiente; el cliente o el profesional desde Aceptada o Confirmada | Pendiente, Aceptada o Confirmada |

- Terminada, rechazada y cancelada son finales: no se puede salir de ellas.
- Cualquier cambio fuera de esta tabla se rechaza en el servidor, aunque se llame a la API directamente.
- Cada cancelación guarda **quién la canceló** (cliente o profesional) y **en qué estado estaba**. Lo usará la ampliación 2.
- El motivo de un rechazo o una cancelación es opcional, de hasta 500 caracteres, y lo ve el otro participante.
- Las solicitudes no caducan.
- Se guarda el historial de cada solicitud (qué cambió, quién y cuándo), pero no se muestra en ninguna pantalla.
- **En cada cambio de estado, y cuando cambian las fechas, se envía un correo al otro participante.** Si el correo falla, el cambio se guarda igualmente y el fallo queda en el registro (log).
- Solo el cliente y el profesional de una solicitud pueden verla o cambiarla. El administrador no las ve.
- Todo texto escrito por usuarios se valida en el servidor y se pinta con `textContent` (RNF-10).

## Tarea 3.1: cuentas de cliente y selector de tipo
- **Sensible:** sí
- **Bucle:** completo
- **Estado:** aprobada (commit de partida `bc4d841`)

**Interfaz (aprobada por Jesús el 2026-12-26):**
- Base de datos: sin tablas ni columnas nuevas. `usuarios.rol` ya es texto sin restricción y admite `cliente`.
- `POST /api/usuarios/registro`, cuerpo `{ email, password, rol }`: 201 `{ email, rol, estado }`. Si `rol` falta o no es exactamente `cliente` ni `profesional`: 400 «Elige si eres cliente o profesional».
- `GET /api/oauth/google?rol=cliente|profesional`: redirige a Google. Si el rol no vale, redirige a `/acceso.html?google=error&motivo=...` con el mismo mensaje. El rol viaja dentro del `state` (`<aleatorio>.<rol>`), que se compara con la cookie.
- `GET /api/oauth/google/retorno`: como antes, y si la cuenta es de otro tipo vuelve con `google=error` y «Este correo ya está registrado como profesional» (o «como cliente», o «como administrador»).
- Rutas `/api/perfil...` (servicios e imágenes incluidos) y de administrador con sesión de cliente: 403.
- Lógica: `registrarUsuario(email, password, rol)` sin rol por defecto; `urlAccesoGoogle(estado, rol)`; `entrarConGoogle(codigo, rol)`. Las tres validan el rol (400). El rechazo por tipo es un 409.
- Datos: `vincularGoogle(id, googleId, passwordSiNoActiva, rol)`, en un solo `UPDATE`: si la cuenta está activa solo vincula si su rol es ese; si no lo está, pone ese rol. Devuelve `true` o `false`.
- Cliente: `rutaPanel(rol)` en `publico.js` es el único sitio que decide el panel: `admin` → `/admin.html`, `cliente` → `/cliente.html`, `profesional` → `/dashboard.html`. `acceso.html` tiene un selector junto al botón de Google y otro en «Crear cuenta», sin nada marcado; el inicio de sesión con correo no lleva. El botón de la barra pasa a «Acceder». `cliente.html` y `cliente.js` nuevos: página mínima con el correo y «Cerrar sesión», que completa la 3.2. Quien abre el panel de otro tipo va al suyo.

**Decisiones (D-37 en `docs/decisiones.md`):**
- Jesús, 2026-12-26, opción A: el rechazo por tipo al entrar con Google se aplica solo a cuentas **activas**. Si la cuenta está sin confirmar, el dueño del correo entra con el tipo que elija. Así se lee el criterio «un correo que ya es de otro tipo».
- Una cuenta eliminada, o pendiente con el enlace caducado, puede volver con otro tipo al registrarse, porque empieza de cero (D-17 y D-36).
- El administrador no puede entrar con Google: su tipo no es ninguno de los dos.
- Pruebas antiguas (aprobado por Jesús): las llamadas a las funciones que cambian pasan el rol y los administradores de prueba se crean con `datos.guardar`. No cambia lo que comprueban.

Criterios de aceptación:
- [x] Existe un tercer rol, `cliente`, además de `profesional` y `admin`.
- [x] El formulario de registro tiene un selector «Soy cliente / Soy profesional», obligatorio. La cuenta se crea con el rol elegido.
- [x] El registro de cliente sigue el mismo proceso que el de profesional: cuenta pendiente, correo de confirmación de 24 horas, renovación del enlace caducado (D-36) y reactivación de cuentas eliminadas (D-17).
- [x] El botón de Google también exige el selector. Una cuenta nueva creada con Google se crea con el rol elegido.
- [x] Si alguien entra con Google con un correo que ya es de otro tipo, se rechaza con el mensaje «Este correo ya está registrado como profesional» (o «como cliente») y no se cambia nada de la cuenta.
- [x] El inicio de sesión con correo y contraseña no tiene selector: cada cuenta entra con su tipo.
- [x] Un correo solo puede tener un tipo de cuenta.
- [x] Al registro no se le puede pedir el rol `admin` ni ningún otro que no sea `cliente` o `profesional`, tampoco llamando a la API directamente.
- [x] Un cliente no puede usar las funciones de profesional (perfil profesional, servicios, imágenes) ni las de administrador. Las rutas responden 403.
- [x] Tras iniciar sesión, cada tipo llega a su pantalla: el profesional a su panel, como hoy, y el cliente a su perfil de cliente (tarea 3.2).
- [x] Los profesionales existentes siguen funcionando igual.

Fallos que encontraron el revisor y seguridad (vuelta, agente, fallo y arreglo):
- Vuelta 1: aprobada por el revisor (Opus), sin fallos graves. La parte del navegador la comprobó leyendo el código: falta la prueba a mano de Jesús.
- Menor (revisor, código): `guardar` y `reactivar` de `datos.js` siguen con `usuario.rol || 'profesional'`, que taparía un olvido futuro. El comentario de `eliminarUsuario` en `logica.js` solo habla del profesional.
- Menor (revisor, pruebas): la prueba 4 de `test/logica.test.js` se llama «Debe registrar un usuario con rol admin», pero ya lo guarda directamente. Ninguna prueba comprueba que `acceso.js` envíe el rol ni que el botón de Google se pare sin elección.
- Menor (revisor, documentación): RN-09 y D-29 solo hablaban del profesional; corregidos por el orquestador. Quedan `README.md`, líneas 16 y 44, que el orquestador no puede editar.
- Menor (programador): el subtítulo de `admin.html` dice «Cuentas de los profesionales», aunque la lista ya incluye clientes. Abrir «Continuar con Google» en una pestaña nueva no lleva el tipo y vuelve con el aviso.
- Deuda anterior que ahora pesa más (revisor, reproducido): `datos.reactivar` escribe sin comprobar el estado. Si un registro lee una cuenta pendiente caducada y su dueño entra con Google antes de que escriba, la cuenta activa vuelve a pendiente y **cambia de tipo**, en contra de D-37. No da acceso al atacante y el dueño la recupera entrando otra vez con Google. Arreglo propuesto: condicionar el `UPDATE` al estado y al enlace leídos, como `restaurarSiNoCambio`. Jesús decidió el 2026-12-26 arreglarlo en la tarea 3.1.1.
- Deuda anterior (revisor): el registro responde 400 con `error.message` ante cualquier error, también los internos.

### Notas para la tarea 3.2

**Punto de partida**
- Rama `hito-3`, sin subir. `npm test`: 377 pruebas tras la 3.1.1, todas pasan.
- No hay tablas ni campos para los datos del cliente. La 3.1 solo usa `usuarios.rol = 'cliente'`. La interfaz de la 3.2 se aprobó el 2026-12-26 y está en su sección.

**Lo que ya existe**
- `cliente/cliente.html` y `cliente/cliente.js`: barra con el correo, «Cerrar sesión», `#mensaje` y un panel con un texto provisional, que es donde va el formulario. Sin sesión van a `/acceso.html` y con otro rol, a su panel.
- `GET /api/usuarios/me` devuelve `{ usuario: { id, email, rol } }`, con el rol leído de la base.
- `/api/perfil...` es solo del profesional: responde 403 a un cliente (`exigirProfesional` en `logica.js`) y hay pruebas que lo exigen. El perfil del cliente necesita rutas propias.
- `DELETE /api/usuarios/me` ya sirve para un cliente, porque `eliminarUsuario` no distingue el tipo. Falta el botón, con `Interfaz.confirmar` y la vuelta a `/acceso.html?cuenta=eliminada`, como en `perfil.js`. `cliente.html` aún no carga `interfaz.js`.

**Qué se puede reutilizar**
- Servidor: `textoLimpio` (textos y longitud), `telefonoValido` (admite vacío, así que la obligatoriedad se comprueba aparte), `idValido` y `datos.buscarCiudadPorId`, todos ya en uso en `guardarPerfil`.
- Cliente: `perfil.js` tiene el autocompletado de ciudades (`GET /api/ciudades?q=`) y el prefijo del teléfono, pero dentro de su propio `DOMContentLoaded`. Para no copiarlos hay que sacarlos a un archivo compartido.
- Pruebas: `test/api-cuentas.test.js` enseña a probar rutas por HTTP sin `.env`, sin abrir el puerto y sin dependencias nuevas.

**Cuidado con**
- Si se crea una tabla con los datos del cliente, hay que vaciarla al reactivar una cuenta eliminada, con correo **y** con Google (D-17): basta añadirla a `BORRADOS_AL_REACTIVAR` en `datos.js`. Una cuenta puede volver con otro tipo. También hay que añadirla a `datos.limpiar()`, antes de `usuarios`.
- El cambio de esquema tiene que funcionar sobre una base con datos (`CREATE TABLE IF NOT EXISTS`).
- Las solicitudes no existen hasta la 3.4. En la 3.2, «no puede enviar solicitudes» se queda en que el servidor diga si el perfil está completo y qué falta; la 3.4 lo usará para bloquear el envío.
- `test/cliente-tipo.test.js` exige que `acceso.js` use `rutaPanel` y no escriba rutas de panel, y que `cliente.html` conserve «Cerrar sesión».

**Pendiente de Jesús**
- `datos.reactivar`: decidido el 2026-12-26, se arregla en la tarea 3.1.1, antes de la 3.2.
- Probar a mano en local: registro de cada tipo con correo; Google sin elegir tipo, con cada tipo y con un correo ya activo del otro tipo; abrir el panel de otro tipo; y la barra del buscador con sesión de cliente.

## Tarea 3.1.1: reactivar una cuenta solo si no ha cambiado
Añadida por Jesús el 2026-12-26. Se hace antes de la 3.2. Su primer commit la llama 3.10; Jesús la renombró a 3.1.1.
- **Sensible:** sí
- **Bucle:** completo
- **Estado:** aprobada (commit de partida `290ec24`)

**Interfaz (aprobada por Jesús el 2026-12-26):**
- `datos.reactivar(id, usuario, anterior)`: `anterior` es la fila leída (`estado` y `token_confirmacion`). En un solo `UPDATE`, escribe solo si la fila conserva ese estado y ese enlace. Devuelve `true` o `false`.
- `registrarUsuario`: si devuelve `false`, responde «El usuario ya existe», sin enviar correo ni borrar nada.
- `entrarConGoogle`: si devuelve `false`, no borra nada y sigue con `vincularGoogle`, que aplica D-37 al estado de ese momento.
- El perfil y las imágenes se borran después de reactivar, y solo si se reactivó. Desde la vuelta 3 van en la misma operación atómica, dentro de `datos.reactivar`, cuando la lógica pasa `borrarDatosAnteriores: true`.
- Sin cambios en las rutas ni en la base de datos.
- Pruebas antiguas (aprobado por Jesús): las 3 llamadas directas a `datos.reactivar` pasan `anterior`. No cambia lo que comprueban. Resultaron ser 4: la de `pendienteDelAtacante`, en `test/acceso-google.test.js`, usaba un alias.

**El problema:** `datos.reactivar` escribe sin comprobar si la cuenta ha cambiado desde que se leyó. Un registro que leyó una cuenta caducada o eliminada puede devolver a pendiente, y cambiar de tipo, una cuenta que su dueño acaba de activar con Google.

Criterios de aceptación:
- [x] Si la cuenta cambia entre la lectura y la escritura del registro (la activa su dueño con Google o llega otro registro), la cuenta queda como la dejó el otro: mismo tipo, estado, contraseña, enlace, perfil e imágenes.
- [x] En ese caso, el registro responde «El usuario ya existe» y no envía ningún correo.
- [x] Si la cuenta eliminada cambia mientras su dueño entra con Google, se aplica la regla de D-37 sobre el estado que tenga en ese momento.
- [x] Sin cambios simultáneos, reactivar y renovar funcionan como hasta ahora.
- [x] Las pruebas reproducen los casos forzando el orden de las operaciones.

Fallos que encontraron el revisor y seguridad (vuelta, agente, fallo y arreglo):
- Vuelta 1 (orquestador), pruebas: fallaban G1 y G2 de `test/acceso-google.test.js`, porque una cuarta llamada a `datos.reactivar`, por un alias, seguía con la firma antigua. La corrigió el tester.
- Vuelta 2, revisor (Opus), código (grave, reproducido): reactivar y borrar son consultas separadas. Si la base falla entre las dos, la cuenta queda reactivada con el perfil y las imágenes antiguos, que ya nada borra y pueden volver a publicarse (incumple D-17). Arreglo: `datos.reactivar` hace las dos cosas en una sola operación atómica, con la misma firma.
- Menor (revisor, residual): un perfil que el dueño guarde entre la reactivación y el borrado se pierde. Lo cierra el mismo arreglo.
- Deuda anterior (revisor): si falla el correo al reactivar una cuenta eliminada (`marcarEliminado`, reproducido) o en un alta nueva (`eliminarPorEmail`, solo leído), se deshace la cuenta aunque su dueño la acabe de activar con Google. Ya estaba apuntado en la 2.3. `datos.confirmar` activa por `id`, sin exigir el enlace leído. Jesús decidió el 2026-12-26 arreglarlo en la tarea 3.1.2.
- Vuelta 3: `datos.reactivar` borra y reactiva en un solo `batch`. Aprobada por el revisor (Opus): alteró el código de 12 formas y las pruebas detectaron todas. Leyó el cliente de Turso y la operación también es atómica allí; no se ha probado contra Turso.
- Menor (revisor, código): el comentario anterior a `datos.reactivar` en `registrarUsuario` junta dos ideas y se lee mal.
- Deuda anterior (revisor, reproducida): si una cuenta se elimina entre la lectura y `vincularGoogle`, la entrada con Google la vuelve a activar con sus datos antiguos (incumple D-17). Solo entra el dueño del correo. Va también en la 3.1.2.

## Tarea 3.1.2: deshacer y activar cuentas solo si no han cambiado
Añadida por Jesús el 2026-12-26. Se hace justo después de la 3.2.
- **Sensible:** sí
- **Bucle:** completo
- **Estado:** aprobada (commit de partida `8104426`)

Criterios de aceptación (aprobados por Jesús el 2026-12-26):
- [x] Si falla el correo al volver a registrar una cuenta eliminada, solo vuelve a eliminada si nadie la ha cambiado mientras tanto. Si su dueño ha entrado con Google, se queda activa como la dejó él.
- [x] Si falla el correo en un alta nueva, la cuenta solo se borra si nadie la ha cambiado mientras tanto.
- [x] Si una cuenta se elimina mientras alguien entra en ella con Google, sigue eliminada y la entrada responde «No se pudo completar el acceso con Google. Inténtalo de nuevo». Al reintentarlo, empieza de cero (D-17).
- [x] Un enlace de confirmación solo activa la cuenta si sigue pendiente y con ese mismo enlace. Si no, responde «El enlace de confirmación no es válido o ya se ha usado».
- [x] Sin cambios simultáneos, todo funciona como hasta ahora.
- [x] Las pruebas reproducen los casos forzando el orden de las operaciones.

**Interfaz (aprobada por Jesús el 2026-12-26)**, sin cambios en rutas ni en la base de datos. Cada función decide en una sola escritura y devuelve `true` o `false`:
- `datos.volverAEliminado(id, tokenEsperado)`, nueva, para deshacer una reactivación. `marcarEliminado` queda para eliminar una cuenta a petición.
- `datos.eliminarPorEmail(email, tokenEsperado)`.
- `datos.vincularGoogle(...)`, misma firma: ya no activa una cuenta eliminada.
- `datos.confirmar(id, tokenEsperado)`.
- Pruebas antiguas que cambian lo que comprueban: V3 de `test/acceso-google.test.js` y el caso «En estado eliminado» de `test/cuentas-cliente.test.js`, que hoy exigen que `vincularGoogle` active una cuenta eliminada. Pasan a exigir `false` y la fila sin cambios.

Fallos que encontraron el revisor y seguridad (vuelta, agente, fallo y arreglo):
- Vuelta 1: aprobada por el revisor (Opus), sin fallos graves. Alteró el código de 22 formas y las pruebas detectaron 21; la otra no cambia nada hoy. En 60 rondas de registro y Google a la vez no encontró ningún orden que pise la cuenta de otro. No se ha probado contra Turso.
- Menor (revisor, código): si la cuenta se elimina justo después de vincularla con Google, se entrega un token, pero la sesión lo rechaza. No da acceso.
- Menor (revisor, pruebas): `test.each(['pendiente'])` de `test/cuentas-cliente.test.js` tiene un solo caso; `ESCRITURAS` de `test/acceso-google.test.js` no incluye `volverAEliminado`.
- Menor (revisor, documentación): D-34 decía que toda cuenta no activa cambia de contraseña; corregido por el orquestador.
- Deuda anterior (revisor, reproducida), **para la revisión de seguridad del hito**: si la base falla al deshacer un registro, el usuario ve el texto interno de la base y el fallo del correo no queda en el log; si un alta coincide con otra del mismo correo, el usuario ve `SQLITE_CONSTRAINT: UNIQUE...`; si la base falla entre `reactivar` y `vincularGoogle`, la cuenta queda pendiente sin enlace y solo se puede recuperar entrando otra vez con Google.

## Tarea 3.2: perfil del cliente
- **Sensible:** no
- **Bucle:** ligero
- **Estado:** aprobada (commit de partida `f7d7e42`)

**Interfaz (aprobada por Jesús el 2026-12-26):**
- Base de datos: tabla nueva `clientes` (`usuario_id` clave primaria, `nombre`, `telefono`, `ciudad_id`, `actualizado`), con `CREATE TABLE IF NOT EXISTS`.
- `GET /api/cliente`: `{ nombre, telefono, ciudad, completo, faltan }`. `ciudad` es `{ id, nombre, provincia }` o `null`; `nombre` y `telefono` son `''` si no hay; `faltan` es una lista con «el nombre», «el teléfono» y «la ciudad».
- `PUT /api/cliente`, cuerpo `{ nombre, telefono, ciudadId }`: 200 con lo mismo que el GET. Errores 400: «El campo nombre es obligatorio», «El campo teléfono es obligatorio», «Elige una ciudad de la lista», nombre de más de 80 caracteres y los mensajes actuales del teléfono.
- Las dos rutas: 401 sin sesión y 403 «Solo los clientes tienen este perfil» para profesionales y administrador.
- Lógica: `obtenerCliente(usuario)` y `guardarCliente(usuario, entrada)`.
- Pantalla: `cliente.html` con el formulario, el aviso de lo que falta para pedir servicios y «Eliminar mi cuenta» con `Interfaz.confirmar`.
- `cliente/campos.js` (nuevo): autocompletado de ciudades y prefijo del teléfono, sacados de `perfil.js` y usados por los dos perfiles. «Mi perfil» del profesional no cambia.
- Las solicitudes no existen aún: la 3.2 solo da `completo` y `faltan`; la 3.4 los usará para bloquear el envío.
- Los datos de una cuenta eliminada se borran al reactivarla (D-17), con correo o con Google.

Criterios de aceptación:
- [x] El cliente tiene una pantalla de perfil donde rellena y edita su **nombre**, **teléfono** y **ciudad**.
- [x] Los tres son obligatorios para guardar el perfil, pero no para registrarse.
- [x] La ciudad se elige del catálogo de municipios con el mismo autocompletado que usan los profesionales.
- [x] El teléfono sigue las mismas reglas que el del profesional: móvil español de 9 cifras o número con prefijo internacional.
- [x] El nombre tiene una longitud máxima, que propone el orquestador en la interfaz.
- [x] Mientras falte alguno de los tres datos, el cliente no puede enviar solicitudes, y la pantalla le dice qué le falta.
- [x] El cliente puede eliminar su cuenta, con la misma confirmación que usan hoy los profesionales.
- [x] Ningún dato del cliente aparece en el buscador ni en las fichas públicas.

Fallos que encontraron el revisor y seguridad (vuelta, agente, fallo y arreglo):
- Vuelta 1: aprobada por el revisor (Sonnet), sin fallos graves ni de seguridad. La parte del navegador la comprobó leyendo el código: falta la prueba a mano de Jesús en los dos perfiles.
- El criterio de no poder enviar solicitudes con el perfil incompleto se cumple aquí solo en parte, según la interfaz: la pantalla dice qué falta. El bloqueo se hace en la 3.4, con el `completo` de `aPerfilCliente` en `logica.js`.
- Menor (revisor, pruebas): ninguna prueba ejecuta `Campos.autocompletarCiudades` ni el formulario de `cliente.js`.
- Menor (revisor, código), en `cliente.js`: compara con el texto «Comprobando sesión...» de `cliente.html`; sin red, al guardar o eliminar sale el mensaje del navegador en inglés (igual que en `perfil.js`); lo que se escriba antes de que llegue el perfil se sobrescribe.
- Deuda anterior (revisor): si se elige una ciudad con otra búsqueda en espera, la lista de sugerencias puede volver a abrirse.

## Tarea 3.3: límite de registros por conexión
- **Sensible:** no
- **Bucle:** ligero
- **Estado:** aprobada (commit de partida `1f909d7`)

Criterios de aceptación:
- [x] Desde una misma dirección IP se permiten **5 registros por hora**, de cliente o de profesional. El sexto se rechaza con un 429 y un mensaje que diga que se espere y lo intente más tarde.
- [x] Cuentan los intentos de registro que llegan al servidor, salgan bien o mal. Los rechazados con el 429 no cuentan (aclarado por Jesús el 2026-12-26).
- [x] El límite usa la IP real del visitante en Cloud Run, que está detrás de un proxy, y no la del proxy.
- [x] El inicio de sesión, la confirmación de cuenta y la búsqueda no tienen este límite.
- [x] Si hace falta una dependencia nueva, el orquestador lo pregunta antes (regla de `CLAUDE.md`).

Fallos que encontraron el revisor y seguridad (vuelta, agente, fallo y arreglo):
- Vuelta 1: aprobada por el revisor (Sonnet), sin fallos graves ni de seguridad. Valoró las pruebas leyéndolas, sin alterar el código para ver si lo detectan.
- Antes de la revisión (programador, pruebas): una prueba buscaba profesionales sin elegir ciudad y esperaba un 200, cuando la búsqueda ya exigía ciudad. La corrigió el tester.
- Menor (revisor, código): cada petición rechazada con el 429 hace también una escritura en la base. El borrado de caducados no usa el índice, sin importancia con una tabla pequeña. Las IP caducadas solo se borran cuando llega otro intento.
- Deuda anterior (revisor), **para la revisión de seguridad del hito**: un registro sin cuerpo muestra al usuario el mensaje interno de JavaScript, en inglés.

### Interfaz aprobada por Jesús (2026-12-26)
- **Ruta:** solo cambia `POST /api/usuarios/registro`. Los 5 primeros intentos de una IP en una hora responden como antes (201 o 400). El sexto responde **429** con `{ error: 'Se han hecho demasiados registros desde esta conexión. Espera un poco e inténtalo más tarde' }`, sin crear la cuenta ni enviar el correo.
- **Hora móvil:** cada intento deja de contar 60 minutos después de hacerse. Los rechazados con 429 no cuentan ni alargan la espera.
- Cuentan también los datos incorrectos y el JSON mal formado: el límite se comprueba antes de leer el cuerpo.
- Si la base falla al contar: 500 con un mensaje genérico, sin detalles internos y sin registrar a nadie.
- **Las cuentas creadas con Google no cuentan.**
- `api.js`: `trust proxy` a 1 (última dirección de `X-Forwarded-For`). `logica.js`: `comprobarLimiteRegistro(ip)`, que lanza el error con `status` 429. `datos.js`: `anotarIntentoRegistro(ip, ahora, desde, maximo)`, true si lo anota y false si ya hay `maximo` posteriores a `desde`; cuenta y anota en una sola operación atómica y borra los intentos caducados de todas las IP. `ahora` y `desde`, en milisegundos.
- **Tabla nueva** `intentos_registro` (`id`, `ip`, `momento`). `limpiar()` la vacía.
- **IPv6:** se cuenta por red `/64`. Una IPv4 escrita como IPv6 (`::ffff:1.2.3.4`) cuenta como esa IPv4.
- **Pendiente tras desplegar:** confirmar en Cloud Run que la última dirección de `X-Forwarded-For` es la del visitante.

### Notas para la tarea 3.4
- La interfaz está **sin proponer ni aprobar**. Hay que enseñársela a Jesús antes de lanzar al tester.
- Hay 599 pruebas y pasan todas. `test/api-cuentas.test.js` muestra cómo probar por HTTP. Cada prueba puede hacer como mucho 5 registros por HTTP desde la misma IP; con `X-Forwarded-For` se usan otras.
- El perfil completo se comprueba con `aPerfilCliente` (`logica.js`), único sitio que calcula `completo` y `faltan`.
- Para el límite de 5 solicitudes al día sirve el patrón de `anotarIntentoRegistro` (`datos.js`): contar e insertar en la misma sentencia. «Al día» es el día natural con la hora de España (Jesús, 2026-12-26): el contador vuelve a cero a medianoche. Cloud Run usa la hora UTC, así que hay que indicar la zona `Europe/Madrid`.
- Las fotos de una solicitud son privadas. `GET /api/imagenes/:id` es pública y con caché: no sirve para ellas.
- El precio del servicio admite seis tipos: `fijo`, `hora`, `unidad`, `desde`, `consultar` y `presupuesto` (D-26). Los criterios de la 3.5 no nombran `presupuesto`.
- Tablas nuevas: añadirlas a `limpiar()` y decidir si van en `BORRADOS_AL_REACTIVAR` (ver la 3.8).

## Tarea 3.4: pedir un servicio
- **Sensible:** sí
- **Bucle:** completo
- **Estado:** aprobada (commit de partida `7514c43`)

Criterios de aceptación:
- [x] En la ficha, cada servicio tiene un botón «Solicitar».
- [x] Un visitante sin sesión que pulsa «Solicitar» va al registro o al inicio de sesión de cliente. Profesionales y administrador no ven el botón.
- [x] El formulario pide una **descripción** obligatoria (hasta 1000 caracteres), una **dirección** obligatoria en texto libre (hasta 150 caracteres) y **hasta 3 fotos** opcionales.
- [x] Las fotos siguen las mismas reglas de formato y tamaño que las fotos de los profesionales. Solo las ven el cliente y el profesional de esa solicitud.
- [x] La ciudad del trabajo es la del perfil del cliente. Si el profesional no tiene esa ciudad en su zona de actuación, se muestra un aviso antes de enviar, pero se permite.
- [x] Un cliente con el perfil incompleto no puede enviar la solicitud (tarea 3.2).
- [x] Un cliente puede tener tantas solicitudes abiertas como quiera, pero solo puede **crear 5 al día**, contadas por día natural con la hora de España (aclarado por Jesús el 2026-12-26). La sexta se rechaza con un mensaje que lo explique.
- [x] La solicitud queda en estado Pendiente y guarda una copia de los datos del servicio en ese momento: título, tipo de precio, importe, unidad e IVA.
- [x] Solo se puede pedir un servicio que existe y es de un profesional publicado.
- [x] El profesional recibe un correo con la nueva solicitud.

Fallos que encontraron el revisor y seguridad (vuelta, agente, fallo y arreglo):
- Vuelta 1: devuelta por el revisor (Opus) por las pruebas. El código cumplía, pero ninguna prueba fallaba si se quitaba la exigencia de sector activo o de perfil publicado. El tester añadió 13 casos.
- Vuelta 2: aprobada por el revisor (Opus), sin fallos graves. Alteró el código en una copia y las pruebas detectaron todos los cambios del servidor.
- Menor (revisor, pruebas): del cliente solo se buscan textos en el código. No detectan que se quite el filtro de rol del botón ni el aviso de zona: van en la lista de comprobaciones a mano.
- Menor (revisor, código): quien se registra con correo y abre la confirmación en otra pestaña acaba en su panel y no en el servicio. En `ficha.js`, un fallo al pintar los botones saldría como «Profesional no disponible». La condición de servicio disponible está escrita dos veces en `datos.js`.
- Sin comprobar: `changes()` dentro de un `batch` en Turso real. Va en la lista de comprobaciones de la web publicada.
- Para la 3.8 (revisor): una cuenta eliminada y reactivada conserva hoy sus solicitudes y las fotos.
- Deuda anterior (revisor), **para la revisión de seguridad del hito**: varias rutas antiguas de `api.js` muestran el mensaje interno en los errores 500.

### Interfaz aprobada por Jesús (2026-12-26)
**Pantallas**
- **Ficha:** botón «Solicitar» en cada servicio, solo para visitantes y clientes. El visitante va a `/acceso.html?servicio=ID`; el cliente, a `/solicitar.html?servicio=ID`.
- **`solicitar.html` y `solicitar.js` (nuevas):** servicio y precio, descripción, dirección, hasta 3 fotos, aviso si el profesional no trabaja en la ciudad del cliente y aviso de perfil incompleto con enlace para completarlo. Al enviar, confirma que ha llegado.
- **Volver al formulario tras entrar (añadido aprobado):** quien pulsa «Solicitar» sin sesión y entra como cliente, con correo o con Google, vuelve a ese servicio. Lo decide `destinoTrasEntrar(rol, servicioId)` en `publico.js`.

**Rutas, con sesión**
- `GET /api/servicios/:id/solicitud`, solo cliente: 200 `{ servicio, profesional: { id, nombreComercial }, ciudad, fueraDeZona, completo, faltan }`. `id` del profesional es el de su ficha; `ciudad` es la del perfil del cliente o `null`, y entonces `fueraDeZona` es `false`.
- `POST /api/solicitudes`, solo cliente, cuerpo `{ servicioId, descripcion, direccion, fotos }` (`fotos` opcional, lista de textos en base64, sin prefijo `data:`): 201 `{ id, estado: 'pendiente' }`. Se guarda todo o nada. La sesión y el rol se comprueban antes de leer el cuerpo.
- `GET /api/solicitudes/:id/fotos/:fotoId`: la foto, solo para el cliente y el profesional de esa solicitud, con `Cache-Control: private, no-store` y `nosniff`.
- Errores: 400 datos no válidos; 401 sin sesión; 403 si no es cliente («Solo los clientes pueden pedir servicios»); 404 servicio inexistente o no publicado («Este servicio no está disponible») o foto ajena o inexistente («Foto no encontrada», el mismo en los dos casos); 409 perfil incompleto, con `faltan`; 413 foto o petición demasiado grande; 429 «Ya has hecho 5 solicitudes hoy. Podrás pedir más mañana».

**Lógica:** `prepararSolicitud(usuario, servicioId)`, `crearSolicitud(usuario, entrada)`, `obtenerFotoSolicitud(usuario, solicitudId, fotoId)` → `{ mime, datos }`. Las fotos siguen `validarImagen` (JPG, PNG o WebP, 600 KB).

**Base de datos (tres tablas nuevas)**
- `solicitudes`: `id`, `cliente_id` y `profesional_id` (de `usuarios`), `servicio_id`, `ciudad_id`, `estado`, `descripcion`, `direccion`, `dia` (AAAA-MM-DD en hora de España), `creada`, `actualizada` y la copia del servicio: `servicio_titulo`, `tipo_precio`, `importe_centimos`, `unidad`, `iva_incluido`, `presupuesto_gratis` y `visita_centimos` (los dos últimos, añadido aprobado).
- `solicitud_fotos`: `id`, `solicitud_id`, `mime`, `datos`.
- `solicitud_historial`: `id`, `solicitud_id`, `estado`, `usuario_id`, `momento`.
- `datos.buscarSolicitud(id)` (fila o `null`), `datos.fotosDeSolicitud(id)` (sin el contenido) y `datos.historialDeSolicitud(id)`.
- El límite de 5 al día se comprueba en la misma operación que guarda la solicitud.

**Correo:** `enviarNuevaSolicitud(email, { servicio, ciudad })`, al correo de acceso del profesional: título del servicio, ciudad y enlace a su panel, sin teléfono ni dirección del cliente. El texto del usuario se escapa en el HTML. Si falla, la solicitud se guarda y el fallo queda en el log.

### Notas para la tarea 3.5
- La interfaz está **aprobada**, en la sección de la 3.5. Falta que Jesús diga cuándo lanzarla. Hay 745 pruebas y pasan todas.
- `datos.crearSolicitud` enseña a guardar un cambio y su historial todo o nada: un `batch` en el que cada sentencia exige `changes() = 1`.
- `responderError` (`api.js`) da los errores previstos con su código y un 500 genérico para los demás. En `correo.js`, `enviar` y `escaparHtml` sirven para los correos nuevos.
- El precio por unidad sale de la copia de la solicitud, no del servicio.
- La pantalla de una solicitud no existe todavía.

## Tarea 3.5: presupuesto, aceptación y rechazos
- **Sensible:** sí (muestra el teléfono y la dirección del cliente; cambiado por Jesús el 2026-12-26)
- **Bucle:** completo (cambiado por Jesús el 2026-12-26)
- **Estado:** pendiente, con la interfaz aprobada. Jesús pidió no lanzarla todavía

Criterios de aceptación:
- [ ] Con la solicitud Pendiente, el profesional da el precio según el tipo del servicio que se pidió:
  - **Por hora:** una horquilla de euros, mínimo y máximo. Tanto el profesional como el cliente ven que **no es un precio cerrado**.
  - **Por unidad:** una horquilla de unidades. La web calcula el importe mínimo y máximo con el precio por unidad del servicio. Las unidades admiten hasta dos decimales (aclarado por Jesús el 2026-12-26).
  - **Fijo, desde, a consultar y presupuesto cerrado:** un importe cerrado (el último, aclarado por Jesús el 2026-12-26).
- [ ] En las horquillas, el mínimo puede ser igual al máximo, pero no mayor. Los importes y las cantidades son positivos.
- [ ] En cada presupuesto el profesional marca si lleva IVA.
- [ ] Al dar el precio, la solicitud pasa a Presupuestada.
- [ ] Con la solicitud Pendiente, el profesional puede rechazarla, con motivo opcional. Queda «Rechazada por el profesional».
- [ ] Con la solicitud Pendiente, el cliente puede cancelarla, con motivo opcional. Queda Cancelada por el cliente, en fase Pendiente.
- [ ] Con la solicitud Presupuestada, el cliente puede aceptar el precio (pasa a Aceptada) o rechazarlo con motivo opcional (queda «Rechazada por el cliente», estado final).
- [ ] Cada uno de estos cambios envía un correo al otro participante.

Fallos que encontraron el revisor y seguridad (vuelta, agente, fallo y arreglo):

### Interfaz aprobada por Jesús (2026-12-26)
Las notas para empezar están al final de la 3.4. Lo que no esté aquí se decide al lanzar la tarea.

**Pantalla nueva: `solicitud.html?id=ID`**
- Detalle de una solicitud: servicio, descripción, dirección, ciudad, fotos, precio, estado y motivo. El profesional ve además el nombre y el teléfono del cliente.
- Cada participante ve solo los botones que le permite el estado. Los correos enlazan aquí.
- Las listas siguen siendo de la 3.7, que reutiliza este detalle. La 3.6 le añade sus acciones.

**Rutas, con sesión y solo para los dos participantes**
- `GET /api/solicitudes/:id`: el detalle y las acciones permitidas. No cambia nada.
- `POST /api/solicitudes/:id/presupuesto`, profesional: Pendiente → Presupuestada.
- `POST /api/solicitudes/:id/aceptar`, cliente: Presupuestada → Aceptada.
- `POST /api/solicitudes/:id/rechazar`: el profesional, Pendiente → Rechazada por el profesional; el cliente, Presupuestada → Rechazada por el cliente.
- `POST /api/solicitudes/:id/cancelar`, cliente: Pendiente → Cancelada. La 3.6 la amplía a los demás estados.
- Errores: 400 datos no válidos; 401 sin sesión; 403 acción del otro participante; 404 la solicitud no existe o no es tuya, sin distinguirlo; 409 el estado ya no lo permite.

**Precio**
- Por hora: mínimo y máximo en euros, con el aviso «No es un precio cerrado» para los dos.
- Por unidad: mínimo y máximo de unidades, con hasta dos decimales. El servidor calcula los importes con el precio por unidad copiado en la solicitud, no con el del servicio actual.
- Fijo, desde, a consultar y presupuesto cerrado: un solo importe.
- IVA: el profesional marca si va incluido o no, sin opción por defecto.
- Motivo de rechazos y cancelaciones: opcional, hasta 500 caracteres.

**Base de datos y correos**
- `solicitudes` gana columnas para el precio, las unidades, el IVA, el motivo, y quién canceló y en qué estado. La migración tiene que funcionar sobre una base que ya tenga la tabla de la 3.4.
- Cada cambio y su historial se guardan a la vez, y solo si la solicitud sigue en el estado esperado: si los dos actúan al mismo tiempo, vale el primero y el otro recibe un 409.
- El otro participante recibe un correo en cada cambio, sin precio, motivo ni datos personales, con un enlace a la solicitud. Si falla, el cambio se conserva y queda en el log.
- Al hacerla, cambiar también el enlace del correo de nueva solicitud (3.4), que hoy va al panel, y anotar la decisión en `docs/decisiones.md`.

## Tarea 3.6: confirmar, cambiar fechas, cancelar y terminar
- **Sensible:** no
- **Bucle:** ligero
- **Estado:** pendiente

Criterios de aceptación:
- [ ] Con la solicitud Aceptada, el profesional la confirma indicando un **rango de días** (primer y último día, el último no anterior al primero). Pasa a Confirmada.
- [ ] Con la solicitud Confirmada, el profesional puede cambiar el rango de días, y el cliente recibe un correo.
- [ ] Con la solicitud Aceptada o Confirmada, el cliente o el profesional pueden cancelarla, con motivo opcional. Consta quién la canceló y en qué estado estaba.
- [ ] Con la solicitud Confirmada, el profesional puede marcarla como Terminada en cualquier momento, también antes del rango de días.
- [ ] Cada cambio se guarda en el historial con quién y cuándo, aunque no se muestre.
- [ ] Cada uno de estos cambios envía un correo al otro participante.

Fallos que encontraron el revisor y seguridad (vuelta, agente, fallo y arreglo):

## Tarea 3.7: listados y detalle de solicitudes
- **Sensible:** sí
- **Bucle:** completo
- **Estado:** pendiente

Criterios de aceptación:
- [ ] El cliente ve en su perfil todas sus solicitudes. El profesional ve en una sección nueva de su panel todas las que ha recibido, con el nombre del cliente.
- [ ] Las dos listas se pueden filtrar por estado y se ordenan por la fecha de la última novedad, la más reciente primero.
- [ ] Desde la lista se abre el detalle: servicio, descripción, dirección, fotos, precio o horquilla, IVA, rango de días, estado y motivos.
- [ ] El profesional ve el **teléfono y la dirección del cliente desde que recibe la solicitud**.
- [ ] Cada participante solo ve los botones de las acciones que le permite el estado actual.
- [ ] Un usuario no puede ver ni modificar una solicitud de la que no es participante, tampoco cambiando el identificador en la URL o en la API.
- [ ] El email de acceso del profesional y el del cliente no aparecen en ninguna respuesta de solicitudes (RNF-11).

Fallos que encontraron el revisor y seguridad (vuelta, agente, fallo y arreglo):

## Tarea 3.8: servicios y cuentas que desaparecen
- **Sensible:** sí
- **Bucle:** completo
- **Estado:** pendiente

Criterios de aceptación:
- [ ] Si el profesional **borra** un servicio, sus solicitudes en estado Pendiente o Presupuestada se borran sin dejar rastro, y el cliente recibe un correo avisándole.
- [ ] Las solicitudes de ese servicio en estado Aceptada, Confirmada o en un estado final se mantienen igual, con la copia del servicio que guardaron.
- [ ] **Editar** un servicio no afecta a ninguna solicitud.
- [ ] Si se elimina una cuenta, de cliente o de profesional, sus solicitudes abiertas (Pendiente, Presupuestada, Aceptada o Confirmada) se cancelan **a nombre del dueño de la cuenta**, también cuando la elimina el administrador, y el otro participante recibe un correo.
- [ ] Después, en las solicitudes de esa cuenta, aparece «Cliente eliminado» o «Profesional eliminado», sin nombre ni datos de contacto.
- [ ] Si la cuenta eliminada se reactiva (D-17), no recupera las solicitudes anteriores ni sus datos.

Fallos que encontraron el revisor y seguridad (vuelta, agente, fallo y arreglo):

## Revisión de seguridad del hito
- **Inicio:**
- **Aprobada:**
- **Vueltas:** 0 de 3

Fallos que encontró seguridad y tarea 3.9 si hizo falta (vuelta, fallo y arreglo):

## Cosas que comprobar a mano

Lista para Jesús, al final del hito. Reúne todo lo que las pruebas automáticas no cubren. El orquestador añade lo de cada tarea al cerrarla; lo de las tareas 3.4 a 3.8 es provisional, sacado de sus criterios, y se concreta entonces.

**Antes de empezar**
- Usa una base de pruebas: si `.env` tiene `TURSO_DATABASE_URL`, `npm start` usa la base real. Quita o comenta esa línea y pon en `DB_PATH` un archivo nuevo.
- En local también se aplica el límite de 5 registros por hora (3.3). Si lo agotas, espera una hora o empieza con otro archivo en `DB_PATH`. Deja la prueba del límite para el final.
- Con Google solo entran las cuentas añadidas como usuarios de prueba (D-34).

### En local, antes de subir el hito

**Cuentas y tipos (3.1, 3.1.1 y 3.1.2)**
- [ ] Crear una cuenta de cliente y otra de profesional con correo: llega el correo, el enlace la confirma y cada una entra en su panel.
- [ ] Intentar crear una cuenta sin elegir tipo: no deja y lo avisa.
- [ ] Pulsar «Continuar con Google» sin elegir tipo: no deja y lo avisa.
- [ ] Entrar con Google como cliente y como profesional: cada cuenta nueva llega a su panel.
- [ ] Entrar con Google con un correo ya activo del otro tipo: sale «Este correo ya está registrado como…» y la cuenta no cambia.
- [ ] Abrir con sesión de cliente `/dashboard.html` y `/admin.html`, y con sesión de profesional `/cliente.html`: cada uno vuelve a su panel.
- [ ] Mirar la barra del buscador y de una ficha sin sesión («Acceder») y con sesión de cliente: el botón lleva a su panel.
- [ ] Entrar como administrador: su panel funciona como antes y la lista incluye a los clientes.

**Perfil del cliente (3.2)**
- [ ] Con el perfil vacío, la pantalla dice qué falta. Al rellenar nombre, teléfono y ciudad, el aviso desaparece.
- [ ] Escribir una ciudad sin elegirla de la lista: no deja guardar y lo avisa.
- [ ] Recargar la página: los datos siguen ahí, con el prefijo del teléfono correcto.
- [ ] Eliminar la cuenta de cliente: pide confirmación y vuelve a la pantalla de acceso. Al registrarse otra vez con el mismo correo, el perfil está vacío.
- [ ] «Mi perfil» del profesional: añadir y quitar ciudades, y cambiar los prefijos de teléfono y WhatsApp. Debe funcionar igual que antes, porque ahora comparte ese código.

**Pedir un servicio (3.4)**
- [ ] «Solicitar» se ve en cada servicio de la ficha sin sesión y como cliente, pero no como profesional ni como administrador, ni siquiera un instante.
- [ ] Sin sesión, «Solicitar» lleva al acceso. Al entrar como cliente, con correo y con Google, vuelves al formulario de ese servicio. Al entrar como profesional, vas a tu panel.
- [ ] Después, cerrar la sesión y volver a entrar por «Acceder»: va al panel, no al servicio de antes.
- [ ] El formulario muestra el servicio y su precio. Añadir 3 fotos, quitar una y enviarla: sale «Solicitud enviada» y el profesional recibe el correo. Otra sin fotos también se envía.
- [ ] Con el perfil incompleto, dice qué falta y no deja enviar.
- [ ] Con un profesional que no trabaja en tu ciudad, sale el aviso pero deja enviar.
- [ ] La sexta solicitud del día se rechaza y se explica el motivo.
- [ ] «Mi perfil» del profesional: subir y quitar el logo y las fotos de trabajos. Debe funcionar igual que antes, porque ahora comparte ese código.

**Presupuestos, fechas y listados (3.5, 3.6 y 3.7, provisional)**
- [ ] Llevar hasta Terminada una solicitud de cada tipo de precio, y comprobar los importes u horquillas en los dos lados.
- [ ] Un rechazo del profesional, un rechazo del cliente y una cancelación de cada uno, con motivo y sin él.
- [ ] Cambiar las fechas de una solicitud confirmada.
- [ ] En cada cambio llega un correo al otro participante, con un texto que se entiende.
- [ ] Las dos listas filtran por estado y ponen primero la última novedad. En el detalle solo salen los botones que tocan.
- [ ] Copiar la dirección de una solicitud y abrirla con otra cuenta: no se ve.

**Servicios y cuentas que desaparecen (3.8, provisional)**
- [ ] Borrar un servicio con una solicitud pendiente: desaparece y el cliente recibe un correo.
- [ ] Eliminar una cuenta con solicitudes abiertas: se cancelan, el otro recibe un correo y ve «Cliente eliminado» o «Profesional eliminado».

**General**
- [ ] Repasar las pantallas nuevas en el móvil o con la ventana estrecha.

**Límite de registros (3.3), al final**
- [ ] Hacer 6 registros seguidos: el sexto muestra el aviso de que esperes, bien colocado en la pantalla. Con el límite agotado, iniciar sesión y buscar siguen funcionando.

### En la web publicada, después de integrar
- [ ] Las cuentas y las fichas que ya existían siguen funcionando tras el cambio de la base.
- [ ] Hacer 6 registros seguidos desde tu wifi: el sexto falla. Hacer después uno desde el móvil con datos: funciona. Si también falla, todos los visitantes comparten el límite y hay que revisar cómo se obtiene la IP (D-38).
- [ ] Repetir un registro con correo, una entrada con Google y una solicitud completa, con fotos: que se guarden bien en Turso.

### Pendiente de Jesús, aparte de probar
- [ ] `README.md`, líneas 16 y 44: aún no hablan de los clientes y el orquestador no puede editarlo.

## Terminado cuando
- [ ] Todas las tareas están aprobadas, seguridad ha aprobado el hito y `npm test` pasa.
- [ ] `test/arquitectura.test.js` sigue pasando sin excepciones nuevas.
- [ ] Hay decisiones nuevas en `docs/decisiones.md` para el rol cliente y para las solicitudes, y `docs/requisitos.md` recoge los requisitos nuevos.
- [ ] Jesús lo ha probado a mano en local: registro de cliente con correo y con Google, una solicitud de cada tipo de precio hasta Terminada, un rechazo y una cancelación.
- [ ] Jesús lo ha subido e integrado, y lo ha probado en la web publicada.
- [ ] El registro tiene todas las fechas.
