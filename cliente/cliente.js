// «Mi perfil» del cliente: nombre, teléfono y ciudad. Qué falta lo dice el servidor.
// Habla con el servidor solo a través de Rest.
document.addEventListener('DOMContentLoaded', async () => {
  const userInfo = document.getElementById('user-info');
  const mensajeDiv = document.getElementById('mensaje');
  const irAlAcceso = () => { window.location.href = '/acceso.html'; };
  const form = document.getElementById('form-cliente');
  const inputNombre = document.getElementById('nombre');
  const inputPrefijo = document.getElementById('telefono-prefijo');
  const inputTelefono = document.getElementById('telefono');
  const inputCiudad = document.getElementById('buscar-ciudad');
  let ciudadElegida = null; // { id, nombre, provincia }; se pierde al editar el texto

  function mostrarMensaje(texto, esExito = false) {
    mensajeDiv.style.display = 'block';
    mensajeDiv.textContent = texto;
    mensajeDiv.classList.toggle('alert-exito', esExito);
    mensajeDiv.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function ponerCiudad(ciudad) {
    ciudadElegida = ciudad;
    inputCiudad.value = ciudad ? `${ciudad.nombre} (${ciudad.provincia})` : '';
  }

  // Antes que el autocompletado: cualquier cambio en el texto obliga a volver a elegir
  inputCiudad.addEventListener('input', () => { ciudadElegida = null; });
  const autocompletado = Campos.autocompletarCiudades({
    input: inputCiudad,
    lista: document.getElementById('sugerencias'),
    alElegir: (ciudad) => {
      ponerCiudad(ciudad);
      autocompletado.cerrar();
    }
  });

  function pintarPerfil(perfil) {
    inputNombre.value = perfil.nombre;
    [inputPrefijo.value, inputTelefono.value] = Campos.separarTelefono(perfil.telefono);
    ponerCiudad(perfil.ciudad);

    const aviso = document.getElementById('aviso-incompleto');
    const { faltan } = perfil;
    const lista = faltan.length > 1 ? `${faltan.slice(0, -1).join(', ')} y ${faltan.at(-1)}` : faltan[0];
    aviso.textContent = perfil.completo ? '' : `Para poder pedir servicios te falta: ${lista}.`;
    aviso.hidden = perfil.completo;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const boton = document.getElementById('btn-guardar');
    boton.disabled = true;
    try {
      pintarPerfil(await Rest.conSesion('PUT', '/api/cliente', {
        nombre: inputNombre.value,
        telefono: Campos.unirTelefono(inputPrefijo.value, inputTelefono.value),
        ciudadId: ciudadElegida ? ciudadElegida.id : null
      }));
      mostrarMensaje('Perfil guardado', true);
    } catch (error) {
      mostrarMensaje(error.message);
    } finally {
      boton.disabled = false;
    }
  });

  // El cliente elimina su propia cuenta (borrado lógico)
  document.getElementById('btn-eliminar').addEventListener('click', async (e) => {
    if (!(await Interfaz.confirmar(e.currentTarget, { pregunta: '¿Eliminar tu cuenta?', si: 'Sí, eliminar' }))) return;
    try {
      await Rest.conSesion('DELETE', '/api/usuarios/me');
      Rest.sesion.cerrar();
      window.location.href = '/acceso.html?cuenta=eliminada';
    } catch (error) {
      mostrarMensaje(error.message);
    }
  });

  // Sesión caducada: Rest ya la ha cerrado
  Rest.alCaducarSesion(irAlAcceso);
  document.getElementById('btn-logout').addEventListener('click', () => {
    Rest.sesion.cerrar();
    irAlAcceso();
  });

  if (!Rest.sesion.token()) {
    irAlAcceso();
    return;
  }

  try {
    const { usuario } = await Rest.conSesion('GET', '/api/usuarios/me');
    if (usuario.rol !== 'cliente') {
      window.location.href = rutaPanel(usuario.rol);
      return;
    }
    userInfo.textContent = usuario.email;
    pintarPerfil(await Rest.conSesion('GET', '/api/cliente'));
  } catch (error) {
    if (userInfo.textContent === 'Comprobando sesión...') userInfo.textContent = '';
    mostrarMensaje(error.status ? error.message : 'Error al conectar con el servidor');
  }
});
