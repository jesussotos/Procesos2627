# Log del bundle

Este bundle documenta el estado comprobable del repositorio; la última actualización es del 2026-11-06. Los archivos enlazados desde este índice contienen la evidencia por tema.

## Cronología

- 2026-12-16 · Hito 1, cuentas seguras: dependencias sin vulnerabilidades altas en producción (`fix/dependencias`); al entrar con Google en una cuenta pendiente se anula la contraseña del registro (`fix/google-cuenta-pendiente`, D-34); el enlace de confirmación caducado se renueva volviendo a registrarse (`fix/enlace-caducado`, D-36); 114 pruebas.
- 2026-11-11 · Rama `feat/mejoras-formulario`: cambios por la retroalimentación del profesor y los compañeros: «Todos los oficios» en los atajos del buscador, asteriscos en los campos obligatorios, prefijo +34 aparte en teléfono y WhatsApp, y sector y ciudad obligatorios para guardar el perfil (D-35); 72 pruebas.
- 2026-11-11 · Rama `feat/google-oauth`: inicio de sesión con Google en el servidor, con vinculación de cuentas por email verificado (RF-04, D-34); 70 pruebas. La pantalla de consentimiento queda en modo Prueba.
- 2026-11-10 · Rama `fix/reintento-base-datos`: la preparación de la base de datos se reintenta si falla la conexión con Turso al arrancar, en lugar de dejar la instancia sin base de datos (D-33).
- 2026-11-09 · Rama `feat/tarjeta-unica`: la vista previa de «Mi perfil», los resultados del buscador y el ejemplo del acceso usan la misma tarjeta, con fotos, descripción, especialidades y contacto (D-32).
- 2026-11-09 · Rama `feat/controles-formulario`: desplegables y sugerencias en un menú verde propio, casillas personalizadas y confirmaciones de borrado en el sitio, sin ventanas del navegador (D-31).
- 2026-11-09 · Rama `feat/buscador`: buscador público en `/` con filtros en la URL, ficha pública, RN-01 en SQL y estado de publicación en «Mi perfil» (RF-16 a RF-21; D-28 a D-30); el acceso pasa a `/acceso.html`; 64 pruebas.
- 2026-11-09 · Rama `feat/servicios`: servicios con seis tipos de precio, importes en céntimos y confirmación al quitar sectores (RF-14, RF-15, RN-03, RN-06; D-25 a D-27); 55 pruebas.
- 2026-11-06 · Logo y fotos de trabajos opcionales en el perfil (RF-23, D-24); 44 pruebas.
- 2026-11-06 · Rediseño visual en verde pino (D-23): estilos en `cliente/css/`, JavaScript de cada página en su archivo, ficha de ejemplo en el acceso y vista previa con progreso en «Mi perfil».
- 2026-11-06 · Rama `feat/perfil-profesional`: perfil del profesional con sectores, especialidades y zona de actuación; página «Mi perfil»; 38 pruebas.
- 2026-11-06 · Rama `feat/catalogos`: sectores (RF-17, RF-22, RN-05) y catálogo de 145 ciudades con autocompletado; 28 pruebas.
- 2026-11-06 · Rama `feat/estado-usuarios`: estado de usuario, rol `profesional`, RF-08, RF-09, RN-08, RN-09 y RN-11; el registro deja de aceptar el rol desde el cliente; 19 pruebas.
- 2026-11-05 · Rama `chore/cierre-pendientes-sprint1`: se elimina el secreto JWT de respaldo (RNF-02), se documentan la URL pública (RNF-05) y el despliegue continuo (PRO-03) y se corrige la documentación.
- 2026-11-05 · `32b25cc` · persistencia en Turso con `@libsql/client` (RNF-09), rama `feat/persistencia-produccion`.
- 2026-11-04 · `fbdf975` · merge de `#16`: confirmación de cuenta por correo con la API de Brevo (RF-02).
- 2026-11-04 · `cfbd497` · merge de `#15`: se revierte la variante 3 (`0838925`).
- 2026-10-28 · Se comprobó `main` limpio y se creó la rama `docs/okf-sprint1`.
- 2026-10-28 · `npm test -- --runInBand` no se pudo ejecutar porque `jest` no está disponible en el entorno.
- 2026-10-28 · `gh` no está disponible; PR y ejecuciones del CI quedan por verificar en GitHub.
- 2026-10-15 · `be30ddd` · merge de `#9`, según el mensaje del commit.
- 2026-10-15 · `b9b724c` · solución de un problema en `ci.yml`.
- 2026-10-15 · `c2b7fea` · variante 3 implementada.
- 2026-10-13 · `b39f314` · merge de `#7`, según el mensaje del commit.
- 2026-10-13 · `8718f29` · panel de administración y creación automática del administrador.
- 2026-10-13 · `4d922d9` · merge de `#6`, según el mensaje del commit.
- 2026-10-13 · `18d0e10` · exclusión de `.env` del repositorio.
- 2026-10-08 · `44c2169` · merge de `#5`, según el mensaje del commit.
- 2026-10-08 · `70040d6` · estilo y README.
- 2026-10-08 · `7be249f` · merge de `#4`, según el mensaje del commit.
- 2026-10-08 · `f7443e8` · SQLite, variables de entorno, RBAC y logs.
- 2026-10-07 · `6d437fa` · merge de `#3`, según el mensaje del commit.
- 2026-10-07 · `1e8f9e2` · interfaz, autenticación JWT y manejo de errores.
- 2026-10-07 · `cca6c12` · merge de `#2`, según el mensaje del commit.
- 2026-10-07 · `a644922` · lógica en memoria, API Express y workflow CI.
- 2026-10-01 · `fb25650` · merge de `#1`, según el mensaje del commit.
- 2026-10-01 · `e23e4cb` · README.
- 2026-09-30 · `81cafd1` · commit inicial.
