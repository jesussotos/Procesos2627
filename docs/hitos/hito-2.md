# Hito 2: base lista para crecer

| Creado | Inicio | Fin | Puntos |
|---|---|---|---|
| 2026-12-20 | 2026-12-23 | 2026-12-23 | 9 |

**Objetivo:** dejar el cliente ordenado en capas antes de las ampliaciones, cerrar los issues pequeños que se ven en la web (#37 y #40) y los dos casos raros de cuentas que encontró seguridad en el hito 1.
**Fuera de alcance:** funciones nuevas, límite de peticiones (va en el hito 3), pruebas automáticas de navegador, rendimiento de las fichas y las 18 vulnerabilidades moderadas de Jest.
**Rama:** `hito-2`, la única del hito. Se queda en local y se sube al terminarlo, con un solo PR
**Contexto:** issues #31, #37 y #40; hito 1 (fallos menores de las tareas 1.5 y 1.6); decisiones D-34 y D-36; `test/arquitectura.test.js`.

**Interfaz:** antes de lanzar al tester de cada tarea, el orquestador propone la interfaz (funciones nuevas, entradas, salidas y errores) y Jesús la aprueba.

## Bucle por tarea

| Bucle | Tareas | Agentes |
|---|---|---|
| **Completo** | 2.1 y 2.3 | tester → programador → revisor en Opus |
| **Ligero** | 2.2 | tester → programador → revisor en Sonnet |

**Seguridad entra una sola vez, al final del hito**, no en cada tarea:
1. Cuando las 3 tareas estén aprobadas por el revisor, el orquestador lanza a seguridad sobre todos los cambios del hito, desde el commit en que empezó la rama `hito-2` (`git merge-base main hito-2`).
2. Le pasa los criterios de las tareas 2.2 y 2.3, que son las que tocan entradas de usuario y cuentas, aunque puede señalar cualquier tarea.
3. Si devuelve fallos graves, el orquestador los corrige como una tarea más, **2.4**, con tester, programador y revisor en Opus. Después seguridad vuelve a revisar solo esos cambios. Máximo 3 vueltas, como el resto.
4. El hito no está terminado hasta que seguridad lo aprueba.

- En el bucle ligero, el orquestador lanza al revisor indicando el modelo Sonnet. Si no puede cambiarle el modelo, lo lanza con el suyo y lo anota en el registro.
- Si el revisor detecta en una tarea ligera algo de seguridad, la devuelve y la tarea pasa al bucle completo. Se anota en la tarea.
- Lo que diga esta sección manda sobre la regla general del orquestador de pasar cada tarea sensible por seguridad.

## Registro

Una fila por tarea. De aquí salen las gráficas de la memoria, así que no se cambian las columnas ni el formato.

| ID | Tarea | Responsable | Puntos | Creada | Inicio | Aprobada | Integrada | Vueltas | PR |
|---|---|---|---|---|---|---|---|---|---|
| 2.1 | Todas las llamadas al servidor en la capa de comunicación (#31) | agentes | 5 | 2026-12-20 | 2026-12-23 | 2026-12-23 | 2026-12-23 | 2 | #47 |
| 2.2 | Precio «desde» con su unidad (#40) y web sin credenciales (#37) | agentes | 2 | 2026-12-20 | 2026-12-23 | 2026-12-23 | 2026-12-23 | 2 | #47 |
| 2.3 | Casos raros de cuentas y errata de arquitectura | agentes | 2 | 2026-12-20 | 2026-12-23 | 2026-12-23 | 2026-12-23 | 1 | #47 |

- **Puntos:** 1 = trivial, 2 = pequeña, 3 = media, 5 = grande, 8 = hay que dividirla. Se fijan antes de empezar y no se cambian después.
- **Creada:** cuando se escribe. **Inicio:** al lanzar el primer agente. **Aprobada:** al terminar el bucle. **Integrada:** al entrar en `main`, que es la fecha en la que queda implementada.
- Todas las tareas de un hito entran en `main` con el mismo PR. Para ver el avance día a día en las gráficas se usa «Aprobada».
- **Fin del hito:** la última fecha de «Integrada».

## Tarea 2.1: todas las llamadas al servidor en la capa de comunicación (#31)
- **Sensible:** no
- **Bucle:** completo
- **Estado:** aprobada (commit de partida `ded4ee0`)

**El problema:** hay 9 llamadas a `fetch` repartidas en `admin.js`, `buscador.js`, `ficha.js`, `perfil.js` y `publico.js`. Además, `rest.js` mezcla la comunicación con el servidor y la pantalla de acceso (formularios, mensajes y redirecciones).

Criterios de aceptación:
- [x] Toda comunicación con el servidor está en un único módulo de comunicación del cliente. Ningún otro archivo de `cliente/` llama a `fetch`.
- [x] El módulo de comunicación no toca la pantalla: no lee ni escribe el DOM ni redirige. Devuelve datos o lanza errores con el mensaje del servidor.
- [x] La lógica de la pantalla de acceso que hoy está en `rest.js` pasa a su propio archivo de presentación.
- [x] La sesión (token guardado y cabecera `Authorization`) se gestiona en un solo sitio dentro del módulo de comunicación.
- [x] `FETCH_PENDIENTE` de `test/arquitectura.test.js` queda vacía y la prueba exige que no haya `fetch` fuera del módulo de comunicación. Si el archivo cambia de nombre, se actualiza la prueba sin añadir excepciones.
- [x] Hay pruebas del módulo de comunicación con `fetch` simulado: envía la ruta, el método y el token correctos, y convierte las respuestas de error en errores con su mensaje.
- [x] Ninguna pantalla cambia de aspecto ni de comportamiento.
- [x] Si las pruebas necesitan una dependencia nueva (por ejemplo, un entorno de navegador para Jest), el orquestador lo pregunta antes.

Comprobación a mano de Jesús, en local:
- Buscador: buscar por ciudad, filtrar, ordenar y paginar.
- Ficha pública: abrirla y usar los botones de contacto.
- Acceso: registro, confirmación, inicio de sesión con correo y con Google, sesión mantenida al recargar y cierre de sesión.
- Panel del profesional: editar perfil, sectores, ciudades, servicios, logo y fotos.
- Panel del administrador: listar usuarios, comprobar si están activos, eliminar y gestionar sectores.

Fallos que encontraron el revisor y seguridad (vuelta, agente, fallo y arreglo):
- Antes de la vuelta 1 (orquestador): la prueba 62 de `test/logica.test.js` (paginación, 21 cuentas con bcrypt) tarda unos 8,5 s en este equipo y pasa el límite de 5 s de Jest. No carga nada del cliente y pasa con `--testTimeout=60000`. Ajena a la tarea; se revisa al cerrar el hito.
- Vuelta 1, revisor, código (grave): quedaban bloques `{ }` sueltos en `cliente/acceso.js` (login y registro), restos de los antiguos `if (res.ok)`.
- Vuelta 1, revisor, documentación (grave): `docs/arquitectura.md` seguía diciendo que cada página usa `fetch` y que `rest.js` es la pantalla de acceso. Lo corrige el orquestador.
- Vuelta 1, revisor, código (menor que se corrige por el criterio 7): en «Mi perfil» una búsqueda de ciudades antigua que falla cerraba las sugerencias de una más reciente; y con una respuesta de error que no es JSON, login y registro mostraban «Credenciales incorrectas» o «Error al registrar el usuario» en vez de «Error al conectar con el servidor».
- Vuelta 1, revisor (menores): `try` anidado en `verificarSesion`; `try/catch` sobrante en `pedirCiudades` del buscador; la cabecera `Authorization` se construye en dos sitios de `rest.js`; `rest.js` deja nombres globales (`enviar`, `solicitar`, `funcionAlCaducar`); la prueba de que `rest.js` no redirige solo busca `document` y `window`; comentario «Evento Iniciar Sesión» duplicado.
- Vuelta 2: el programador quitó los restos de `acceso.js`, recuperó el comportamiento original de las ciudades de «Mi perfil» y de los mensajes de login y registro, dejó la cabecera `Authorization` en `cabeceraSesion()` y encerró `rest.js` en una IIFE. El orquestador corrigió `docs/arquitectura.md`. Aprobada por el revisor (Opus).
- Menor (revisor, código): en «Mi perfil», una búsqueda de ciudades tardía que falla por la red ya no cierra las sugerencias; antes sí. Carrera casi imposible.
- Menor (revisor, código): una respuesta 2xx sin JSON devuelve `undefined` en vez de fallar. El servidor siempre responde JSON.
- Menor (revisor, pruebas): la prueba de que `rest.js` no redirige no busca `location` ni `history`, y ninguna prueba impide usar las claves de sesión de `localStorage` fuera de `rest.js` (comprobado a mano).
- Menor (revisor, código): `peticion` y `subirImagen` de `admin.js` y `perfil.js` quedan como alias de `Rest`; `acceso.js` vuelve a cerrar la sesión tras un 401 que ya cerró `Rest`.
- Diferencias aceptadas por Jesús: mensajes por defecto que pasan a «Error en la petición» y token inválido que se borra en las páginas públicas. Además, si el error llega sin JSON, admin, perfil, buscador y ficha muestran «Error en la petición» en vez del texto del `SyntaxError`.
- Fuera de alcance (revisor): `CLAUDE.md` y `.claude/agents/revisor.md` siguen diciendo que hay archivos pendientes del #31. Lo decide Jesús.

## Tarea 2.2: precio «desde» con su unidad (#40) y web sin credenciales (#37)
- **Sensible:** no
- **Bucle:** ligero
- **Estado:** aprobada (commit de partida `992b566`)

**Interfaz (aprobada por Jesús el 2026-12-23):**
- Servidor: en `logica.buscarProfesionales`, `precioReferencia` de cada resultado pasa de número a `{ importe, tipoPrecio, unidad }` o `null`. Es el servicio más barato entre los que cumplen los filtros; en empate, el primero de la lista del profesional. La prueba 62 de `test/logica.test.js` pasa a mirar `precioReferencia.importe`.
- Cliente: `Precio.importeConUnidad(servicio)` (nueva) devuelve «25 €/hora», «22 €/m²» o «40 €» (fijo y desde), y `Precio.texto` la usa. `Precio.referencia(servicios)` devuelve el servicio más barato. La tarjeta de `publico.js` pinta «desde» + `importeConUnidad`. La ficha de ejemplo de `acceso.js` pasa a `{ importe: 45, tipoPrecio: 'fijo' }`.
- Web: `webValida` rechaza con «La web no tiene un formato válido» (400) las direcciones con usuario o contraseña. Las webs ya guardadas no se tocan.
- Pruebas: `test/precio.test.js` (nuevo; `precio.js` se exporta con `module.exports`) y `test/logica.test.js` para la web. Sin dependencias nuevas.

Criterios de aceptación del #40 (opción 1 del issue):
- [x] El precio de referencia de cada profesional en el buscador sigue siendo el servicio más barato, pero se muestra **con su unidad**: «desde 25 €/hora», «desde 22 €/m²» o «desde 40 €» si es fijo o «desde».
- [x] Se usa el mismo formato de precio que ya existe en `cliente/precio.js`. No se crea otro.
- [x] La vista previa de «Mi perfil» muestra lo mismo que el buscador.
- [x] El orden por precio no cambia.
- [ ] Al terminar, el #40 se cierra con el PR del hito.

Criterios de aceptación del #37:
- [x] El campo web rechaza direcciones con usuario o contraseña, como `usuario@ejemplo.com` o `https://user:pw@ejemplo.com`, con el mensaje «La web no tiene un formato válido».
- [x] Se siguen aceptando dominios sin protocolo (`ejemplo.com`) y direcciones `http` y `https` válidas.
- [x] Hay pruebas para cada caso.
- [ ] Al terminar, el #37 se cierra con el PR del hito.

Fallos que encontraron el revisor y seguridad (vuelta, agente, fallo y arreglo):
- Vuelta 1, revisor (Sonnet), código (grave): `precioDeReferencia` repite la lista de tipos con importe en vez de usar `TIPOS_CON_IMPORTE` de `logica.js`.
- Vuelta 1, revisor (menores, pruebas): no hay prueba de que un sector inactivo o el filtro por sector no cuentan para `precioReferencia`; la tarjeta y la vista previa no tienen prueba de DOM (no hay entorno de navegador). La regla de elegir el más barato está en el cliente (vista previa) y en el servidor.
- Vuelta 2: el programador usó `TIPOS_CON_IMPORTE`. El orquestador ajustó la sección del buscador de `docs/arquitectura.md`. Aprobada por el revisor (Sonnet).
- Menor (revisor): `Precio.referencia` comprueba `typeof importe === 'number'` y el servidor `importe !== null`; sin efecto real.
- Deuda anterior (revisor): `CON_IMPORTE` de `cliente/precio.js` repite `TIPOS_CON_IMPORTE` del servidor.

## Tarea 2.3: casos raros de cuentas y errata de arquitectura
- **Sensible:** sí
- **Bucle:** completo
- **Estado:** aprobada (commit de partida `4fb9d7e`)

**Contexto:** fallos menores que apuntó seguridad en las tareas 1.5 y 1.6 del hito 1. Están descritos en `docs/hitos/hito-1.md`.

**Interfaz (aprobada por Jesús el 2026-12-23):**
- Google: `entrarConGoogle` pasa siempre una contraseña inutilizable a `datos.vincularGoogle(id, googleId, passwordSiNoActiva)`, que en un solo `UPDATE` conserva la contraseña si la cuenta está `activo` en ese momento y, si no, pone la inutilizable. `logica.entrarConGoogle(codigo)` sigue devolviendo `{ token, usuario }`.
- Vuelta atrás: `datos.restaurarSiNoCambio(id, anterior, tokenEsperado)` restaura con `WHERE id = ? AND token_confirmacion = ?` y devuelve `true` o `false`. `registrarUsuario` la usa al renovar un enlace caducado si falla el correo. El mensaje al usuario no cambia.
- Alcance: solo la renovación del enlace caducado, como dice el criterio. La vuelta atrás de una cuenta eliminada (`marcarEliminado`) y de un alta nueva (`eliminarPorEmail`) tiene el mismo problema y queda pendiente de que Jesús decida.
- Pruebas: orden forzado con el correo falso y `jest.spyOn` sobre `datos`, en `test/acceso-google.test.js` y `test/confirmacion.test.js`.
- Decisión de Jesús (2026-12-23): la prueba antigua C5 exigía que `vincularGoogle` se llamara sin contraseña en una cuenta activa, en contra de esta interfaz. Se cambia solo esa línea para comprobar que recibe la contraseña inutilizable. El resto de C5 (la contraseña de la cuenta activa sigue sirviendo) no cambia.

Criterios de aceptación:
- [x] **Google (1.5):** al entrar con Google en una cuenta que no está activa (pendiente o eliminada), su contraseña se anula siempre, aunque otro registro haya cambiado la cuenta entre medias. Una cuenta activa conserva su contraseña, como ahora.
- [x] **Vuelta atrás del registro (1.6):** si falla el correo al renovar un enlace caducado, la cuenta solo vuelve a su estado anterior si nadie la ha cambiado mientras tanto. Si, por ejemplo, su dueño ha entrado con Google entre medias, la cuenta se queda como la dejó él.
- [x] Las pruebas reproducen los dos casos forzando el orden de las operaciones.
- [x] Todas las pruebas de `test/acceso-google.test.js` y `test/confirmacion.test.js` siguen pasando.
- [x] **Errata:** `docs/arquitectura.md` dice que la confirmación redirige a `/?confirmacion=...`, cuando en realidad redirige a `/acceso.html?confirmacion=...`. Se corrige.
- [x] D-34 y D-36 se actualizan si cambia lo que dicen.

Fallos que encontraron el revisor y seguridad (vuelta, agente, fallo y arreglo):
- Vuelta 1: aprobada por el revisor (Opus). Comprobó que G1, G2, R1 y R2 fallan con el código anterior y pasan con el nuevo.
- Menor (revisor, documentación): D-34 no decía que el `CASE` de `vincularGoogle` es una excepción a que `datos.js` no decide reglas. Lo añade el orquestador.
- Menor (revisor, pruebas): U3 tiene un `.catch(() => {})` vacío; G2 simula con una escritura directa un paso de activa a pendiente que hoy ningún camino hace; G4 y C5 no comprueban que el tercer argumento sea un hash de bcrypt.
- Menor (revisor, código): `registrarUsuario` no usa el booleano de `restaurarSiNoCambio` (podría registrar que no se restauró).
- Fuera de alcance: la vuelta atrás de una cuenta eliminada y de un alta nueva no cambia (pendiente de Jesús).
- Deuda anterior (revisor): `datos.reactivar` escribe sin comprobar el estado; un registro que leyó una pendiente caducada o eliminada puede escribir después de que el dueño entre con Google y dejarla pendiente con la contraseña del atacante. No da acceso, pero deja al dueño fuera hasta que vuelva a entrar con Google. Dos renovaciones simultáneas envían dos correos (ya en 1.6).

## Revisión de seguridad del hito
- **Inicio:** 2026-12-23
- **Aprobada:** 2026-12-23
- **Vueltas:** 1 de 3

Fallos que encontró seguridad y tarea 2.4 si hizo falta (vuelta, fallo y arreglo):
- Vuelta 1: aprobado sin fallos graves; no hace falta la tarea 2.4. Seguridad probó XSS en la unidad, la web y los mensajes; que el token solo va en peticiones con sesión a rutas `/api/...` del mismo origen; el 401; RNF-11; más de 20 formas de colar credenciales o esquemas en la web; y reprodujo en memoria las dos carreras de la 2.3, que quedan cerradas.
- Menor (código): `webValida` acepta credenciales vacías (`@ejemplo.com`, `https://@ejemplo.com`, `:@ejemplo.com`) y las guarda con la `@`. No sirven para engañar porque la ficha solo enseña el dominio. Arreglo propuesto: rechazar cualquier `@` en la parte de autoridad.
- Menor (fuera de alcance, decidido por Jesús): la vuelta atrás de una cuenta eliminada (`marcarEliminado`) y de un alta nueva (`eliminarPorEmail`) puede deshacer una cuenta que su dueño acaba de activar con Google si justo falla el correo. No da acceso al atacante. Arreglo propuesto: la misma condición sobre `token_confirmacion`.
- Deuda anterior: login CSRF con `acceso.html#google=<JWT del atacante>` (deja a la víctima dentro de la cuenta del atacante); los registros por consola llevan el email completo.

## Terminado cuando
- [ ] Todas las tareas están aprobadas, seguridad ha aprobado el hito y `npm test` pasa. Aprobadas y con seguridad, sí; `npm test` da 176 de 177 en este equipo porque la prueba 62 de la lógica supera el límite de 5 s (tarda ~8,5 s; pasa con `--testTimeout=60000`).
- [x] `test/arquitectura.test.js` pasa sin ninguna excepción de `fetch`.
- [ ] Jesús ha hecho la comprobación a mano de la tarea 2.1.
- [ ] Jesús lo ha subido e integrado, y lo ha probado en la web publicada.
- [ ] Los issues #31, #37 y #40 están cerrados.
- [ ] El registro tiene todas las fechas.
