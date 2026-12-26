// Tarea 1.5 (hito 1): robo de cuenta al entrar con Google.
// Una cuenta pendiente no puede conservar la contraseña de quien se registró sin confirmar el correo.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas';

const logica = require('../servidor/logica');
const datos = require('../servidor/datos');

// Adaptador de correo falso: no envía nada, guarda los tokens para poder confirmar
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

// Adaptador de Google falso (RF-04): solo acepta 'codigo-valido' y devuelve la identidad indicada
function crearGoogleFalso(identidad) {
  return {
    urlAutorizacion: (estado) => `https://google.test/auth?state=${estado}`,
    obtenerIdentidad: async (codigo) => {
      if (codigo !== 'codigo-valido') throw new Error('invalid_grant');
      return identidad;
    }
  };
}

describe('Acceso con Google y cuentas pendientes (tarea 1.5)', () => {
  let correo;

  beforeEach(async () => {
    await datos.limpiar();
    correo = crearCorreoFalso();
    logica.configurarCorreo(correo);
    logica.configurarGoogle(null);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  async function entrarConGoogle(email, { googleId = `g-${email}`, emailVerificado = true } = {}) {
    logica.configurarGoogle(crearGoogleFalso({ googleId, email, emailVerificado }));
    return logica.entrarConGoogle('codigo-valido', 'profesional');
  }

  // El atacante se registra con el correo de otro y no puede confirmarlo
  async function registrarPendiente(email = 'victima@gmail.com', password = 'clave-atacante') {
    await logica.registrarUsuario(email, password, 'profesional');
    return { enlace: correo.ultimoToken(), fila: await datos.buscarPorEmail(email) };
  }

  const ESCRITURAS = ['vincularGoogle', 'reactivar', 'confirmar', 'guardar', 'marcarEliminado', 'eliminarPorEmail'];

  function espiarEscrituras() {
    const espias = {};
    for (const nombre of ESCRITURAS) espias[nombre] = jest.spyOn(datos, nombre);
    return espias;
  }

  // --- Criterio 1 ---
  test('C1. Una cuenta pendiente queda activa y vinculada, con el mismo id, al entrar su dueño con Google', async () => {
    const { fila } = await registrarPendiente();
    expect(fila.estado).toBe('pendiente');

    const { usuario } = await entrarConGoogle('victima@gmail.com', { googleId: 'g-dueno' });
    expect(usuario).toEqual({ id: fila.id, email: 'victima@gmail.com', rol: fila.rol });

    const despues = await datos.buscarPorId(fila.id);
    expect(despues.estado).toBe('activo');
    expect(despues.google_id).toBe('g-dueno');
    expect(despues.token_confirmacion).toBeNull();
    expect((await datos.buscarPorGoogleId('g-dueno')).id).toBe(fila.id);
  });

  // --- Criterio 2 ---
  test('C2. Tras entrar con Google, la contraseña del registro ya no sirve', async () => {
    await registrarPendiente('victima@gmail.com', 'clave-atacante');
    await entrarConGoogle('victima@gmail.com');
    await expect(logica.iniciarSesion('victima@gmail.com', 'clave-atacante'))
      .rejects.toThrow('Credenciales incorrectas');
  });

  // --- Criterio 3 ---
  test('C3. El enlace de confirmación enviado en el registro deja de servir', async () => {
    const { enlace } = await registrarPendiente();
    await entrarConGoogle('victima@gmail.com');
    await expect(logica.confirmarCuenta(enlace))
      .rejects.toThrow('El enlace de confirmación no es válido o ya se ha usado');
    // Y sigue sin poder entrarse con la contraseña
    await expect(logica.iniciarSesion('victima@gmail.com', 'clave-atacante'))
      .rejects.toThrow('Credenciales incorrectas');
  });

  // --- Criterio 4 ---
  test('C4a. Activar y anular la contraseña es una sola escritura: una llamada a vincularGoogle con contraseña nueva', async () => {
    const { fila } = await registrarPendiente();
    const espias = espiarEscrituras();

    await entrarConGoogle('victima@gmail.com', { googleId: 'g-dueno' });

    expect(espias.vincularGoogle).toHaveBeenCalledTimes(1);
    const [id, googleId, password, rol] = espias.vincularGoogle.mock.calls[0];
    expect(rol).toBe('profesional');
    expect(id).toBe(fila.id);
    expect(googleId).toBe('g-dueno');
    expect(password).toBeDefined();
    expect(password).not.toBe(fila.password);
    for (const nombre of ESCRITURAS.filter((n) => n !== 'vincularGoogle')) {
      expect(espias[nombre]).not.toHaveBeenCalled();
    }
  });

  test('C4b. Si la escritura falla, la cuenta sigue pendiente con su contraseña y su enlace', async () => {
    const { enlace, fila } = await registrarPendiente('victima@gmail.com', 'clave-atacante');
    jest.spyOn(datos, 'vincularGoogle').mockRejectedValueOnce(new Error('fallo simulado'));

    await expect(entrarConGoogle('victima@gmail.com', { googleId: 'g-dueno' })).rejects.toThrow();

    const despues = await datos.buscarPorId(fila.id);
    expect(despues.estado).toBe('pendiente');
    expect(despues.google_id).toBeNull();
    expect(despues.password).toBe(fila.password);
    // No es "Credenciales incorrectas": la contraseña sigue intacta y falta confirmar
    await expect(logica.iniciarSesion('victima@gmail.com', 'clave-atacante'))
      .rejects.toThrow('Debes confirmar tu correo antes de iniciar sesión');
    // El enlace de confirmación sigue sirviendo
    await logica.confirmarCuenta(enlace);
    expect((await datos.buscarPorId(fila.id)).estado).toBe('activo');
  });

  // --- Criterio 5 ---
  test('C5. Una cuenta activa con contraseña se vincula y su contraseña sigue funcionando', async () => {
    await logica.registrarUsuario('activa@gmail.com', 'mi-clave', 'profesional');
    await logica.confirmarCuenta(correo.ultimoToken());
    const antes = await datos.buscarPorEmail('activa@gmail.com');
    const espias = espiarEscrituras();

    const { usuario } = await entrarConGoogle('activa@gmail.com', { googleId: 'g-activa' });

    expect(usuario.id).toBe(antes.id);
    const despues = await datos.buscarPorId(antes.id);
    expect(despues.google_id).toBe('g-activa');
    expect(despues.password).toBe(antes.password);
    expect(espias.vincularGoogle).toHaveBeenCalledTimes(1);
    // Tarea 2.3: siempre se pasa; el UPDATE la conserva si la cuenta está activa
    const terceroC5 = espias.vincularGoogle.mock.calls[0][2];
    expect(terceroC5).toBeDefined();
    expect(typeof terceroC5).toBe('string');
    expect(terceroC5.length).toBeGreaterThan(0);
    expect(terceroC5).not.toBe(antes.password);
    expect(espias.vincularGoogle.mock.calls[0][3]).toBe('profesional');
    const res = await logica.iniciarSesion('activa@gmail.com', 'mi-clave');
    expect(res.usuario.id).toBe(antes.id);
  });

  // --- Criterio 6: lo existente no cambia ---
  test('C6a. Una cuenta ya vinculada se reconoce por su googleId aunque cambie el correo', async () => {
    const primera = await entrarConGoogle('antiguo@gmail.com', { googleId: 'g-123' });
    const segunda = await entrarConGoogle('nuevo@gmail.com', { googleId: 'g-123' });
    expect(segunda.usuario.id).toBe(primera.usuario.id);
    expect(await logica.listarUsuarios()).toHaveLength(1);
  });

  test('C6b. Una cuenta eliminada se reactiva sin perfil y su contraseña antigua no vale', async () => {
    await logica.registrarUsuario('vuelve@gmail.com', '123456', 'profesional');
    await logica.confirmarCuenta(correo.ultimoToken());
    const { token } = await logica.iniciarSesion('vuelve@gmail.com', '123456');
    const sesion = await logica.comprobarSesion(token);
    await logica.eliminarUsuario(sesion, sesion.id);

    const { usuario, token: tokenNuevo } = await entrarConGoogle('vuelve@gmail.com');
    expect(usuario.id).toBe(sesion.id);
    const actual = await logica.comprobarSesion(tokenNuevo);
    expect((await logica.obtenerPerfil(actual)).existe).toBe(false);
    expect((await logica.usuarioActivo(usuario.id)).estado).toBe('activo');
    await expect(logica.iniciarSesion('vuelve@gmail.com', '123456')).rejects.toThrow('Credenciales incorrectas');
  });

  test('C6c. Un correo nuevo crea un profesional activo sin correo de confirmación ni contraseña', async () => {
    const { usuario } = await entrarConGoogle('nuevo@gmail.com');
    expect(usuario).toEqual(expect.objectContaining({ email: 'nuevo@gmail.com', rol: 'profesional' }));
    expect((await logica.usuarioActivo(usuario.id)).activo).toBe(true);
    expect(correo.enviados).toHaveLength(0);
    await expect(logica.iniciarSesion('nuevo@gmail.com', '')).rejects.toThrow('Credenciales incorrectas');
  });

  // --- Criterio 7 ---
  test('C7. Con el correo sin verificar se rechaza (403) y la cuenta pendiente no cambia', async () => {
    const { enlace, fila } = await registrarPendiente('victima@gmail.com', 'clave-atacante');
    const espias = espiarEscrituras();

    const error = await entrarConGoogle('victima@gmail.com', { emailVerificado: false }).catch((e) => e);
    expect(error.message).toBe('Tu cuenta de Google no tiene el correo verificado');
    expect(error.status).toBe(403);

    for (const nombre of ESCRITURAS) expect(espias[nombre]).not.toHaveBeenCalled();
    const despues = await datos.buscarPorId(fila.id);
    expect(despues).toEqual(fila);
    await expect(logica.iniciarSesion('victima@gmail.com', 'clave-atacante'))
      .rejects.toThrow('Debes confirmar tu correo antes de iniciar sesión');
    await logica.confirmarCuenta(enlace);
  });
});

// Tarea 2.3: la contraseña se anula según el estado que tiene la fila al vincular, no según lo leído antes.
describe('Acceso con Google: carreras con otros registros (tarea 2.3)', () => {
  let correo;

  beforeEach(async () => {
    await datos.limpiar();
    correo = crearCorreoFalso();
    logica.configurarCorreo(correo);
    logica.configurarGoogle(null);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  async function entrar(email, googleId = `g-${email}`) {
    logica.configurarGoogle(crearGoogleFalso({ googleId, email, emailVerificado: true }));
    return logica.entrarConGoogle('codigo-valido', 'profesional');
  }

  async function activa(email, password) {
    await logica.registrarUsuario(email, password, 'profesional');
    await logica.confirmarCuenta(correo.ultimoToken());
    return datos.buscarPorEmail(email);
  }

  async function eliminada(email, password) {
    await activa(email, password);
    const { token } = await logica.iniciarSesion(email, password);
    const sesion = await logica.comprobarSesion(token);
    await logica.eliminarUsuario(sesion, sesion.id);
    return datos.buscarPorEmail(email);
  }

  // Implementación real, para que no entre en el espía de la prueba
  const reactivarReal = datos.reactivar;

  // Simula el registro del atacante: contraseña 'clave-atacante' ya cifrada, cuenta pendiente
  async function pendienteDelAtacante(id) {
    await logica.registrarUsuario('otro-atacante@example.com', 'clave-atacante', 'profesional');
    const { password } = await datos.buscarPorEmail('otro-atacante@example.com');
    const escrita = await reactivarReal(id, {
      password, rol: 'profesional', tokenConfirmacion: 'token-atacante', tokenExpira: Date.now() + 1000000
    }, await datos.buscarPorId(id));
    // Sin esta escritura, G1 y G2 pasarían sin haber habido atacante
    expect(escrita).toBe(true);
    expect(await datos.buscarPorId(id)).toEqual(expect.objectContaining({ estado: 'pendiente', password }));
  }

  test('G1. Cuenta eliminada: si un registro escribe su contraseña justo tras reactivar, la contraseña del atacante no sirve', async () => {
    const fila = await eliminada('victima@gmail.com', 'clave-dueno');
    const real = datos.reactivar;
    jest.spyOn(datos, 'reactivar').mockImplementation(async (...args) => {
      const r = await real(...args);
      await pendienteDelAtacante(fila.id);
      return r;
    });

    const { usuario } = await entrar('victima@gmail.com', 'g-dueno');

    expect(usuario.id).toBe(fila.id);
    const despues = await datos.buscarPorId(fila.id);
    expect(despues.estado).toBe('activo');
    expect(despues.google_id).toBe('g-dueno');
    await expect(logica.iniciarSesion('victima@gmail.com', 'clave-atacante'))
      .rejects.toThrow('Credenciales incorrectas');
    await expect(logica.iniciarSesion('victima@gmail.com', 'clave-dueno'))
      .rejects.toThrow('Credenciales incorrectas');
  });

  test('G2. Cuenta leída como activa que pasa a pendiente con otra contraseña antes de vincular: la del atacante no sirve', async () => {
    const fila = await activa('victima@gmail.com', 'clave-dueno');
    const real = datos.vincularGoogle;
    jest.spyOn(datos, 'vincularGoogle').mockImplementation(async (...args) => {
      await pendienteDelAtacante(fila.id);
      return real(...args);
    });

    await entrar('victima@gmail.com', 'g-dueno');

    const despues = await datos.buscarPorId(fila.id);
    expect(despues.estado).toBe('activo');
    expect(despues.google_id).toBe('g-dueno');
    await expect(logica.iniciarSesion('victima@gmail.com', 'clave-atacante'))
      .rejects.toThrow('Credenciales incorrectas');
  });

  test('G3. Cuenta activa sin interferencias: su contraseña sigue sirviendo y se vincula', async () => {
    const fila = await activa('activa@gmail.com', 'mi-clave');
    await entrar('activa@gmail.com', 'g-activa');
    const despues = await datos.buscarPorId(fila.id);
    expect(despues.google_id).toBe('g-activa');
    expect(despues.password).toBe(fila.password);
    await expect(logica.iniciarSesion('activa@gmail.com', 'mi-clave')).resolves.toBeDefined();
  });

  test('G4. vincularGoogle recibe siempre una contraseña inutilizable como tercer argumento (activa, pendiente y eliminada)', async () => {
    const espia = jest.spyOn(datos, 'vincularGoogle');
    await activa('a@gmail.com', 'clave-a');
    await logica.registrarUsuario('p@gmail.com', 'clave-p', 'profesional');
    await eliminada('e@gmail.com', 'clave-e');

    await entrar('a@gmail.com');
    await entrar('p@gmail.com');
    await entrar('e@gmail.com');

    expect(espia).toHaveBeenCalledTimes(3);
    for (const llamada of espia.mock.calls) {
      expect(llamada[2]).toBeDefined();
      expect(typeof llamada[2]).toBe('string');
      expect(llamada[2].length).toBeGreaterThan(0);
      expect(llamada[3]).toBe('profesional');
    }
  });

  describe('datos.vincularGoogle', () => {
    test('V1. Con la fila activa conserva la contraseña y vincula', async () => {
      const fila = await activa('a@gmail.com', 'clave-a');
      await datos.vincularGoogle(fila.id, 'g-1', 'inutilizable-1', 'profesional');
      const despues = await datos.buscarPorId(fila.id);
      expect(despues.password).toBe(fila.password);
      expect(despues.google_id).toBe('g-1');
      expect(despues.estado).toBe('activo');
    });

    test('V2. Con la fila pendiente pone la contraseña nueva, activa y anula el enlace', async () => {
      await logica.registrarUsuario('p@gmail.com', 'clave-p', 'profesional');
      const fila = await datos.buscarPorEmail('p@gmail.com');
      await datos.vincularGoogle(fila.id, 'g-2', 'inutilizable-2', 'profesional');
      const despues = await datos.buscarPorId(fila.id);
      expect(despues.password).toBe('inutilizable-2');
      expect(despues.google_id).toBe('g-2');
      expect(despues.estado).toBe('activo');
      expect(despues.token_confirmacion).toBeNull();
    });

    test('V3. Con la fila eliminada pone la contraseña nueva y la deja activa', async () => {
      const fila = await eliminada('e@gmail.com', 'clave-e');
      expect(fila.estado).toBe('eliminado');
      await datos.vincularGoogle(fila.id, 'g-3', 'inutilizable-3', 'profesional');
      const despues = await datos.buscarPorId(fila.id);
      expect(despues.password).toBe('inutilizable-3');
      expect(despues.google_id).toBe('g-3');
      expect(despues.estado).toBe('activo');
    });
  });
});
