// Reduce una imagen en el navegador antes de enviarla: menos espacio en la base de datos y subidas
// rápidas. La comparten «Mi perfil» del profesional y el formulario de solicitud.
const Imagenes = (() => {
  const MAX_BYTES = 600 * 1024;

  async function reducir(archivo, ladoMaximo, formato) {
    let mapa;
    try {
      mapa = await createImageBitmap(archivo);
    } catch (error) {
      throw new Error(`No se pudo leer «${archivo.name}». Usa una imagen JPG, PNG o WebP.`);
    }
    const escala = Math.min(1, ladoMaximo / Math.max(mapa.width, mapa.height));
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.round(mapa.width * escala);
    lienzo.height = Math.round(mapa.height * escala);
    const contexto = lienzo.getContext('2d');
    if (formato === 'image/jpeg') {
      contexto.fillStyle = '#FFFFFF'; // JPG no tiene transparencia
      contexto.fillRect(0, 0, lienzo.width, lienzo.height);
    }
    contexto.drawImage(mapa, 0, 0, lienzo.width, lienzo.height);
    const aBlob = (tipo, calidad) => new Promise(resolver => lienzo.toBlob(resolver, tipo, calidad));

    let calidad = 0.85;
    let blob = await aBlob(formato, calidad);
    if (!blob || blob.type !== formato) blob = await aBlob('image/png'); // navegador sin WebP
    while (blob.size > MAX_BYTES && calidad > 0.45 && blob.type !== 'image/png') {
      calidad -= 0.1;
      blob = await aBlob(blob.type, calidad);
    }
    if (blob.size > MAX_BYTES) {
      throw new Error(`«${archivo.name}» es demasiado grande incluso reducida. Prueba con otra imagen.`);
    }
    return blob;
  }

  return { reducir };
})();
