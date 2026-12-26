const { createClient } = require('@libsql/client');
const path = require('path');
require('dotenv').config();
const { normalizar } = require('./normalizar');
const { SECTORES_INICIALES, CIUDADES } = require('./catalogos');

// Elige la base de datos según el entorno:
// - Producción (Cloud Run) y local con Turso: TURSO_DATABASE_URL + TURSO_AUTH_TOKEN.
// - Sin Turso: archivo SQLite local (DB_PATH o servidor/database.sqlite).
// - Pruebas (Jest pone NODE_ENV=test): base en memoria. Nunca se usa Turso en
//   las pruebas, porque limpiar() borraría los usuarios reales.
function configuracion() {
  if (process.env.NODE_ENV === 'test') {
    return { url: ':memory:' };
  }
  if (process.env.TURSO_DATABASE_URL) {
    return {
      url: process.env.TURSO_DATABASE_URL,
      authToken: process.env.TURSO_AUTH_TOKEN
    };
  }
  const ruta = process.env.DB_PATH || path.join(__dirname, 'database.sqlite');
  // Ruta relativa con '/' para que la URL no dependa de espacios o tildes de la carpeta
  const relativa = path.relative(process.cwd(), ruta).split(path.sep).join('/');
  return { url: `file:${relativa}` };
}

const config = configuracion();
const db = createClient(config);
console.log(`[datos] Base de datos: ${config.url.startsWith('libsql') ? 'Turso' : config.url}`);

// Crea la tabla y aplica las migraciones antes de la primera consulta
async function inicializar() {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS usuarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      rol TEXT DEFAULT 'profesional',
      estado TEXT NOT NULL DEFAULT 'pendiente',
      token_confirmacion TEXT,
      token_expira INTEGER
    )
  `);

  // Migración para bases creadas antes de la confirmación por correo:
  // si la columna ya existe, SQLite devuelve error y simplemente lo ignoramos.
  const migraciones = [
    'ALTER TABLE usuarios ADD COLUMN token_confirmacion TEXT',
    'ALTER TABLE usuarios ADD COLUMN token_expira INTEGER',
    // RF-04: identificador de la cuenta de Google vinculada (D-34)
    'ALTER TABLE usuarios ADD COLUMN google_id TEXT'
  ];
  for (const sql of migraciones) {
    try {
      await db.execute(sql);
    } catch (err) {
      // columna ya existente
    }
  }

  // Migración del Sprint 2: la columna booleana `confirmado` pasa a ser `estado`.
  // Solo se ejecuta una vez: si `estado` ya existe, el ALTER falla y no se toca nada.
  let estadoNuevo = false;
  try {
    await db.execute("ALTER TABLE usuarios ADD COLUMN estado TEXT NOT NULL DEFAULT 'pendiente'");
    estadoNuevo = true;
  } catch (err) {
    // la columna estado ya existe
  }
  if (estadoNuevo) {
    await db.execute("UPDATE usuarios SET estado = CASE WHEN confirmado = 1 THEN 'activo' ELSE 'pendiente' END");
    console.log('[datos] Migración: columna confirmado convertida en estado');
  }

  // Una cuenta de Google solo puede estar vinculada a un usuario (SQLite admite varios NULL)
  await db.execute('CREATE UNIQUE INDEX IF NOT EXISTS usuarios_google_id ON usuarios (google_id)');

  // El rol `usuario` del Sprint 1 se llama `profesional` desde el Sprint 2
  await db.execute("UPDATE usuarios SET rol = 'profesional' WHERE rol = 'usuario'");

  // --- Catálogos (Sprint 2) ---
  // nombre_normalizado guarda el nombre sin mayúsculas ni tildes: el índice UNIQUE aplica RN-05
  await db.execute(`
    CREATE TABLE IF NOT EXISTS sectores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      nombre_normalizado TEXT NOT NULL UNIQUE,
      activo INTEGER NOT NULL DEFAULT 1
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS ciudades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      provincia TEXT NOT NULL,
      nombre_normalizado TEXT NOT NULL,
      UNIQUE (nombre, provincia)
    )
  `);

  // --- Perfil del profesional (Sprint 2) ---
  // Un perfil por usuario; sectores (con especialidad) y ciudades en tablas de unión
  await db.execute(`
    CREATE TABLE IF NOT EXISTS perfiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario_id INTEGER NOT NULL UNIQUE REFERENCES usuarios(id),
      nombre_comercial TEXT NOT NULL,
      descripcion TEXT,
      telefono TEXT,
      email_contacto TEXT,
      web TEXT,
      whatsapp TEXT,
      actualizado INTEGER NOT NULL
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS perfil_sectores (
      perfil_id INTEGER NOT NULL REFERENCES perfiles(id),
      sector_id INTEGER NOT NULL REFERENCES sectores(id),
      especialidad TEXT NOT NULL,
      PRIMARY KEY (perfil_id, sector_id)
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS perfil_ciudades (
      perfil_id INTEGER NOT NULL REFERENCES perfiles(id),
      ciudad_id INTEGER NOT NULL REFERENCES ciudades(id),
      PRIMARY KEY (perfil_id, ciudad_id)
    )
  `);

  // Servicios del profesional (RF-14). Los importes se guardan en céntimos para no arrastrar
  // errores de redondeo de los decimales (D-25). tipo_precio admite los cinco tipos de la
  // especificación más el presupuesto cerrado (D-26)
  await db.execute(`
    CREATE TABLE IF NOT EXISTS servicios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      perfil_id INTEGER NOT NULL REFERENCES perfiles(id),
      sector_id INTEGER NOT NULL REFERENCES sectores(id),
      titulo TEXT NOT NULL,
      descripcion TEXT,
      tipo_precio TEXT NOT NULL CHECK (tipo_precio IN ('fijo', 'hora', 'unidad', 'desde', 'consultar', 'presupuesto')),
      importe_centimos INTEGER,
      unidad TEXT,
      iva_incluido INTEGER,
      presupuesto_gratis INTEGER,
      visita_centimos INTEGER,
      actualizado INTEGER NOT NULL
    )
  `);

  // Imágenes del profesional: logo (como mucho uno) y fotos de sus trabajos.
  // Se guardan en la base de datos porque el disco de Cloud Run se borra en cada despliegue (D-24)
  await db.execute(`
    CREATE TABLE IF NOT EXISTS imagenes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
      tipo TEXT NOT NULL CHECK (tipo IN ('logo', 'trabajo')),
      mime TEXT NOT NULL,
      datos BLOB NOT NULL,
      creada INTEGER NOT NULL
    )
  `);

  // Perfil del cliente. Es privado: no sale en el buscador ni en las fichas
  await db.execute(`
    CREATE TABLE IF NOT EXISTS clientes (
      usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id),
      nombre TEXT NOT NULL,
      telefono TEXT NOT NULL,
      ciudad_id INTEGER NOT NULL REFERENCES ciudades(id),
      actualizado INTEGER NOT NULL
    )
  `);

  // Intentos de registro de la última hora, para el límite por conexión. Van en la base y no en
  // memoria para que el límite sea el mismo en todas las instancias de Cloud Run
  await db.execute(`
    CREATE TABLE IF NOT EXISTS intentos_registro (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ip TEXT NOT NULL,
      momento INTEGER NOT NULL
    )
  `);
  await db.execute('CREATE INDEX IF NOT EXISTS intentos_registro_ip ON intentos_registro (ip, momento)');

  // Solicitudes de servicio. Guardan una copia del servicio tal como era al pedirlo, y por eso
  // servicio_id no es clave foránea: el profesional puede borrar el servicio después
  await db.execute(`
    CREATE TABLE IF NOT EXISTS solicitudes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cliente_id INTEGER NOT NULL REFERENCES usuarios(id),
      profesional_id INTEGER NOT NULL REFERENCES usuarios(id),
      servicio_id INTEGER NOT NULL,
      ciudad_id INTEGER NOT NULL REFERENCES ciudades(id),
      estado TEXT NOT NULL,
      descripcion TEXT NOT NULL,
      direccion TEXT NOT NULL,
      dia TEXT NOT NULL,
      creada INTEGER NOT NULL,
      actualizada INTEGER NOT NULL,
      servicio_titulo TEXT NOT NULL,
      tipo_precio TEXT NOT NULL,
      importe_centimos INTEGER,
      unidad TEXT,
      iva_incluido INTEGER,
      presupuesto_gratis INTEGER,
      visita_centimos INTEGER
    )
  `);
  await db.execute('CREATE INDEX IF NOT EXISTS solicitudes_cliente_dia ON solicitudes (cliente_id, dia)');
  await db.execute(`
    CREATE TABLE IF NOT EXISTS solicitud_fotos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      solicitud_id INTEGER NOT NULL REFERENCES solicitudes(id),
      mime TEXT NOT NULL,
      datos BLOB NOT NULL
    )
  `);
  await db.execute('CREATE INDEX IF NOT EXISTS solicitud_fotos_solicitud ON solicitud_fotos (solicitud_id)');
  await db.execute(`
    CREATE TABLE IF NOT EXISTS solicitud_historial (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      solicitud_id INTEGER NOT NULL REFERENCES solicitudes(id),
      estado TEXT NOT NULL,
      usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
      momento INTEGER NOT NULL
    )
  `);
  await db.execute('CREATE INDEX IF NOT EXISTS solicitud_historial_solicitud ON solicitud_historial (solicitud_id)');

  // Los sectores iniciales solo se cargan si la tabla está vacía, para respetar los cambios del administrador
  const { rows } = await db.execute('SELECT COUNT(*) AS total FROM sectores');
  if (Number(rows[0][0]) === 0) {
    await insertarVarios('sectores', ['nombre', 'nombre_normalizado'],
      SECTORES_INICIALES.map((nombre) => [nombre, normalizar(nombre)]));
  }

  // Las ciudades se insertan siempre con OR IGNORE: añadir una ciudad al catálogo solo requiere desplegar
  await insertarVarios('ciudades', ['nombre', 'provincia', 'nombre_normalizado'],
    CIUDADES.map(([nombre, provincia]) => [nombre, provincia, normalizar(nombre)]), 'INSERT OR IGNORE');
}

// Inserta muchas filas en una sola sentencia (una sola petición a Turso)
async function insertarVarios(tabla, columnas, filas, verbo = 'INSERT') {
  if (filas.length === 0) return;
  const huecos = `(${columnas.map(() => '?').join(', ')})`;
  await db.execute({
    sql: `${verbo} INTO ${tabla} (${columnas.join(', ')}) VALUES ${filas.map(() => huecos).join(', ')}`,
    args: filas.flat()
  });
}

// Preparación de la base (tablas, migraciones y catálogos), con reintentos (D-33).
// Si falla, por ejemplo por un corte de red al arrancar la instancia de Cloud Run, no se da por
// perdida: se reintenta con esperas crecientes y, si aun así falla, la siguiente consulta vuelve a
// intentarlo. Antes se intentaba una sola vez y el fallo dejaba la instancia sin base de datos.
const REINTENTOS_PREPARACION = 4;
let preparacion = null;

const esperar = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

async function inicializarConReintentos() {
  for (let intento = 1; ; intento++) {
    try {
      await inicializar();
      if (intento > 1) console.log(`[datos] Base de datos preparada al intento ${intento}`);
      return;
    } catch (err) {
      if (intento >= REINTENTOS_PREPARACION) throw err;
      console.error(`[datos] Intento ${intento} de preparar la base de datos fallido (${err.message}); se reintenta`);
      await esperar(500 * 2 ** (intento - 1)); // 0,5 s, 1 s y 2 s
    }
  }
}

// Promesa de la preparación en curso o terminada; si falla del todo, se olvida para reintentarla
function baseLista() {
  if (!preparacion) {
    preparacion = inicializarConReintentos().catch((err) => {
      preparacion = null;
      console.error('[datos] No se pudo inicializar la base de datos:', err.message);
      throw err;
    });
  }
  return preparacion;
}
baseLista().catch(() => {}); // se empieza a preparar al arrancar; el error ya queda en el log

// Ejecuta una consulta esperando a que la base esté preparada
async function consultar(sql, args = []) {
  await baseLista();
  return db.execute({ sql, args });
}

// Convierte las filas de libSQL en objetos planos { columna: valor }
function aObjetos(resultado) {
  return resultado.rows.map((fila) =>
    Object.fromEntries(resultado.columns.map((columna, i) => [columna, fila[i]]))
  );
}

// Columnas que se devuelven de un usuario (la columna antigua `confirmado`, si existe, se ignora)
const COLUMNAS = 'id, email, password, rol, estado, token_confirmacion, token_expira, google_id';

function aSector(fila) {
  if (!fila) return null;
  return { id: fila.id, nombre: fila.nombre, activo: Boolean(fila.activo) };
}

// RN-01: un perfil está publicado si su usuario está activo y tiene nombre comercial, algún dato de
// contacto, al menos una ciudad y al menos un servicio en un sector activo (lo que implica tener sector,
// porque RN-03 obliga a que el sector del servicio sea del perfil). Se usa con los alias p (perfiles)
// y u (usuarios). Es la única definición de la regla: la comparten el buscador y la ficha pública.
const PERFIL_PUBLICADO = `
  u.estado = 'activo'
  AND p.nombre_comercial <> ''
  AND (p.telefono IS NOT NULL OR p.email_contacto IS NOT NULL OR p.web IS NOT NULL OR p.whatsapp IS NOT NULL)
  AND EXISTS (SELECT 1 FROM perfil_ciudades pcx WHERE pcx.perfil_id = p.id)
  AND EXISTS (SELECT 1 FROM servicios svx JOIN sectores sx ON sx.id = svx.sector_id AND sx.activo = 1
              WHERE svx.perfil_id = p.id)
`;

// Filtros de servicio del buscador, como condición SQL sobre el alias sv y sus argumentos
function filtrosDeServicio({ sectorId, tipoPrecio, maxCentimos }) {
  const condiciones = [];
  const args = [];
  if (sectorId) {
    condiciones.push('sv.sector_id = ?');
    args.push(sectorId);
  }
  if (tipoPrecio) {
    condiciones.push('sv.tipo_precio = ?');
    args.push(tipoPrecio);
  }
  if (maxCentimos) {
    // Con importe máximo solo cuentan los servicios que tienen importe y no lo superan
    condiciones.push('sv.importe_centimos IS NOT NULL AND sv.importe_centimos <= ?');
    args.push(maxCentimos);
  }
  return { sql: condiciones.length ? `AND ${condiciones.join(' AND ')}` : '', args };
}

// Órdenes permitidos (RF-20). Los perfiles sin precio de referencia van al final al ordenar por precio
const ORDENES = {
  'precio-asc': 'referencia IS NULL, referencia ASC, actualizado DESC, p.id',
  'precio-desc': 'referencia IS NULL, referencia DESC, actualizado DESC, p.id',
  recientes: 'actualizado DESC, p.id'
};

// «?, ?, ?» para una lista de valores en una consulta IN (...)
const huecos = (lista) => lista.map(() => '?').join(', ');

async function buscarUno(sql, args) {
  const resultado = await consultar(sql, args);
  return aObjetos(resultado)[0] || null;
}

// Lo que se borra de una cuenta al reactivarla desde cero (D-17): tabla y filtro, con un único «?»
// para el id del usuario. El orden respeta las claves ajenas
const DEL_PERFIL = 'perfil_id IN (SELECT id FROM perfiles WHERE usuario_id = ?)';
const BORRADOS_AL_REACTIVAR = [
  ['servicios', DEL_PERFIL],
  ['perfil_sectores', DEL_PERFIL],
  ['perfil_ciudades', DEL_PERFIL],
  ['perfiles', 'usuario_id = ?'],
  ['imagenes', 'usuario_id = ?'],
  ['clientes', 'usuario_id = ?']
];

module.exports = {
  guardar: async (usuario) => {
    const resultado = await consultar(
      'INSERT INTO usuarios (email, password, rol, estado, token_confirmacion, token_expira, google_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        usuario.email,
        usuario.password,
        usuario.rol || 'profesional',
        usuario.estado || 'pendiente',
        usuario.tokenConfirmacion || null,
        usuario.tokenExpira || null,
        usuario.googleId || null
      ]
    );
    return {
      id: Number(resultado.lastInsertRowid),
      email: usuario.email,
      rol: usuario.rol || 'profesional',
      estado: usuario.estado || 'pendiente'
    };
  },

  buscarPorId: async (id) => {
    return buscarUno(`SELECT ${COLUMNAS} FROM usuarios WHERE id = ?`, [id]);
  },

  // COLLATE NOCASE: así también se encuentran las cuentas antiguas guardadas con mayúsculas (#33)
  buscarPorEmail: async (email) => {
    return buscarUno(`SELECT ${COLUMNAS} FROM usuarios WHERE email = ? COLLATE NOCASE`, [email]);
  },

  buscarPorGoogleId: async (googleId) => {
    return buscarUno(`SELECT ${COLUMNAS} FROM usuarios WHERE google_id = ?`, [googleId]);
  },

  // RF-04: vincula la cuenta de Google y la deja activa (Google ya ha verificado el correo).
  // Un solo UPDATE: si la fila está pendiente en el momento de escribir, toma el rol pedido y su
  // contraseña se sustituye por passwordSiNoActiva; si está activa, conserva la contraseña y solo se
  // vincula si su rol es ese (D-37); si está eliminada no se toca. Así no depende de una lectura
  // previa. Devuelve true si vinculó.
  vincularGoogle: async (id, googleId, passwordSiNoActiva, rol) => {
    const resultado = await consultar(
      "UPDATE usuarios SET google_id = ?, rol = ?, password = CASE WHEN estado = 'activo' THEN password ELSE ? END, estado = 'activo', token_confirmacion = NULL, token_expira = NULL WHERE id = ? AND estado <> 'eliminado' AND (estado <> 'activo' OR rol = ?)",
      [googleId, rol, passwordSiNoActiva, id, rol]
    );
    return resultado.rowsAffected > 0;
  },

  buscarPorTokenConfirmacion: async (token) => {
    return buscarUno(`SELECT ${COLUMNAS} FROM usuarios WHERE token_confirmacion = ?`, [token]);
  },

  // Marca la cuenta como activa y anula el token para que no se pueda reutilizar. Solo si sigue
  // pendiente con ese enlace. Devuelve true si la activó.
  confirmar: async (id, tokenEsperado) => {
    const resultado = await consultar(
      "UPDATE usuarios SET estado = 'activo', token_confirmacion = NULL, token_expira = NULL WHERE id = ? AND estado = 'pendiente' AND token_confirmacion = ?",
      [id, tokenEsperado]
    );
    return resultado.rowsAffected > 0;
  },

  // Borrado lógico (RN-08): la fila se conserva, pero la cuenta deja de poder usarse
  marcarEliminado: async (id) => {
    await consultar(
      "UPDATE usuarios SET estado = 'eliminado', token_confirmacion = NULL, token_expira = NULL WHERE id = ?",
      [id]
    );
  },

  // Vuelta atrás de una reactivación cuyo correo no salió: solo si sigue pendiente con el enlace
  // que se puso al reactivarla. Devuelve true si la dejó eliminada.
  volverAEliminado: async (id, tokenEsperado) => {
    const resultado = await consultar(
      "UPDATE usuarios SET estado = 'eliminado', token_confirmacion = NULL, token_expira = NULL WHERE id = ? AND estado = 'pendiente' AND token_confirmacion = ?",
      [id, tokenEsperado]
    );
    return resultado.rowsAffected > 0;
  },

  // Reactivación de una cuenta eliminada (RN-11): misma fila, datos nuevos y pendiente de confirmar.
  // También sirve para renovar una cuenta pendiente con el enlace caducado.
  // Con usuario.borrarDatosAnteriores borra además su perfil y sus imágenes.
  // Todo va en una transacción: si falla una sentencia, no cambia nada. Cada sentencia solo actúa si
  // la fila conserva el estado y el enlace que se leyeron en «anterior» (IS compara también los
  // NULL), y el UPDATE va el último porque cambia esa condición. Devuelve true si escribió.
  reactivar: async (id, usuario, anterior) => {
    const sinCambios = 'id = ? AND estado = ? AND token_confirmacion IS ?';
    const leido = [id, anterior.estado, anterior.token_confirmacion];
    const borrados = usuario.borrarDatosAnteriores ? BORRADOS_AL_REACTIVAR : [];
    await baseLista();
    const resultados = await db.batch([
      ...borrados.map(([tabla, filtro]) => ({
        sql: `DELETE FROM ${tabla} WHERE ${filtro} AND EXISTS (SELECT 1 FROM usuarios WHERE ${sinCambios})`,
        args: [id, ...leido]
      })),
      {
        sql: `UPDATE usuarios SET password = ?, rol = ?, estado = 'pendiente', token_confirmacion = ?, token_expira = ? WHERE ${sinCambios}`,
        args: [usuario.password, usuario.rol, usuario.tokenConfirmacion, usuario.tokenExpira, ...leido]
      }
    ], 'write');
    return resultados[resultados.length - 1].rowsAffected > 0;
  },

  // Vuelta atrás de la renovación de un enlace caducado: solo restaura si el enlace sigue siendo
  // el que se puso al renovar (nadie ha tocado la cuenta). Devuelve true si restauró.
  restaurarSiNoCambio: async (id, anterior, tokenEsperado) => {
    const resultado = await consultar(
      "UPDATE usuarios SET password = ?, rol = ?, estado = 'pendiente', token_confirmacion = ?, token_expira = ? WHERE id = ? AND token_confirmacion = ?",
      [anterior.password, anterior.rol, anterior.tokenConfirmacion, anterior.tokenExpira, id, tokenEsperado]
    );
    return resultado.rowsAffected > 0;
  },

  // Borrado físico: solo para deshacer un alta cuyo correo no se pudo enviar, y solo si sigue
  // pendiente con el enlace de ese alta. Devuelve true si la borró.
  eliminarPorEmail: async (email, tokenEsperado) => {
    const resultado = await consultar(
      "DELETE FROM usuarios WHERE email = ? COLLATE NOCASE AND estado = 'pendiente' AND token_confirmacion = ?",
      [email, tokenEsperado]
    );
    return resultado.rowsAffected > 0;
  },

  obtenerTodos: async () => {
    const resultado = await consultar('SELECT id, email, rol, estado FROM usuarios ORDER BY id');
    return aObjetos(resultado);
  },

  // --- Sectores ---

  listarSectores: async (soloActivos) => {
    const filtro = soloActivos ? 'WHERE activo = 1' : '';
    const resultado = await consultar(`SELECT id, nombre, activo FROM sectores ${filtro} ORDER BY nombre`);
    return aObjetos(resultado).map(aSector);
  },

  buscarSectorPorId: async (id) => {
    return aSector(await buscarUno('SELECT id, nombre, activo FROM sectores WHERE id = ?', [id]));
  },

  buscarSectorPorNombreNormalizado: async (normalizado) => {
    return aSector(await buscarUno('SELECT id, nombre, activo FROM sectores WHERE nombre_normalizado = ?', [normalizado]));
  },

  crearSector: async ({ nombre, normalizado }) => {
    const resultado = await consultar(
      'INSERT INTO sectores (nombre, nombre_normalizado) VALUES (?, ?)',
      [nombre, normalizado]
    );
    return { id: Number(resultado.lastInsertRowid), nombre, activo: true };
  },

  renombrarSector: async (id, { nombre, normalizado }) => {
    await consultar('UPDATE sectores SET nombre = ?, nombre_normalizado = ? WHERE id = ?', [nombre, normalizado, id]);
  },

  cambiarActivoSector: async (id, activo) => {
    await consultar('UPDATE sectores SET activo = ? WHERE id = ?', [activo ? 1 : 0, id]);
  },

  // --- Ciudades ---

  // Busca por nombre normalizado; primero las que empiezan por el texto, luego las que lo contienen
  buscarCiudades: async (textoNormalizado, limite) => {
    const escapado = textoNormalizado.replace(/[\\%_]/g, (c) => '\\' + c);
    const resultado = await consultar(
      `SELECT id, nombre, provincia FROM ciudades
       WHERE nombre_normalizado LIKE ? ESCAPE '\\'
       ORDER BY CASE WHEN nombre_normalizado LIKE ? ESCAPE '\\' THEN 0 ELSE 1 END, nombre
       LIMIT ?`,
      [`%${escapado}%`, `${escapado}%`, limite]
    );
    return aObjetos(resultado);
  },

  buscarCiudadPorId: async (id) => {
    return buscarUno('SELECT id, nombre, provincia FROM ciudades WHERE id = ?', [id]);
  },

  // --- Perfil del cliente ---

  buscarClientePorUsuario: async (usuarioId) => {
    return buscarUno(
      `SELECT cl.nombre, cl.telefono, c.id AS ciudad_id, c.nombre AS ciudad_nombre, c.provincia
       FROM clientes cl LEFT JOIN ciudades c ON c.id = cl.ciudad_id
       WHERE cl.usuario_id = ?`,
      [usuarioId]
    );
  },

  guardarCliente: async (usuarioId, cliente) => {
    await consultar(
      `INSERT INTO clientes (usuario_id, nombre, telefono, ciudad_id, actualizado)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (usuario_id) DO UPDATE SET
         nombre = excluded.nombre, telefono = excluded.telefono,
         ciudad_id = excluded.ciudad_id, actualizado = excluded.actualizado`,
      [usuarioId, cliente.nombre, cliente.telefono, cliente.ciudadId, Date.now()]
    );
  },

  // --- Perfil del profesional ---

  buscarPerfilPorUsuario: async (usuarioId) => {
    return buscarUno(
      `SELECT id, usuario_id, nombre_comercial, descripcion, telefono, email_contacto, web, whatsapp, actualizado
       FROM perfiles WHERE usuario_id = ?`,
      [usuarioId]
    );
  },

  // Crea el perfil o actualiza sus datos básicos; devuelve el id del perfil
  guardarPerfil: async (usuarioId, perfil) => {
    await consultar(
      `INSERT INTO perfiles (usuario_id, nombre_comercial, descripcion, telefono, email_contacto, web, whatsapp, actualizado)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (usuario_id) DO UPDATE SET
         nombre_comercial = excluded.nombre_comercial, descripcion = excluded.descripcion,
         telefono = excluded.telefono, email_contacto = excluded.email_contacto,
         web = excluded.web, whatsapp = excluded.whatsapp, actualizado = excluded.actualizado`,
      [usuarioId, perfil.nombreComercial, perfil.descripcion, perfil.telefono,
        perfil.emailContacto, perfil.web, perfil.whatsapp, Date.now()]
    );
    const { id } = await buscarUno('SELECT id FROM perfiles WHERE usuario_id = ?', [usuarioId]);
    return id;
  },

  sectoresDePerfil: async (perfilId) => {
    const resultado = await consultar(
      `SELECT s.id, s.nombre, s.activo, ps.especialidad
       FROM perfil_sectores ps JOIN sectores s ON s.id = ps.sector_id
       WHERE ps.perfil_id = ? ORDER BY s.nombre`,
      [perfilId]
    );
    return aObjetos(resultado).map((f) => ({ ...f, activo: Boolean(f.activo) }));
  },

  ciudadesDePerfil: async (perfilId) => {
    const resultado = await consultar(
      `SELECT c.id, c.nombre, c.provincia
       FROM perfil_ciudades pc JOIN ciudades c ON c.id = pc.ciudad_id
       WHERE pc.perfil_id = ? ORDER BY c.nombre`,
      [perfilId]
    );
    return aObjetos(resultado);
  },

  // Sustituye la lista completa de sectores del perfil: [{ sectorId, especialidad }]
  reemplazarSectoresPerfil: async (perfilId, sectores) => {
    await consultar('DELETE FROM perfil_sectores WHERE perfil_id = ?', [perfilId]);
    await insertarVarios('perfil_sectores', ['perfil_id', 'sector_id', 'especialidad'],
      sectores.map((s) => [perfilId, s.sectorId, s.especialidad]));
  },

  // Sustituye la lista completa de ciudades del perfil: [ciudadId]
  reemplazarCiudadesPerfil: async (perfilId, ciudadIds) => {
    await consultar('DELETE FROM perfil_ciudades WHERE perfil_id = ?', [perfilId]);
    await insertarVarios('perfil_ciudades', ['perfil_id', 'ciudad_id'],
      ciudadIds.map((id) => [perfilId, id]));
  },

  // --- Servicios ---

  serviciosDePerfil: async (perfilId) => {
    const resultado = await consultar(
      `SELECT sv.*, s.nombre AS sector_nombre, s.activo AS sector_activo
       FROM servicios sv JOIN sectores s ON s.id = sv.sector_id
       WHERE sv.perfil_id = ? ORDER BY sv.id`,
      [perfilId]
    );
    return aObjetos(resultado);
  },

  // Servicio junto con el usuario dueño del perfil (para comprobar RN-02)
  buscarServicio: async (id) => {
    return buscarUno(
      `SELECT sv.*, p.usuario_id FROM servicios sv JOIN perfiles p ON p.id = sv.perfil_id WHERE sv.id = ?`,
      [id]
    );
  },

  crearServicio: async (perfilId, s) => {
    const resultado = await consultar(
      `INSERT INTO servicios (perfil_id, sector_id, titulo, descripcion, tipo_precio, importe_centimos,
         unidad, iva_incluido, presupuesto_gratis, visita_centimos, actualizado)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [perfilId, s.sectorId, s.titulo, s.descripcion, s.tipoPrecio, s.importeCentimos,
        s.unidad, s.ivaIncluido, s.presupuestoGratis, s.visitaCentimos, Date.now()]
    );
    return Number(resultado.lastInsertRowid);
  },

  actualizarServicio: async (id, s) => {
    await consultar(
      `UPDATE servicios SET sector_id = ?, titulo = ?, descripcion = ?, tipo_precio = ?, importe_centimos = ?,
         unidad = ?, iva_incluido = ?, presupuesto_gratis = ?, visita_centimos = ?, actualizado = ?
       WHERE id = ?`,
      [s.sectorId, s.titulo, s.descripcion, s.tipoPrecio, s.importeCentimos,
        s.unidad, s.ivaIncluido, s.presupuestoGratis, s.visitaCentimos, Date.now(), id]
    );
  },

  borrarServicio: async (id) => {
    await consultar('DELETE FROM servicios WHERE id = ?', [id]);
  },

  // RN-03: al quitar sectores del perfil se borran sus servicios
  borrarServiciosDeSectores: async (perfilId, sectorIds) => {
    for (const sectorId of sectorIds) {
      await consultar('DELETE FROM servicios WHERE perfil_id = ? AND sector_id = ?', [perfilId, sectorId]);
    }
  },

  // --- Buscador y ficha pública (RF-18 a RF-21) ---

  // Una página de profesionales publicados que trabajan en la ciudad y tienen algún servicio que cumple
  // los filtros. referencia = menor importe entre esos servicios (apartado 4.4; NULL si ninguno tiene).
  buscarProfesionales: async ({ ciudadId, sectorId, tipoPrecio, maxCentimos, orden, limite, desplazamiento }) => {
    const filtros = filtrosDeServicio({ sectorId, tipoPrecio, maxCentimos });
    const desde = `
      FROM perfiles p
      JOIN usuarios u ON u.id = p.usuario_id
      JOIN perfil_ciudades pc ON pc.perfil_id = p.id AND pc.ciudad_id = ?
      JOIN servicios sv ON sv.perfil_id = p.id
      JOIN sectores s ON s.id = sv.sector_id AND s.activo = 1
      WHERE ${PERFIL_PUBLICADO} ${filtros.sql}`;
    const args = [ciudadId, ...filtros.args];

    const total = await consultar(`SELECT COUNT(DISTINCT p.id) AS total ${desde}`, args);
    const pagina = await consultar(
      `SELECT p.id, MIN(sv.importe_centimos) AS referencia, p.actualizado AS actualizado
       ${desde}
       GROUP BY p.id
       ORDER BY ${ORDENES[orden]}
       LIMIT ? OFFSET ?`,
      [...args, limite, desplazamiento]
    );
    return { total: Number(aObjetos(total)[0].total), filas: aObjetos(pagina) };
  },

  // Datos de varios perfiles de una vez (evita una consulta por resultado)
  perfilesPorIds: async (ids) => {
    if (ids.length === 0) return [];
    const resultado = await consultar(
      `SELECT p.id, p.usuario_id, p.nombre_comercial, p.descripcion, p.telefono, p.email_contacto, p.web,
              p.whatsapp, p.actualizado,
              (SELECT i.id FROM imagenes i WHERE i.usuario_id = p.usuario_id AND i.tipo = 'logo') AS logo_id
       FROM perfiles p WHERE p.id IN (${huecos(ids)})`,
      ids
    );
    return aObjetos(resultado);
  },

  // Sectores activos de varios perfiles, con su especialidad
  sectoresActivosDePerfiles: async (ids) => {
    if (ids.length === 0) return [];
    const resultado = await consultar(
      `SELECT ps.perfil_id, s.id, s.nombre, ps.especialidad
       FROM perfil_sectores ps JOIN sectores s ON s.id = ps.sector_id AND s.activo = 1
       WHERE ps.perfil_id IN (${huecos(ids)}) ORDER BY s.nombre`,
      ids
    );
    return aObjetos(resultado);
  },

  ciudadesDePerfiles: async (ids) => {
    if (ids.length === 0) return [];
    const resultado = await consultar(
      `SELECT pc.perfil_id, c.id, c.nombre, c.provincia
       FROM perfil_ciudades pc JOIN ciudades c ON c.id = pc.ciudad_id
       WHERE pc.perfil_id IN (${huecos(ids)}) ORDER BY c.nombre`,
      ids
    );
    return aObjetos(resultado);
  },

  // Servicios en sectores activos de varios perfiles; con filtros, solo los que los cumplen
  serviciosPublicosDePerfiles: async (ids, filtrosBusqueda = {}) => {
    if (ids.length === 0) return [];
    const filtros = filtrosDeServicio(filtrosBusqueda);
    const resultado = await consultar(
      `SELECT sv.*, s.nombre AS sector_nombre
       FROM servicios sv JOIN sectores s ON s.id = sv.sector_id AND s.activo = 1
       WHERE sv.perfil_id IN (${huecos(ids)}) ${filtros.sql}
       ORDER BY s.nombre, sv.importe_centimos IS NULL, sv.importe_centimos, sv.id`,
      [...ids, ...filtros.args]
    );
    return aObjetos(resultado);
  },

  // Fotos de trabajos de varios usuarios (sin el contenido binario)
  fotosDeUsuarios: async (usuarioIds) => {
    if (usuarioIds.length === 0) return [];
    const resultado = await consultar(
      `SELECT id, usuario_id FROM imagenes
       WHERE tipo = 'trabajo' AND usuario_id IN (${huecos(usuarioIds)}) ORDER BY id`,
      usuarioIds
    );
    return aObjetos(resultado);
  },

  // Perfil solo si está publicado (RN-01); null en cualquier otro caso
  perfilPublicado: async (perfilId) => {
    return buscarUno(
      `SELECT p.id FROM perfiles p JOIN usuarios u ON u.id = p.usuario_id
       WHERE p.id = ? AND ${PERFIL_PUBLICADO}`,
      [perfilId]
    );
  },

  // --- Solicitudes ---

  // Servicio que se puede pedir (existe, su sector sigue activo y el profesional está publicado),
  // con los datos de su profesional; null en cualquier otro caso
  servicioPublicado: async (servicioId) => {
    return buscarUno(
      `SELECT sv.*, s.nombre AS sector_nombre, p.nombre_comercial, u.email AS profesional_email
       FROM servicios sv
       JOIN sectores s ON s.id = sv.sector_id AND s.activo = 1
       JOIN perfiles p ON p.id = sv.perfil_id
       JOIN usuarios u ON u.id = p.usuario_id
       WHERE sv.id = ? AND ${PERFIL_PUBLICADO}`,
      [servicioId]
    );
  },

  // Guarda la solicitud, sus fotos y la primera línea del historial, todo o nada. El primer INSERT
  // copia el servicio, exige que siga publicado y cuenta las del día en la misma sentencia, para que
  // las peticiones simultáneas (también desde otra instancia) no superen el máximo.
  // Las demás sentencias solo escriben si la anterior escribió (changes() = 1), así que sin
  // solicitud no queda nada; dentro de la transacción, MAX(id) es la solicitud recién creada.
  // Devuelve su id, o null si no se ha guardado
  crearSolicitud: async (s, fotos, maximoDia) => {
    await baseLista();
    const nueva = '(SELECT MAX(id) FROM solicitudes)';
    const [insercion] = await db.batch([
      {
        sql: `INSERT INTO solicitudes (cliente_id, profesional_id, servicio_id, ciudad_id, estado,
                descripcion, direccion, dia, creada, actualizada, servicio_titulo, tipo_precio,
                importe_centimos, unidad, iva_incluido, presupuesto_gratis, visita_centimos)
              SELECT ?, p.usuario_id, sv.id, ?, ?, ?, ?, ?, ?, ?, sv.titulo, sv.tipo_precio,
                sv.importe_centimos, sv.unidad, sv.iva_incluido, sv.presupuesto_gratis, sv.visita_centimos
              FROM servicios sv
              JOIN sectores s ON s.id = sv.sector_id AND s.activo = 1
              JOIN perfiles p ON p.id = sv.perfil_id
              JOIN usuarios u ON u.id = p.usuario_id
              WHERE sv.id = ? AND ${PERFIL_PUBLICADO}
                AND (SELECT COUNT(*) FROM solicitudes WHERE cliente_id = ? AND dia = ?) < ?`,
        args: [s.clienteId, s.ciudadId, s.estado, s.descripcion, s.direccion, s.dia, s.momento, s.momento,
          s.servicioId, s.clienteId, s.dia, maximoDia]
      },
      ...fotos.map((foto) => ({
        sql: `INSERT INTO solicitud_fotos (solicitud_id, mime, datos) SELECT ${nueva}, ?, ? WHERE changes() = 1`,
        args: [foto.mime, foto.datos]
      })),
      {
        sql: `INSERT INTO solicitud_historial (solicitud_id, estado, usuario_id, momento)
              SELECT ${nueva}, ?, ?, ? WHERE changes() = 1`,
        args: [s.estado, s.clienteId, s.momento]
      }
    ], 'write');
    return insercion.rowsAffected > 0 ? Number(insercion.lastInsertRowid) : null;
  },

  buscarSolicitud: async (id) => {
    return buscarUno('SELECT * FROM solicitudes WHERE id = ?', [id]);
  },

  // Sin el contenido binario
  fotosDeSolicitud: async (solicitudId) => {
    const resultado = await consultar(
      'SELECT id, solicitud_id, mime FROM solicitud_fotos WHERE solicitud_id = ? ORDER BY id',
      [solicitudId]
    );
    return aObjetos(resultado);
  },

  historialDeSolicitud: async (solicitudId) => {
    const resultado = await consultar(
      'SELECT * FROM solicitud_historial WHERE solicitud_id = ? ORDER BY id',
      [solicitudId]
    );
    return aObjetos(resultado);
  },

  // Foto completa, solo si es de esa solicitud, con los dos participantes
  buscarFotoSolicitud: async (solicitudId, fotoId) => {
    const foto = await buscarUno(
      `SELECT f.mime, f.datos, s.cliente_id, s.profesional_id
       FROM solicitud_fotos f JOIN solicitudes s ON s.id = f.solicitud_id
       WHERE f.id = ? AND s.id = ?`,
      [fotoId, solicitudId]
    );
    if (foto) foto.datos = Buffer.from(foto.datos);
    return foto;
  },

  // --- Imágenes (logo y fotos de trabajos) ---

  // Solo los datos de cada imagen, sin el contenido binario
  imagenesDeUsuario: async (usuarioId) => {
    const resultado = await consultar(
      'SELECT id, tipo FROM imagenes WHERE usuario_id = ? ORDER BY id',
      [usuarioId]
    );
    return aObjetos(resultado);
  },

  guardarImagen: async ({ usuarioId, tipo, mime, datos }) => {
    const resultado = await consultar(
      'INSERT INTO imagenes (usuario_id, tipo, mime, datos, creada) VALUES (?, ?, ?, ?, ?)',
      [usuarioId, tipo, mime, datos, Date.now()]
    );
    return Number(resultado.lastInsertRowid);
  },

  // Imagen completa junto con el estado de su dueño (para no servir las de cuentas eliminadas)
  buscarImagen: async (id) => {
    const imagen = await buscarUno(
      `SELECT i.id, i.usuario_id, i.tipo, i.mime, i.datos, u.estado
       FROM imagenes i JOIN usuarios u ON u.id = i.usuario_id WHERE i.id = ?`,
      [id]
    );
    if (imagen) imagen.datos = Buffer.from(imagen.datos);
    return imagen;
  },

  borrarImagen: async (id) => {
    await consultar('DELETE FROM imagenes WHERE id = ?', [id]);
  },

  borrarLogo: async (usuarioId) => {
    await consultar("DELETE FROM imagenes WHERE usuario_id = ? AND tipo = 'logo'", [usuarioId]);
  },

  // Anota el intento salvo que esa IP ya tenga `maximo` posteriores a `desde`; devuelve si lo anotó.
  // Cuenta e inserta en la misma sentencia para que las peticiones simultáneas no superen el máximo.
  // De paso borra los caducados de todas las IP, así la tabla no crece sin fin
  anotarIntentoRegistro: async (ip, ahora, desde, maximo) => {
    await baseLista();
    const [, insercion] = await db.batch([
      { sql: 'DELETE FROM intentos_registro WHERE momento <= ?', args: [desde] },
      {
        sql: `INSERT INTO intentos_registro (ip, momento) SELECT ?, ?
              WHERE (SELECT COUNT(*) FROM intentos_registro WHERE ip = ? AND momento > ?) < ?`,
        args: [ip, ahora, ip, desde, maximo]
      }
    ], 'write');
    return insercion.rowsAffected > 0;
  },

  // Solo para las pruebas: vacía los datos (las ciudades son un catálogo fijo)
  limpiar: async () => {
    await consultar('DELETE FROM solicitud_historial');
    await consultar('DELETE FROM solicitud_fotos');
    await consultar('DELETE FROM solicitudes');
    await consultar('DELETE FROM intentos_registro');
    await consultar('DELETE FROM servicios');
    await consultar('DELETE FROM imagenes');
    await consultar('DELETE FROM perfil_sectores');
    await consultar('DELETE FROM perfil_ciudades');
    await consultar('DELETE FROM perfiles');
    await consultar('DELETE FROM clientes');
    await consultar('DELETE FROM usuarios');
    await consultar('DELETE FROM sectores');
  }
};
