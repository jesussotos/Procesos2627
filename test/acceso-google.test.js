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
    return logica.entrarConGoogle('codigo-valido');
  }

  // El atacante se registra con el correo de otro y no puede confirmarlo
  async function registrarPendiente(email = 'victima@gmail.com', password = 'clave-atacante') {
    await logica.registrarUsuario(email, password);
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
    const [id, googleId, password] = espias.vincularGoogle.mock.calls[0];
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
    await logica.registrarUsuario('activa@gmail.com', 'mi-clave');
    await logica.confirmarCuenta(correo.ultimoToken());
    const antes = await datos.buscarPorEmail('activa@gmail.com');
    const espias = espiarEscrituras();

    const { usuario } = await entrarConGoogle('activa@gmail.com', { googleId: 'g-activa' });

    expect(usuario.id).toBe(antes.id);
    const despues = await datos.buscarPorId(antes.id);
    expect(despues.google_id).toBe('g-activa');
    expect(despues.password).toBe(antes.password);
    expect(espias.vincularGoogle).toHaveBeenCalledTimes(1);
    expect(espias.vincularGoogle.mock.calls[0][2]).toBeUndefined();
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
    await logica.registrarUsuario('vuelve@gmail.com', '123456');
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
