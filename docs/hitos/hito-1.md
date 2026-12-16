# Hito 1: cuentas seguras

| Creado | Inicio | Fin | Puntos |
|---|---|---|---|
| 2026-12-16 | | | 12 |

**Objetivo:** que nadie pueda entrar en la cuenta de otro y que nadie se quede sin poder entrar en la suya.
**Fuera de alcance:** recuperar la contraseña, longitud mínima de la contraseña, límite de intentos de acceso y los issues #31, #37, #39 y #40.
**Contexto:** issues #29, #32 y #33; PR #36 y #38; decisiones D-17 (reactivar cuentas) y D-34 (acceso con Google).

## Registro

Una fila por tarea. De aquí salen las gráficas de la memoria, así que no se cambian las columnas ni el formato.

| ID | Tarea | Responsable | Puntos | Creada | Inicio | Aprobada | Integrada | Vueltas | PR |
|---|---|---|---|---|---|---|---|---|---|
| 1.1 | Renovar claves expuestas (#29) | Jesús | 2 | 2026-12-16 | | | | - | - |
| 1.2 | Integrar los emails sin mayúsculas (#33) | Jesús | 1 | 2026-12-16 | | | | - | #38 |
| 1.3 | Integrar el enlace de WhatsApp (#32) | Jesús | 1 | 2026-12-16 | | | | - | #36 |
| 1.4 | Actualizar dependencias vulnerables | agentes | 2 | 2026-12-16 | | | | 0 | |
| 1.5 | Robo de cuenta al entrar con Google | agentes | 3 | 2026-12-16 | | | | 0 | |
| 1.6 | Cuenta bloqueada si caduca el enlace | agentes | 3 | 2026-12-16 | | | | 0 | |

- **Puntos:** 1 = trivial, 2 = pequeña, 3 = media, 5 = grande, 8 = hay que dividirla. Se fijan antes de empezar y no se cambian después.
- **Integrada:** la fecha en la que entra en `main`. En la 1.1, la fecha en la que las claves nuevas funcionan en producción.

## Orden
1. Jesús hace la 1.1, la 1.2 y la 1.3. La 1.2 y la 1.3 tienen que estar en `main` antes de lanzar a los agentes, porque la 1.5 y la 1.6 tocan el mismo código.
2. Los agentes hacen la 1.4, la 1.5 y la 1.6, en ese orden, cada una en su rama desde `main`.

La 1.5 y la 1.6 ponen sus pruebas en archivos nuevos (`test/acceso-google.test.js` y `test/confirmacion.test.js`), no al final de `test/logica.test.js`, para que las ramas no choquen.

## Tarea 1.1: renovar claves expuestas (la hace Jesús)
La base de datos y el `.env` del Sprint 1 siguen en el historial público de git.

- [ ] Producción usa un `JWT_SECRET` nuevo y la versión anterior está desactivada en Secret Manager.
- [ ] La contraseña del administrador en producción es nueva. Cambiar `ADMIN_PASSWORD` no basta: solo se usa si el administrador aún no existe.
- [ ] Una sesión abierta antes del cambio deja de funcionar.
- [ ] Se puede entrar como administrador con la contraseña nueva y no con la antigua.
- [ ] El issue #29 está cerrado con una nota de lo que se ha hecho, sin escribir ninguna clave.

## Tarea 1.2: integrar el PR #38 (la hace Jesús)
- [ ] Antes de integrar, esta consulta en Turso no devuelve filas. Si devuelve alguna, se resuelve primero: `SELECT lower(email), COUNT(*) FROM usuarios GROUP BY 1 HAVING COUNT(*) > 1;`
- [ ] El CI del PR está aprobado y en verde.
- [ ] En la web publicada se puede entrar escribiendo el correo con otras mayúsculas.

## Tarea 1.3: integrar el PR #36 (la hace Jesús)
- [ ] El CI del PR está aprobado y en verde.
- [ ] En una ficha con el WhatsApp `+376 600123`, el botón enlaza a `wa.me/376600123`.

## Tarea 1.4: actualizar dependencias vulnerables
- **Rama:** `fix/dependencias`
- **Sensible:** sí
- **Estado:** pendiente

El tester no interviene: no hay comportamiento nuevo. Jesús aprueba ejecutar `npm audit fix`, sin `--force`.

Criterios de aceptación:
- [ ] `npm audit --omit=dev` no informa de vulnerabilidades altas ni críticas.
- [ ] Solo cambia `package-lock.json`. No hay dependencias directas nuevas ni cambios en `package.json`.
- [ ] `npm ci` y `npm test` terminan bien.

Fallos que encontraron el revisor y seguridad:

## Tarea 1.5: robo de cuenta al entrar con Google
- **Rama:** `fix/google-cuenta-pendiente`
- **Sensible:** sí
- **Estado:** pendiente

**El problema:** un atacante se registra con el correo de otra persona y su propia contraseña, y no puede confirmarlo. Cuando el dueño entra con Google, la cuenta pasa a activa y la contraseña del atacante sigue sirviendo.

Criterios de aceptación:
- [ ] Dada una cuenta pendiente con contraseña, cuando su dueño entra con Google con el mismo correo, la cuenta queda activa y vinculada, con el mismo id.
- [ ] Después de eso, iniciar sesión con la contraseña del registro falla con «Credenciales incorrectas».
- [ ] El enlace de confirmación que se envió en aquel registro ya no sirve.
- [ ] Activar la cuenta y anular la contraseña ocurre en una sola escritura: si falla, no queda una cuenta activa con la contraseña antigua.
- [ ] Dada una cuenta ya activa con contraseña, entrar con Google la vincula y su contraseña **sigue funcionando**.
- [ ] Una cuenta ya vinculada, una eliminada y un correo nuevo se comportan igual que antes.
- [ ] Si Google dice que el correo no está verificado, se rechaza y la cuenta pendiente no cambia.

Interfaz (no cambia): `logica.entrarConGoogle(codigo)` devuelve `{ token, usuario: { id, email, rol } }`. En las pruebas se usan el Google y el correo falsos que ya existen en `test/logica.test.js`.

Fallos que encontraron el revisor y seguridad:

## Tarea 1.6: cuenta bloqueada si caduca el enlace
- **Rama:** `fix/enlace-caducado`
- **Sensible:** sí
- **Estado:** pendiente

**El problema:** el enlace de confirmación dura 24 horas. Si caduca, no se puede confirmar, ni volver a registrarse («El usuario ya existe»), ni entrar.

Criterios de aceptación:
- [ ] Dada una cuenta pendiente con el enlace caducado, registrarse otra vez con el mismo correo funciona y envía un enlace nuevo, válido 24 horas.
- [ ] Se reutiliza la misma cuenta: mismo id y ningún usuario duplicado.
- [ ] Tras confirmar con el enlace nuevo, se entra con la contraseña del último registro y no con la del primero.
- [ ] El enlace antiguo no sirve después de renovarlo.
- [ ] Dada una cuenta pendiente con el enlace todavía válido, registrarse otra vez falla con «El usuario ya existe», no cambia la contraseña y no envía otro correo.
- [ ] Una cuenta activa sigue respondiendo «El usuario ya existe», y una eliminada se reactiva como antes (D-17).
- [ ] Si el correo no se puede enviar, responde «No se pudo enviar el correo de confirmación. Inténtalo de nuevo más tarde», y se puede reintentar en el momento.
- [ ] Abrir un enlace caducado muestra un mensaje que empieza por «El enlace de confirmación ha caducado» e indica que hay que volver a registrarse con el mismo correo.

Interfaz (no cambia): `logica.registrarUsuario(email, password)` devuelve `{ email, rol, estado }` y `logica.confirmarCuenta(token)` devuelve `{ email }`. La caducidad se prueba adelantando `Date.now`, sin esperar.

Fallos que encontraron el revisor y seguridad:

## Terminado cuando
- [ ] Todas las tareas están aprobadas y `npm test` pasa.
- [ ] Jesús lo ha probado a mano y lo ha integrado.
- [ ] El registro tiene todas las fechas.
- [ ] Este archivo se publica en la rama de cierre, la última, porque describe fallos que hasta entonces siguen abiertos.
