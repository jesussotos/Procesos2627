// Tarea 1.6: cuenta bloqueada si caduca el enlace de confirmación (24 h).
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas';

const logica = require('../servidor/logica');
const datos = require('../servidor/datos');

const HORA = 60 * 60 * 1000;
const T0 = 1_800_000_000_000;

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

describe('Confirmación de cuenta y enlace caducado', () => {
  let correo;
  let ahora;

  const avanzar = (ms) => { ahora += ms; };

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

  // Cuenta pendiente cuyo primer enlace ya ha caducado
  async function pendienteCaducada(email = 'ana@example.com', password = 'primera1') {
    await logica.registrarUsuario(email, password, 'profesional');
    const tokenViejo = correo.ultimoToken();
    avanzar(24 * HORA + 60 * 1000);
    return tokenViejo;
  }

  // Número de filas con ese correo (sin distinguir mayúsculas)
  async function contarConEmail(email) {
    const todos = await datos.obtenerTodos();
    return todos.filter((u) => u.email.toLowerCase() === email.toLowerCase()).length;
  }

  test('1. Criterio 1: con el enlace caducado se puede registrar otra vez y llega un enlace nuevo', async () => {
    await pendienteCaducada();
    const res = await logica.registrarUsuario('ana@example.com', 'segunda2', 'profesional');
    expect(res).toEqual({ email: 'ana@example.com', rol: 'profesional', estado: 'pendiente' });
    expect(correo.enviados).toHaveLength(2);
    expect(correo.enviados[1].email).toBe('ana@example.com');
  });

  test('1b. Criterio 1: el enlace nuevo vale 24 horas y no más', async () => {
    await pendienteCaducada();
    await logica.registrarUsuario('ana@example.com', 'segunda2', 'profesional');
    const fila = await datos.buscarPorEmail('ana@example.com');
    expect(Math.abs(fila.token_expira - (ahora + 24 * HORA))).toBeLessThan(5000);

    const tokenNuevo = correo.ultimoToken();
    avanzar(23 * HORA);
    await expect(logica.confirmarCuenta(tokenNuevo)).resolves.toEqual({ email: 'ana@example.com' });
  });

  test('1c. Criterio 1: el enlace nuevo caduca pasadas 24 horas', async () => {
    await pendienteCaducada();
    await logica.registrarUsuario('ana@example.com', 'segunda2', 'profesional');
    const tokenNuevo = correo.ultimoToken();
    avanzar(24 * HORA + 60 * 1000);
    await expect(logica.confirmarCuenta(tokenNuevo)).rejects.toThrow(/^El enlace de confirmación ha caducado/);
  });

  test('2. Criterio 2: se reutiliza la misma cuenta, sin duplicados', async () => {
    await pendienteCaducada();
    const antes = await datos.buscarPorEmail('ana@example.com');
    await logica.registrarUsuario('ana@example.com', 'segunda2', 'profesional');
    const despues = await datos.buscarPorEmail('ana@example.com');
    expect(despues.id).toBe(antes.id);
    expect(await contarConEmail('ana@example.com')).toBe(1);
  });

  test('3. Criterio 3: tras confirmar con el enlace nuevo entra con la contraseña del último registro', async () => {
    await pendienteCaducada();
    await logica.registrarUsuario('ana@example.com', 'segunda2', 'profesional');
    await logica.confirmarCuenta(correo.ultimoToken());

    const res = await logica.iniciarSesion('ana@example.com', 'segunda2');
    expect(res.token).toBeDefined();
    await expect(logica.iniciarSesion('ana@example.com', 'primera1'))
      .rejects.toThrow('Credenciales incorrectas');
  });

  test('4. Criterio 4: el enlace antiguo no sirve después de renovarlo', async () => {
    const tokenViejo = await pendienteCaducada();
    await logica.registrarUsuario('ana@example.com', 'segunda2', 'profesional');
    expect(correo.ultimoToken()).not.toBe(tokenViejo);
    await expect(logica.confirmarCuenta(tokenViejo)).rejects.toThrow();
    // Sigue pendiente: el enlace viejo no la activó
    await expect(logica.iniciarSesion('ana@example.com', 'segunda2'))
      .rejects.toThrow('Debes confirmar tu correo antes de iniciar sesión');
  });

  test('4b. Criterio 4: el enlace antiguo da "no es válido" (ya no existe), no "caducado"', async () => {
    const tokenViejo = await pendienteCaducada();
    await logica.registrarUsuario('ana@example.com', 'segunda2', 'profesional');
    await expect(logica.confirmarCuenta(tokenViejo))
      .rejects.toThrow('El enlace de confirmación no es válido o ya se ha usado');
  });

  test('5. Criterio 5: con el enlace aún válido no se puede registrar otra vez', async () => {
    await logica.registrarUsuario('ana@example.com', 'primera1', 'profesional');
    const antes = await datos.buscarPorEmail('ana@example.com');
    avanzar(23 * HORA);

    await expect(logica.registrarUsuario('ana@example.com', 'segunda2', 'profesional'))
      .rejects.toThrow('El usuario ya existe');

    expect(correo.enviados).toHaveLength(1);
    const despues = await datos.buscarPorEmail('ana@example.com');
    expect(despues.password).toBe(antes.password);
    expect(despues.token_confirmacion).toBe(antes.token_confirmacion);

    // La contraseña original sigue siendo la válida
    await logica.confirmarCuenta(correo.ultimoToken());
    await expect(logica.iniciarSesion('ana@example.com', 'primera1')).resolves.toBeDefined();
  });

  test('6a. Criterio 6: una cuenta activa sigue respondiendo "El usuario ya existe"', async () => {
    await logica.registrarUsuario('ana@example.com', 'primera1', 'profesional');
    await logica.confirmarCuenta(correo.ultimoToken());
    avanzar(48 * HORA);
    await expect(logica.registrarUsuario('ana@example.com', 'segunda2', 'profesional'))
      .rejects.toThrow('El usuario ya existe');
    expect(correo.enviados).toHaveLength(1);
    await expect(logica.iniciarSesion('ana@example.com', 'primera1')).resolves.toBeDefined();
  });

  test('6b. Criterio 6 (D-17): una cuenta eliminada se reactiva: mismo id, pendiente, sin perfil ni imágenes', async () => {
    await logica.registrarUsuario('vuelve@example.com', '123456', 'profesional');
    await logica.confirmarCuenta(correo.ultimoToken());
    const { token } = await logica.iniciarSesion('vuelve@example.com', '123456');
    const usuario = await logica.comprobarSesion(token);

    const JPG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(200)]);
    const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), Buffer.alloc(200)]);
    await logica.subirLogo(usuario, PNG);
    await logica.subirFoto(usuario, JPG);
    await logica.eliminarUsuario(usuario, usuario.id);

    const reactivado = await logica.registrarUsuario('vuelve@example.com', 'nueva123', 'profesional');
    expect(reactivado.estado).toBe('pendiente');
    expect((await datos.buscarPorEmail('vuelve@example.com')).id).toBe(usuario.id);
    await expect(logica.iniciarSesion('vuelve@example.com', 'nueva123'))
      .rejects.toThrow('Debes confirmar tu correo antes de iniciar sesión');

    await logica.confirmarCuenta(correo.ultimoToken());
    const res = await logica.iniciarSesion('vuelve@example.com', 'nueva123');
    expect(res.usuario.id).toBe(usuario.id);
    await expect(logica.iniciarSesion('vuelve@example.com', '123456'))
      .rejects.toThrow('Credenciales incorrectas');

    const perfil = await logica.obtenerPerfil(usuario);
    expect(perfil.existe).toBe(false);
    expect(perfil.logo).toBeNull();
    expect(perfil.fotos).toEqual([]);
  });

  test('7a. Criterio 7: si falla el correo al renovar, da el mensaje y se puede reintentar en el momento', async () => {
    await pendienteCaducada();
    logica.configurarCorreo(correoQueFalla());
    await expect(logica.registrarUsuario('ana@example.com', 'segunda2', 'profesional'))
      .rejects.toThrow('No se pudo enviar el correo de confirmación. Inténtalo de nuevo más tarde');

    // Mismo instante simulado, correo recuperado
    logica.configurarCorreo(correo);
    const res = await logica.registrarUsuario('ana@example.com', 'tercera3', 'profesional');
    expect(res.estado).toBe('pendiente');
    expect(correo.enviados).toHaveLength(2);

    await logica.confirmarCuenta(correo.ultimoToken());
    await expect(logica.iniciarSesion('ana@example.com', 'tercera3')).resolves.toBeDefined();
    expect(await contarConEmail('ana@example.com')).toBe(1);
  });

  test('7b. Criterio 7: tras el fallo no queda un enlace utilizable ni se cambia la contraseña por la fallida', async () => {
    const tokenViejo = await pendienteCaducada();
    const antes = await datos.buscarPorEmail('ana@example.com');
    logica.configurarCorreo(correoQueFalla());
    await expect(logica.registrarUsuario('ana@example.com', 'segunda2', 'profesional')).rejects.toThrow();

    const despues = await datos.buscarPorEmail('ana@example.com');
    expect(despues.id).toBe(antes.id);
    expect(despues.estado).toBe('pendiente');
    expect(despues.password).toBe(antes.password);
    expect(despues.token_confirmacion).toBe(antes.token_confirmacion);
    expect(despues.token_expira).toBe(antes.token_expira);
    // El enlace viejo sigue caducado
    await expect(logica.confirmarCuenta(tokenViejo)).rejects.toThrow(/^El enlace de confirmación ha caducado/);
  });

  test('7c. Criterio 7: el fallo en un registro nuevo permite reintentar en el momento', async () => {
    logica.configurarCorreo(correoQueFalla());
    await expect(logica.registrarUsuario('nuevo@example.com', 'primera1', 'profesional'))
      .rejects.toThrow('No se pudo enviar el correo de confirmación. Inténtalo de nuevo más tarde');
    logica.configurarCorreo(correo);
    await expect(logica.registrarUsuario('nuevo@example.com', 'segunda2', 'profesional')).resolves.toMatchObject({ estado: 'pendiente' });
    await logica.confirmarCuenta(correo.ultimoToken());
    await expect(logica.iniciarSesion('nuevo@example.com', 'segunda2')).resolves.toBeDefined();
  });

  test('8. Criterio 8: abrir un enlace caducado explica que hay que registrarse con el mismo correo', async () => {
    const tokenViejo = await pendienteCaducada();
    let error;
    try {
      await logica.confirmarCuenta(tokenViejo);
    } catch (e) {
      error = e;
    }
    expect(error).toBeDefined();
    expect(error.message).toMatch(/^El enlace de confirmación ha caducado/);
    expect(error.message).toMatch(/registr/i);
    expect(error.message).toMatch(/mismo correo/i);
  });

  describe('Coherencia de la caducidad entre registro y confirmación', () => {
    // Prepara una cuenta pendiente y devuelve su token y su token_expira (T)
    async function preparar() {
      await datos.limpiar();
      correo = crearCorreoFalso();
      logica.configurarCorreo(correo);
      ahora = T0;
      await logica.registrarUsuario('ana@example.com', 'primera1', 'profesional');
      const fila = await datos.buscarPorEmail('ana@example.com');
      return { token: correo.ultimoToken(), T: Number(fila.token_expira) };
    }

    test('9a. Con Date.now() = T el enlace sigue vigente: registrar falla y confirmar funciona', async () => {
      const { T } = await preparar();
      ahora = T;
      await expect(logica.registrarUsuario('ana@example.com', 'segunda2', 'profesional'))
        .rejects.toThrow('El usuario ya existe');
      expect(correo.enviados).toHaveLength(1);

      const { token, T: T2 } = await preparar();
      ahora = T2;
      await expect(logica.confirmarCuenta(token)).resolves.toEqual({ email: 'ana@example.com' });
    });

    test('9b. Con Date.now() = T + 1 el enlace ha caducado: registrar renueva y confirmar lanza caducado', async () => {
      const { T } = await preparar();
      ahora = T + 1;
      await expect(logica.registrarUsuario('ana@example.com', 'segunda2', 'profesional'))
        .resolves.toMatchObject({ estado: 'pendiente' });
      expect(correo.enviados).toHaveLength(2);

      const { token, T: T2 } = await preparar();
      ahora = T2 + 1;
      await expect(logica.confirmarCuenta(token)).rejects.toThrow(/^El enlace de confirmación ha caducado/);
    });
  });

  test('8b. Un enlace caducado no activa la cuenta y un token inventado sigue siendo "no es válido"', async () => {
    const tokenViejo = await pendienteCaducada();
    await expect(logica.confirmarCuenta(tokenViejo)).rejects.toThrow('ha caducado');
    await expect(logica.iniciarSesion('ana@example.com', 'primera1'))
      .rejects.toThrow('Debes confirmar tu correo antes de iniciar sesión');
    await expect(logica.confirmarCuenta('token-que-no-existe'))
      .rejects.toThrow('El enlace de confirmación no es válido o ya se ha usado');
  });
});

// Tarea 2.3: la vuelta atrás de una renovación fallida no pisa cambios hechos por otros mientras tanto.
describe('Vuelta atrás de la renovación del enlace caducado (tarea 2.3)', () => {
  let correo;
  let ahora;

  const avanzar = (ms) => { ahora += ms; };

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

  const MENSAJE = 'No se pudo enviar el correo de confirmación. Inténtalo de nuevo más tarde';

  async function pendienteCaducada(email = 'ana@example.com', password = 'primera1') {
    await logica.registrarUsuario(email, password, 'profesional');
    avanzar(24 * HORA + 60 * 1000);
    return datos.buscarPorEmail(email);
  }

  function googleDe(email, googleId = 'g-ana') {
    return {
      urlAutorizacion: (estado) => `https://google.test/auth?state=${estado}`,
      obtenerIdentidad: async () => ({ googleId, email, emailVerificado: true })
    };
  }

  function anteriorDe(fila) {
    return {
      password: fila.password,
      rol: fila.rol,
      tokenConfirmacion: fila.token_confirmacion,
      tokenExpira: Number(fila.token_expira)
    };
  }

  test('R1. Si el dueño entra con Google durante la renovación y el correo falla, la cuenta se queda como la dejó él', async () => {
    const antes = await pendienteCaducada();
    logica.configurarGoogle(googleDe('ana@example.com'));
    logica.configurarCorreo({
      enviarConfirmacion: async () => {
        await logica.entrarConGoogle('codigo-valido', 'profesional');
        throw new Error('Brevo caído');
      }
    });

    await expect(logica.registrarUsuario('ana@example.com', 'segunda2', 'profesional')).rejects.toThrow(MENSAJE);

    const despues = await datos.buscarPorEmail('ana@example.com');
    expect(despues.id).toBe(antes.id);
    expect(despues.estado).toBe('activo');
    expect(despues.google_id).toBe('g-ana');
    expect(despues.token_confirmacion).toBeNull();
    await expect(logica.iniciarSesion('ana@example.com', 'primera1')).rejects.toThrow('Credenciales incorrectas');
    await expect(logica.iniciarSesion('ana@example.com', 'segunda2')).rejects.toThrow('Credenciales incorrectas');
    const otra = await logica.entrarConGoogle('codigo-valido', 'profesional');
    expect(otra.usuario.id).toBe(antes.id);
  });

  test('R2. Si otra renovación escribe un enlace distinto antes de fallar la primera, su vuelta atrás no lo pisa', async () => {
    const antes = await pendienteCaducada();
    const nuevoExpira = ahora + 24 * HORA;
    logica.configurarCorreo({
      enviarConfirmacion: async () => {
        await datos.reactivar(antes.id, {
          password: 'password-segunda', rol: 'profesional', tokenConfirmacion: 'token-segundo', tokenExpira: nuevoExpira
        }, await datos.buscarPorId(antes.id));
        throw new Error('Brevo caído');
      }
    });

    await expect(logica.registrarUsuario('ana@example.com', 'segunda2', 'profesional')).rejects.toThrow(MENSAJE);

    const despues = await datos.buscarPorEmail('ana@example.com');
    expect(despues.token_confirmacion).toBe('token-segundo');
    expect(Number(despues.token_expira)).toBe(nuevoExpira);
    expect(despues.password).toBe('password-segunda');
    expect(despues.estado).toBe('pendiente');
  });

  test('R3. Sin interferencias la vuelta atrás restaura la fila y restaurarSiNoCambio devuelve true', async () => {
    const antes = await pendienteCaducada();
    const espia = jest.spyOn(datos, 'restaurarSiNoCambio');
    logica.configurarCorreo(correoQueFalla());

    await expect(logica.registrarUsuario('ana@example.com', 'segunda2', 'profesional')).rejects.toThrow(MENSAJE);

    expect(espia).toHaveBeenCalledTimes(1);
    await expect(espia.mock.results[0].value).resolves.toBe(true);
    const despues = await datos.buscarPorEmail('ana@example.com');
    expect(despues.estado).toBe('pendiente');
    expect(despues.password).toBe(antes.password);
    expect(despues.token_confirmacion).toBe(antes.token_confirmacion);
    expect(despues.token_expira).toBe(antes.token_expira);
  });

  describe('datos.restaurarSiNoCambio', () => {
    async function conEnlaceNuevo() {
      const antes = await pendienteCaducada();
      const nuevoExpira = ahora + 24 * HORA;
      await datos.reactivar(antes.id, {
        password: 'password-nueva', rol: 'profesional', tokenConfirmacion: 'token-nuevo', tokenExpira: nuevoExpira
      }, antes);
      return antes;
    }

    test('U1. Con el token esperado devuelve true y restaura la fila', async () => {
      const antes = await conEnlaceNuevo();
      await expect(datos.restaurarSiNoCambio(antes.id, anteriorDe(antes), 'token-nuevo')).resolves.toBe(true);
      const despues = await datos.buscarPorId(antes.id);
      expect(despues.estado).toBe('pendiente');
      expect(despues.password).toBe(antes.password);
      expect(despues.token_confirmacion).toBe(antes.token_confirmacion);
      expect(despues.token_expira).toBe(antes.token_expira);
    });

    test('U2. Con un token que no coincide devuelve false y no toca la fila', async () => {
      const antes = await conEnlaceNuevo();
      const intermedia = await datos.buscarPorId(antes.id);
      await expect(datos.restaurarSiNoCambio(antes.id, anteriorDe(antes), 'otro-token')).resolves.toBe(false);
      expect(await datos.buscarPorId(antes.id)).toEqual(intermedia);
    });

    test('U3. Si el token de la fila es NULL devuelve false y no toca la fila', async () => {
      const antes = await pendienteCaducada();
      await logica.confirmarCuenta(antes.token_confirmacion).catch(() => {});
      // Un enlace caducado no activa: se renueva y se confirma para dejar la fila activa y sin token
      await logica.registrarUsuario('ana@example.com', 'segunda2', 'profesional');
      await logica.confirmarCuenta(correo.ultimoToken());
      const activa = await datos.buscarPorId(antes.id);
      expect(activa.token_confirmacion).toBeNull();

      await expect(datos.restaurarSiNoCambio(antes.id, anteriorDe(antes), 'token-nuevo')).resolves.toBe(false);
      expect(await datos.buscarPorId(antes.id)).toEqual(activa);
    });
  });
});
