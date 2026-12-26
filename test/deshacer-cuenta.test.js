// Tarea 3.1.2 (hito 3): deshacer un registro y activar una cuenta solo si no ha cambiado mientras tanto.
jest.mock('dotenv', () => ({ config: () => ({}) }));
jest.mock('dotenv/config', () => ({}));

// El cliente es el real: solo se guarda para leer las tablas del perfil tal como quedan
const mockBase = { cliente: null };

jest.mock('@libsql/client', () => {
  const real = jest.requireActual('@libsql/client');
  return {
    ...real,
    createClient: (configuracion) => {
      mockBase.cliente = real.createClient(configuracion);
      return mockBase.cliente;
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
const SIN_CORREO = 'No se pudo enviar el correo de confirmación. Inténtalo de nuevo más tarde';
const SIN_GOOGLE = 'No se pudo completar el acceso con Google. Inténtalo de nuevo';
const NO_VALIDO = 'El enlace de confirmación no es válido o ya se ha usado';
const TIPOS = ['cliente', 'profesional'];
const COMBINACIONES = TIPOS.flatMap((a) => TIPOS.map((b) => [a, b]));
const TABLAS = ['servicios', 'perfil_sectores', 'perfil_ciudades', 'perfiles', 'imagenes', 'clientes'];
const otroTipo = (rol) => (rol === 'cliente' ? 'profesional' : 'cliente');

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
  await datos.limpiar();
  correo = crearCorreoFalso();
  logica.configurarCorreo(correo);
  logica.configurarGoogle(crearGoogleFalso({ googleId: 'g-ana', email: EMAIL, emailVerificado: true }));
  ahora = T0;
  jest.spyOn(Date, 'now').mockImplementation(() => ahora);
});

afterEach(() => {
  jest.restoreAllMocks();
});

const leer = () => datos.buscarPorEmail(EMAIL);
const conGoogle = (rol) => logica.entrarConGoogle('codigo-valido', rol);
const caducar = () => { ahora += 24 * HORA + 60 * 1000; };

// Contenido de las tablas del perfil. Los BLOB se pasan a texto para que Jest los compare bien
async function guardado() {
  const contenido = {};
  for (const tabla of TABLAS) {
    const { rows } = await mockBase.cliente.execute(`SELECT * FROM ${tabla}`);
    contenido[tabla] = rows.map((fila) => Object.fromEntries(Object.entries(fila).map(([columna, valor]) =>
      [columna, typeof valor === 'object' && valor !== null ? Buffer.from(valor).toString('base64') : valor])));
  }
  return contenido;
}

const SIN_DATOS = Object.fromEntries(TABLAS.map((tabla) => [tabla, []]));

async function activar(password, rol) {
  await logica.registrarUsuario(EMAIL, password, rol);
  await logica.confirmarCuenta(correo.ultimoToken());
}

async function sesion(password) {
  const { token } = await logica.iniciarSesion(EMAIL, password);
  return logica.comprobarSesion(token);
}

// Profesional: perfil, servicio, logo y foto. Cliente: sus datos
async function crearDatos(usuario) {
  const [ciudad] = await logica.buscarCiudades('madrid');
  if (usuario.rol === 'cliente') {
    await logica.guardarCliente(usuario, { nombre: 'Ana García', telefono: '600111222', ciudadId: ciudad.id });
  } else {
    // El sector puede existir ya: se crean datos antes de eliminar la cuenta y otra vez al volver
    const sector = (await logica.listarSectores()).find((s) => s.nombre === 'Fontanería')
      || await logica.crearSector('Fontanería');
    await logica.guardarPerfil(usuario, {
      nombreComercial: 'Fontanería Pérez',
      telefono: '600111222',
      sectores: [{ sectorId: sector.id, especialidad: 'General' }],
      ciudades: [ciudad.id]
    });
    await logica.crearServicio(usuario, {
      sectorId: sector.id, titulo: 'Cambio de grifo', tipoPrecio: 'fijo', importe: '45', ivaIncluido: true
    });
    await logica.subirLogo(usuario, PNG);
    await logica.subirFoto(usuario, JPG);
  }
  const contenido = await guardado();
  expect(contenido[usuario.rol === 'cliente' ? 'clientes' : 'imagenes'].length).toBeGreaterThan(0);
  return contenido;
}

async function eliminada(rol) {
  await activar('primera1', rol);
  const usuario = await sesion('primera1');
  await crearDatos(usuario);
  await logica.eliminarUsuario(usuario, usuario.id);
  expect(await leer()).toMatchObject({ estado: 'eliminado' });
}

async function eliminarPorAdmin() {
  const { id } = await leer();
  await datos.guardar({ email: 'jefe@gmail.com', password: 'x', rol: 'admin', estado: 'activo' });
  const admin = await datos.buscarPorEmail('jefe@gmail.com');
  await logica.eliminarUsuario({ id: admin.id, email: admin.email, rol: 'admin' }, id);
  expect(await leer()).toMatchObject({ estado: 'eliminado' });
}

// El envío del correo falla después de que "el otro" haga su cambio
function fallarCorreoTras(cambio = async () => {}) {
  const otro = {};
  logica.configurarCorreo({
    enviarConfirmacion: async (email, token) => {
      logica.configurarCorreo(correo);
      otro.enlace = token;
      try {
        otro.resultado = await cambio(token);
        otro.fila = await leer();
        otro.datos = await guardado();
        otro.hecho = true;
      } catch (error) {
        // Se guarda aparte: si no, la prueba lo confundiría con el fallo del correo
        otro.error = error;
      }
      throw new Error('Brevo caído');
    }
  });
  return otro;
}

function comprobarInterposicion(otro) {
  expect(otro.error).toBeUndefined();
  expect(otro.hecho).toBe(true);
}

// Ejecuta el cambio "del otro" justo antes de la primera llamada a esa función de datos
function interponer(funcion, cambio) {
  const real = datos[funcion];
  const otro = {};
  otro.espia = jest.spyOn(datos, funcion).mockImplementationOnce(async (...args) => {
    otro.resultado = await cambio();
    otro.fila = await leer();
    otro.datos = await guardado();
    otro.hecho = true;
    return real(...args);
  });
  return otro;
}

async function duenoConGoogle(rol) {
  const { token } = await conGoogle(rol);
  await crearDatos(await logica.comprobarSesion(token));
  return token;
}

const registrar = (rol, password = 'segunda2') => logica.registrarUsuario(EMAIL, password, rol);

async function comprobarQueNadaCambia(otro) {
  expect(await leer()).toEqual(otro.fila);
  expect(await guardado()).toEqual(otro.datos);
}

async function comprobarReintentoDeRegistro(rol) {
  await registrar(rol, 'tercera3');
  await logica.confirmarCuenta(correo.ultimoToken());
  await expect(logica.iniciarSesion(EMAIL, 'tercera3')).resolves.toMatchObject({ usuario: { rol } });
}

describe('Fallo de correo al volver a registrar una cuenta eliminada', () => {
  test.each(COMBINACIONES)(
    'El dueño entra con Google como %s durante el registro como %s: sigue activa, con sus datos y su sesión',
    async (rolDueno, rolRegistro) => {
      await eliminada('profesional');
      const otro = fallarCorreoTras(() => duenoConGoogle(rolDueno));

      await expect(registrar(rolRegistro)).rejects.toThrow(SIN_CORREO);

      comprobarInterposicion(otro);
      expect(otro.fila).toMatchObject({ estado: 'activo', rol: rolDueno });
      await comprobarQueNadaCambia(otro);
      await expect(logica.comprobarSesion(otro.resultado)).resolves.toMatchObject({ rol: rolDueno });
    }
  );

  test.each(TIPOS)(
    'Otro registro como %s renueva el enlace mientras el primer envío sigue en curso: vale el del segundo',
    async (rol) => {
      await eliminada('profesional');
      const otro = fallarCorreoTras(async () => {
        caducar();
        await registrar(rol, 'ganadora1');
        return correo.ultimoToken();
      });

      await expect(registrar('profesional')).rejects.toThrow(SIN_CORREO);

      comprobarInterposicion(otro);
      await comprobarQueNadaCambia(otro);
      await logica.confirmarCuenta(otro.resultado);
      await expect(logica.iniciarSesion(EMAIL, 'ganadora1')).resolves.toMatchObject({ usuario: { rol } });
    }
  );

  test.each(COMBINACIONES)(
    'Sin interferencias (era %s, se registra como %s): vuelve a eliminada, el enlace no vale y se puede reintentar',
    async (rolAnterior, rolRegistro) => {
      await eliminada(rolAnterior);
      const { id } = await leer();
      const otro = fallarCorreoTras();

      await expect(registrar(rolRegistro)).rejects.toThrow(SIN_CORREO);

      comprobarInterposicion(otro);
      expect(await leer()).toMatchObject({ id, estado: 'eliminado', token_confirmacion: null });
      await expect(logica.confirmarCuenta(otro.enlace)).rejects.toThrow(NO_VALIDO);
      await comprobarReintentoDeRegistro(rolRegistro);
      expect((await leer()).id).toBe(id);
    }
  );
});

describe('Fallo de correo en un alta nueva', () => {
  test.each(COMBINACIONES)(
    'El dueño entra con Google como %s durante el alta como %s: la cuenta no se borra',
    async (rolDueno, rolRegistro) => {
      const otro = fallarCorreoTras(() => duenoConGoogle(rolDueno));

      await expect(registrar(rolRegistro)).rejects.toThrow(SIN_CORREO);

      comprobarInterposicion(otro);
      expect(otro.fila).toMatchObject({ estado: 'activo', rol: rolDueno });
      await comprobarQueNadaCambia(otro);
      await expect(logica.comprobarSesion(otro.resultado)).resolves.toMatchObject({ rol: rolDueno });
    }
  );

  test.each(TIPOS)('El dueño solo entra con Google como %s, sin crear nada: la cuenta no se borra', async (rol) => {
    const otro = fallarCorreoTras(async () => (await conGoogle(rol)).token);

    await expect(registrar(rol)).rejects.toThrow(SIN_CORREO);

    comprobarInterposicion(otro);
    expect(otro.fila).toMatchObject({ estado: 'activo', rol });
    await comprobarQueNadaCambia(otro);
    await expect(logica.comprobarSesion(otro.resultado)).resolves.toMatchObject({ rol });
  });

  test.each(TIPOS)('El dueño entra con Google como %s y elimina la cuenta durante el envío: queda como eliminada', async (rol) => {
    const otro = fallarCorreoTras(async () => {
      const { token } = await conGoogle(rol);
      const usuario = await logica.comprobarSesion(token);
      await crearDatos(usuario);
      await logica.eliminarUsuario(usuario, usuario.id);
    });

    await expect(registrar(rol)).rejects.toThrow(SIN_CORREO);

    comprobarInterposicion(otro);
    expect(otro.fila).toMatchObject({ estado: 'eliminado' });
    await comprobarQueNadaCambia(otro);
  });

  test.each(TIPOS)('El enlace de %s llega y se confirma aunque el envío acabe en error: la cuenta no se borra', async (rol) => {
    const otro = fallarCorreoTras((enlace) => logica.confirmarCuenta(enlace));

    await expect(registrar(rol)).rejects.toThrow(SIN_CORREO);

    comprobarInterposicion(otro);
    await comprobarQueNadaCambia(otro);
    await expect(logica.iniciarSesion(EMAIL, 'segunda2')).resolves.toMatchObject({ usuario: { rol } });
  });

  test('Otro registro renueva el enlace mientras el primer envío sigue en curso: la cuenta no se borra', async () => {
    const otro = fallarCorreoTras(async () => {
      caducar();
      await registrar('cliente', 'ganadora1');
      return correo.ultimoToken();
    });

    await expect(registrar('profesional')).rejects.toThrow(SIN_CORREO);

    comprobarInterposicion(otro);
    await comprobarQueNadaCambia(otro);
    await logica.confirmarCuenta(otro.resultado);
    await expect(logica.iniciarSesion(EMAIL, 'ganadora1')).resolves.toBeDefined();
  });

  test.each(TIPOS)('Sin interferencias (%s): la fila desaparece, el enlace no vale y se puede reintentar', async (rol) => {
    const otro = fallarCorreoTras();

    await expect(registrar(rol)).rejects.toThrow(SIN_CORREO);

    comprobarInterposicion(otro);
    expect(await leer()).toBeNull();
    await expect(logica.confirmarCuenta(otro.enlace)).rejects.toThrow(NO_VALIDO);
    await comprobarReintentoDeRegistro(rol);
  });
});

async function comprobarGoogleRechazado(rolElegido) {
  await expect(conGoogle(rolElegido)).rejects.toMatchObject({ message: SIN_GOOGLE, status: 409 });
}

// Tras el rechazo: sigue igual y el reintento empieza de cero
async function comprobarSigueEliminadaYReintento(otro, rolElegido) {
  expect(otro.hecho).toBe(true);
  expect(otro.fila).toMatchObject({ estado: 'eliminado' });
  await comprobarQueNadaCambia(otro);

  const { token, usuario } = await conGoogle(rolElegido);

  expect(usuario).toMatchObject({ id: otro.fila.id, rol: rolElegido });
  await expect(logica.comprobarSesion(token)).resolves.toMatchObject({ rol: rolElegido });
  expect(await leer()).toMatchObject({ estado: 'activo', rol: rolElegido, google_id: 'g-ana' });
  expect(await guardado()).toEqual(SIN_DATOS);
}

const CASOS_GOOGLE = TIPOS.flatMap((rol) => [[rol, 'el mismo', rol], [rol, 'el otro', otroTipo(rol)]]);

describe('La cuenta se elimina mientras alguien entra en ella con Google', () => {
  test.each(CASOS_GOOGLE)('Leída como activa (%s), entrando con %s tipo: 409, sigue eliminada y el reintento empieza de cero',
    async (rolCuenta, _, rolElegido) => {
      await activar('primera1', rolCuenta);
      await crearDatos(await sesion('primera1'));
      const otro = interponer('vincularGoogle', eliminarPorAdmin);

      await comprobarGoogleRechazado(rolElegido);

      await comprobarSigueEliminadaYReintento(otro, rolElegido);
      await expect(logica.iniciarSesion(EMAIL, 'primera1')).rejects.toThrow('Credenciales incorrectas');
    });

  test.each(TIPOS)('Ya vinculada a Google (%s) y eliminada antes de vincular: 409', async (rol) => {
    await duenoConGoogle(rol);
    const otro = interponer('vincularGoogle', eliminarPorAdmin);

    await comprobarGoogleRechazado(rol);

    await comprobarSigueEliminadaYReintento(otro, rol);
  });

  test.each(CASOS_GOOGLE)('Leída como pendiente (%s), entrando con %s tipo: 409, sigue eliminada y el reintento empieza de cero',
    async (rolCuenta, _, rolElegido) => {
      await registrar(rolCuenta, 'primera1');
      const enlace = correo.ultimoToken();
      const otro = interponer('vincularGoogle', eliminarPorAdmin);

      await comprobarGoogleRechazado(rolElegido);

      await comprobarSigueEliminadaYReintento(otro, rolElegido);
      await expect(logica.confirmarCuenta(enlace)).rejects.toThrow(NO_VALIDO);
      await expect(logica.iniciarSesion(EMAIL, 'primera1')).rejects.toThrow('Credenciales incorrectas');
    });

  test.each(CASOS_GOOGLE)('Leída como eliminada (%s), entrando con %s tipo, y eliminada otra vez antes de vincular: 409',
    async (rolCuenta, _, rolElegido) => {
      await eliminada(rolCuenta);
      const otro = interponer('vincularGoogle', eliminarPorAdmin);

      await comprobarGoogleRechazado(rolElegido);

      await comprobarSigueEliminadaYReintento(otro, rolElegido);
    });

  test.each(COMBINACIONES)(
    'Leída como eliminada, activada por otro como %s y eliminada de nuevo antes de vincular (se entra como %s): 409',
    async (rolOtro, rolElegido) => {
      await eliminada('profesional');
      let otro;
      const primero = interponer('reactivar', async () => {
        await duenoConGoogle(rolOtro);
        otro = interponer('vincularGoogle', eliminarPorAdmin);
      });

      await comprobarGoogleRechazado(rolElegido);

      expect(primero.hecho).toBe(true);
      await comprobarSigueEliminadaYReintento(otro, rolElegido);
    }
  );
});

describe('La cuenta cambia entre leer el enlace y confirmar', () => {
  async function comprobarNoConfirma(otro, enlace) {
    await expect(logica.confirmarCuenta(enlace)).rejects.toThrow(NO_VALIDO);
    expect(otro.hecho).toBe(true);
    await comprobarQueNadaCambia(otro);
  }

  async function pendiente(rol) {
    await registrar(rol, 'primera1');
    return correo.ultimoToken();
  }

  test.each(TIPOS)('Se elimina (%s): no se activa', async (rol) => {
    const enlace = await pendiente(rol);
    const otro = interponer('confirmar', eliminarPorAdmin);

    await comprobarNoConfirma(otro, enlace);

    expect(await leer()).toMatchObject({ estado: 'eliminado' });
  });

  test.each(TIPOS)('Cambia de enlace (otro registro como %s): no se activa y vale el enlace nuevo', async (rol) => {
    const enlace = await pendiente('profesional');
    const otro = interponer('confirmar', async () => {
      caducar();
      await registrar(rol, 'ganadora1');
      return correo.ultimoToken();
    });

    await comprobarNoConfirma(otro, enlace);

    expect(await leer()).toMatchObject({ estado: 'pendiente' });
    await logica.confirmarCuenta(otro.resultado);
    await expect(logica.iniciarSesion(EMAIL, 'ganadora1')).resolves.toMatchObject({ usuario: { rol } });
  });

  test.each(COMBINACIONES)('La activa su dueño con Google como %s (registrada como %s): no se cambia nada',
    async (rolDueno, rolCuenta) => {
      const enlace = await pendiente(rolCuenta);
      const otro = interponer('confirmar', () => duenoConGoogle(rolDueno));

      await comprobarNoConfirma(otro, enlace);

      expect(otro.fila).toMatchObject({ estado: 'activo', rol: rolDueno });
      await expect(logica.comprobarSesion(otro.resultado)).resolves.toMatchObject({ rol: rolDueno });
    });

  test('El mismo enlace se usa dos veces a la vez: la segunda confirmación responde que ya se ha usado', async () => {
    const enlace = await pendiente('cliente');
    const otro = interponer('confirmar', () => logica.confirmarCuenta(enlace));

    await comprobarNoConfirma(otro, enlace);

    expect(otro.resultado).toEqual({ email: EMAIL });
  });
});

describe('Funciones de datos: una escritura condicionada que devuelve true o false', () => {
  const AJENO = 'luis@gmail.com';

  async function fila(estado, tokenConfirmacion, email = EMAIL) {
    await datos.guardar({
      email, password: 'hash', rol: 'profesional', estado,
      tokenConfirmacion, tokenExpira: tokenConfirmacion ? T0 + HORA : null
    });
    return datos.buscarPorEmail(email);
  }

  const FUNCIONES = [
    ['volverAEliminado', (cuenta, enlace) => datos.volverAEliminado(cuenta.id, enlace)],
    ['eliminarPorEmail', (cuenta, enlace) => datos.eliminarPorEmail(cuenta.email, enlace)],
    ['confirmar', (cuenta, enlace) => datos.confirmar(cuenta.id, enlace)]
  ];

  const RECHAZOS = [
    ['pendiente con otro enlace', 'pendiente', 'enlace-de-otro', 'enlace'],
    ['pendiente con enlace y se espera null', 'pendiente', 'enlace', null],
    ['pendiente sin enlace y se espera uno', 'pendiente', null, 'enlace'],
    ['activa con ese enlace', 'activo', 'enlace', 'enlace'],
    ['activa sin enlace', 'activo', null, 'enlace'],
    ['eliminada con ese enlace', 'eliminado', 'enlace', 'enlace'],
    ['eliminada sin enlace', 'eliminado', null, 'enlace']
  ];

  describe.each(FUNCIONES)('datos.%s', (_, llamar) => {
    test.each(RECHAZOS)('Cuenta %s: devuelve false y la fila queda intacta', async (caso, estado, enlace, esperado) => {
      const antes = await fila(estado, enlace);

      await expect(llamar(antes, esperado)).resolves.toBe(false);

      expect(await leer()).toEqual(antes);
    });

    test('Cuenta que no existe: devuelve false y no toca las demás', async () => {
      const ajena = await fila('pendiente', 'enlace', AJENO);

      await expect(llamar({ id: ajena.id + 1000, email: EMAIL }, 'enlace')).resolves.toBe(false);

      expect(await datos.buscarPorEmail(AJENO)).toEqual(ajena);
    });
  });

  test('volverAEliminado: devuelve true, la deja eliminada y sin enlace, no toca otras y repetido devuelve false', async () => {
    const antes = await fila('pendiente', 'enlace');
    const ajena = await fila('pendiente', 'enlace', AJENO);

    await expect(datos.volverAEliminado(antes.id, 'enlace')).resolves.toBe(true);

    const despues = await leer();
    expect(despues).toMatchObject({
      id: antes.id, email: EMAIL, password: 'hash', rol: 'profesional', estado: 'eliminado', token_confirmacion: null
    });
    await expect(datos.volverAEliminado(antes.id, 'enlace')).resolves.toBe(false);
    expect(await leer()).toEqual(despues);
    expect(await datos.buscarPorEmail(AJENO)).toEqual(ajena);
  });

  test('eliminarPorEmail: devuelve true, borra solo esa fila y repetido devuelve false', async () => {
    await fila('pendiente', 'enlace');
    const ajena = await fila('pendiente', 'enlace', AJENO);

    await expect(datos.eliminarPorEmail(EMAIL, 'enlace')).resolves.toBe(true);

    expect(await leer()).toBeNull();
    await expect(datos.eliminarPorEmail(EMAIL, 'enlace')).resolves.toBe(false);
    expect(await datos.buscarPorEmail(AJENO)).toEqual(ajena);
  });

  test('confirmar: devuelve true, activa solo esa cuenta y repetido devuelve false', async () => {
    const antes = await fila('pendiente', 'enlace');
    const ajena = await fila('pendiente', 'enlace', AJENO);

    await expect(datos.confirmar(antes.id, 'enlace')).resolves.toBe(true);

    const despues = await leer();
    expect(despues).toMatchObject({ id: antes.id, password: 'hash', rol: 'profesional', estado: 'activo' });
    await expect(datos.confirmar(antes.id, 'enlace')).resolves.toBe(false);
    expect(await leer()).toEqual(despues);
    expect(await datos.buscarPorEmail(AJENO)).toEqual(ajena);
  });

  test.each(TIPOS)('vincularGoogle con una cuenta eliminada, eligiendo %s: devuelve false y no cambia nada', async (rol) => {
    for (const enlace of [null, 'enlace']) {
      await datos.limpiar();
      const antes = await fila('eliminado', enlace);

      await expect(datos.vincularGoogle(antes.id, 'g-ana', 'inutilizable', rol)).resolves.toBe(false);

      expect(await leer()).toEqual(antes);
    }
  });
});
