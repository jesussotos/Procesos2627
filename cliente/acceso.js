// Pantalla de acceso: iniciar sesión, registrarse, cerrar sesión y volver de Google (RF-04).
// Habla con el servidor solo a través de Rest.
document.addEventListener('DOMContentLoaded', () => {
  const formLogin = document.getElementById('form-login');
  const formRegistro = document.getElementById('form-registro');
  const btnLogout = document.getElementById('btn-logout');
  const mensajeDiv = document.getElementById('mensaje');
  const authContainer = document.getElementById('auth-container');
  const sessionContainer = document.getElementById('session-container');
  const userInfo = document.getElementById('user-info');

  function mostrarMensaje(texto, esExito = false) {
    mensajeDiv.style.display = 'block';
    mensajeDiv.textContent = texto;
    mensajeDiv.classList.toggle('alert-exito', esExito);
  }

  // Quien pulsó «Solicitar» llega con ?servicio=ID. Se apunta en la pestaña para que sobreviva a la
  // ida y vuelta de Google, y se olvida al abrir el acceso por cualquier otro motivo
  const SERVICIO_PEDIDO = 'servicio_pedido';
  const params = new URLSearchParams(window.location.search);
  if (params.has('servicio')) {
    sessionStorage.setItem(SERVICIO_PEDIDO, params.get('servicio'));
  } else if (!window.location.hash.startsWith('#google=') && !params.has('google') && !params.has('confirmacion')) {
    sessionStorage.removeItem(SERVICIO_PEDIDO);
  }

  // Lleva a quien acaba de entrar a su sitio y olvida el servicio apuntado
  function irAlDestino(rol) {
    const servicioId = sessionStorage.getItem(SERVICIO_PEDIDO);
    sessionStorage.removeItem(SERVICIO_PEDIDO);
    const destino = destinoTrasEntrar(rol, servicioId);
    // Con servicio se sustituye la entrada del historial: «Atrás» no devuelve al acceso
    if (servicioId) window.location.replace(destino);
    else window.location.href = destino;
  }

  async function verificarSesion() {
    if (!Rest.sesion.token()) {
      authContainer.style.display = 'block';
      sessionContainer.style.display = 'none';
      return;
    }

    try {
      const data = await Rest.conSesion('GET', '/api/usuarios/me');
      // Ya había sesión y venía a pedir un servicio: no hace falta volver a entrar
      if (params.has('servicio')) {
        irAlDestino(data.usuario.rol);
        return;
      }
      authContainer.style.display = 'none';
      sessionContainer.style.display = 'flex';
      userInfo.textContent = `Has entrado como ${data.usuario.email}.`;
      document.getElementById('ir-panel').href = rutaPanel(data.usuario.rol);
    } catch (error) {
      if (error.status) {
        // El servidor rechazó la sesión
        Rest.sesion.cerrar();
        authContainer.style.display = 'block';
        sessionContainer.style.display = 'none';
      } else {
        mostrarMensaje('Error de conexión con el servidor');
      }
    }
  }

  // Evento Iniciar Sesión
  if (formLogin) {
    formLogin.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('login-email').value;
      const password = document.getElementById('login-password').value;

      try {
        const data = await Rest.publico('POST', '/api/usuarios/login', { email, password });

        // Guardamos el token y el rol que vienen del servidor
        Rest.sesion.guardar(data.token, data.usuario.rol);

        mostrarMensaje('Sesión iniciada', true);
        
        // Redirección automática según el rol
        setTimeout(() => irAlDestino(data.usuario.rol), 500);
      } catch (error) {
        mostrarMensaje(error.datos !== undefined
          ? ((error.datos && error.datos.error) || 'Credenciales incorrectas')
          : 'Error al conectar con el servidor');
      }
    });
  }

  // Evento Registro
  if (formRegistro) {
    formRegistro.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('reg-email').value;
      const password = document.getElementById('reg-password').value;
      const rol = formRegistro.querySelector('input[name="tipo-registro"]:checked')?.value;

      try {
        await Rest.publico('POST', '/api/usuarios/registro', { email, password, rol });

        formRegistro.reset();
        
        // Cambiar a la pestaña de login
        const formLogin = document.getElementById('form-login');
        const tabLogin = document.getElementById('tab-login');
        const tabRegistro = document.getElementById('tab-registro');

        formRegistro.classList.remove('active');
        formLogin.classList.add('active');
        tabRegistro.classList.remove('active');
        tabLogin.classList.add('active');

        mostrarMensaje(`Cuenta creada. Te hemos enviado un correo a ${email} para confirmarla antes de iniciar sesión.`, true);
      } catch (error) {
        mostrarMensaje(error.datos !== undefined
          ? ((error.datos && error.datos.error) || 'Error al registrar el usuario')
          : 'Error al conectar con el servidor');
      }
    });
  }

  // «Continuar con Google»: el tipo de cuenta elegido va en la dirección (D-37)
  const btnGoogle = document.getElementById('btn-google');
  if (btnGoogle) {
    btnGoogle.addEventListener('click', (e) => {
      e.preventDefault();
      const elegido = document.querySelector('input[name="tipo-google"]:checked');
      if (!elegido) {
        mostrarMensaje('Elige si eres cliente o profesional');
        return;
      }
      window.location.href = `/api/oauth/google?rol=${encodeURIComponent(elegido.value)}`;
    });
  }

  // Evento Cerrar Sesión
  if (btnLogout) {
    btnLogout.addEventListener('click', () => {
      Rest.sesion.cerrar();
      verificarSesion();
      mostrarMensaje('Sesión cerrada', true);
    });
  }

  // Vuelta del acceso con Google (RF-04): el servidor deja el token en el fragmento #google=...
  // Se guarda como en un inicio de sesión normal y se quita de la barra de direcciones
  if (window.location.hash.startsWith('#google=')) {
    const token = decodeURIComponent(window.location.hash.slice('#google='.length));
    window.history.replaceState({}, '', window.location.pathname);
    Rest.sesion.guardar(token);
    entrarConToken(token);
    return;
  }

  // Con el token ya guardado, pide los datos de la sesión y lleva a cada uno a su panel
  async function entrarConToken(token) {
    try {
      const { usuario } = await Rest.conSesion('GET', '/api/usuarios/me');
      Rest.sesion.guardar(token, usuario.rol);
      irAlDestino(usuario.rol);
    } catch (error) {
      Rest.sesion.cerrar();
      mostrarMensaje('No se pudo completar el acceso con Google. Inténtalo de nuevo');
      verificarSesion();
    }
  }

  // Resultado de la confirmación por correo (el servidor redirige aquí con ?confirmacion=...)
  if (params.get('confirmacion') === 'ok') {
    mostrarMensaje('Cuenta confirmada. Ya puedes iniciar sesión.', true);
  } else if (params.get('confirmacion') === 'error') {
    mostrarMensaje(params.get('motivo') || 'No se pudo confirmar la cuenta');
  }
  if (params.get('cuenta') === 'eliminada') {
    mostrarMensaje('Tu cuenta se ha eliminado. Puedes volver a registrarte con el mismo correo cuando quieras.', true);
  }
  if (params.get('google') === 'error') {
    mostrarMensaje(params.get('motivo') || 'No se pudo completar el acceso con Google');
  }
  if (params.has('confirmacion') || params.has('cuenta') || params.has('google')) {
    window.history.replaceState({}, '', window.location.pathname);
  }

  // Ficha de ejemplo para el profesional: la misma tarjeta que verán los clientes (D-32)
  const ejemplo = document.getElementById('ficha-ejemplo');
  if (ejemplo) {
    ejemplo.replaceChildren(crearTarjeta({
      nombreComercial: 'Fontanería Pérez',
      logo: null,
      zona: 'Madrid, Majadahonda y Pozuelo de Alarcón',
      fotos: [],
      totalFotos: 0,
      descripcion: 'Más de 15 años reparando instalaciones de agua y gas. Urgencias en el día.',
      sectores: [
        { nombre: 'Fontanería', especialidad: 'Calderas, calentadores y fugas' },
        { nombre: 'Climatización', especialidad: 'Instalación de aire acondicionado' }
      ],
      contacto: ['telefono', 'whatsapp', 'web'],
      servicios: [
        { titulo: 'Reparación de fugas', tipoPrecio: 'fijo', importe: 45, ivaIncluido: true },
        { titulo: 'Revisión de caldera', tipoPrecio: 'presupuesto', presupuestoGratis: true }
      ],
      totalServicios: 2,
      precioReferencia: { importe: 45, tipoPrecio: 'fijo', unidad: null }
    }));
  }

  verificarSesion();
});
