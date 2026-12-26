// Tarea 3.1.1 (hito 3): una cuenta solo se reactiva o renueva si no ha cambiado desde que se leyó.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas';

const logica = require('../servidor/logica');
const datos = require('../servidor/datos');

const HORA = 60 * 60 * 1000;
const T0 = 1_800_000_000_000;
const YA_EXISTE = 'El usuario ya existe';
const EMAIL = 'ana@gmail.com';
const TIPOS = ['cliente', 'profesional'];
const COMBINACIONES = TIPOS.flatMap((a) => TIPOS.map((b) => [a, b]));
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

// Ejecuta el cambio "del otro" justo antes de la primera escritura de datos.reactivar.
// Devuelve cómo quedó la cuenta tras ese cambio.
function interponer(cambio) {
  const real = datos.reactivar;
  const otro = {};
  otro.espia = jest.spyOn(datos, 'reactivar').mockImplementationOnce(async (...args) => {
    otro.resultado = await cambio();
    otro.fila = await leer();
    return real(...args);
  });
  return otro;
}

async function pendienteCaducada(rol) {
  await logica.registrarUsuario(EMAIL, 'primera1', rol);
  ahora += 24 * HORA + 60 * 1000;
}

async function activar(password, rol) {
  await logica.registrarUsuario(EMAIL, password, rol);
  await logica.confirmarCuenta(correo.ultimoToken());
}

async function sesion(password) {
  const { token } = await logica.iniciarSesion(EMAIL, password);
  return logica.comprobarSesion(token);
}

async function eliminada(rol) {
  await activar('primera1', rol);
  const usuario = await sesion('primera1');
  await logica.eliminarUsuario(usuario, usuario.id);
}

// Crea perfil, logo y foto, y devuelve lo que después debe seguir igual
async function llenarPerfil(usuario) {
  const sector = await logica.crearSector('Fontanería');
  const [ciudad] = await logica.buscarCiudades('madrid');
  await logica.guardarPerfil(usuario, {
    nombreComercial: 'Fontanería Pérez',
    telefono: '600111222',
    sectores: [{ sectorId: sector.id, especialidad: 'General' }],
    ciudades: [ciudad.id]
  });
  const logo = await logica.subirLogo(usuario, PNG);
  const foto = await logica.subirFoto(usuario, JPG);
  return { usuario, logo, foto, perfil: await logica.obtenerPerfil(usuario) };
}

async function comprobarPerfilIntacto({ usuario, logo, foto, perfil }) {
  expect(await logica.obtenerPerfil(usuario)).toEqual(perfil);
  await expect(logica.obtenerImagen(logo.id)).resolves.toBeDefined();
  await expect(logica.obtenerImagen(foto.id)).resolves.toBeDefined();
}

describe('Renovación de una cuenta caducada que cambia antes de escribir', () => {
  test.each(COMBINACIONES)(
    'El dueño entra con Google como %s mientras alguien se registra como %s: la cuenta queda como la dejó él',
    async (rolDueno, rolRegistro) => {
      await pendienteCaducada(rolDueno);
      const otro = interponer(() => conGoogle(rolDueno));

      await expect(logica.registrarUsuario(EMAIL, 'segunda2', rolRegistro)).rejects.toThrow(YA_EXISTE);

      expect(otro.espia).toHaveBeenCalled();
      expect(await leer()).toEqual(otro.fila);
      expect(otro.fila).toMatchObject({ estado: 'activo', rol: rolDueno });
      expect(correo.enviados).toHaveLength(1);
      await expect(logica.iniciarSesion(EMAIL, 'segunda2')).rejects.toThrow('Credenciales incorrectas');
    }
  );

  test.each(TIPOS)(
    'El dueño entra con Google con el tipo contrario (%s) al de la cuenta caducada: conserva el que eligió',
    async (rolDueno) => {
      await pendienteCaducada(otroTipo(rolDueno));
      const otro = interponer(() => conGoogle(rolDueno));

      await expect(logica.registrarUsuario(EMAIL, 'segunda2', otroTipo(rolDueno))).rejects.toThrow(YA_EXISTE);

      expect(await leer()).toEqual(otro.fila);
      expect(otro.fila).toMatchObject({ estado: 'activo', rol: rolDueno });
      expect(correo.enviados).toHaveLength(1);
    }
  );

  test.each(COMBINACIONES)(
    'Otro registro como %s la renueva antes que el registro como %s: vale el enlace del primero que escribió',
    async (rolPrimero, rolSegundo) => {
      await pendienteCaducada('profesional');
      const otro = interponer(async () => {
        await logica.registrarUsuario(EMAIL, 'ganadora1', rolPrimero);
        return correo.ultimoToken();
      });

      await expect(logica.registrarUsuario(EMAIL, 'perdedora2', rolSegundo)).rejects.toThrow(YA_EXISTE);

      expect(await leer()).toEqual(otro.fila);
      expect(correo.enviados).toHaveLength(2);
      await logica.confirmarCuenta(otro.resultado);
      await expect(logica.iniciarSesion(EMAIL, 'ganadora1')).resolves.toMatchObject({ usuario: { rol: rolPrimero } });
      await expect(logica.iniciarSesion(EMAIL, 'perdedora2')).rejects.toThrow('Credenciales incorrectas');
    }
  );
});

describe('Registro sobre una cuenta eliminada que cambia antes de escribir', () => {
  test.each(TIPOS)(
    'El dueño vuelve con Google y crea su perfil antes de que escriba el registro como %s: todo se conserva',
    async (rolRegistro) => {
      await eliminada('profesional');
      const otro = interponer(async () => {
        const { token } = await conGoogle('profesional');
        return llenarPerfil(await logica.comprobarSesion(token));
      });

      await expect(logica.registrarUsuario(EMAIL, 'segunda2', rolRegistro)).rejects.toThrow(YA_EXISTE);

      expect(await leer()).toEqual(otro.fila);
      expect(otro.fila).toMatchObject({ estado: 'activo', rol: 'profesional' });
      expect(correo.enviados).toHaveLength(1);
      await comprobarPerfilIntacto(otro.resultado);
    }
  );

  test.each(COMBINACIONES)(
    'Dos registros a la vez (%s gana a %s): solo uno escribe y solo se envía un correo',
    async (rolPrimero, rolSegundo) => {
      await eliminada('profesional');
      const enviadosAntes = correo.enviados.length;
      const otro = interponer(async () => {
        await logica.registrarUsuario(EMAIL, 'ganadora1', rolPrimero);
        return correo.ultimoToken();
      });

      await expect(logica.registrarUsuario(EMAIL, 'perdedora2', rolSegundo)).rejects.toThrow(YA_EXISTE);

      expect(await leer()).toEqual(otro.fila);
      expect(correo.enviados).toHaveLength(enviadosAntes + 1);
      await logica.confirmarCuenta(otro.resultado);
      await expect(logica.iniciarSesion(EMAIL, 'ganadora1')).resolves.toMatchObject({ usuario: { rol: rolPrimero } });
    }
  );
});

describe('Entrada con Google en una cuenta eliminada que cambia antes de escribir', () => {
  test('Ya activa del mismo tipo (registro confirmado): entra y conserva contraseña, perfil e imágenes', async () => {
    await eliminada('profesional');
    const otro = interponer(async () => {
      await activar('nueva123', 'profesional');
      return llenarPerfil(await sesion('nueva123'));
    });

    const { usuario } = await conGoogle('profesional');

    expect(otro.espia).toHaveBeenCalled();
    expect(usuario).toMatchObject({ id: otro.fila.id, rol: 'profesional' });
    expect(await leer()).toEqual({ ...otro.fila, google_id: 'g-ana' });
    await comprobarPerfilIntacto(otro.resultado);
    await expect(logica.iniciarSesion(EMAIL, 'nueva123')).resolves.toBeDefined();
  });

  test('Ya activa del mismo tipo (otra entrada con Google): no cambia nada ni se pierde el perfil', async () => {
    await eliminada('profesional');
    const otro = interponer(async () => {
      const { token } = await conGoogle('profesional');
      return llenarPerfil(await logica.comprobarSesion(token));
    });

    const { usuario } = await conGoogle('profesional');

    expect(usuario).toMatchObject({ id: otro.fila.id, rol: 'profesional' });
    expect(await leer()).toEqual(otro.fila);
    await comprobarPerfilIntacto(otro.resultado);
  });

  test.each(TIPOS)('Ya activa como %s y se entra con el otro tipo: 409 y nada cambia', async (rolActivo) => {
    await eliminada('profesional');
    const otro = interponer(async () => {
      await activar('nueva123', rolActivo);
      return rolActivo === 'profesional' ? llenarPerfil(await sesion('nueva123')) : null;
    });

    await expect(conGoogle(otroTipo(rolActivo)))
      .rejects.toMatchObject({ message: `Este correo ya está registrado como ${rolActivo}`, status: 409 });

    expect(await leer()).toEqual(otro.fila);
    if (otro.resultado) await comprobarPerfilIntacto(otro.resultado);
    await expect(logica.iniciarSesion(EMAIL, 'nueva123')).resolves.toBeDefined();
  });

  test.each(COMBINACIONES)(
    'Otro registro como %s la deja pendiente y se entra como %s: activa con el tipo elegido y sin la contraseña del registro',
    async (rolRegistro, rolElegido) => {
      await eliminada('profesional');
      const otro = interponer(async () => {
        await logica.registrarUsuario(EMAIL, 'ajena123', rolRegistro);
        return correo.ultimoToken();
      });

      const { usuario } = await conGoogle(rolElegido);

      expect(usuario).toMatchObject({ id: otro.fila.id, rol: rolElegido });
      expect(await leer()).toMatchObject({
        id: otro.fila.id, email: EMAIL, estado: 'activo', rol: rolElegido, google_id: 'g-ana', token_confirmacion: null
      });
      await expect(logica.iniciarSesion(EMAIL, 'ajena123')).rejects.toThrow('Credenciales incorrectas');
      await expect(logica.confirmarCuenta(otro.resultado)).rejects.toThrow('no es válido');
    }
  );
});

describe('datos.reactivar escribe solo si la fila no ha cambiado', () => {
  const NUEVO = { password: 'hash-nuevo', rol: 'cliente', tokenConfirmacion: 'enlace-nuevo', tokenExpira: T0 + 24 * HORA };
  const ESCRITA = {
    estado: 'pendiente', password: 'hash-nuevo', rol: 'cliente',
    token_confirmacion: 'enlace-nuevo', token_expira: T0 + 24 * HORA
  };

  async function fila(estado, tokenConfirmacion = null) {
    await datos.guardar({
      email: EMAIL, password: 'hash-antiguo', rol: 'profesional', estado,
      tokenConfirmacion, tokenExpira: tokenConfirmacion ? T0 - 1 : null
    });
    return leer();
  }

  test.each([
    ['pendiente con su enlace', 'pendiente', 'enlace-viejo'],
    ['eliminada sin enlace', 'eliminado', null],
    ['eliminada con enlace', 'eliminado', 'enlace-viejo']
  ])('Sin cambios (%s): devuelve true, queda pendiente con los datos nuevos y no toca otras cuentas', async (_, estado, enlace) => {
    const anterior = await fila(estado, enlace);
    await datos.guardar({ email: 'luis@gmail.com', password: 'hash-luis', rol: 'profesional', estado: 'eliminado' });
    const ajena = await datos.buscarPorEmail('luis@gmail.com');

    await expect(datos.reactivar(anterior.id, NUEVO, anterior)).resolves.toBe(true);

    expect(await leer()).toMatchObject({ id: anterior.id, email: EMAIL, ...ESCRITA });
    expect(await datos.buscarPorEmail('luis@gmail.com')).toEqual(ajena);
  });

  // [caso, estado y enlace de la fila, lo que dice "anterior" que había]
  test.each([
    ['solo cambió el estado, con enlace', ['pendiente', 'enlace-viejo'], { estado: 'eliminado' }],
    ['solo cambió el estado, sin enlace', ['activo', null], { estado: 'eliminado' }],
    ['solo cambió el enlace por otro', ['pendiente', 'enlace-de-otro'], { token_confirmacion: 'enlace-viejo' }],
    ['había enlace y ahora no', ['eliminado', null], { token_confirmacion: 'enlace-viejo' }],
    ['no había enlace y ahora sí', ['eliminado', 'enlace-de-otro'], { token_confirmacion: null }]
  ])('Si %s: devuelve false y la fila queda intacta', async (_, [estado, enlace], leido) => {
    const actual = await fila(estado, enlace);

    await expect(datos.reactivar(actual.id, NUEVO, { ...actual, ...leido })).resolves.toBe(false);

    expect(await leer()).toEqual(actual);
  });

  test('Repetido con la misma lectura: la segunda escritura devuelve false', async () => {
    const anterior = await fila('eliminado');
    await datos.reactivar(anterior.id, NUEVO, anterior);
    const primera = await leer();

    await expect(datos.reactivar(anterior.id, { ...NUEVO, password: 'hash-segundo', tokenConfirmacion: 'otro' }, anterior))
      .resolves.toBe(false);

    expect(await leer()).toEqual(primera);
  });
});
