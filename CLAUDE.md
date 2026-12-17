# Oficios: reglas comunes para todos los agentes

Directorio de profesionales a domicilio. Node 20, Express 5, SQLite/Turso con `@libsql/client`, Jest y JavaScript sin framework en el cliente. Todo en español: código, comentarios, mensajes y commits.

## Capas (obligatorio)
- `servidor/api.js`: HTTP, sesión y rol. Sin reglas de negocio ni SQL.
- `servidor/logica.js`: reglas de negocio y validación. Sin Express ni SQL.
- `servidor/datos.js`: único archivo con SQL, siempre con parámetros `?`.
- `servidor/correo.js` y `servidor/google.js`: adaptadores que `api.js` inyecta en la lógica.
- `cliente/rest.js`: único archivo del cliente con `fetch`. Los demás que aún lo usan están pendientes del issue #31.
- Resto de `cliente/`: pinta y llama a `rest.js`. Nunca decide una regla de negocio.

`test/arquitectura.test.js` comprueba estas reglas. No se debilita ni se le añaden excepciones.

## Convenciones
- Lee `docs/arquitectura.md` si tu tarea toca más de un archivo. Las decisiones están en `docs/decisiones.md` (D-xx).
- Dinero en céntimos enteros (D-25).
- Errores de negocio con `errorDe(mensaje, status)` y un mensaje que entienda el usuario.
- Texto del usuario: se valida en el servidor y se pinta con `textContent`, nunca con `innerHTML`.
- Nunca se publica el email de acceso de un profesional (RNF-11).
- Los cambios de esquema tienen que funcionar sobre una base que ya tiene datos.

## Ramas
El hito entero se hace en local, en una sola rama, `hito-N`. Solo se sube cuando está terminado, con un único push y un único PR. Cada commit empieza por el número de su tarea (`2.3: ...`). No se crean ramas por tarea salvo que Jesús lo pida.

## Prohibido
- Leer o mostrar `.env`, o usar Turso, Brevo o Google reales.
- `npm start`: carga `.env` y puede conectarse a producción.
- `git push`, integrar en `main` o reescribir el historial. Eso lo hace Jesús.
- Añadir dependencias sin que Jesús lo apruebe.
- Cambiar cosas que no pide la tarea.

## Comprobar
`npm test` ejecuta todo con la base en memoria y correo y Google falsos.
