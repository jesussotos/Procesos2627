// Tarea 3.3 (hito 3): límite de registros por conexión, por HTTP. Sin .env, sin Brevo ni Google reales.
// La IP del visitante se simula con X-Forwarded-For y la hora, sustituyendo solo Date.now.
jest.mock('dotenv', () => ({ config: () => ({}) }));
jest.mock('dotenv/config', () => ({}));

// Envuelve el cliente real: con el fallo armado, toda sentencia sobre los intentos de registro se
// cambia por una que falla de verdad en SQLite, sin depender de cómo se programe.
const mockFallo = { activo: false, disparos: 0 };

jest.mock('@libsql/client', () => {
  const real = jest.requireActual('@libsql/client');
  const ROTA = 'SELECT * FROM no_existe_fallo_provocado';

  function filtrar(sentencia) {
    let sql = sentencia;
    if (Array.isArray(sentencia)) [sql] = sentencia;
    else if (typeof sentencia !== 'string') ({ sql } = sentencia);
    if (!mockFallo.activo || !/intentos_registro/i.test(sql)) return null;
    mockFallo.disparos += 1;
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

  return { ...real, createClient: (configuracion) => envolver(real.createClient(configuracion)) };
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

// La API llama a app.listen al cargarse: se anula para que no abra su puerto
jest.spyOn(require('express').application, 'listen').mockImplementation(() => {});
const app = require('../servidor/api').app || require('../servidor/api');
const logica = require('../servidor/logica');
const datos = require('../servidor/datos');

const DEMASIADOS = 'Se han hecho demasiados registros desde esta conexión. Espera un poco e inténtalo más tarde';
const MINUTO = 60 * 1000;
const HORA = 60 * MINUTO;
const T0 = 1_800_000_000_000;
const IP = '203.0.113.7';
const OTRA_IP = '198.51.100.20';

let servidor;
let base;
let correo;
let ahora;
let numero = 0;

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
  mockFallo.activo = false;
  mockFallo.disparos = 0;
  await datos.limpiar();
  const enviados = [];
  correo = {
    enviados,
    enviarConfirmacion: async (email, token) => { enviados.push({ email, token }); },
    ultimoToken: () => enviados[enviados.length - 1].token
  };
  logica.configurarCorreo(correo);
  let cuentas = 0;
  logica.configurarGoogle({
    urlAutorizacion: (estado) => `https://google.test/auth?state=${estado}`,
    obtenerIdentidad: async () => {
      cuentas += 1;
      return { googleId: `g-${cuentas}`, email: `google${cuentas}@gmail.com`, emailVerificado: true };
    }
  });
  ahora = T0;
  jest.spyOn(Date, 'now').mockImplementation(() => ahora);
});

afterEach(() => {
  mockFallo.activo = false;
  Date.now.mockRestore();
});

async function pedir(metodo, ruta, { ip, cuerpo, crudo, cookie, tipo = 'application/json' } = {}) {
  const cabeceras = {};
  if (ip) cabeceras['X-Forwarded-For'] = ip;
  if (cookie) cabeceras.Cookie = cookie;
  if (cuerpo !== undefined || crudo !== undefined) cabeceras['Content-Type'] = tipo;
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

const RUTA = '/api/usuarios/registro';
const emailNuevo = () => `persona${++numero}@example.com`;

// Un registro correcto con un correo que no se ha usado
const registrar = (ip = IP, { email = emailNuevo(), rol = 'cliente' } = {}) =>
  pedir('POST', RUTA, { ip, cuerpo: { email, password: '123456', rol } });

async function estados(veces, ip = IP) {
  const lista = [];
  for (let i = 0; i < veces; i += 1) lista.push((await registrar(ip)).status);
  return lista;
}

async function agotar(ip = IP) {
  expect(await estados(5, ip)).toEqual([201, 201, 201, 201, 201]);
}

function esperarLimite(res) {
  expect(res.status).toBe(429);
  expect(res.cuerpo).toEqual({ error: DEMASIADOS });
}

async function entrarConGoogle(rol, ip = IP) {
  const ida = await pedir('GET', `/api/oauth/google?rol=${rol}`, { ip });
  expect(ida.status).toBe(302);
  const state = new URL(ida.destino).searchParams.get('state');
  const cookie = ida.cookies.map((c) => c.split(';')[0]).find((c) => c.startsWith('oauth_estado='));
  const vuelta = await pedir('GET', `/api/oauth/google/retorno?code=codigo&state=${encodeURIComponent(state)}`, { ip, cookie });
  expect(vuelta.status).toBe(302);
  expect(new URL(vuelta.destino, base).hash.startsWith('#google=')).toBe(true);
}

describe('Criterio 1: 5 registros por hora y por IP', () => {
  test.each(['cliente', 'profesional'])('El sexto registro de %s es un 429, sin crear la cuenta ni enviar correo', async (rol) => {
    for (let i = 0; i < 5; i += 1) expect((await registrar(IP, { rol })).status).toBe(201);

    esperarLimite(await registrar(IP, { rol, email: 'sexto@example.com' }));
    expect(await datos.buscarPorEmail('sexto@example.com')).toBeNull();
    expect(correo.enviados).toHaveLength(5);
  });

  test('Clientes y profesionales suman en el mismo límite', async () => {
    for (const rol of ['cliente', 'profesional', 'cliente', 'profesional', 'cliente']) {
      expect((await registrar(IP, { rol })).status).toBe(201);
    }
    esperarLimite(await registrar(IP, { rol: 'profesional' }));
  });

  test('Peticiones simultáneas: solo pasan 5', async () => {
    const respuestas = await Promise.all(Array.from({ length: 15 }, () => registrar(IP)));
    const codigos = respuestas.map((r) => r.status).sort();

    expect(codigos).toEqual([...Array(5).fill(201), ...Array(10).fill(429)]);
    respuestas.filter((r) => r.status === 429).forEach(esperarLimite);
    expect(correo.enviados).toHaveLength(5);
  });

  test('Si la base falla al contar: 500 genérico y no se registra a nadie', async () => {
    mockFallo.activo = true;
    const res = await registrar(IP, { email: 'fallo@example.com' });

    expect(mockFallo.disparos).toBeGreaterThan(0);
    expect(res.status).toBe(500);
    expect(typeof res.cuerpo.error).toBe('string');
    expect(res.texto).not.toMatch(/no_existe|SQLITE|no such table|intentos_registro/i);
    expect(await datos.buscarPorEmail('fallo@example.com')).toBeNull();
    expect(correo.enviados).toHaveLength(0);
  });
});

describe('Criterio 2: cuentan los intentos que llegan, salgan bien o mal', () => {
  const valido = { email: 'x@example.com', password: '123456', rol: 'cliente' };

  test.each([
    ['sin rol', { cuerpo: { ...valido, rol: undefined } }],
    ['con rol admin', { cuerpo: { ...valido, rol: 'admin' } }],
    ['sin email ni contraseña', { cuerpo: { rol: 'cliente' } }],
    ['con un objeto vacío', { cuerpo: {} }],
    ['sin cuerpo', {}],
    ['con JSON mal formado', { crudo: '{mal' }],
    ['que no es JSON', { crudo: 'hola', tipo: 'text/plain' }]
  ])('5 intentos %s agotan el límite', async (_, opciones) => {
    for (let i = 0; i < 5; i += 1) {
      expect((await pedir('POST', RUTA, { ip: IP, ...opciones })).status).toBe(400);
    }
    esperarLimite(await registrar(IP));
    expect(correo.enviados).toHaveLength(0);
  });

  test('Los intentos con un correo repetido también cuentan', async () => {
    const email = 'repetido@example.com';
    expect((await registrar(IP, { email })).status).toBe(201);
    for (let i = 0; i < 4; i += 1) expect((await registrar(IP, { email })).status).toBe(400);

    esperarLimite(await registrar(IP));
    expect(correo.enviados).toHaveLength(1);
  });

  test.each([
    ['JSON mal formado', '{mal'],
    ['un cuerpo demasiado grande', JSON.stringify({ email: 'a'.repeat(300 * 1024) })]
  ])('Agotado el límite, %s recibe 429: se comprueba antes de leer el cuerpo', async (_, crudo) => {
    await agotar();
    esperarLimite(await pedir('POST', RUTA, { ip: IP, crudo }));
  });
});

describe('Criterio 1 y 2: la hora es móvil y los rechazados no cuentan', () => {
  test('Un milisegundo antes de la hora sigue el 429; al cumplirse se puede otra vez', async () => {
    await agotar();
    ahora = T0 + HORA - 1;
    esperarLimite(await registrar());
    ahora = T0 + HORA;
    expect(await estados(6)).toEqual([201, 201, 201, 201, 201, 429]);
  });

  test('Cada intento deja de contar 60 minutos después de hacerse, uno a uno', async () => {
    for (let i = 0; i < 5; i += 1) {
      ahora = T0 + i * 10 * MINUTO;
      expect((await registrar()).status).toBe(201);
    }

    ahora = T0 + HORA - 1;
    esperarLimite(await registrar());
    ahora = T0 + HORA;
    expect(await estados(2)).toEqual([201, 429]);
    ahora = T0 + HORA + 10 * MINUTO - 1;
    esperarLimite(await registrar());
    ahora = T0 + HORA + 10 * MINUTO;
    expect(await estados(2)).toEqual([201, 429]);
  });

  test('No es una ventana fija: 4 intentos al final de una hora siguen contando en la siguiente', async () => {
    expect((await registrar()).status).toBe(201);
    ahora = T0 + HORA - MINUTO;
    expect(await estados(4)).toEqual([201, 201, 201, 201]);
    ahora = T0 + HORA + MINUTO;
    expect(await estados(2)).toEqual([201, 429]);
  });

  test('Los rechazados con 429 no cuentan ni alargan la espera', async () => {
    await agotar();
    ahora = T0 + 59 * MINUTO;
    expect(await estados(8)).toEqual(Array(8).fill(429));
    ahora = T0 + HORA;
    await agotar();
  });
});

describe('Criterio 3: la IP es la del visitante, no la del proxy', () => {
  test('Dos visitantes detrás del mismo proxy tienen cada uno su límite', async () => {
    await agotar(IP);
    esperarLimite(await registrar(IP));
    await agotar(OTRA_IP);
    esperarLimite(await registrar(OTRA_IP));
  });

  test('Inventarse direcciones anteriores en X-Forwarded-For no evita el límite', async () => {
    for (let i = 1; i <= 5; i += 1) {
      expect((await registrar(`10.0.0.${i}, ${IP}`)).status).toBe(201);
    }
    esperarLimite(await registrar(`10.0.0.6, ${IP}`));
    esperarLimite(await registrar(`10.0.0.7, 10.0.0.8, ${IP}`));
    esperarLimite(await registrar(IP));
  });

  test('Solo decide la última dirección: compartir la primera no mezcla visitantes', async () => {
    await agotar(`10.0.0.1, ${IP}`);
    esperarLimite(await registrar(`10.0.0.1, ${IP}`));
    expect((await registrar(`10.0.0.1, ${OTRA_IP}`)).status).toBe(201);
  });

  test('Sin X-Forwarded-For se limita por la dirección de la conexión', async () => {
    await agotar(null);
    esperarLimite(await registrar(null));
    expect((await registrar(IP)).status).toBe(201);
  });
});

describe('IPv6: se cuenta por red /64', () => {
  async function agotarCon(direcciones) {
    for (const direccion of direcciones) expect((await registrar(direccion)).status).toBe(201);
  }

  test('Las direcciones de una misma /64, escritas de cualquier forma, suman', async () => {
    await agotarCon([
      '2001:db8:1:2::1',
      '2001:DB8:1:2::2',
      '2001:0db8:0001:0002:0000:0000:0000:0003',
      '2001:db8:1:2:aaaa:bbbb:cccc:dddd',
      '2001:db8:1:2:0:0:0:5'
    ]);
    esperarLimite(await registrar('2001:0DB8:0001:0002::6'));
  });

  test('El :: que abrevia parte de la red da la misma /64', async () => {
    await agotarCon([
      '2001:db8::1',
      '2001:db8:0:0:5:6:7:8',
      '2001:0db8:0000:0000::9',
      '2001:db8::5:6:7:8',
      '2001:DB8:0::2'
    ]);
    esperarLimite(await registrar('2001:db8:0:0::3'));
  });

  test.each([
    ['cambia el cuarto bloque', '2001:db8:1:3::1'],
    ['cambia el tercer bloque', '2001:db8:2:2::1'],
    ['los mismos números en otra posición', '2001:db8::1:2:0:1']
  ])('Otra /64 (%s) cuenta por separado', async (_, otra) => {
    await agotar('2001:db8:1:2::1');
    esperarLimite(await registrar('2001:db8:1:2::1'));
    expect((await registrar(otra)).status).toBe(201);
  });

  test('Una IPv4 escrita como IPv6 cuenta como esa IPv4', async () => {
    await agotarCon([IP, `::ffff:${IP}`, `::FFFF:${IP}`, `0:0:0:0:0:ffff:${IP}`, IP]);
    esperarLimite(await registrar(`::ffff:${IP}`));
    esperarLimite(await registrar(IP));
  });

  // 203.0.113.7 es cb00:7107 en hexadecimal
  test('La forma hexadecimal de una IPv4 escrita como IPv6 también cuenta como esa IPv4', async () => {
    await agotar(IP);
    esperarLimite(await registrar('::ffff:cb00:7107'));
  });

  test('Dos IPv4 distintas escritas como IPv6 cuentan por separado', async () => {
    await agotar(`::ffff:${IP}`);
    esperarLimite(await registrar(`::ffff:${IP}`));
    await agotar(`::ffff:${OTRA_IP}`);
    esperarLimite(await registrar(OTRA_IP));
  });
});

describe('Criterio 4: el resto no tiene este límite', () => {
  test('Agotado el límite, iniciar sesión, confirmar y buscar siguen funcionando', async () => {
    const email = 'activa@example.com';
    expect((await registrar(IP, { email })).status).toBe(201);
    const enlace = correo.ultimoToken();
    expect(await estados(4)).toEqual([201, 201, 201, 201]);
    esperarLimite(await registrar());

    const confirmar = await pedir('GET', `/api/usuarios/confirmar?token=${enlace}`, { ip: IP });
    expect(confirmar.status).toBe(302);
    expect((await datos.buscarPorEmail(email)).estado).toBe('activo');

    for (let i = 0; i < 8; i += 1) {
      const login = await pedir('POST', '/api/usuarios/login', { ip: IP, cuerpo: { email, password: '123456' } });
      expect(login.status).toBe(200);
      const ciudades = await pedir('GET', '/api/ciudades?q=madrid', { ip: IP });
      expect(ciudades.status).toBe(200);
      expect((await pedir('GET', `/api/profesionales?ciudad=${ciudades.cuerpo[0].id}`, { ip: IP })).status).toBe(200);
      expect((await pedir('GET', '/api/sectores', { ip: IP })).status).toBe(200);
    }
  });

  test('Inicios de sesión, confirmaciones y búsquedas no gastan registros', async () => {
    const [ciudad] = (await pedir('GET', '/api/ciudades?q=madrid', { ip: IP })).cuerpo;
    for (let i = 0; i < 8; i += 1) {
      await pedir('POST', '/api/usuarios/login', { ip: IP, cuerpo: { email: 'nadie@example.com', password: '123456' } });
      await pedir('GET', '/api/usuarios/confirmar?token=inventado', { ip: IP });
      expect((await pedir('GET', `/api/profesionales?ciudad=${ciudad.id}`, { ip: IP })).status).toBe(200);
    }
    await agotar();
    esperarLimite(await registrar());
  });

  test('Las cuentas creadas con Google no cuentan', async () => {
    for (let i = 0; i < 6; i += 1) await entrarConGoogle(i % 2 ? 'cliente' : 'profesional');
    await agotar();
    esperarLimite(await registrar());
  });

  test('Con el límite agotado se puede crear una cuenta con Google', async () => {
    await agotar();
    esperarLimite(await registrar());
    await entrarConGoogle('cliente');
    expect((await datos.buscarPorEmail('google1@gmail.com')).estado).toBe('activo');
  });
});
