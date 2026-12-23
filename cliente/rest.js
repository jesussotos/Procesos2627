// Comunicación con el servidor: único archivo del cliente que llama a fetch y que guarda la sesión.
// No toca la pantalla: devuelve datos o lanza errores con el mensaje del servidor.
const Rest = (() => {
  let funcionAlCaducar = null;

  const sesion = {
    token: () => localStorage.getItem('jwt_token'),
    rol: () => localStorage.getItem('rol'),
    guardar(token, rol) {
      localStorage.setItem('jwt_token', token);
      if (rol !== undefined) localStorage.setItem('rol', rol);
    },
    cerrar() {
      localStorage.removeItem('jwt_token');
      localStorage.removeItem('rol');
    }
  };

  // Única construcción de la cabecera de sesión
  function cabeceraSesion() {
    return { 'Authorization': `Bearer ${sesion.token()}` };
  }

  function enviar(metodo, ruta, cuerpo, conSesion) {
    const opciones = { method: metodo, headers: conSesion ? cabeceraSesion() : {} };
    if (cuerpo !== undefined) {
      opciones.headers['Content-Type'] = 'application/json';
      opciones.body = JSON.stringify(cuerpo);
    }
    return solicitar(ruta, opciones, conSesion);
  }

  async function solicitar(ruta, opciones, conSesion) {
    const res = await fetch(ruta, opciones);
    let datos;
    try {
      datos = await res.json();
    } catch (e) {
      datos = undefined;
    }
    if (res.ok) return datos;
    if (res.status === 401 && conSesion) {
      sesion.cerrar();
      if (funcionAlCaducar) funcionAlCaducar();
    }
    const error = new Error((datos && datos.error) || 'Error en la petición');
    error.status = res.status;
    error.datos = datos;
    throw error;
  }

  return {
    sesion,

    // Registra la función que se llama cuando el servidor rechaza el token de una llamada con sesión
    alCaducarSesion(fn) {
      funcionAlCaducar = fn;
    },

    publico(metodo, ruta, cuerpo) {
      return enviar(metodo, ruta, cuerpo, false);
    },

    conSesion(metodo, ruta, cuerpo) {
      return enviar(metodo, ruta, cuerpo, true);
    },

    subirImagen(metodo, ruta, blob) {
      return solicitar(ruta, {
        method: metodo,
        headers: { ...cabeceraSesion(), 'Content-Type': blob.type },
        body: blob
      }, true);
    }
  };
})();

if (typeof module !== 'undefined') module.exports = Rest;
