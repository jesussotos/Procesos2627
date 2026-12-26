// Tarea 3.1 (hito 3): cuentas de cliente y tipo de cuenta elegido al registrarse (D-37).
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas';

const bcrypt = require('bcryptjs');
const logica = require('../servidor/logica');
const datos = require('../servidor/datos');

const HORA = 60 * 60 * 1000;
const T0 = 1_800_000_000_000;
const ELIGE = 'Elige si eres cliente o profesional';
const SIN_CORREO = 'No se pudo enviar el correo de confirmación. Inténtalo de nuevo más tarde';
const TIPOS = ['cliente', 'profesional'];
const otroTipo = (rol) => (rol === 'cliente' ? 'profesional' : 'cliente');

const ROLES_NO_VALIDOS = [
  ['ausente', undefined],
  ['null', null],
  ['vacío', ''],
  ['admin', 'admin'],
  ['con mayúscula', 'Cliente'],
  ['con espacios', ' cliente '],
  ['lista', ['cliente']],
  ['objeto', { rol: 'cliente' }],
  ['objeto que se convierte en cliente', { toString: () => 'cliente' }]
];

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

const correoQueFalla = () => ({
  enviarConfirmacion: async () => { throw new Error('Brevo caído'); }
});

function crearGoogleFalso(identidad) {
  return {
    urlAutorizacion: jest.fn((estado) => `https://google.test/auth?state=${estado}`),
    obtenerIdentidad: jest.fn(async (codigo) => {
      if (codigo !== 'codigo-valido') throw new Error('invalid_grant');
      return identidad;
    })
  };
}

let correo;
let ahora;

beforeEach(async () => {
  await datos.limpiar();
  correo = crearCorreoFalso();
  logica.configurarCorreo(correo);
  logica.configurarGoogle(null);
  ahora = T0;
  jest.spyOn(Date, 'now').mockImplementation(() => ahora);
});

afterEach(() => {
  jest.restoreAllMocks();
});

const caducar = () => { ahora += 24 * HORA + 60 * 1000; };
const cuantas = async () => (await datos.obtenerTodos()).length;

async function activa(email, password, rol) {
  await logica.registrarUsuario(email, password, rol);
  await logica.confirmarCuenta(correo.ultimoToken());
  return datos.buscarPorEmail(email);
}

async function sesionDe(email, password = '123456') {
  const { token } = await logica.iniciarSesion(email, password);
  return logica.comprobarSesion(token);
}

async function crearSesion(email, rol) {
  await activa(email, '123456', rol);
  return sesionDe(email);
}

async function admin(email = 'jefe@gmail.com', password = 'clave-admin') {
  await datos.guardar({ email, password: await bcrypt.hash(password, 10), rol: 'admin', estado: 'activo' });
  return datos.buscarPorEmail(email);
}

async function eliminada(email, password, rol) {
  await activa(email, password, rol);
  const sesion = await sesionDe(email, password);
  await logica.eliminarUsuario(sesion, sesion.id);
  return datos.buscarPorEmail(email);
}

async function entrar(email, rol, googleId = `g-${email}`) {
  logica.configurarGoogle(crearGoogleFalso({ googleId, email, emailVerificado: true }));
  return logica.entrarConGoogle('codigo-valido', rol);
}

async function datosPerfil() {
  const sector = (await logica.listarSectores({ incluirInactivos: true })).find((s) => s.nombre === 'Fontanería')
    || await logica.crearSector('Fontanería');
  const [ciudad] = await logica.buscarCiudades('madrid');
  return {
    nombreComercial: 'Fontanería Pérez',
    telefono: '600111222',
    sectores: [{ sectorId: sector.id, especialidad: 'General' }],
    ciudades: [ciudad.id]
  };
}

async function profesionalConTodo(email = 'pro@gmail.com') {
  const usuario = await crearSesion(email, 'profesional');
  const entrada = await datosPerfil();
  const perfil = await logica.guardarPerfil(usuario, entrada);
  const entradaServicio = {
    sectorId: entrada.sectores[0].sectorId, titulo: 'Fugas', tipoPrecio: 'fijo', importe: '45', ivaIncluido: true
  };
  const servicio = await logica.crearServicio(usuario, entradaServicio);
  const logo = await logica.subirLogo(usuario, PNG);
  const foto = await logica.subirFoto(usuario, JPG);
  return { usuario, entrada, entradaServicio, perfilId: perfil.id, servicio, logo, foto };
}

describe('Validación del tipo de cuenta', () => {
  test.each(ROLES_NO_VALIDOS)('registrarUsuario rechaza el rol %s con 400, sin guardar ni enviar correo', async (_, rol) => {
    await expect(logica.registrarUsuario('ana@gmail.com', '123456', rol))
      .rejects.toMatchObject({ message: ELIGE, status: 400 });
    expect(await datos.buscarPorEmail('ana@gmail.com')).toBeNull();
    expect(correo.enviados).toHaveLength(0);
  });

  test.each(ROLES_NO_VALIDOS)('urlAccesoGoogle rechaza el rol %s sin contactar con Google', (_, rol) => {
    const google = crearGoogleFalso({});
    logica.configurarGoogle(google);
    let error;
    try {
      logica.urlAccesoGoogle('abc', rol);
    } catch (e) {
      error = e;
    }
    expect(error).toMatchObject({ message: ELIGE, status: 400 });
    expect(google.urlAutorizacion).not.toHaveBeenCalled();
  });

  test.each(ROLES_NO_VALIDOS)('entrarConGoogle rechaza el rol %s sin contactar con Google ni crear cuenta', async (_, rol) => {
    const google = crearGoogleFalso({ googleId: 'g-1', email: 'ana@gmail.com', emailVerificado: true });
    logica.configurarGoogle(google);
    await expect(logica.entrarConGoogle('codigo-valido', rol))
      .rejects.toMatchObject({ message: ELIGE, status: 400 });
    expect(google.obtenerIdentidad).not.toHaveBeenCalled();
    expect(await cuantas()).toBe(0);
  });

  test('Un rol no válido no renueva un enlace caducado ni toca la cuenta', async () => {
    await logica.registrarUsuario('ana@gmail.com', 'primera1', 'profesional');
    caducar();
    const antes = await datos.buscarPorEmail('ana@gmail.com');
    await expect(logica.registrarUsuario('ana@gmail.com', 'segunda2', 'admin'))
      .rejects.toMatchObject({ status: 400 });
    expect(await datos.buscarPorEmail('ana@gmail.com')).toEqual(antes);
    expect(correo.enviados).toHaveLength(1);
  });
});

describe('Registro de cliente con correo', () => {
  test('Queda pendiente, recibe el correo, confirma y entra como cliente', async () => {
    const alta = await logica.registrarUsuario('cli@gmail.com', '123456', 'cliente');
    expect(alta).toEqual({ email: 'cli@gmail.com', rol: 'cliente', estado: 'pendiente' });
    expect(correo.enviados).toHaveLength(1);
    expect(correo.enviados[0].email).toBe('cli@gmail.com');
    await expect(logica.iniciarSesion('cli@gmail.com', '123456'))
      .rejects.toThrow('Debes confirmar tu correo antes de iniciar sesión');

    await logica.confirmarCuenta(correo.ultimoToken());
    const { token, usuario } = await logica.iniciarSesion('cli@gmail.com', '123456');
    expect(usuario.rol).toBe('cliente');
    expect((await logica.comprobarSesion(token)).rol).toBe('cliente');
  });

  test('El enlace vale 24 horas: a las 24 justas sirve y un milisegundo después no', async () => {
    await logica.registrarUsuario('a@gmail.com', '123456', 'cliente');
    const enlaceA = correo.ultimoToken();
    await logica.registrarUsuario('b@gmail.com', '123456', 'cliente');
    const enlaceB = correo.ultimoToken();
    const caduca = Number((await datos.buscarPorEmail('a@gmail.com')).token_expira);
    expect(caduca).toBe(T0 + 24 * HORA);

    ahora = caduca;
    await expect(logica.confirmarCuenta(enlaceA)).resolves.toEqual({ email: 'a@gmail.com' });
    ahora = caduca + 1;
    await expect(logica.confirmarCuenta(enlaceB)).rejects.toThrow('ha caducado');
  });

  test('Un enlace caducado se renueva registrándose otra vez (D-36)', async () => {
    await logica.registrarUsuario('cli@gmail.com', 'primera1', 'cliente');
    const viejo = correo.ultimoToken();
    const { id } = await datos.buscarPorEmail('cli@gmail.com');
    caducar();

    const alta = await logica.registrarUsuario('cli@gmail.com', 'segunda2', 'cliente');
    expect(alta).toEqual({ email: 'cli@gmail.com', rol: 'cliente', estado: 'pendiente' });
    await expect(logica.confirmarCuenta(viejo)).rejects.toThrow('no es válido');
    await logica.confirmarCuenta(correo.ultimoToken());
    const { usuario } = await logica.iniciarSesion('cli@gmail.com', 'segunda2');
    expect(usuario).toMatchObject({ id, rol: 'cliente' });
  });

  test('Una cuenta de cliente eliminada se reactiva con el mismo id (D-17)', async () => {
    const fila = await eliminada('cli@gmail.com', 'primera1', 'cliente');
    expect(fila.estado).toBe('eliminado');

    const alta = await logica.registrarUsuario('cli@gmail.com', 'segunda2', 'cliente');
    expect(alta).toEqual({ email: 'cli@gmail.com', rol: 'cliente', estado: 'pendiente' });
    await logica.confirmarCuenta(correo.ultimoToken());
    const { usuario } = await logica.iniciarSesion('cli@gmail.com', 'segunda2');
    expect(usuario).toMatchObject({ id: fila.id, rol: 'cliente' });
  });

  test('Si falla el correo de un alta nueva de cliente no queda cuenta', async () => {
    logica.configurarCorreo(correoQueFalla());
    await expect(logica.registrarUsuario('cli@gmail.com', '123456', 'cliente')).rejects.toThrow(SIN_CORREO);
    expect(await datos.buscarPorEmail('cli@gmail.com')).toBeNull();
  });

  test.each(TIPOS)('Si falla el correo al renovar un enlace caducado de %s con el otro tipo, la cuenta queda como estaba', async (rol) => {
    await logica.registrarUsuario('ana@gmail.com', 'primera1', rol);
    caducar();
    const antes = await datos.buscarPorEmail('ana@gmail.com');
    logica.configurarCorreo(correoQueFalla());

    await expect(logica.registrarUsuario('ana@gmail.com', 'segunda2', otroTipo(rol))).rejects.toThrow(SIN_CORREO);

    const despues = await datos.buscarPorEmail('ana@gmail.com');
    expect(despues).toEqual(antes);
    expect(despues.rol).toBe(rol);
  });
});

describe('Un correo, un solo tipo de cuenta', () => {
  test.each(TIPOS)('Cuenta activa de %s: registrarse con el otro tipo responde "El usuario ya existe" sin cambios', async (rol) => {
    const antes = await activa('ana@gmail.com', 'primera1', rol);
    for (const email of ['ana@gmail.com', ' ANA@Gmail.com ']) {
      await expect(logica.registrarUsuario(email, 'segunda2', otroTipo(rol))).rejects.toThrow('El usuario ya existe');
    }
    expect(await datos.buscarPorEmail('ana@gmail.com')).toEqual(antes);
    expect(correo.enviados).toHaveLength(1);
    expect(await cuantas()).toBe(1);
  });

  test.each(TIPOS)('Cuenta pendiente vigente de %s: tampoco cambia, ni justo en el límite de las 24 horas', async (rol) => {
    await logica.registrarUsuario('ana@gmail.com', 'primera1', rol);
    const antes = await datos.buscarPorEmail('ana@gmail.com');
    ahora = Number(antes.token_expira);

    await expect(logica.registrarUsuario('ana@gmail.com', 'segunda2', otroTipo(rol))).rejects.toThrow('El usuario ya existe');
    expect(await datos.buscarPorEmail('ana@gmail.com')).toEqual(antes);
    expect(correo.enviados).toHaveLength(1);
  });

  test.each(TIPOS)('Pendiente caducada de %s: puede volver con el otro tipo', async (rol) => {
    await logica.registrarUsuario('ana@gmail.com', 'primera1', rol);
    const { id, token_expira: caduca } = await datos.buscarPorEmail('ana@gmail.com');
    ahora = Number(caduca) + 1;

    const alta = await logica.registrarUsuario('ana@gmail.com', 'segunda2', otroTipo(rol));
    expect(alta.rol).toBe(otroTipo(rol));
    await logica.confirmarCuenta(correo.ultimoToken());
    const { usuario } = await logica.iniciarSesion('ana@gmail.com', 'segunda2');
    expect(usuario).toMatchObject({ id, rol: otroTipo(rol) });
    expect(await cuantas()).toBe(1);
  });

  test.each(TIPOS)('Eliminada de %s: puede volver con el otro tipo', async (rol) => {
    const { id } = await eliminada('ana@gmail.com', 'primera1', rol);

    const alta = await logica.registrarUsuario('ana@gmail.com', 'segunda2', otroTipo(rol));
    expect(alta.rol).toBe(otroTipo(rol));
    await logica.confirmarCuenta(correo.ultimoToken());
    const { usuario } = await logica.iniciarSesion('ana@gmail.com', 'segunda2');
    expect(usuario).toMatchObject({ id, rol: otroTipo(rol) });
    await expect(logica.iniciarSesion('ana@gmail.com', 'primera1')).rejects.toThrow('Credenciales incorrectas');
  });

  test.each([
    ['con correo', async (email) => { await activa(email, 'nueva123', 'cliente'); }],
    ['con Google', async (email) => { await entrar(email, 'cliente'); }]
  ])('Una profesional eliminada que vuelve como cliente %s no conserva perfil ni imágenes', async (_, volver) => {
    const { usuario, perfilId, logo, foto } = await profesionalConTodo('pro@gmail.com');
    await logica.eliminarUsuario(usuario, usuario.id);

    await volver('pro@gmail.com');

    expect((await datos.buscarPorEmail('pro@gmail.com')).rol).toBe('cliente');
    await expect(logica.obtenerFichaPublica(perfilId)).rejects.toThrow('no está disponible');
    await expect(logica.obtenerImagen(logo.id)).rejects.toThrow('Imagen no encontrada');
    await expect(logica.obtenerImagen(foto.id)).rejects.toThrow('Imagen no encontrada');
  });
});

describe('Un cliente no usa las funciones de profesional ni de administrador', () => {
  test.each([
    ['obtenerPerfil', (c) => logica.obtenerPerfil(c)],
    ['guardarPerfil', (c, p) => logica.guardarPerfil(c, p.entrada)],
    ['crearServicio', (c, p) => logica.crearServicio(c, p.entradaServicio)],
    ['editarServicio de otro', (c, p) => logica.editarServicio(c, p.servicio.id, p.entradaServicio)],
    ['borrarServicio de otro', (c, p) => logica.borrarServicio(c, p.servicio.id)],
    ['subirLogo', (c) => logica.subirLogo(c, PNG)],
    ['quitarLogo', (c) => logica.quitarLogo(c)],
    ['subirFoto', (c) => logica.subirFoto(c, JPG)],
    ['quitarFoto de otro', (c, p) => logica.quitarFoto(c, p.foto.id)],
    ['eliminarUsuario de otro', (c, p) => logica.eliminarUsuario(c, p.usuario.id)]
  ])('%s responde 403 y no cambia lo del profesional', async (_, accion) => {
    const profesional = await profesionalConTodo();
    const antes = await logica.obtenerPerfil(profesional.usuario);
    const cliente = await crearSesion('cli@gmail.com', 'cliente');

    await expect((async () => accion(cliente, profesional))()).rejects.toMatchObject({ status: 403 });

    expect(await logica.obtenerPerfil(profesional.usuario)).toEqual(antes);
    expect((await logica.usuarioActivo(profesional.usuario.id)).activo).toBe(true);
  });
});

describe('Acceso con Google según el tipo', () => {
  test('urlAccesoGoogle admite los dos tipos', () => {
    logica.configurarGoogle(crearGoogleFalso({}));
    for (const rol of TIPOS) expect(logica.urlAccesoGoogle('abc', rol)).toContain('state=abc');
  });

  test.each(TIPOS)('Una cuenta nueva se crea como %s, activa y sin correo', async (rol) => {
    const { token, usuario } = await entrar('nueva@gmail.com', rol);
    expect(usuario).toEqual({ id: expect.anything(), email: 'nueva@gmail.com', rol });
    expect((await logica.comprobarSesion(token)).rol).toBe(rol);
    expect((await datos.buscarPorId(usuario.id)).estado).toBe('activo');
    expect(correo.enviados).toHaveLength(0);
    await expect(logica.registrarUsuario('nueva@gmail.com', '123456', otroTipo(rol))).rejects.toThrow('El usuario ya existe');
  });

  test.each(TIPOS)('Cuenta activa de %s con el mismo tipo: se vincula y conserva la contraseña', async (rol) => {
    const fila = await activa('ana@gmail.com', 'mi-clave', rol);
    const { usuario } = await entrar('ana@gmail.com', rol, 'g-ana');
    expect(usuario).toMatchObject({ id: fila.id, rol });
    expect((await datos.buscarPorId(fila.id)).google_id).toBe('g-ana');
    await expect(logica.iniciarSesion('ana@gmail.com', 'mi-clave')).resolves.toBeDefined();
  });

  test.each(TIPOS)('Cuenta activa de %s con el otro tipo: 409 y la cuenta no cambia', async (rol) => {
    const antes = await activa('ana@gmail.com', 'mi-clave', rol);
    await expect(entrar('ana@gmail.com', otroTipo(rol), 'g-ana'))
      .rejects.toMatchObject({ message: `Este correo ya está registrado como ${rol}`, status: 409 });
    expect(await datos.buscarPorId(antes.id)).toEqual(antes);
    expect(await cuantas()).toBe(1);
    const { usuario } = await logica.iniciarSesion('ana@gmail.com', 'mi-clave');
    expect(usuario.rol).toBe(rol);
  });

  test.each(TIPOS)('El administrador no entra con Google eligiendo %s', async (rol) => {
    const antes = await admin('jefe@gmail.com');
    await expect(entrar('jefe@gmail.com', rol))
      .rejects.toMatchObject({ message: 'Este correo ya está registrado como administrador', status: 409 });
    expect(await datos.buscarPorId(antes.id)).toEqual(antes);
  });

  test.each(TIPOS)('Cuenta de %s ya vinculada a ese googleId: con el otro tipo, 409 aunque cambie el correo de Google', async (rol) => {
    const { usuario } = await entrar('ana@gmail.com', rol, 'g-ana');
    const antes = await datos.buscarPorId(usuario.id);
    for (const email of ['ana@gmail.com', 'ana.nueva@gmail.com']) {
      await expect(entrar(email, otroTipo(rol), 'g-ana'))
        .rejects.toMatchObject({ message: `Este correo ya está registrado como ${rol}`, status: 409 });
    }
    expect(await datos.buscarPorId(usuario.id)).toEqual(antes);
    expect(await cuantas()).toBe(1);
  });

  test.each(TIPOS)('Pendiente de %s que entra con su mismo tipo queda activa con ese tipo', async (rol) => {
    await logica.registrarUsuario('ana@gmail.com', 'primera1', rol);
    const { usuario } = await entrar('ana@gmail.com', rol);
    expect(usuario.rol).toBe(rol);
    expect((await datos.buscarPorId(usuario.id)).estado).toBe('activo');
  });

  test.each([
    ['cliente', 'vigente'], ['profesional', 'vigente'], ['cliente', 'caducada'], ['profesional', 'caducada']
  ])('Sin confirmar como %s (%s): entra con el otro tipo, sin la contraseña ni el enlace del registro', async (rol, plazo) => {
    await logica.registrarUsuario('ana@gmail.com', 'clave-ajena', rol);
    const enlace = correo.ultimoToken();
    const { id } = await datos.buscarPorEmail('ana@gmail.com');
    if (plazo === 'caducada') caducar();

    const { token, usuario } = await entrar('ana@gmail.com', otroTipo(rol), 'g-ana');

    expect(usuario).toMatchObject({ id, rol: otroTipo(rol) });
    expect((await logica.comprobarSesion(token)).rol).toBe(otroTipo(rol));
    const fila = await datos.buscarPorId(id);
    expect(fila).toMatchObject({ estado: 'activo', rol: otroTipo(rol), google_id: 'g-ana' });
    expect(fila.token_confirmacion).toBeNull();
    await expect(logica.iniciarSesion('ana@gmail.com', 'clave-ajena')).rejects.toThrow('Credenciales incorrectas');
    await expect(logica.confirmarCuenta(enlace)).rejects.toThrow('no es válido');
  });

  test.each(TIPOS)('Eliminada de %s: se reactiva con el otro tipo elegido', async (rol) => {
    const { id } = await eliminada('ana@gmail.com', 'primera1', rol);
    const { token, usuario } = await entrar('ana@gmail.com', otroTipo(rol));
    expect(usuario).toMatchObject({ id, rol: otroTipo(rol) });
    expect((await logica.comprobarSesion(token)).rol).toBe(otroTipo(rol));
    await expect(logica.iniciarSesion('ana@gmail.com', 'primera1')).rejects.toThrow('Credenciales incorrectas');
  });

  test.each(TIPOS)('Eliminada de %s que ya estaba vinculada a Google: vuelve con el otro tipo', async (rol) => {
    const primera = await entrar('ana@gmail.com', rol, 'g-ana');
    const sesion = await logica.comprobarSesion(primera.token);
    await logica.eliminarUsuario(sesion, sesion.id);

    const { usuario } = await entrar('ana@gmail.com', otroTipo(rol), 'g-ana');
    expect(usuario).toMatchObject({ id: sesion.id, rol: otroTipo(rol) });
    expect(await datos.buscarPorId(sesion.id)).toMatchObject({ estado: 'activo', rol: otroTipo(rol) });
  });

  test.each(TIPOS)('Carrera: la cuenta de %s se confirma entre la lectura y la vinculación; 409 y queda intacta', async (rol) => {
    await logica.registrarUsuario('ana@gmail.com', 'mi-clave', rol);
    const enlace = correo.ultimoToken();
    const real = datos.vincularGoogle;
    let confirmada;
    const espia = jest.spyOn(datos, 'vincularGoogle').mockImplementation(async (...args) => {
      await logica.confirmarCuenta(enlace);
      confirmada = await datos.buscarPorEmail('ana@gmail.com');
      return real(...args);
    });

    await expect(entrar('ana@gmail.com', otroTipo(rol), 'g-ana'))
      .rejects.toMatchObject({ message: `Este correo ya está registrado como ${rol}`, status: 409 });

    expect(espia).toHaveBeenCalled();
    expect(await datos.buscarPorEmail('ana@gmail.com')).toEqual(confirmada);
    await expect(logica.iniciarSesion('ana@gmail.com', 'mi-clave')).resolves.toBeDefined();
  });
});

describe('datos.vincularGoogle con el tipo de cuenta', () => {
  test.each(TIPOS)('Activa de %s: con su tipo devuelve true y conserva la contraseña', async (rol) => {
    const antes = await activa('ana@gmail.com', 'mi-clave', rol);
    await expect(datos.vincularGoogle(antes.id, 'g-1', 'inutilizable', rol)).resolves.toBe(true);
    expect(await datos.buscarPorId(antes.id)).toMatchObject({ rol, google_id: 'g-1', password: antes.password });
  });

  test.each(TIPOS)('Activa de %s: con el otro tipo devuelve false y no cambia nada', async (rol) => {
    const antes = await activa('ana@gmail.com', 'mi-clave', rol);
    await expect(datos.vincularGoogle(antes.id, 'g-1', 'inutilizable', otroTipo(rol))).resolves.toBe(false);
    expect(await datos.buscarPorId(antes.id)).toEqual(antes);
  });

  test.each(['pendiente'])('En estado %s devuelve true, activa y pone el tipo y la contraseña nuevos', async (estado) => {
    await datos.guardar({
      email: 'ana@gmail.com', password: 'antigua', rol: 'profesional', estado,
      tokenConfirmacion: estado === 'pendiente' ? 'enlace' : null,
      tokenExpira: estado === 'pendiente' ? T0 + HORA : null
    });
    const { id } = await datos.buscarPorEmail('ana@gmail.com');

    await expect(datos.vincularGoogle(id, 'g-1', 'inutilizable', 'cliente')).resolves.toBe(true);

    const despues = await datos.buscarPorId(id);
    expect(despues).toMatchObject({ estado: 'activo', rol: 'cliente', password: 'inutilizable', google_id: 'g-1' });
    expect(despues.token_confirmacion).toBeNull();
  });

  test('En estado eliminado devuelve false y no cambia nada', async () => {
    await datos.guardar({ email: 'ana@gmail.com', password: 'antigua', rol: 'profesional', estado: 'eliminado' });
    const antes = await datos.buscarPorEmail('ana@gmail.com');

    await expect(datos.vincularGoogle(antes.id, 'g-1', 'inutilizable', 'cliente')).resolves.toBe(false);

    expect(await datos.buscarPorId(antes.id)).toEqual(antes);
  });
});

describe('Los profesionales que ya existían siguen igual', () => {
  test('Una cuenta guardada antes de la tarea entra con contraseña y con Google, y conserva su perfil', async () => {
    await datos.guardar({
      email: 'antiguo@gmail.com', password: await bcrypt.hash('123456', 10), rol: 'profesional', estado: 'activo'
    });
    const usuario = await sesionDe('antiguo@gmail.com');
    expect(usuario.rol).toBe('profesional');
    await logica.guardarPerfil(usuario, await datosPerfil());

    const conGoogle = await entrar('antiguo@gmail.com', 'profesional');

    expect(conGoogle.usuario).toEqual({ id: usuario.id, email: 'antiguo@gmail.com', rol: 'profesional' });
    expect((await logica.obtenerPerfil(usuario)).existe).toBe(true);
    await expect(logica.iniciarSesion('antiguo@gmail.com', '123456')).resolves.toBeDefined();
  });
});
