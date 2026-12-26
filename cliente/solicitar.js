// Formulario para pedir un servicio. Qué se puede pedir, si el perfil está completo y si la ciudad
// queda fuera de la zona lo dice el servidor. Habla con él solo a través de Rest.
document.addEventListener('DOMContentLoaded', async () => {
  const userInfo = document.getElementById('user-info');
  const mensajeDiv = document.getElementById('mensaje');
  const form = document.getElementById('form-solicitud');
  const boton = document.getElementById('btn-enviar');
  const inputFotos = document.getElementById('archivo-fotos');
  const galeria = document.getElementById('galeria');
  const servicioId = Number(new URLSearchParams(location.search).get('servicio'));
  const MAX_FOTOS = 3;
  let fotos = []; // [{ blob, url }]
  let completo = false;
  let preparando = false;
  let enviando = false;

  const irAlAcceso = () => window.location.replace(`/acceso.html?servicio=${servicioId}`);

  function mostrarMensaje(texto) {
    mensajeDiv.style.display = 'block';
    mensajeDiv.textContent = texto;
    mensajeDiv.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  const textoDeError = (error) => (error.status ? error.message : 'Error al conectar con el servidor');

  // Sin botón mientras se preparan fotos o se envía, para no mandarla dos veces ni a medias
  function actualizarBoton() {
    boton.disabled = !completo || preparando || enviando;
    boton.textContent = enviando ? 'Enviando...' : 'Enviar solicitud';
  }

  function pintarFotos() {
    galeria.replaceChildren(...fotos.map((foto) => {
      const marco = document.createElement('div');
      marco.className = 'foto';
      const img = document.createElement('img');
      img.src = foto.url;
      img.alt = 'Foto adjunta';
      const quitar = document.createElement('button');
      quitar.type = 'button';
      quitar.textContent = '×';
      quitar.title = 'Quitar esta foto';
      quitar.setAttribute('aria-label', 'Quitar esta foto');
      quitar.addEventListener('click', () => {
        if (enviando) return;
        URL.revokeObjectURL(foto.url);
        fotos = fotos.filter((f) => f !== foto);
        pintarFotos();
      });
      marco.append(img, quitar);
      return marco;
    }));
    if (fotos.length < MAX_FOTOS) {
      const anadir = document.createElement('button');
      anadir.type = 'button';
      anadir.className = 'anadir-foto';
      const mas = document.createElement('span');
      mas.textContent = '+';
      anadir.append(mas, fotos.length ? 'Añadir más' : 'Añadir fotos');
      anadir.addEventListener('click', () => {
        if (!preparando && !enviando) inputFotos.click();
      });
      galeria.appendChild(anadir);
    }
    document.getElementById('contador-fotos').textContent =
      `${fotos.length} de ${MAX_FOTOS} fotos. JPG, PNG o WebP; se reducen automáticamente.`;
  }

  inputFotos.addEventListener('change', async () => {
    const archivos = [...inputFotos.files];
    inputFotos.value = '';
    const libres = MAX_FOTOS - fotos.length;
    mensajeDiv.style.display = 'none';
    if (archivos.length > libres) {
      mostrarMensaje(`Solo puedes añadir ${libres} ${libres === 1 ? 'foto más' : 'fotos más'}; se adjuntarán las primeras.`);
    }
    preparando = true;
    galeria.classList.add('subiendo');
    actualizarBoton();
    try {
      for (const archivo of archivos.slice(0, libres)) {
        const blob = await Imagenes.reducir(archivo, 1600, 'image/jpeg');
        fotos.push({ blob, url: URL.createObjectURL(blob) });
        pintarFotos();
      }
    } catch (error) {
      mostrarMensaje(error.message);
    } finally {
      preparando = false;
      galeria.classList.remove('subiendo');
      actualizarBoton();
    }
  });

  // El servidor recibe cada foto en base64, sin el prefijo «data:»
  const aBase64 = (blob) => new Promise((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(lector.result.slice(lector.result.indexOf(',') + 1));
    lector.onerror = () => rechazar(new Error('No se pudo leer una de las fotos'));
    lector.readAsDataURL(blob);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (boton.disabled) return;
    enviando = true;
    mensajeDiv.style.display = 'none';
    actualizarBoton();
    try {
      await Rest.conSesion('POST', '/api/solicitudes', {
        servicioId,
        descripcion: document.getElementById('descripcion').value,
        direccion: document.getElementById('direccion').value,
        fotos: await Promise.all(fotos.map((foto) => aBase64(foto.blob)))
      });
      document.getElementById('solicitud').hidden = true;
      document.getElementById('enviada').hidden = false;
      window.scrollTo(0, 0);
    } catch (error) {
      enviando = false;
      actualizarBoton();
      mostrarMensaje(textoDeError(error));
    }
  });

  function pintar({ servicio, profesional, ciudad, fueraDeZona, faltan, ...datos }) {
    completo = datos.completo;
    document.getElementById('servicio-titulo').textContent = servicio.titulo;
    const enlace = document.getElementById('servicio-profesional');
    enlace.textContent = profesional.nombreComercial;
    enlace.href = `/ficha.html?id=${profesional.id}`;
    document.getElementById('volver-ficha').href = enlace.href;
    document.getElementById('servicio-precio').textContent = Precio.texto(servicio);
    document.getElementById('servicio-iva').textContent = Precio.iva(servicio);
    document.getElementById('ciudad-trabajo').textContent =
      ciudad ? `El trabajo será en ${ciudad.nombre}, la ciudad de tu perfil.` : '';

    const lista = faltan.length > 1 ? `${faltan.slice(0, -1).join(', ')} y ${faltan.at(-1)}` : faltan[0];
    document.getElementById('texto-incompleto').textContent =
      completo ? '' : `Para poder pedir servicios te falta: ${lista}.`;
    document.getElementById('aviso-incompleto').hidden = completo;

    const avisoZona = document.getElementById('aviso-zona');
    avisoZona.textContent = fueraDeZona
      ? `${profesional.nombreComercial} no tiene ${ciudad.nombre} en su zona de trabajo. Puedes enviar la solicitud igualmente.`
      : '';
    avisoZona.hidden = !fueraDeZona;

    pintarFotos();
    actualizarBoton();
    document.getElementById('solicitud').hidden = false;
  }

  // Sesión caducada: Rest ya la ha cerrado
  Rest.alCaducarSesion(irAlAcceso);

  if (!Rest.sesion.token()) {
    irAlAcceso();
    return;
  }

  try {
    const { usuario } = await Rest.conSesion('GET', '/api/usuarios/me');
    if (usuario.rol !== 'cliente') {
      window.location.replace(rutaPanel(usuario.rol));
      return;
    }
    userInfo.textContent = usuario.email;
    pintar(await Rest.conSesion('GET', `/api/servicios/${servicioId}/solicitud`));
  } catch (error) {
    if (userInfo.textContent === 'Comprobando sesión...') userInfo.textContent = '';
    mostrarMensaje(textoDeError(error));
  }
});
