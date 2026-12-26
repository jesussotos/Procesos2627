// Campos que comparten el perfil del profesional y el del cliente: teléfono con prefijo (D-35)
// y autocompletado de ciudades. No toca la pantalla al cargarse: recibe los elementos.
const Campos = (() => {
  // El servidor guarda «+34 600 111 222»; los números antiguos sin prefijo son españoles
  function separarTelefono(valor) {
    const texto = (valor || '').trim();
    const conPrefijo = texto.match(/^\+(\d{1,3}) (.*)$/);
    if (conPrefijo) return ['+' + conPrefijo[1], conPrefijo[2]];
    if (texto.startsWith('+34')) return ['+34', texto.slice(3).trim()];
    if (texto.startsWith('+')) return ['', texto];
    return ['+34', texto];
  }

  // Prefijo y número juntos para enviarlos; sin número, el campo va vacío aunque haya prefijo
  function unirTelefono(prefijo, numero) {
    const limpio = numero.trim();
    if (!limpio) return '';
    const inicio = prefijo.trim();
    if (!inicio) return limpio;
    return `${inicio.startsWith('+') ? inicio : `+${inicio}`} ${limpio}`;
  }

  // Sugiere ciudades del catálogo mientras se escribe en «input» y llama a alElegir(ciudad).
  // Devuelve { cerrar } para ocultar las sugerencias.
  function autocompletarCiudades({ input, lista, alElegir }) {
    function cerrar() {
      lista.hidden = true;
      lista.replaceChildren();
    }

    let espera;
    let ultimaBusqueda = 0;
    input.addEventListener('input', () => {
      clearTimeout(espera);
      const texto = input.value.trim();
      if (texto.length < 2) return cerrar();
      espera = setTimeout(async () => {
        const numero = ++ultimaBusqueda;
        try {
          const ciudades = await Rest.publico('GET', `/api/ciudades?q=${encodeURIComponent(texto)}`);
          if (numero !== ultimaBusqueda) return; // llegó tarde una búsqueda anterior
          lista.replaceChildren();
          if (ciudades.length === 0) {
            const vacio = document.createElement('li');
            vacio.className = 'sin-resultados';
            vacio.textContent = 'No hay ninguna ciudad con ese nombre';
            lista.appendChild(vacio);
          }
          ciudades.forEach(ciudad => {
            const opcion = document.createElement('li');
            opcion.setAttribute('role', 'option');
            opcion.textContent = `${ciudad.nombre} (${ciudad.provincia})`;
            opcion.addEventListener('mousedown', (e) => { e.preventDefault(); alElegir(ciudad); });
            lista.appendChild(opcion);
          });
          lista.hidden = false;
        } catch (error) {
          if (numero === ultimaBusqueda) cerrar(); // una respuesta tardía no toca las sugerencias
        }
      }, 200);
    });
    // Enter elige la primera sugerencia en lugar de enviar el formulario
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const primera = lista.querySelector('li[role=option]');
        if (primera) primera.dispatchEvent(new MouseEvent('mousedown'));
      } else if (e.key === 'Escape') {
        cerrar();
      }
    });
    input.addEventListener('blur', () => setTimeout(cerrar, 150));

    return { cerrar };
  }

  return { separarTelefono, unirTelefono, autocompletarCiudades };
})();

if (typeof module !== 'undefined') module.exports = Campos;
