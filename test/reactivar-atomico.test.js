// Tarea 3.1.1 (hito 3): reactivar una cuenta eliminada y borrar su perfil e imágenes es una sola
// operación: o todo o nada (D-17). El fallo se provoca en la base, sin depender de cómo se programe.
jest.mock('dotenv', () => ({ config: () => ({}) }));
jest.mock('dotenv/config', () => ({}));

// Envuelve el cliente real: la sentencia que casa con el fallo armado se cambia por una que
// falla de verdad en SQLite, y es la base la que deshace lo que tenga que deshacer.
const mockFallo = { casa: null, disparos: 0, cliente: null };

jest.mock('@libsql/client', () => {
  const real = jest.requireActual('@libsql/client');
  const ROTA = 'SELECT * FROM no_existe_fallo_provocado';

  function filtrar(sentencia, argumentos) {
    let sql = sentencia;
    let args = argumentos;
    if (Array.isArray(sentencia)) [sql, args] = sentencia;
    else if (typeof sentencia !== 'string') ({ sql, args } = sentencia);
    if (!mockFallo.casa || !mockFallo.casa(sql, Object.values(args || {}))) return null;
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
            const rota = filtrar(sentencia, args);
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
      mockFallo.cliente = real.createClient(configuracion);
      return envolver(mockFallo.cliente);
    }
  };
});

process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas';
for (const nombre of Object.keys(process.env)) {
  if (nombre.startsWith('TURSO_')) delete process.env[nombre];
}

const logica = require('../servidor/logica');
const datos = require('../servidor/datos');

const HORA = 60 * 60 * 1000;
const T0 = 1_800_000_000_000;
const EMAIL = 'ana@gmail.com';
const TIPOS = ['cliente', 'profesional'];
const TABLAS = ['servicios', 'perfil_sectores', 'perfil_ciudades', 'perfiles', 'imagenes'];

const JPG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(200)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), Buffer.alloc(200)]);

function crearCorreoFalso() {
  const enviados = [];
  return {
    enviados,
    enviarConfirmacion: async (email, token) => {
      enviados.push({ email, token });
    },
    ultimoToken: () => enviados[enviados.length - 1].token
  };
}

function crearGoogleFalso(identidad) {
  return {
    urlAutorizacion: (estado) => `https://google.test/auth?state=${estado}`,
    obtenerIdentidad: async (codigo) => {
      if (codigo !== 'codigo-valido') throw new Error('invalid_grant');
      return identidad;
    }
  };
}

let correo;
let ahora;

beforeEach(async () => {
  mockFallo.casa = null;
  mockFallo.disparos = 0;
  await datos.limpiar();
  correo = crearCorreoFalso();
  logica.configurarCorreo(correo);
  logica.configurarGoogle(crearGoogleFalso({ googleId: 'g-ana', email: EMAIL, emailVerificado: true }));
  ahora = T0;
  jest.spyOn(Date, 'now').mockImplementation(() => ahora);
});

afterEach(() => {
  mockFallo.casa = null;
  jest.restoreAllMocks();
});

const leer = () => datos.buscarPorEmail(EMAIL);

const VIAS = [
  ['el registro', () => logica.registrarUsuario(EMAIL, 'segunda2', 'profesional')],
  ['Google', () => logica.entrarConGoogle('codigo-valido', 'profesional')]
];

const borradoDe = (tabla) => (sql) => new RegExp(`DELETE\\s+FROM\\s+["\`]?${tabla}\\b`, 'i').test(sql);

// Solo casa con la escritura que deja la cuenta pendiente
function ponePendiente(sql, args) {
  if (!/UPDATE\s+usuarios\s+SET\b/i.test(sql)) return false;
  const cambios = sql.split(/\bSET\b/i)[1].split(/\bWHERE\b/i)[0];
  return /estado\s*=\s*'pendiente'/i.test(cambios) ||
    (/estado\s*=\s*[?:@$]/i.test(cambios) && args.includes('pendiente'));
}

// Contenido de las tablas que la reactivación tiene que vaciar, leído con el cliente real
async function guardado() {
  const contenido = {};
  for (const tabla of TABLAS) {
    const { rows } = await mockFallo.cliente.execute(`SELECT * FROM ${tabla}`);
    // Los BLOB llegan como ArrayBuffer, que Jest no sabe comparar bien aquí: se pasan a texto
    contenido[tabla] = rows.map((fila) => Object.fromEntries(Object.entries(fila).map(([columna, valor]) =>
      [columna, typeof valor === 'object' && valor !== null ? Buffer.from(valor).toString('base64') : valor])));
  }
  return contenido;
}

async function activar(email, password, rol) {
  await logica.registrarUsuario(email, password, rol);
  await logica.confirmarCuenta(correo.ultimoToken());
  const { token } = await logica.iniciarSesion(email, password);
  return logica.comprobarSesion(token);
}

// Perfil con sector, ciudad, servicio, logo y foto: hay al menos una fila en cada tabla
async function llenarPerfil(usuario, sector) {
  const [ciudad] = await logica.buscarCiudades('madrid');
  await logica.guardarPerfil(usuario, {
    nombreComercial: 'Fontanería Pérez',
    telefono: '600111222',
    sectores: [{ sectorId: sector.id, especialidad: 'General' }],
    ciudades: [ciudad.id]
  });
  await logica.crearServicio(usuario, {
    sectorId: sector.id, titulo: 'Cambio de grifo', tipoPrecio: 'fijo', importe: '45,50', ivaIncluido: true
  });
  const logo = await logica.subirLogo(usuario, PNG);
  const foto = await logica.subirFoto(usuario, JPG);
  return { logo, foto };
}

async function eliminadaConPerfil() {
  const usuario = await activar(EMAIL, 'primera1', 'profesional');
  const imagenes = await llenarPerfil(usuario, await logica.crearSector('Fontanería'));
  await logica.eliminarUsuario(usuario, usuario.id);
  const antes = { fila: await leer(), perfil: await guardado(), enviados: correo.enviados.length };
  for (const tabla of TABLAS) expect(antes.perfil[tabla].length).toBeGreaterThan(0);
  return { usuario, ...imagenes, ...antes };
}

async function fallar(casa, operacion) {
  mockFallo.casa = casa;
  try {
    await expect(operacion()).rejects.toThrow();
  } finally {
    mockFallo.casa = null;
  }
  // Sin esto la prueba podría pasar sin haber provocado nada
  expect(mockFallo.disparos).toBeGreaterThan(0);
}

async function comprobarNadaCambiado(antes) {
  expect(await leer()).toEqual(antes.fila);
  expect(antes.fila).toMatchObject({ estado: 'eliminado' });
  expect(await guardado()).toEqual(antes.perfil);
  expect(correo.enviados).toHaveLength(antes.enviados);
}

async function comprobarReintento(via, operacion, antes) {
  if (via === 'Google') {
    await expect(operacion()).resolves.toMatchObject({ usuario: { id: antes.usuario.id, rol: 'profesional' } });
    expect(await leer()).toMatchObject({ estado: 'activo', rol: 'profesional', google_id: 'g-ana' });
    expect(correo.enviados).toHaveLength(antes.enviados);
  } else {
    await operacion();
    expect(await leer()).toMatchObject({ id: antes.usuario.id, estado: 'pendiente', rol: 'profesional' });
    expect(correo.enviados).toHaveLength(antes.enviados + 1);
    await logica.confirmarCuenta(correo.ultimoToken());
    await expect(logica.iniciarSesion(EMAIL, 'segunda2')).resolves.toBeDefined();
  }
  expect(await guardado()).toEqual(Object.fromEntries(TABLAS.map((tabla) => [tabla, []])));
  await expect(logica.obtenerImagen(antes.logo.id)).rejects.toThrow();
  await expect(logica.obtenerImagen(antes.foto.id)).rejects.toThrow();
}

const CASOS = VIAS.flatMap(([via, operacion]) => TABLAS.map((tabla) => [tabla, via, operacion]));

describe('La base falla al borrar lo antiguo de una cuenta eliminada', () => {
  test.each(CASOS)('Fallo al borrar %s entrando por %s: todo queda como estaba y no se envía correo',
    async (tabla, _, operacion) => {
      const antes = await eliminadaConPerfil();

      await fallar(borradoDe(tabla), operacion);

      await comprobarNadaCambiado(antes);
    });

  test.each(CASOS)('Tras fallar al borrar %s, el reintento por %s termina sin perfil ni imágenes antiguos',
    async (tabla, via, operacion) => {
      const antes = await eliminadaConPerfil();
      await fallar(borradoDe(tabla), operacion);

      await comprobarReintento(via, operacion, antes);
    });
});

describe('La base falla en la escritura que reactiva la cuenta', () => {
  test.each(VIAS)('Entrando por %s no se borra nada ni se envía correo', async (_, operacion) => {
    const antes = await eliminadaConPerfil();

    await fallar(ponePendiente, operacion);

    await comprobarNadaCambiado(antes);
  });

  test.each(VIAS)('El reintento por %s termina sin perfil ni imágenes antiguos', async (via, operacion) => {
    const antes = await eliminadaConPerfil();
    await fallar(ponePendiente, operacion);

    await comprobarReintento(via, operacion, antes);
  });
});

describe('Sin fallos', () => {
  test.each(VIAS)('Reactivar por %s no borra el perfil ni las imágenes de otro profesional', async (via, operacion) => {
    const antes = await eliminadaConPerfil();
    const otro = await activar('luis@gmail.com', 'clave123', 'profesional');
    const [sector] = await logica.listarSectores();
    const suyas = await llenarPerfil(otro, sector);
    const perfil = await logica.obtenerPerfil(otro);

    await operacion();

    expect(await logica.obtenerPerfil(otro)).toEqual(perfil);
    await expect(logica.obtenerImagen(suyas.logo.id)).resolves.toBeDefined();
    await expect(logica.obtenerImagen(suyas.foto.id)).resolves.toBeDefined();
    await expect(logica.obtenerImagen(antes.foto.id)).rejects.toThrow();
  });

  test.each(TIPOS)('Una cuenta pendiente caducada de %s se sigue renovando', async (rol) => {
    await logica.registrarUsuario(EMAIL, 'primera1', rol);
    const enlaceViejo = correo.ultimoToken();
    ahora += 24 * HORA + 60 * 1000;

    await logica.registrarUsuario(EMAIL, 'segunda2', rol);

    expect(correo.enviados).toHaveLength(2);
    await expect(logica.confirmarCuenta(enlaceViejo)).rejects.toThrow();
    await logica.confirmarCuenta(correo.ultimoToken());
    await expect(logica.iniciarSesion(EMAIL, 'segunda2')).resolves.toMatchObject({ usuario: { rol } });
  });
});
