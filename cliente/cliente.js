// Página del cliente: muestra su correo y permite cerrar sesión.
// Habla con el servidor solo a través de Rest.
document.addEventListener('DOMContentLoaded', async () => {
  const userInfo = document.getElementById('user-info');
  const mensajeDiv = document.getElementById('mensaje');
  const irAlAcceso = () => { window.location.href = '/acceso.html'; };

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
  } catch (error) {
    userInfo.textContent = '';
    mensajeDiv.style.display = 'block';
    mensajeDiv.textContent = error.status ? error.message : 'Error al conectar con el servidor';
  }
});
