// Tarea 3.2 (hito 3): /api/cliente por HTTP. Sin .env, sin Brevo ni Google reales.
jest.mock('dotenv', () => ({ config: () => ({}) }));
jest.mock('dotenv/config', () => ({}));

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
const bcrypt = require('bcryptjs');

// La API llama a app.listen al cargarse: se anula para que no abra su puerto
jest.spyOn(require('express').application, 'listen').mockImplementation(() => {});
const app = require('../servidor/api').app || require('../servidor/api');
const logica = require('../servidor/logica');
const datos = require('../servidor/datos');

const SOLO_CLIENTES = 'Solo los clientes tienen este perfil';
const VACIO = {
  nombre: '', telefono: '', ciudad: null,
  completo: false, faltan: ['el nombre', 'el teléfono', 'la ciudad']
};

let servidor;
let base;
let correo;
let identidad;
let madrid;

beforeAll(async () => {
  servidor = http.createServer(app);
  await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

afterAll(async () => {
  servidor.closeAllConnections();
  await new Promise((listo) => servidor.close(listo));
});

beforeEach(async () => {
  await datos.limpiar();
  const enviados = [];
  correo = {
    enviados,
    enviarConfirmacion: async (email, token) => { enviados.push({ email, token }); },
    ultimoToken: () => enviados[enviados.length - 1].token
  };
  identidad = { googleId: 'g-ana', email: 'ana@gmail.com', emailVerificado: true };
  logica.configurarCorreo(correo);
  logica.configurarGoogle({
    urlAutorizacion: (estado) => `https://google.test/auth?state=${estado}`,
    obtenerIdentidad: async () => identidad
  });
  const [{ id, nombre, provincia }] = await logica.buscarCiudades('madrid');
  madrid = { id, nombre, provincia };
});

async function pedir(metodo, ruta, { token, cuerpo, crudo, cookie } = {}) {
  const cabeceras = {};
  if (token) cabeceras.Authorization = `Bearer ${token}`;
  if (cookie) cabeceras.Cookie = cookie;
  if (cuerpo !== undefined || crudo !== undefined) cabeceras['Content-Type'] = 'application/json';
  const res = await fetch(base + ruta, {
    method: metodo,
    headers: cabeceras,
    body: crudo !== undefined ? crudo : (cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined),
    redirect: 'manual'
  });
  const texto = await res.text();
  let json = null;
  try { json = JSON.parse(texto); } catch (e) { /* redirección o respuesta sin JSON */ }
  return {
    status: res.status,
    cuerpo: json,
    texto,
    destino: res.headers.get('location'),
    cookies: res.headers.getSetCookie()
  };
}

async function login(email, password = '123456') {
  const res = await pedir('POST', '/api/usuarios/login', { cuerpo: { email, password } });
  expect(res.status).toBe(200);
  return res.cuerpo;
}

// Registra por HTTP, confirma e inicia sesión por HTTP
async function sesion(email, rol = 'cliente', password = '123456') {
  const alta = await pedir('POST', '/api/usuarios/registro', { cuerpo: { email, password, rol } });
  expect(alta.status).toBe(201);
  await logica.confirmarCuenta(correo.ultimoToken());
  return login(email, password);
}

async function sesionAdmin() {
  await datos.guardar({
    email: 'jefe@example.com', password: await bcrypt.hash('123456', 10), rol: 'admin', estado: 'activo'
  });
  return login('jefe@example.com');
}

// Entra con Google (ida y retorno) y devuelve el token de la sesión
async function conGoogle(rol) {
  const ida = await pedir('GET', `/api/oauth/google?rol=${rol}`);
  const state = new URL(ida.destino).searchParams.get('state');
  const cookie = ida.cookies.map((c) => c.split(';')[0]).find((c) => c.startsWith('oauth_estado='));
  const vuelta = await pedir('GET', `/api/oauth/google/retorno?code=codigo-valido&state=${encodeURIComponent(state)}`, { cookie });
  const destino = new URL(vuelta.destino, base);
  expect(destino.hash.startsWith('#google=')).toBe(true);
  return decodeURIComponent(destino.hash.slice('#google='.length));
}

const entrada = (cambios = {}) => ({ nombre: 'Ana García', telefono: '600111222', ciudadId: madrid.id, ...cambios });
const guardado = () => ({
  nombre: 'Ana García', telefono: '+34 600 111 222', ciudad: madrid, completo: true, faltan: []
});
const ver = (token) => pedir('GET', '/api/cliente', { token });
const guardar = (token, cuerpo) => pedir('PUT', '/api/cliente', { token, cuerpo });

async function guardarBien(token) {
  const res = await guardar(token, entrada());
  expect(res.status).toBe(200);
  expect(res.cuerpo).toEqual(guardado());
}

async function esperarVacio(token) {
  const res = await ver(token);
  expect(res.status).toBe(200);
  expect(res.cuerpo).toEqual(VACIO);
}

describe('GET y PUT /api/cliente', () => {
  test('Registrarse y entrar sin datos de perfil', async () => {
    const { token } = await sesion('cli@example.com');
    await esperarVacio(token);
  });

  test('Guardar, releer y editar; la respuesta no lleva email ni contraseña', async () => {
    const { token } = await sesion('cli@example.com');
    await guardarBien(token);
    expect((await ver(token)).cuerpo).toEqual(guardado());

    const editado = await guardar(token, entrada({ nombre: 'Ana López' }));
    expect(editado.status).toBe(200);
    expect(editado.cuerpo).toEqual({ ...guardado(), nombre: 'Ana López' });
    expect((await ver(token)).cuerpo).toEqual(editado.cuerpo);
  });

  test.each([
    ['nombre', { nombre: '' }, 'El campo nombre es obligatorio'],
    ['nombre largo', { nombre: 'a'.repeat(81) }, 'El campo nombre no puede superar 80 caracteres'],
    ['nombre que no es texto', { nombre: 7 }, 'El campo nombre debe ser un texto'],
    ['teléfono', { telefono: '' }, 'El campo teléfono es obligatorio'],
    ['teléfono corto', { telefono: '60011' }, 'Un teléfono español (+34) tiene 9 cifras'],
    ['ciudad', { ciudadId: 999999 }, 'Elige una ciudad de la lista']
  ])('400 por %s: devuelve el mensaje y queda lo anterior', async (_, cambios, mensaje) => {
    const { token } = await sesion('cli@example.com');
    await guardarBien(token);

    const res = await guardar(token, entrada({ nombre: 'Otro', telefono: '699000111', ...cambios }));

    expect(res.status).toBe(400);
    expect(res.cuerpo).toEqual({ error: mensaje });
    expect((await ver(token)).cuerpo).toEqual(guardado());
  });

  test.each([
    ['ausente', {}],
    ['objeto vacío', { cuerpo: {} }],
    ['lista', { cuerpo: [] }]
  ])('Cuerpo %s: 400 con mensaje y no se guarda nada', async (_, opciones) => {
    const { token } = await sesion('cli@example.com');
    const res = await pedir('PUT', '/api/cliente', { ...opciones, token });
    expect(res.status).toBe(400);
    expect(typeof res.cuerpo.error).toBe('string');
    await esperarVacio(token);
  });

  test.each(['', 'null', '"texto"', '{mal'])('Cuerpo sin objeto JSON (%s): error del cliente, no 500', async (crudo) => {
    const { token } = await sesion('cli@example.com');
    const res = await pedir('PUT', '/api/cliente', { token, crudo });
    expect(res.status).toBe(400);
    await esperarVacio(token);
  });
});

describe('Sesión y rol', () => {
  test.each(['GET', 'PUT'])('%s sin sesión o con un token falso: 401', async (metodo) => {
    const cuerpo = metodo === 'PUT' ? entrada() : undefined;
    expect((await pedir(metodo, '/api/cliente', { cuerpo })).status).toBe(401);
    expect((await pedir(metodo, '/api/cliente', { cuerpo, token: 'falso' })).status).toBe(401);
  });

  test.each(['profesional', 'admin'])('Un %s recibe 403 en GET y PUT y no se guarda nada', async (rol) => {
    const { token, usuario } = rol === 'admin' ? await sesionAdmin() : await sesion('pro@example.com', rol);

    for (const res of [await ver(token), await guardar(token, entrada())]) {
      expect(res.status).toBe(403);
      expect(res.cuerpo).toEqual({ error: SOLO_CLIENTES });
    }
    expect(await logica.obtenerCliente({ ...usuario, rol: 'cliente' })).toEqual(VACIO);
  });

  test('Cada cliente ve y cambia solo lo suyo; id, usuario_id y rol del cuerpo se ignoran', async () => {
    const ana = await sesion('ana@example.com');
    const luis = await sesion('luis@example.com');
    await guardarBien(ana.token);
    await esperarVacio(luis.token);

    const res = await pedir('PUT', `/api/cliente?usuario_id=${ana.usuario.id}`, {
      token: luis.token,
      cuerpo: entrada({ nombre: 'Luis', id: ana.usuario.id, usuario_id: ana.usuario.id, usuarioId: ana.usuario.id, rol: 'admin' })
    });

    expect(res.status).toBe(200);
    expect((await ver(ana.token)).cuerpo).toEqual(guardado());
    expect((await ver(luis.token)).cuerpo).toEqual({ ...guardado(), nombre: 'Luis' });
    const yo = await pedir('GET', '/api/usuarios/me', { token: luis.token });
    expect(yo.cuerpo.usuario).toEqual(luis.usuario);
  });
});

describe('Privacidad: los datos del cliente no se publican', () => {
  test('No salen en el buscador, en la ficha pública ni en el listado del administrador', async () => {
    const pro = await sesion('pro@example.com', 'profesional');
    const sector = await logica.crearSector('Fontanería de prueba');
    const perfil = await logica.guardarPerfil(pro.usuario, {
      nombreComercial: 'Negocio visible',
      telefono: '600333444',
      sectores: [{ sectorId: sector.id, especialidad: 'General' }],
      ciudades: [madrid.id]
    });
    await logica.crearServicio(pro.usuario, { sectorId: sector.id, titulo: 'Fugas', tipoPrecio: 'fijo', importe: 40 });
    const cliente = await sesion('cli@example.com');
    const res = await guardar(cliente.token, entrada({ nombre: 'Zacarías Privado', telefono: '699888777' }));
    expect(res.status).toBe(200);
    const admin = await sesionAdmin();

    const busqueda = await pedir('GET', `/api/profesionales?ciudad=${madrid.id}`);
    const ficha = await pedir('GET', `/api/profesionales/${perfil.id}`);
    const listado = await pedir('GET', '/api/usuarios', { token: admin.token });

    expect(busqueda.cuerpo.total).toBe(1);
    for (const respuesta of [busqueda, ficha, listado]) {
      expect(respuesta.status).toBe(200);
      expect(respuesta.texto).not.toMatch(/Zacarías|699\s?888\s?777/);
    }
  });
});

describe('Eliminar la cuenta de cliente', () => {
  async function eliminar(token) {
    expect((await pedir('DELETE', '/api/usuarios/me', { token })).status).toBe(200);
  }

  test('La sesión deja de valer', async () => {
    const { token } = await sesion('ana@gmail.com');
    await guardarBien(token);
    await eliminar(token);
    expect((await ver(token)).status).toBe(401);
    expect((await guardar(token, entrada())).status).toBe(401);
  });

  test('Al volver a registrarse como cliente no quedan los datos', async () => {
    const primera = await sesion('ana@gmail.com');
    await guardarBien(primera.token);
    await eliminar(primera.token);

    const { token } = await sesion('ana@gmail.com', 'cliente', 'otra1234');
    await esperarVacio(token);
  });

  test('Al volver con Google como cliente no quedan los datos', async () => {
    const primera = await conGoogle('cliente');
    await guardarBien(primera);
    await eliminar(primera);

    await esperarVacio(await conGoogle('cliente'));
  });

  const porCorreo = async (rol) => (await sesion('ana@gmail.com', rol)).token;

  test.each([
    ['registro', porCorreo],
    ['Google', conGoogle]
  ])('Con %s: volver como profesional y después como cliente tampoco recupera los datos', async (_, entrar) => {
    const primera = await entrar('cliente');
    await guardarBien(primera);
    await eliminar(primera);
    await eliminar(await entrar('profesional'));

    await esperarVacio(await entrar('cliente'));
  });

  test('Eliminar una cuenta no toca los datos de otro cliente', async () => {
    const ana = await sesion('ana@gmail.com');
    const luis = await sesion('luis@example.com');
    await guardarBien(ana.token);
    await guardarBien(luis.token);
    await eliminar(ana.token);
    expect((await ver(luis.token)).cuerpo).toEqual(guardado());
  });

  test('Registrar otra vez el correo de un cliente activo se rechaza y no borra sus datos', async () => {
    const { token } = await sesion('ana@gmail.com');
    await guardarBien(token);
    const res = await pedir('POST', '/api/usuarios/registro', {
      cuerpo: { email: 'ana@gmail.com', password: 'otra1234', rol: 'cliente' }
    });
    expect(res.status).toBe(400);
    expect((await ver(token)).cuerpo).toEqual(guardado());
  });
});
