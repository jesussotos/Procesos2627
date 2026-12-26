// Tarea 3.3 (hito 3): límite de registros por conexión, en la lógica y en los datos.
jest.mock('dotenv', () => ({ config: () => ({}) }));
jest.mock('dotenv/config', () => ({}));

process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas';
for (const nombre of Object.keys(process.env)) {
  if (nombre.startsWith('TURSO_')) delete process.env[nombre];
}

const logica = require('../servidor/logica');
const datos = require('../servidor/datos');

const DEMASIADOS = 'Se han hecho demasiados registros desde esta conexión. Espera un poco e inténtalo más tarde';
const HORA = 60 * 60 * 1000;
const T0 = 1_800_000_000_000;
const IP = '203.0.113.7';
const OTRA_IP = '198.51.100.20';

beforeEach(async () => {
  await datos.limpiar();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('datos.anotarIntentoRegistro(ip, ahora, desde, maximo)', () => {
  const anotar = (ip, ahora, desde = 0, maximo = 3) => datos.anotarIntentoRegistro(ip, ahora, desde, maximo);

  test('Anota hasta el máximo y después devuelve false', async () => {
    expect(await anotar(IP, 100)).toBe(true);
    expect(await anotar(IP, 200)).toBe(true);
    expect(await anotar(IP, 300)).toBe(true);
    expect(await anotar(IP, 400)).toBe(false);
  });

  test('Cada IP se cuenta por separado', async () => {
    expect(await anotar(IP, 100, 0, 1)).toBe(true);
    expect(await anotar(IP, 200, 0, 1)).toBe(false);
    expect(await anotar(OTRA_IP, 200, 0, 1)).toBe(true);
  });

  test('Un intento rechazado no queda anotado', async () => {
    await anotar(IP, 100, 0, 2);
    await anotar(IP, 200, 0, 2);
    expect(await anotar(IP, 300, 0, 2)).toBe(false);
    // Caducado el primero solo queda uno: el rechazado no cuenta
    expect(await anotar(IP, 400, 100, 2)).toBe(true);
  });

  test('Límite justo: cuenta lo posterior a desde, no lo que es igual', async () => {
    await anotar(IP, 100, 0, 1);
    expect(await anotar(IP, 200, 99, 1)).toBe(false);
    expect(await anotar(IP, 200, 100, 1)).toBe(true);
  });

  test('Borra los intentos caducados de todas las IP', async () => {
    await anotar(IP, 100);
    expect(await anotar(OTRA_IP, 200, 100)).toBe(true);
    // Con desde = 0 el intento de IP contaría si siguiera guardado
    expect(await anotar(IP, 300, 0, 1)).toBe(true);
  });

  test('No borra los intentos de otra IP que siguen vigentes', async () => {
    await anotar(IP, 100);
    expect(await anotar(OTRA_IP, 200, 99)).toBe(true);
    expect(await anotar(IP, 300, 0, 1)).toBe(false);
  });

  test('Llamadas simultáneas no superan el máximo', async () => {
    const resultados = await Promise.all(Array.from({ length: 20 }, () => anotar(IP, 100, 0, 5)));
    expect(resultados.filter((r) => r === true)).toHaveLength(5);
    expect(resultados.filter((r) => r === false)).toHaveLength(15);
    expect(await anotar(IP, 200, 0, 6)).toBe(true);
    expect(await anotar(IP, 300, 0, 6)).toBe(false);
  });

  test('limpiar() vacía los intentos', async () => {
    await anotar(IP, 100, 0, 1);
    expect(await anotar(IP, 200, 0, 1)).toBe(false);
    await datos.limpiar();
    expect(await anotar(IP, 300, 0, 1)).toBe(true);
  });
});

describe('logica.comprobarLimiteRegistro(ip)', () => {
  let ahora;

  beforeEach(() => {
    ahora = T0;
    jest.spyOn(Date, 'now').mockImplementation(() => ahora);
  });

  const comprobar = (ip = IP) => logica.comprobarLimiteRegistro(ip);
  const rechazo = { status: 429, message: DEMASIADOS };

  async function agotar(ip = IP) {
    for (let i = 0; i < 5; i += 1) await comprobar(ip);
  }

  test('Deja pasar 5 y el sexto lanza un 429 con el mensaje; otra IP sigue pasando', async () => {
    await agotar();
    await expect(comprobar()).rejects.toMatchObject(rechazo);
    await comprobar(OTRA_IP);
  });

  test('La hora se mide con Date.now: caduca justo a los 60 minutos', async () => {
    await agotar();
    ahora = T0 + HORA - 1;
    await expect(comprobar()).rejects.toMatchObject(rechazo);
    ahora = T0 + HORA;
    await agotar();
    await expect(comprobar()).rejects.toMatchObject(rechazo);
  });

  test('registrarUsuario no aplica el límite por sí sola', async () => {
    logica.configurarCorreo({ enviarConfirmacion: async () => {} });
    for (let i = 0; i < 8; i += 1) {
      await logica.registrarUsuario(`directa${i}@example.com`, '123456', 'cliente');
    }
    expect(await datos.buscarPorEmail('directa7@example.com')).not.toBeNull();
  });
});
