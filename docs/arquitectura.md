---
type: Arquitectura
title: Arquitectura de la aplicación
description: Capas comprobadas del backend y frontend, su frontera HTTP y el despliegue.
timestamp: 2026-11-06
---

## Backend

- **API:** [servidor/api.js](../servidor/api.js). Express sirve los archivos estáticos, valida la autenticación y aplica el rol. También es el punto de composición: comprueba que existe `JWT_SECRET` (si no, no arranca), crea los adaptadores de correo y de Google y los inyecta en la lógica con `logica.configurarCorreo(...)` y `logica.configurarGoogle(...)`. También gestiona la cookie `state` del acceso con Google (D-34).
- **Lógica:** [servidor/logica.js](../servidor/logica.js). Registro con el tipo de cuenta elegido, `cliente` o `profesional` (D-37; cuenta pendiente + token de confirmación de 24 h; reactiva cuentas eliminadas y renueva el enlace de las pendientes caducadas, D-36), confirmación de cuenta, inicio de sesión (solo cuentas activas), comprobación de sesión contra la base de datos, estado de usuario, eliminación lógica con sus permisos, bcrypt, JWT y alta automática del administrador.
- **Datos:** [servidor/datos.js](../servidor/datos.js). Acceso asíncrono a SQLite con `@libsql/client`. Al arrancar prepara la base con reintentos (D-33). Elige la base según el entorno: Turso si existe `TURSO_DATABASE_URL`, el archivo `servidor/database.sqlite` (o `DB_PATH`) si no, y una base en memoria en las pruebas (`NODE_ENV=test`). Al arrancar aplica las migraciones: añade `token_confirmacion` y `token_expira`, convierte la columna booleana `confirmado` en `estado` (`pendiente`, `activo` o `eliminado`) y renombra el rol `usuario` a `profesional`. También crea las tablas `sectores` y `ciudades` y las rellena con los datos de [servidor/catalogos.js](../servidor/catalogos.js): los sectores solo si la tabla está vacía (para no deshacer los cambios del administrador) y las ciudades con `INSERT OR IGNORE`.
- **Perfil:** tablas `perfiles` (uno por usuario), `perfil_sectores` (con la especialidad) y `perfil_ciudades`. `PUT /api/perfil` valida todo antes de escribir y sustituye las listas completas.
- **Perfil del cliente:** tabla `clientes` (una fila por usuario, con nombre, teléfono y ciudad). `GET` y `PUT /api/cliente` devuelven también `completo` y `faltan`, que calcula la lógica. No se publica en el buscador ni en las fichas.
- **Límite de registros:** 5 por hora y conexión en `POST /api/usuarios/registro`, con los intentos en la tabla `intentos_registro`. `api.js` lo comprueba antes de leer el cuerpo y confía en un solo proxy (`trust proxy` a 1); la regla está en la lógica (D-38).
- **Solicitudes de servicio:** tablas `solicitudes` (con una copia del servicio), `solicitud_fotos` y `solicitud_historial`. `GET /api/servicios/:id/solicitud` prepara el formulario, `POST /api/solicitudes` crea la solicitud con sus fotos en base64 y `GET /api/solicitudes/:id/fotos/:fotoId` sirve cada foto solo a los dos participantes (D-39).
- **Servicios:** tabla `servicios` asociada al perfil y a uno de sus sectores, con el tipo de precio, el importe y el precio de la visita en céntimos (D-25), la unidad y el IVA. `GET /api/perfil` devuelve los servicios con los importes ya en euros.
- **Imágenes:** tabla `imagenes` (logo o foto de trabajo, tipo MIME y contenido en un `BLOB`) asociada al usuario. El formato se comprueba por los primeros bytes del archivo, no por la cabecera que envía el cliente.
- **Buscador:** una consulta SQL une perfiles, usuarios, ciudades, servicios y sectores activos, aplica RN-01 y los filtros, agrupa por perfil con `MIN(importe)` para ordenar por precio y pagina con `LIMIT`/`OFFSET`. Los detalles de los 20 resultados se leen con cuatro consultas `IN (...)`, no una por resultado. La lógica elige entre esos servicios el precio de referencia, `{ importe, tipoPrecio, unidad }`: el más barato con importe y, en empate, el primero. La tarjeta lo pinta como «desde 25 €/hora» con `Precio.importeConUnidad` (#40).
- **Utilidades:** [servidor/normalizar.js](../servidor/normalizar.js) quita mayúsculas, tildes y espacios repetidos; lo usan los sectores (RN-05) y la búsqueda de ciudades.
- **Correo:** [servidor/correo.js](../servidor/correo.js). Adaptador de la API HTTP de Brevo (`POST https://api.brevo.com/v3/smtp/email`). Se usa HTTP en lugar de SMTP porque algunos proveedores cloud con capa gratuita bloquean los puertos SMTP salientes. En las pruebas se sustituye por un adaptador falso.
- **Google:** [servidor/google.js](../servidor/google.js). Adaptador de OAuth 2.0 (RF-04): construye la URL de `accounts.google.com` y cambia el código de autorización por la identidad (`googleId`, email y si está verificado) en `oauth2.googleapis.com/token`. Si faltan `GOOGLE_CLIENT_ID` o `GOOGLE_CLIENT_SECRET` devuelve `null` y el acceso con Google queda desactivado sin afectar al resto. En las pruebas se sustituye por un adaptador falso.

## Frontend

- **Páginas públicas:** [cliente/index.html](../cliente/index.html) (buscador, `/`) y [cliente/ficha.html](../cliente/ficha.html) (ficha de un profesional).
- **Páginas con sesión:** [cliente/acceso.html](../cliente/acceso.html) (inicio de sesión de todos y registro de clientes y profesionales), [cliente/dashboard.html](../cliente/dashboard.html) («Mi perfil» del profesional), [cliente/cliente.html](../cliente/cliente.html) («Mi perfil» del cliente), [cliente/solicitar.html](../cliente/solicitar.html) (pedir un servicio) y [cliente/admin.html](../cliente/admin.html).
- **Estilos** en [cliente/css/](../cliente/css/): `base.css` común, `ficha.css` (la ficha del profesional, reutilizada en la vista previa, los resultados y la ficha de ejemplo) y una hoja por página.
- **Comunicación:** [cliente/rest.js](../cliente/rest.js) es el único archivo del cliente que habla con el servidor (`fetch` contra `/api/...`) y el único que guarda la sesión (`jwt_token` y `rol` en `localStorage`, y la cabecera `Authorization`). Expone el objeto `Rest`: `publico` y `conSesion` para las peticiones JSON, `subirImagen` para el logo y las fotos, `sesion` para leer, guardar y cerrar la sesión, y `alCaducarSesion` para que cada pantalla decida qué hacer ante un 401. No toca la pantalla: devuelve datos o lanza un `Error` con el mensaje del servidor, su `status` y sus `datos`. `test/arquitectura.test.js` comprueba que ningún otro archivo de `cliente/` usa `fetch`.
- **Presentación:** un archivo por página (`acceso.js`, `buscador.js`, `ficha.js`, `perfil.js`, `cliente.js`, `solicitar.js`, `admin.js`) y cinco compartidos: `precio.js` (formato de precios), `publico.js` (`rutaPanel`, el único sitio que decide el panel de cada rol, `destinoTrasEntrar`, botón de acceso de la barra, enlaces de contacto, logo o iniciales y la tarjeta del profesional, D-32), `campos.js` (autocompletado de ciudades y teléfono con prefijo, para los dos perfiles), `imagenes.js` (reduce las fotos antes de enviarlas) e `interfaz.js` (desplegables propios y confirmaciones en el sitio, con su hoja `css/interfaz.css`; D-31). Todos llaman a `Rest` y pintan el texto con `textContent`, nunca como HTML. Cada página carga `rest.js` antes que los scripts que lo usan.

## Frontera exacta

El navegador cruza la frontera mediante peticiones HTTP a `/api/...`. [servidor/api.js](../servidor/api.js) transforma la petición en una llamada a [servidor/logica.js](../servidor/logica.js); la lógica solicita la persistencia a [servidor/datos.js](../servidor/datos.js) y el envío de correo al adaptador inyectado.

## Endpoints

| Método | Ruta | Quién puede |
|---|---|---|
| POST | `/api/usuarios/registro` | Cualquiera (cuerpo: `email`, `password` y `rol`, que solo puede ser `cliente` o `profesional`) |
| POST | `/api/usuarios/login` | Cualquier cliente (solo cuentas confirmadas) |
| GET | `/api/usuarios/confirmar?token=...` | Cualquier cliente con un token válido; redirige a `/acceso.html?confirmacion=...` |
| GET | `/api/oauth/google?rol=cliente\|profesional` | Cualquiera; redirige a Google (RF-04). El rol viaja en el `state` (D-37) |
| GET | `/api/oauth/google/retorno?code=&state=` | Vuelta desde Google; redirige a `/acceso.html#google=<token>` o a `/acceso.html?google=error&motivo=...` |
| GET | `/api/usuarios/me` | Usuario con sesión válida |
| GET | `/api/usuarios` | Administrador con sesión válida |
| GET | `/api/usuarios/:id/activo` | Administrador con sesión válida |
| DELETE | `/api/usuarios/me` | Usuario con sesión válida (su propia cuenta) |
| DELETE | `/api/usuarios/:id` | Usuario con sesión válida; la lógica aplica RN-09 (403 si no tiene permiso) |
| GET | `/api/sectores` | Cualquier cliente (solo sectores activos) |
| GET | `/api/sectores/todos` | Administrador con sesión válida |
| POST | `/api/sectores` | Administrador con sesión válida |
| PATCH | `/api/sectores/:id` | Administrador con sesión válida (cuerpo: `nombre` y/o `activo`) |
| GET | `/api/ciudades?q=texto` | Cualquier cliente (máximo 10 resultados; mínimo 2 letras) |
| GET | `/api/profesionales?ciudad=&sector=&tipo=&max=&orden=&pagina=` | Cualquier cliente; solo perfiles publicados (RN-01) |
| GET | `/api/profesionales/:id` | Cualquier cliente; 404 si el perfil no está publicado |
| GET | `/api/perfil` | Profesional con sesión válida (su propio perfil) |
| PUT | `/api/perfil` | Profesional con sesión válida; sustituye el perfil completo (datos, sectores y ciudades) |
| GET / PUT | `/api/cliente` | Cliente con sesión válida (sus propios datos; 403 para los demás roles) |
| GET | `/api/servicios/:id/solicitud` | Cliente con sesión válida; 404 si el servicio no está publicado |
| POST | `/api/solicitudes` | Cliente con sesión válida y perfil completo; 5 al día (D-39) |
| GET | `/api/solicitudes/:id/fotos/:fotoId` | Solo el cliente y el profesional de esa solicitud; 404 para los demás |
| POST | `/api/perfil/servicios` | Profesional con sesión válida y perfil guardado |
| PUT / DELETE | `/api/perfil/servicios/:id` | Profesional con sesión válida, solo sus servicios (RN-02) |
| PUT / DELETE | `/api/perfil/logo` | Profesional con sesión válida (cuerpo: la imagen, `Content-Type: image/*`) |
| POST | `/api/perfil/fotos` | Profesional con sesión válida (cuerpo: la imagen; máximo 8) |
| DELETE | `/api/perfil/fotos/:id` | Profesional con sesión válida, solo sus fotos (RN-02) |
| GET | `/api/imagenes/:id` | Cualquier cliente; solo imágenes de cuentas activas (RN-08) |

Una sesión es válida si el token JWT es correcto **y** la cuenta sigue activa en la base de datos; el rol se lee de la base de datos, no del token. Al crear una cuenta, con correo o con Google, se elige el rol, y la lógica solo admite `cliente` y `profesional` (D-37). Las rutas de `/api/perfil` responden 403 a un cliente.

## Despliegue

- **Servicio:** Google Cloud Run, región `europe-southwest1`, compilado desde el repositorio en cada cambio de `main`.
- **Base de datos:** Turso (libSQL), fuera del contenedor, porque el sistema de archivos de Cloud Run es efímero.
- **Secretos:** Secret Manager, montados como variables de entorno del servicio.

## Variables de entorno

`PORT`, `DB_PATH`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `JWT_SECRET` (obligatoria), `ADMIN_PASSWORD`, `BREVO_API_KEY`, `MAIL_FROM`, `MAIL_FROM_NAME`, `APP_URL` (ver `.env.example`).
