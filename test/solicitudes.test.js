// Tarea 3.4 (hito 3): pedir un servicio, por HTTP y en la lógica. Sin .env, sin Brevo ni Google reales.
// La hora se simula sustituyendo solo Date.now.
jest.mock('dotenv', () => ({ config: () => ({}) }));
jest.mock('dotenv/config', () => ({}));

// Envuelve el cliente real: guarda una referencia para mirar las tablas de la interfaz aprobada y,
// con `fallar` puesto a una tabla, convierte cualquier INSERT en ella en un fallo real de SQLite.
const mockBase = { cliente: null, fallar: null, disparos: 0 };

jest.mock('@libsql/client', () => {
  const real = jest.requireActual('@libsql/client');
  const ROTA = 'SELECT * FROM no_existe_fallo_provocado';

  function filtrar(sentencia) {
    let sql = sentencia;
    if (Array.isArray(sentencia)) [sql] = sentencia;
    else if (typeof sentencia !== 'string') ({ sql } = sentencia);
    if (!mockBase.fallar || !new RegExp(`INSERT[\\s\\S]*?INTO\\s+${mockBase.fallar}\\b`, 'i').test(sql)) return null;
    mockBase.disparos += 1;
    return ROTA;
  }

  function envolver(objetivo) {
    return new Proxy(objetivo, {
      get(destino, nombre) {
        const valor = Reflect.get(destino, nombre, destino);
        if (typeof valor !== 'function') return valor;
        if (nombre === 'execute') {
          return (sentencia, args) => {
            const rota = filtrar(sentencia);
            if (rota) return valor.call(destino, rota);
            return args === undefined ? valor.call(destino, sentencia) : valor.call(destino, sentencia, args);
          };
        }
        if (nombre === 'batch') {
          return (sentencias, ...resto) =>
            valor.call(destino, sentencias.map((s) => filtrar(s) || s), ...resto);
        }
        if (nombre === 'transaction') {
          return async (...args) => envolver(await valor.apply(destino, args));
        }
        return valor.bind(destino);
      }
    });
  }

  return {
    ...real,
    createClient: (configuracion) => {
      mockBase.cliente = real.createClient(configuracion);
      return envolver(mockBase.cliente);
    }
  };
});

process.env.JWT_SECRET = 'secreto-solo-para-pruebas';
process.env.BREVO_API_KEY = 'clave-falsa';
process.env.MAIL_FROM = 'pruebas@example.com';
process.env.GOOGLE_CLIENT_ID = 'cliente-falso';
process.env.GOOGLE_CLIENT_SECRET = 'secreto-falso';
delete process.env.ADMIN_PASSWORD;
for (const nombre of Object.keys(process.env)) {
  if (nombre.startsWith('TURSO_')) delete process.env[nombre];
}

const http = require('node:http');
const { inspect } = require('node:util');
const bcrypt = require('bcryptjs');

// La API llama a app.listen al cargarse: se anula para que no abra su puerto
jest.spyOn(require('express').application, 'listen').mockImplementation(() => {});
const app = require('../servidor/api').app || require('../servidor/api');
const logica = require('../servidor/logica');
const datos = require('../servidor/datos');

const NO_DISPONIBLE = 'Este servicio no está disponible';
const SOLO_CLIENTES = 'Solo los clientes pueden pedir servicios';
const SIN_FOTO = 'Foto no encontrada';
const LIMITE = 'Ya has hecho 5 solicitudes hoy. Podrás pedir más mañana';
const KB600 = 600 * 1024;
const T0 = Date.parse('2027-01-15T12:00:00Z');

// Bastan los primeros bytes de cada formato. El tamaño es el total del archivo
const imagen = (cabecera, total, relleno) => Buffer.concat([Buffer.from(cabecera), Buffer.alloc(total - cabecera.length, relleno)]);
const JPG = (total = 200, relleno = 1) => imagen([0xFF, 0xD8, 0xFF, 0xE0], total, relleno);
const PNG = () => imagen([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], 200, 2);
const WEBP = () => imagen([...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP')], 200, 3);
const b64 = (buffer) => buffer.toString('base64');

let servidor;
let base;
let clave;
let correo;
let ahora;
let madrid;
let barcelona;
let sector;
let admin;
let pro;
let cli;
let servicio;

beforeAll(async () => {
  servidor = http.createServer(app);
  await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo));
  base = `http://127.0.0.1:${servidor.address().port}`;
  clave = await bcrypt.hash('123456', 4);
});

afterAll(async () => {
  servidor.closeAllConnections();
  await new Promise((listo) => servidor.close(listo));
});

beforeEach(async () => {
  mockBase.fallar = null;
  mockBase.disparos = 0;
  ahora = T0;
  jest.spyOn(Date, 'now').mockImplementation(() => ahora);
  await datos.limpiar();
  const enviados = [];
  correo = {
    enviados,
    enviarConfirmacion: async () => {},
    enviarNuevaSolicitud: async (email, contenido) => { enviados.push({ email, contenido }); }
  };
  logica.configurarCorreo(correo);
  madrid = await ciudad('Madrid');
  barcelona = await ciudad('Barcelona');
  sector = await logica.crearSector('Fontanería de prueba');
  // El administrador va primero: así el id de la ficha no coincide con el del usuario profesional
  admin = await cuenta('jefe@example.com', 'admin');
  pro = await profesional('pro.secreto@example.com');
  cli = await cliente('cli.secreto@example.com');
  servicio = await crearServicio(pro, { titulo: 'Fugas', tipoPrecio: 'fijo', importe: 45.5 });
});

afterEach(() => {
  mockBase.fallar = null;
  jest.restoreAllMocks();
});

async function ciudad(nombre) {
  const encontrada = (await logica.buscarCiudades(nombre.toLowerCase())).find((c) => c.nombre === nombre);
  return { id: encontrada.id, nombre: encontrada.nombre, provincia: encontrada.provincia };
}

// Se crea la cuenta sin pasar por el registro HTTP, que está limitado a 5 por hora
async function cuenta(email, rol) {
  await datos.guardar({ email, password: clave, rol, estado: 'activo' });
  const sesion = await logica.iniciarSesion(email, '123456');
  return { ...sesion, email };
}

// El token caduca: tras mover la hora hay que volver a entrar
async function entrarDeNuevo(quien) {
  quien.token = (await logica.iniciarSesion(quien.email, '123456')).token;
}

async function profesional(email, { donde = madrid, nombre = 'Fontanería Pérez' } = {}) {
  const c = await cuenta(email, 'profesional');
  const perfil = await logica.guardarPerfil(c.usuario, {
    nombreComercial: nombre,
    telefono: '600333444',
    sectores: [{ sectorId: sector.id, especialidad: 'General' }],
    ciudades: [donde.id]
  });
  return { ...c, perfilId: perfil.id };
}

async function cliente(email, { conPerfil = true } = {}) {
  const c = await cuenta(email, 'cliente');
  if (conPerfil) {
    await logica.guardarCliente(c.usuario, { nombre: 'Ana García', telefono: '699888777', ciudadId: madrid.id });
  }
  return c;
}

const crearServicio = (quien, cambios) => logica.crearServicio(quien.usuario, { sectorId: sector.id, ...cambios });

const entrada = (cambios = {}) => ({
  servicioId: servicio.id,
  descripcion: 'Gotea el grifo de la cocina',
  direccion: 'Calle Secreta 7, 3.º B',
  ...cambios
});

async function pedir(metodo, ruta, { token, cuerpo, crudo } = {}) {
  const cabeceras = {};
  if (token) cabeceras.Authorization = `Bearer ${token}`;
  if (cuerpo !== undefined || crudo !== undefined) cabeceras['Content-Type'] = 'application/json';
  const res = await fetch(base + ruta, {
    method: metodo,
    headers: cabeceras,
    body: crudo !== undefined ? crudo : (cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined),
    redirect: 'manual'
  });
  const bytes = Buffer.from(await res.arrayBuffer());
  const texto = bytes.toString('utf8');
  let json = null;
  try { json = JSON.parse(texto); } catch (e) { /* imagen o respuesta sin JSON */ }
  return { status: res.status, cuerpo: json, texto, bytes, cabeceras: res.headers };
}

const solicitar = (cambios = {}, quien = cli) =>
  pedir('POST', '/api/solicitudes', { token: quien.token, cuerpo: entrada(cambios) });
const preparar = (id = servicio.id, token = cli.token) => pedir('GET', `/api/servicios/${id}/solicitud`, { token });
const verFoto = (solicitudId, fotoId, token) => pedir('GET', `/api/solicitudes/${solicitudId}/fotos/${fotoId}`, { token });

async function solicitarBien(cambios = {}, quien = cli) {
  const res = await solicitar(cambios, quien);
  expect(res.status).toBe(201);
  expect(res.cuerpo).toEqual({ id: expect.any(Number), estado: 'pendiente' });
  return res.cuerpo.id;
}

async function variasBien(veces, quien = cli) {
  for (let i = 0; i < veces; i += 1) await solicitarBien({}, quien);
}

function esperarError(res, status, mensaje) {
  expect(res.status).toBe(status);
  expect(typeof res.cuerpo?.error).toBe('string');
  if (mensaje) expect(res.cuerpo.error).toBe(mensaje);
}

async function contar(tabla) {
  const res = await mockBase.cliente.execute(`SELECT COUNT(*) AS n FROM ${tabla}`);
  return Number(res.rows[0].n);
}

async function esperarNadaGuardado() {
  expect(await contar('solicitudes')).toBe(0);
  expect(await contar('solicitud_fotos')).toBe(0);
  expect(await contar('solicitud_historial')).toBe(0);
  expect(correo.enviados).toHaveLength(0);
}

describe('GET /api/servicios/:id/solicitud: datos del formulario (criterios 1, 5 y 6)', () => {
  test('Devuelve servicio, profesional con el id de su ficha, ciudad del cliente y perfil completo', async () => {
    const res = await preparar();

    expect(res.status).toBe(200);
    expect(res.cuerpo).toEqual({
      servicio: expect.objectContaining({ id: servicio.id, titulo: 'Fugas', tipoPrecio: 'fijo', importe: 45.5 }),
      profesional: { id: pro.perfilId, nombreComercial: 'Fontanería Pérez' },
      ciudad: madrid,
      fueraDeZona: false,
      completo: true,
      faltan: []
    });
    expect(res.texto).not.toContain('secreto@');
  });

  test('Si el profesional no trabaja en la ciudad del cliente, avisa con fueraDeZona', async () => {
    const lejos = await profesional('lejos@example.com', { donde: barcelona, nombre: 'Lejos' });
    const otro = await crearServicio(lejos, { titulo: 'Calderas', tipoPrecio: 'consultar' });

    const res = await preparar(otro.id);

    expect(res.status).toBe(200);
    expect(res.cuerpo).toEqual(expect.objectContaining({ ciudad: madrid, fueraDeZona: true }));
  });

  test('Sin perfil: ciudad null, fueraDeZona false y lo que falta', async () => {
    const nuevo = await cliente('nuevo@example.com', { conPerfil: false });

    const res = await preparar(servicio.id, nuevo.token);

    expect(res.status).toBe(200);
    expect(res.cuerpo).toEqual(expect.objectContaining({
      ciudad: null, fueraDeZona: false, completo: false, faltan: ['el nombre', 'el teléfono', 'la ciudad']
    }));
  });

  test('Sin sesión o con un token falso: 401', async () => {
    esperarError(await preparar(servicio.id, null), 401);
    esperarError(await preparar(servicio.id, 'falso'), 401);
  });

  test('Profesional (también el dueño del servicio) y administrador: 403', async () => {
    esperarError(await preparar(servicio.id, pro.token), 403, SOLO_CLIENTES);
    esperarError(await preparar(servicio.id, admin.token), 403, SOLO_CLIENTES);
  });

  test.each(['999999', '0', '-1', '1.5', 'abc'])('Servicio inexistente (%s): 404', async (id) => {
    esperarError(await preparar(id), 404, NO_DISPONIBLE);
  });
});

describe('POST /api/solicitudes: crear (criterios 3, 8 y 11)', () => {
  test('Queda pendiente, a nombre del cliente y del profesional, con su ciudad, día, historial y copia', async () => {
    const id = await solicitarBien();

    const fila = await datos.buscarSolicitud(id);
    expect(fila).toEqual(expect.objectContaining({
      estado: 'pendiente',
      descripcion: 'Gotea el grifo de la cocina',
      direccion: 'Calle Secreta 7, 3.º B',
      dia: '2027-01-15',
      servicio_titulo: 'Fugas',
      tipo_precio: 'fijo'
    }));
    expect(Number(fila.cliente_id)).toBe(cli.usuario.id);
    expect(Number(fila.profesional_id)).toBe(pro.usuario.id);
    expect(Number(fila.servicio_id)).toBe(servicio.id);
    expect(Number(fila.ciudad_id)).toBe(madrid.id);
    expect(Number(fila.importe_centimos)).toBe(4550);
    expect(Boolean(Number(fila.iva_incluido))).toBe(servicio.ivaIncluido);
    expect(fila.creada).toBeTruthy();
    expect(fila.actualizada).toBeTruthy();
    expect(await datos.fotosDeSolicitud(id)).toEqual([]);

    const historial = await datos.historialDeSolicitud(id);
    expect(historial).toHaveLength(1);
    expect(historial[0].estado).toBe('pendiente');
    expect(Number(historial[0].usuario_id)).toBe(cli.usuario.id);
    expect(historial[0].momento).toBeTruthy();
  });

  test('buscarSolicitud de una que no existe es null', async () => {
    await solicitarBien();
    expect(await datos.buscarSolicitud(999999)).toBeNull();
  });

  test.each([
    ['por hora sin IVA', { tipoPrecio: 'hora', importe: 25, ivaIncluido: false }, { importe: 2500, iva: false }],
    ['por unidad', { tipoPrecio: 'unidad', importe: 22, unidad: 'm²' }, { importe: 2200, unidad: 'm²' }],
    ['desde', { tipoPrecio: 'desde', importe: 3000 }, { importe: 300000 }],
    ['a consultar', { tipoPrecio: 'consultar' }, { importe: null }],
    ['presupuesto gratis', { tipoPrecio: 'presupuesto', presupuestoGratis: true }, { importe: null, gratis: true, visita: null }],
    ['presupuesto con visita', { tipoPrecio: 'presupuesto', presupuestoGratis: false, precioVisita: 20 }, { importe: null, gratis: false, visita: 2000 }]
  ])('Copia del servicio %s', async (_, cambios, esperado) => {
    const creado = await crearServicio(pro, { titulo: 'Trabajo', ...cambios });

    const fila = await datos.buscarSolicitud(await solicitarBien({ servicioId: creado.id }));

    expect(fila.tipo_precio).toBe(cambios.tipoPrecio);
    expect(fila.importe_centimos === null ? null : Number(fila.importe_centimos)).toBe(esperado.importe);
    if (esperado.unidad) expect(fila.unidad).toBe(esperado.unidad);
    if (esperado.iva !== undefined) expect(Boolean(Number(fila.iva_incluido))).toBe(esperado.iva);
    if (esperado.gratis !== undefined) {
      expect(Boolean(Number(fila.presupuesto_gratis))).toBe(esperado.gratis);
      expect(Number(fila.visita_centimos) || null).toBe(esperado.visita);
    }
  });

  test('Editar después el servicio no cambia la solicitud', async () => {
    const id = await solicitarBien();
    const antes = await datos.buscarSolicitud(id);

    await logica.editarServicio(pro.usuario, servicio.id, {
      sectorId: sector.id, titulo: 'Otro título', tipoPrecio: 'unidad', importe: 99, unidad: 'ud', ivaIncluido: false
    });

    expect(await datos.buscarSolicitud(id)).toEqual(antes);
  });

  test('Los campos de más del cuerpo se ignoran', async () => {
    const otro = await cliente('otro@example.com');
    const id = await solicitarBien({
      id: 4321, estado: 'terminada', cliente_id: otro.usuario.id, clienteId: otro.usuario.id,
      profesionalId: otro.usuario.id, profesional_id: otro.usuario.id, ciudadId: barcelona.id,
      ciudad_id: barcelona.id, dia: '2000-01-01', servicio_titulo: 'Falso', importe_centimos: 1
    });

    expect(id).not.toBe(4321);
    const fila = await datos.buscarSolicitud(id);
    expect(fila).toEqual(expect.objectContaining({ estado: 'pendiente', dia: '2027-01-15', servicio_titulo: 'Fugas' }));
    expect(Number(fila.cliente_id)).toBe(cli.usuario.id);
    expect(Number(fila.profesional_id)).toBe(pro.usuario.id);
    expect(Number(fila.ciudad_id)).toBe(madrid.id);
    expect(Number(fila.importe_centimos)).toBe(4550);
    expect((await datos.historialDeSolicitud(id)).map((h) => h.estado)).toEqual(['pendiente']);
  });

  test('Fuera de la zona del profesional se permite y guarda la ciudad del cliente', async () => {
    const lejos = await profesional('lejos@example.com', { donde: barcelona });
    const otro = await crearServicio(lejos, { titulo: 'Calderas', tipoPrecio: 'consultar' });

    const fila = await datos.buscarSolicitud(await solicitarBien({ servicioId: otro.id }));

    expect(Number(fila.ciudad_id)).toBe(madrid.id);
  });

  test('Descripción de 1000 caracteres y dirección de 150: se aceptan enteras', async () => {
    const descripcion = 'd'.repeat(1000);
    const direccion = 'c'.repeat(150);

    const fila = await datos.buscarSolicitud(await solicitarBien({ descripcion, direccion }));

    expect(fila.descripcion).toBe(descripcion);
    expect(fila.direccion).toBe(direccion);
  });

  test.each([
    ['descripción ausente', { descripcion: undefined }],
    ['descripción vacía', { descripcion: '' }],
    ['descripción solo con espacios', { descripcion: '   \n ' }],
    ['descripción de 1001', { descripcion: 'd'.repeat(1001) }],
    ['descripción numérica', { descripcion: 7 }],
    ['descripción lista', { descripcion: ['a'] }],
    ['descripción objeto', { descripcion: { a: 1 } }],
    ['descripción null', { descripcion: null }],
    ['dirección ausente', { direccion: undefined }],
    ['dirección vacía', { direccion: '' }],
    ['dirección solo con espacios', { direccion: '   ' }],
    ['dirección de 151', { direccion: 'c'.repeat(151) }],
    ['dirección numérica', { direccion: 7 }],
    ['dirección objeto', { direccion: { calle: 'a' } }]
  ])('400 por %s y no se guarda nada', async (_, cambios) => {
    esperarError(await solicitar(cambios), 400);
    await esperarNadaGuardado();
  });

  test.each([
    ['ausente', {}],
    ['vacío', { crudo: '' }],
    ['null', { crudo: 'null' }],
    ['un texto', { crudo: '"texto"' }],
    ['un número', { crudo: '7' }],
    ['una lista', { crudo: '[]' }],
    ['un objeto vacío', { crudo: '{}' }],
    ['mal formado', { crudo: '{mal' }]
  ])('Cuerpo %s: error del cliente, nunca 500', async (_, opciones) => {
    const res = await pedir('POST', '/api/solicitudes', { ...opciones, token: cli.token });

    // Sin servicioId, tanto 400 (datos no válidos) como 404 (servicio inexistente) son defendibles
    expect([400, 404]).toContain(res.status);
    expect(typeof res.cuerpo?.error).toBe('string');
    await esperarNadaGuardado();
  });

  test.each([
    ['ausente', undefined], ['null', null], ['texto', 'abc'], ['objeto', {}], ['lista', []],
    ['negativo', -1], ['decimal', 1.5], ['booleano', true], ['inexistente', 999999]
  ])('servicioId %s: 400 o 404 y no se guarda nada', async (_, servicioId) => {
    const res = await solicitar({ servicioId });

    expect([400, 404]).toContain(res.status);
    expect(typeof res.cuerpo?.error).toBe('string');
    await esperarNadaGuardado();
  });
});

describe('Solo servicios que existen y están publicados (criterio 9)', () => {
  test('Servicio inexistente: 404', async () => {
    esperarError(await solicitar({ servicioId: 999999 }), 404, NO_DISPONIBLE);
    await esperarNadaGuardado();
  });

  test('Servicio borrado: 404', async () => {
    await logica.borrarServicio(pro.usuario, servicio.id);
    esperarError(await solicitar(), 404, NO_DISPONIBLE);
    esperarError(await preparar(), 404, NO_DISPONIBLE);
    await esperarNadaGuardado();
  });

  test('Profesional eliminado: 404', async () => {
    await logica.eliminarUsuario(pro.usuario, pro.usuario.id);
    esperarError(await solicitar(), 404, NO_DISPONIBLE);
    esperarError(await preparar(), 404, NO_DISPONIBLE);
    await esperarNadaGuardado();
  });

  test('Profesional sin confirmar: 404', async () => {
    await mockBase.cliente.execute({ sql: 'UPDATE usuarios SET estado = ? WHERE id = ?', args: ['pendiente', pro.usuario.id] });
    esperarError(await solicitar(), 404, NO_DISPONIBLE);
    esperarError(await preparar(), 404, NO_DISPONIBLE);
    await esperarNadaGuardado();
  });

  // Cada causa deja el servicio fuera de publicación cambiando una sola cosa
  const sql = (sentencia, ...args) => mockBase.cliente.execute({ sql: sentencia, args });

  // Segundo sector del mismo profesional, con su propio servicio: al desactivar el primero,
  // el perfil sigue publicado gracias a este
  async function conOtroSector() {
    const otroSector = await logica.crearSector('Electricidad de prueba');
    await logica.guardarPerfil(pro.usuario, {
      nombreComercial: 'Fontanería Pérez',
      telefono: '600333444',
      sectores: [{ sectorId: sector.id, especialidad: 'General' }, { sectorId: otroSector.id, especialidad: 'General' }],
      ciudades: [madrid.id]
    });
    return crearServicio(pro, { sectorId: otroSector.id, titulo: 'Enchufes', tipoPrecio: 'consultar' });
  }

  async function desactivarSector() {
    const res = await pedir('PATCH', `/api/sectores/${sector.id}`, { token: admin.token, cuerpo: { activo: false } });
    expect(res.status).toBe(200);
  }

  const PERFILES_NO_PUBLICADOS = [
    ['sin ningún medio de contacto',
      () => sql('UPDATE perfiles SET telefono = NULL, email_contacto = NULL, web = NULL, whatsapp = NULL WHERE id = ?', pro.perfilId)],
    ['sin ciudades', () => sql('DELETE FROM perfil_ciudades WHERE perfil_id = ?', pro.perfilId)],
    ['sin nombre comercial', () => sql("UPDATE perfiles SET nombre_comercial = '' WHERE id = ?", pro.perfilId)],
    ['con su único sector desactivado', desactivarSector]
  ];

  test('Sector desactivado: su servicio da 404 y el del otro sector se sigue pudiendo pedir', async () => {
    const otro = await conOtroSector();
    expect((await preparar()).status).toBe(200);

    await desactivarSector();

    esperarError(await preparar(), 404, NO_DISPONIBLE);
    esperarError(await solicitar({ fotos: [b64(JPG())] }), 404, NO_DISPONIBLE);
    await esperarNadaGuardado();

    expect((await preparar(otro.id)).status).toBe(200);
    await solicitarBien({ servicioId: otro.id });
  });

  test.each(PERFILES_NO_PUBLICADOS)('Perfil no publicado, %s: 404 y no se guarda nada', async (_, despublicar) => {
    expect((await preparar()).status).toBe(200);

    await despublicar();

    esperarError(await preparar(), 404, NO_DISPONIBLE);
    esperarError(await solicitar({ fotos: [b64(JPG())] }), 404, NO_DISPONIBLE);
    await esperarNadaGuardado();
  });

  // El guardado vuelve a comprobarlo, por si el servicio deja de estar disponible después de leerlo
  const guardarDirecto = (servicioId) => datos.crearSolicitud({
    clienteId: cli.usuario.id, servicioId, ciudadId: madrid.id, estado: 'pendiente',
    descripcion: 'Gotea el grifo', direccion: 'Calle Secreta 7', dia: '2027-01-15', momento: ahora
  }, [{ mime: 'image/jpeg', datos: JPG() }], 5);

  test('datos.crearSolicitud con un servicio disponible: devuelve su id y escribe todo', async () => {
    const id = await guardarDirecto(servicio.id);

    expect(id).toEqual(expect.any(Number));
    expect((await datos.buscarSolicitud(id)).estado).toBe('pendiente');
    expect(await datos.fotosDeSolicitud(id)).toHaveLength(1);
    expect(await datos.historialDeSolicitud(id)).toHaveLength(1);
  });

  test.each([
    ['inexistente', async () => 999999],
    ['de un sector desactivado', async () => {
      await conOtroSector();
      await desactivarSector();
      return servicio.id;
    }],
    ['de un usuario sin confirmar', async () => {
      await sql("UPDATE usuarios SET estado = 'pendiente' WHERE id = ?", pro.usuario.id);
      return servicio.id;
    }],
    ...PERFILES_NO_PUBLICADOS.map(([causa, despublicar]) => [`de un perfil ${causa}`, async () => {
      await despublicar();
      return servicio.id;
    }])
  ])('datos.crearSolicitud con un servicio %s: null y no escribe nada', async (_, preparado) => {
    const servicioId = await preparado();

    expect(await guardarDirecto(servicioId)).toBeNull();
    await esperarNadaGuardado();
  });
});

describe('Sesión, rol y perfil (criterios 2 y 6)', () => {
  test('Sin sesión o con un token falso: 401', async () => {
    for (const token of [undefined, 'falso']) {
      esperarError(await pedir('POST', '/api/solicitudes', { token, cuerpo: entrada() }), 401);
    }
    await esperarNadaGuardado();
  });

  test('Profesional y administrador: 403', async () => {
    for (const quien of [pro, admin]) esperarError(await solicitar({}, quien), 403, SOLO_CLIENTES);
    await esperarNadaGuardado();
  });

  test('La sesión y el rol se comprueban antes de leer el cuerpo', async () => {
    const enorme = JSON.stringify(entrada({ descripcion: 'x'.repeat(8 * 1024 * 1024) }));

    for (const crudo of ['{mal', enorme]) {
      esperarError(await pedir('POST', '/api/solicitudes', { crudo }), 401);
      esperarError(await pedir('POST', '/api/solicitudes', { crudo, token: 'falso' }), 401);
      esperarError(await pedir('POST', '/api/solicitudes', { crudo, token: pro.token }), 403, SOLO_CLIENTES);
    }
    await esperarNadaGuardado();
  });

  test('Cliente sin perfil: 409 con lo que falta', async () => {
    const nuevo = await cliente('nuevo@example.com', { conPerfil: false });

    const res = await solicitar({}, nuevo);

    esperarError(res, 409);
    expect(res.cuerpo.faltan).toEqual(['el nombre', 'el teléfono', 'la ciudad']);
    await esperarNadaGuardado();
  });

  test('Cliente al que le falta un solo dato: 409 con ese dato', async () => {
    await mockBase.cliente.execute({ sql: "UPDATE clientes SET telefono = '' WHERE usuario_id = ?", args: [cli.usuario.id] });

    const res = await solicitar();

    esperarError(res, 409);
    expect(res.cuerpo.faltan).toEqual(['el teléfono']);
    await esperarNadaGuardado();
  });
});

describe('Fotos de la solicitud (criterios 3 y 4)', () => {
  test.each([['sin el campo', undefined], ['lista vacía', []]])('Fotos opcionales: %s', async (_, fotos) => {
    const id = await solicitarBien({ fotos });
    expect(await datos.fotosDeSolicitud(id)).toEqual([]);
  });

  test('3 fotos (JPG, PNG y WebP): se guardan con su tipo y se descargan tal cual, sin caché', async () => {
    const originales = [JPG(), PNG(), WEBP()];
    const id = await solicitarBien({ fotos: originales.map(b64) });

    const fotos = await datos.fotosDeSolicitud(id);
    expect(fotos.map((f) => f.mime).sort()).toEqual(['image/jpeg', 'image/png', 'image/webp']);
    for (const foto of fotos) expect(foto.datos).toBeUndefined();

    const tipos = ['image/jpeg', 'image/png', 'image/webp'];
    for (const quien of [cli, pro]) {
      for (const foto of fotos) {
        const res = await verFoto(id, Number(foto.id), quien.token);
        expect(res.status).toBe(200);
        expect(res.cabeceras.get('content-type')).toContain(foto.mime);
        expect(res.cabeceras.get('cache-control')).toBe('private, no-store');
        expect(res.cabeceras.get('x-content-type-options')).toBe('nosniff');
        expect(res.bytes.equals(originales[tipos.indexOf(foto.mime)])).toBe(true);
      }
    }
  });

  test('Tres fotos de 600 KB justos caben en una petición', async () => {
    const fotos = [JPG(KB600, 1), JPG(KB600, 2), JPG(KB600, 3)].map(b64);

    const id = await solicitarBien({ fotos, descripcion: 'ñ'.repeat(1000), direccion: 'ñ'.repeat(150) });

    expect(await datos.fotosDeSolicitud(id)).toHaveLength(3);
  });

  test('Una foto de 600 KB y un byte: 413 y no se guarda nada', async () => {
    esperarError(await solicitar({ fotos: [b64(JPG()), b64(JPG(KB600 + 1))] }), 413);
    await esperarNadaGuardado();
  });

  test('Petición demasiado grande: 413 y no se guarda nada', async () => {
    esperarError(await solicitar({ fotos: ['A'.repeat(8 * 1024 * 1024)] }), 413);
    await esperarNadaGuardado();
  });

  test.each([
    ['4 fotos', () => [JPG(), JPG(), JPG(), JPG()].map(b64)],
    ['no es una lista (texto)', () => b64(JPG())],
    ['no es una lista (número)', () => 3],
    ['no es una lista (objeto)', () => ({ 0: b64(JPG()), length: 1 })],
    ['un número dentro', () => [b64(JPG()), 7]],
    ['un null dentro', () => [b64(JPG()), null]],
    ['un objeto dentro', () => [{ datos: b64(JPG()) }]],
    ['una foto vacía', () => [b64(JPG()), '']],
    ['un GIF', () => [b64(Buffer.from('GIF89a..........'))]],
    ['HTML disfrazado', () => [b64(JPG()), b64(Buffer.from('<script>alert(1)</script>'))]],
    ['texto que no es base64', () => ['%%%%%%']],
    ['prefijo data:', () => [`data:image/jpeg;base64,${b64(JPG())}`]]
  ])('400 por %s: ni solicitud, ni fotos, ni historial, ni correo', async (_, fotos) => {
    esperarError(await solicitar({ fotos: fotos() }), 400);
    await esperarNadaGuardado();
  });

  test.each(['solicitud_fotos', 'solicitud_historial'])('Si falla la escritura en %s no queda nada', async (tabla) => {
    mockBase.fallar = tabla;

    const res = await solicitar({ fotos: [b64(JPG())] });
    mockBase.fallar = null;

    expect(res.status).toBe(500);
    expect(res.texto).not.toMatch(/SQLITE|no_existe/i);
    expect(mockBase.disparos).toBeGreaterThan(0);
    await esperarNadaGuardado();
  });

  async function conUnaFoto(quien = cli, cambios = {}) {
    const id = await solicitarBien({ fotos: [b64(JPG())], ...cambios }, quien);
    const [foto] = await datos.fotosDeSolicitud(id);
    return { id, fotoId: Number(foto.id) };
  }

  test('Sin sesión o con un token falso: 401', async () => {
    const { id, fotoId } = await conUnaFoto();
    esperarError(await verFoto(id, fotoId), 401);
    esperarError(await verFoto(id, fotoId, 'falso'), 401);
  });

  test('Otro cliente, otro profesional y el administrador: el mismo 404 que si no existiera', async () => {
    const { id, fotoId } = await conUnaFoto();
    const otroCliente = await cliente('otro@example.com');
    const otroPro = await profesional('otro.pro@example.com');

    for (const token of [otroCliente.token, otroPro.token, admin.token]) {
      const ajena = await verFoto(id, fotoId, token);
      esperarError(ajena, 404, SIN_FOTO);
      expect((await verFoto(id, 999999, token)).cuerpo).toEqual(ajena.cuerpo);
    }
  });

  test('Cambiar el id de la solicitud o de la foto no da la foto', async () => {
    const mia = await conUnaFoto();
    const otroCliente = await cliente('otro@example.com');
    const suya = await conUnaFoto(otroCliente);
    const otraMia = await conUnaFoto();

    // Foto ajena pedida a través de mi solicitud, y foto mía pedida con otra solicitud
    esperarError(await verFoto(mia.id, suya.fotoId, cli.token), 404, SIN_FOTO);
    esperarError(await verFoto(suya.id, mia.fotoId, otroCliente.token), 404, SIN_FOTO);
    esperarError(await verFoto(otraMia.id, mia.fotoId, cli.token), 404, SIN_FOTO);
    esperarError(await verFoto(999999, mia.fotoId, cli.token), 404, SIN_FOTO);
    esperarError(await verFoto('abc', 'abc', cli.token), 404, SIN_FOTO);
  });

  test('La foto de una solicitud no se sirve por la ruta pública de imágenes', async () => {
    const { fotoId } = await conUnaFoto();

    for (const token of [undefined, cli.token]) {
      expect((await pedir('GET', `/api/imagenes/${fotoId}`, { token })).status).toBe(404);
    }
  });
});

describe('Límite de 5 solicitudes al día (criterio 7)', () => {
  test('La sexta es un 429 con su mensaje y no guarda nada ni envía correo', async () => {
    await variasBien(5);

    esperarError(await solicitar({ fotos: [b64(JPG())] }), 429, LIMITE);

    expect(await contar('solicitudes')).toBe(5);
    expect(await contar('solicitud_fotos')).toBe(0);
    expect(await contar('solicitud_historial')).toBe(5);
    expect(correo.enviados).toHaveLength(5);
  });

  test('El límite es por cliente: el de uno no gasta el de otro', async () => {
    const otro = await cliente('otro@example.com');
    await variasBien(5);
    esperarError(await solicitar(), 429, LIMITE);

    await variasBien(5, otro);
  });

  test('Los envíos rechazados (400, 404, 409 y 413) no gastan el límite', async () => {
    const nuevo = await cliente('nuevo@example.com', { conPerfil: false });
    expect((await solicitar({}, nuevo)).status).toBe(409);
    for (let i = 0; i < 2; i += 1) {
      expect((await solicitar({ descripcion: '' })).status).toBe(400);
      expect((await solicitar({ servicioId: 999999 })).status).toBe(404);
      expect((await solicitar({ fotos: [b64(Buffer.from('nada'))] })).status).toBe(400);
      expect((await solicitar({ fotos: [b64(JPG(KB600 + 1))] })).status).toBe(413);
    }

    await variasBien(5);
    await logica.guardarCliente(nuevo.usuario, { nombre: 'Nuevo', telefono: '699000111', ciudadId: madrid.id });
    await variasBien(5, nuevo);
  });

  test('12 peticiones simultáneas: solo se crean 5', async () => {
    const respuestas = await Promise.all(Array.from({ length: 12 }, () => solicitar({ fotos: [b64(JPG())] })));

    expect(respuestas.map((r) => r.status).sort()).toEqual([...Array(5).fill(201), ...Array(7).fill(429)]);
    expect(await contar('solicitudes')).toBe(5);
    expect(await contar('solicitud_fotos')).toBe(5);
    expect(await contar('solicitud_historial')).toBe(5);
    expect(correo.enviados).toHaveLength(5);
  });

  test('Con 4 hechas, de varias simultáneas solo entra una', async () => {
    await variasBien(4);

    const respuestas = await Promise.all(Array.from({ length: 6 }, () => solicitar()));

    expect(respuestas.map((r) => r.status).sort()).toEqual([201, 429, 429, 429, 429, 429]);
    expect(await contar('solicitudes')).toBe(5);
  });

  // Medianoche de España: las 23:00 UTC en invierno y las 22:00 UTC en verano
  test.each([
    ['invierno (UTC+1)', '2027-01-14T23:30:00Z', '2027-01-15T12:00:00Z', '2027-01-15T22:59:59.999Z', '2027-01-15T23:00:00Z', '2027-01-15', '2027-01-16'],
    ['verano (UTC+2)', '2027-07-14T22:30:00Z', '2027-07-15T12:00:00Z', '2027-07-15T21:59:59.999Z', '2027-07-15T22:00:00Z', '2027-07-15', '2027-07-16']
  ])('Día natural de España en %s', async (_, madrugada, mediodia, antes, medianoche, hoy, manana) => {
    const crear = async (momento, veces) => {
      ahora = Date.parse(momento);
      await entrarDeNuevo(cli);
      const ids = [];
      for (let i = 0; i < veces; i += 1) ids.push(await solicitarBien());
      return ids;
    };
    // Tres cuando en UTC aún es el día anterior: cuentan para el día de España
    const [primera] = await crear(madrugada, 3);
    await crear(mediodia, 2);

    ahora = Date.parse(antes);
    await entrarDeNuevo(cli);
    esperarError(await solicitar(), 429, LIMITE);

    const [siguiente] = await crear(medianoche, 1);
    expect((await datos.buscarSolicitud(primera)).dia).toBe(hoy);
    expect((await datos.buscarSolicitud(siguiente)).dia).toBe(manana);

    // El día nuevo tiene sus propias 5, y las anteriores siguen abiertas
    await crear(medianoche, 4);
    esperarError(await solicitar(), 429, LIMITE);
    expect(await contar('solicitudes')).toBe(10);
  });
});

describe('Correo al profesional (criterio 10)', () => {
  test('Va a su correo de acceso, solo con el título del servicio y la ciudad', async () => {
    await solicitarBien();

    expect(correo.enviados).toEqual([{ email: pro.email, contenido: { servicio: 'Fugas', ciudad: 'Madrid' } }]);
  });

  test('Si el correo falla, la solicitud se guarda igualmente y queda en el log', async () => {
    const avisos = [];
    for (const metodo of ['error', 'warn']) {
      jest.spyOn(console, metodo).mockImplementation((...args) => { avisos.push(args.map((a) => inspect(a)).join(' ')); });
    }
    correo.enviarNuevaSolicitud = async () => { throw new Error('Brevo caído'); };

    const id = await solicitarBien({ fotos: [b64(JPG())] });

    expect((await datos.buscarSolicitud(id)).estado).toBe('pendiente');
    expect(await datos.fotosDeSolicitud(id)).toHaveLength(1);
    expect(await datos.historialDeSolicitud(id)).toHaveLength(1);
    expect(avisos.join('\n')).toMatch(/Brevo caído|correo/i);
  });
});

describe('Privacidad (RNF-11)', () => {
  test('Ninguna respuesta lleva los correos de acceso', async () => {
    const respuestas = [
      await preparar(),
      await solicitar(),
      await solicitar({ descripcion: '' }),
      await solicitar({ servicioId: 999999 }),
      await preparar(servicio.id, pro.token)
    ];
    for (let i = 0; i < 5; i += 1) respuestas.push(await solicitar());

    expect(respuestas[1].status).toBe(201);
    expect(respuestas[respuestas.length - 1].status).toBe(429);
    for (const res of respuestas) expect(res.texto).not.toMatch(/secreto@/);
  });
});

describe('Lógica: prepararSolicitud, crearSolicitud y obtenerFotoSolicitud', () => {
  test('Preparar, crear y leer la foto', async () => {
    const previo = await logica.prepararSolicitud(cli.usuario, servicio.id);
    expect(previo.profesional).toEqual({ id: pro.perfilId, nombreComercial: 'Fontanería Pérez' });

    const creada = await logica.crearSolicitud(cli.usuario, entrada({ fotos: [b64(PNG())] }));
    expect(creada).toEqual({ id: expect.any(Number), estado: 'pendiente' });

    const [foto] = await datos.fotosDeSolicitud(creada.id);
    for (const usuario of [cli.usuario, pro.usuario]) {
      const leida = await logica.obtenerFotoSolicitud(usuario, creada.id, Number(foto.id));
      expect(leida.mime).toBe('image/png');
      expect(Buffer.from(leida.datos).equals(PNG())).toBe(true);
    }
    await expect(logica.obtenerFotoSolicitud(admin.usuario, creada.id, Number(foto.id)))
      .rejects.toMatchObject({ status: 404, message: SIN_FOTO });
  });

  test('El rol se comprueba también en la lógica', async () => {
    for (const quien of [pro, admin]) {
      await expect(logica.prepararSolicitud(quien.usuario, servicio.id)).rejects.toMatchObject({ status: 403 });
      await expect(logica.crearSolicitud(quien.usuario, entrada())).rejects.toMatchObject({ status: 403 });
    }
  });
});
