// Tarea 3.1 (hito 3): las rutas de cuentas, por HTTP. Sin .env, sin Brevo ni Google reales.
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

const ELIGE = 'Elige si eres cliente o profesional';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), Buffer.alloc(200)]);

let servidor;
let base;
let correo;
let identidad;
let google;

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
  google = {
    urlAutorizacion: jest.fn((estado) => `https://google.test/auth?state=${estado}`),
    obtenerIdentidad: jest.fn(async () => identidad)
  };
  logica.configurarCorreo(correo);
  logica.configurarGoogle(google);
});

async function pedir(metodo, ruta, { token, cuerpo, imagen, cookie } = {}) {
  const cabeceras = {};
  if (token) cabeceras.Authorization = `Bearer ${token}`;
  if (cookie) cabeceras.Cookie = cookie;
  if (cuerpo !== undefined) cabeceras['Content-Type'] = 'application/json';
  if (imagen) cabeceras['Content-Type'] = 'image/png';
  const res = await fetch(base + ruta, {
    method: metodo,
    headers: cabeceras,
    body: imagen || (cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined),
    redirect: 'manual'
  });
  const texto = await res.text();
  let json = null;
  try { json = JSON.parse(texto); } catch (e) { /* redirección o respuesta sin JSON */ }
  const destino = res.headers.get('location');
  return {
    status: res.status,
    cuerpo: json,
    destino: destino === null ? null : new URL(destino, base),
    cookies: res.headers.getSetCookie()
  };
}

const registro = (cuerpo) => pedir('POST', '/api/usuarios/registro', { cuerpo });

// Registra por HTTP, confirma e inicia sesión por HTTP
async function sesion(email, rol) {
  expect((await registro({ email, password: '123456', rol })).status).toBe(201);
  await logica.confirmarCuenta(correo.ultimoToken());
  const res = await pedir('POST', '/api/usuarios/login', { cuerpo: { email, password: '123456' } });
  expect(res.status).toBe(200);
  return res.cuerpo;
}

async function sesionAdmin() {
  await datos.guardar({
    email: 'jefe@example.com', password: await bcrypt.hash('123456', 10), rol: 'admin', estado: 'activo'
  });
  return (await pedir('POST', '/api/usuarios/login', { cuerpo: { email: 'jefe@example.com', password: '123456' } })).cuerpo;
}

// Primer paso de Google: devuelve el state enviado a Google y la cookie que lo guarda
async function irAGoogle(rol) {
  const res = await pedir('GET', `/api/oauth/google?rol=${rol}`);
  expect(res.status).toBe(302);
  expect(res.destino.host).toBe('google.test');
  const cookie = res.cookies.map((c) => c.split(';')[0]).find((c) => c.startsWith('oauth_estado='));
  expect(cookie).toBeDefined();
  return { state: res.destino.searchParams.get('state'), cookie };
}

const retorno = (state, cookie) =>
  pedir('GET', `/api/oauth/google/retorno?code=codigo-valido&state=${encodeURIComponent(state)}`, { cookie });

function esperarError(res, motivo) {
  expect(res.status).toBe(302);
  expect(res.destino.pathname).toBe('/acceso.html');
  expect(res.destino.searchParams.get('google')).toBe('error');
  if (motivo) expect(res.destino.searchParams.get('motivo')).toBe(motivo);
  expect(res.destino.hash).toBe('');
}

function tokenDe(res) {
  expect(res.status).toBe(302);
  expect(res.destino.pathname).toBe('/acceso.html');
  expect(res.destino.hash.startsWith('#google=')).toBe(true);
  return decodeURIComponent(res.destino.hash.slice('#google='.length));
}

describe('Registro e inicio de sesión por HTTP', () => {
  test.each(['cliente', 'profesional'])('Registro de %s: 201 y después la sesión es de ese tipo', async (rol) => {
    const res = await registro({ email: 'ana@gmail.com', password: '123456', rol });
    expect(res.status).toBe(201);
    expect(res.cuerpo).toEqual({ email: 'ana@gmail.com', rol, estado: 'pendiente' });

    await logica.confirmarCuenta(correo.ultimoToken());
    const login = await pedir('POST', '/api/usuarios/login', { cuerpo: { email: 'ana@gmail.com', password: '123456' } });
    expect(login.status).toBe(200);
    expect(login.cuerpo.usuario.rol).toBe(rol);

    const yo = await pedir('GET', '/api/usuarios/me', { token: login.cuerpo.token });
    expect(yo.status).toBe(200);
    expect(yo.cuerpo).toEqual({ usuario: { id: login.cuerpo.usuario.id, email: 'ana@gmail.com', rol } });
  });

  test.each([
    ['ausente', undefined],
    ['null', null],
    ['vacío', ''],
    ['admin', 'admin'],
    ['con mayúscula', 'Cliente'],
    ['lista', ['cliente']],
    ['objeto', { rol: 'cliente' }]
  ])('Registro con rol %s: 400 sin crear la cuenta ni enviar correo', async (_, rol) => {
    const res = await registro({ email: 'ana@gmail.com', password: '123456', rol });
    expect(res.status).toBe(400);
    expect(res.cuerpo.error).toBe(ELIGE);
    expect(await datos.buscarPorEmail('ana@gmail.com')).toBeNull();
    expect(correo.enviados).toHaveLength(0);
  });
});

describe('Google por HTTP', () => {
  test.each([
    ['sin rol', ''],
    ['con rol vacío', '?rol='],
    ['con rol admin', '?rol=admin'],
    ['con mayúscula', '?rol=Cliente'],
    ['con rol repetido', '?rol=cliente&rol=profesional']
  ])('La ida %s vuelve a la pantalla de acceso con el motivo, sin ir a Google', async (_, consulta) => {
    const res = await pedir('GET', `/api/oauth/google${consulta}`);
    esperarError(res, ELIGE);
    expect(google.urlAutorizacion).not.toHaveBeenCalled();
  });

  test.each(['cliente', 'profesional'])('El state lleva el rol %s detrás de un valor aleatorio y coincide con la cookie', async (rol) => {
    const primero = await irAGoogle(rol);
    const segundo = await irAGoogle(rol);
    expect(primero.state).toMatch(new RegExp(`^[^.]{8,}\\.${rol}$`));
    expect(segundo.state).not.toBe(primero.state);
    expect(decodeURIComponent(primero.cookie.slice('oauth_estado='.length))).toBe(primero.state);
  });

  test.each(['cliente', 'profesional'])('El retorno crea una cuenta de %s y entrega su sesión', async (rol) => {
    const { state, cookie } = await irAGoogle(rol);
    const token = tokenDe(await retorno(state, cookie));
    const yo = await pedir('GET', '/api/usuarios/me', { token });
    expect(yo.cuerpo.usuario).toMatchObject({ email: 'ana@gmail.com', rol });
  });

  test.each([
    ['cliente', 'profesional'], ['profesional', 'cliente']
  ])('Si se cambia el rol del state de %s a %s se rechaza y no se crea nada', async (rol, cambiado) => {
    const { state, cookie } = await irAGoogle(rol);
    expect(state.endsWith(`.${rol}`)).toBe(true);
    const manipulado = state.slice(0, -rol.length) + cambiado;

    esperarError(await retorno(manipulado, cookie));
    expect(google.obtenerIdentidad).not.toHaveBeenCalled();
    expect(await datos.buscarPorEmail('ana@gmail.com')).toBeNull();
  });

  test.each(['abc123.admin', 'abc123.Cliente', 'abc123.', 'abc123'])(
    'Un state inventado "%s" se rechaza aunque la cookie coincida', async (state) => {
      esperarError(await retorno(state, `oauth_estado=${state}`));
      expect(await datos.buscarPorEmail('ana@gmail.com')).toBeNull();
    });

  test('Sin la cookie se rechaza', async () => {
    const { state } = await irAGoogle('cliente');
    esperarError(await retorno(state));
    expect(await datos.buscarPorEmail('ana@gmail.com')).toBeNull();
  });

  test.each([
    ['profesional', 'cliente'], ['cliente', 'profesional']
  ])('Cuenta activa de %s que elige %s: vuelve con el mensaje y no cambia', async (rol, elegido) => {
    await sesion('ana@gmail.com', rol);
    const antes = await datos.buscarPorEmail('ana@gmail.com');
    const { state, cookie } = await irAGoogle(elegido);

    esperarError(await retorno(state, cookie), `Este correo ya está registrado como ${rol}`);
    expect(await datos.buscarPorEmail('ana@gmail.com')).toEqual(antes);
  });

  test('El correo de un administrador vuelve con el mensaje de administrador', async () => {
    await sesionAdmin();
    identidad.email = 'jefe@example.com';
    const { state, cookie } = await irAGoogle('profesional');
    esperarError(await retorno(state, cookie), 'Este correo ya está registrado como administrador');
  });
});

describe('Un cliente recibe 403 en las rutas de profesional y de administrador', () => {
  const servicio = { sectorId: 1, titulo: 'Fugas', tipoPrecio: 'fijo', importe: '45', ivaIncluido: true };

  test.each([
    ['GET', '/api/perfil'],
    ['PUT', '/api/perfil', { cuerpo: { nombreComercial: 'Negocio', telefono: '600111222' } }],
    ['POST', '/api/perfil/servicios', { cuerpo: servicio }],
    ['PUT', '/api/perfil/servicios/1', { cuerpo: servicio }],
    ['DELETE', '/api/perfil/servicios/1'],
    ['PUT', '/api/perfil/logo', { imagen: PNG }],
    ['DELETE', '/api/perfil/logo'],
    ['POST', '/api/perfil/fotos', { imagen: PNG }],
    ['DELETE', '/api/perfil/fotos/1'],
    ['GET', '/api/usuarios'],
    ['GET', '/api/usuarios/1/activo'],
    ['GET', '/api/sectores/todos'],
    ['POST', '/api/sectores', { cuerpo: { nombre: 'Sector del cliente' } }],
    ['PATCH', '/api/sectores/1', { cuerpo: { nombre: 'Cambiado', activo: false } }]
  ])('%s %s', async (metodo, ruta, opciones = {}) => {
    const { token } = await sesion('cli@example.com', 'cliente');
    const antes = await logica.listarSectores({ incluirInactivos: true });

    const res = await pedir(metodo, ruta, { ...opciones, token });

    expect(res.status).toBe(403);
    expect(await logica.listarSectores({ incluirInactivos: true })).toEqual(antes);
  });

  test('DELETE /api/usuarios/<otro> responde 403 y la otra cuenta sigue activa', async () => {
    const otro = await sesion('pro@example.com', 'profesional');
    const { token } = await sesion('cli@example.com', 'cliente');
    const res = await pedir('DELETE', `/api/usuarios/${otro.usuario.id}`, { token });
    expect(res.status).toBe(403);
    expect((await logica.usuarioActivo(otro.usuario.id)).activo).toBe(true);
  });

  test('Las mismas rutas siguen abiertas para quien corresponde', async () => {
    const profesional = await sesion('pro@example.com', 'profesional');
    expect((await pedir('GET', '/api/perfil', { token: profesional.token })).status).toBe(200);
    const admin = await sesionAdmin();
    expect((await pedir('GET', '/api/usuarios', { token: admin.token })).status).toBe(200);
    expect((await pedir('GET', '/api/sectores/todos', { token: admin.token })).status).toBe(200);
  });
});
