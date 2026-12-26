// Tarea 3.1 (hito 3): a qué pantalla llega cada tipo de cuenta y el selector de tipo.
// No hay navegador: del HTML solo se comprueba lo estable.
const fs = require('node:fs');
const path = require('node:path');
const { rutaPanel } = require('../cliente/publico');

const ruta = (archivo) => path.join(__dirname, '..', 'cliente', archivo);
const leer = (archivo) => fs.readFileSync(ruta(archivo), 'utf8').replace(/<!--[\s\S]*?-->/g, '');

describe('Panel de cada tipo de cuenta', () => {
  test.each([
    ['admin', '/admin.html'],
    ['cliente', '/cliente.html'],
    ['profesional', '/dashboard.html']
  ])('rutaPanel(%s) es %s', (rol, destino) => {
    expect(rutaPanel(rol)).toBe(destino);
  });

  test('acceso.js no decide el panel por su cuenta: usa rutaPanel', () => {
    const codigo = leer('acceso.js');
    expect(codigo).toMatch(/rutaPanel\(/);
    expect(codigo).not.toMatch(/['"`]\/(admin|dashboard|cliente)\.html/);
  });

  test('Existe la página del cliente, con su script y «Cerrar sesión», sin innerHTML', () => {
    const html = leer('cliente.html');
    expect(html).toMatch(/<script[^>]+src=["']\/?rest\.js["']/);
    expect(html).toMatch(/<script[^>]+src=["']\/?cliente\.js["']/);
    const codigo = leer('cliente.js');
    expect(html + codigo).toContain('Cerrar sesión');
    expect(codigo).not.toMatch(/innerHTML/);
  });

  test('El botón de la barra pasa a «Acceder»', () => {
    expect(leer('publico.js')).toMatch(/['"`]Acceder['"`]/);
    expect(leer('publico.js')).not.toMatch(/['"`]Acceso profesionales['"`]/);
    for (const pagina of ['index.html', 'ficha.html']) {
      expect(leer(pagina)).not.toMatch(/>\s*Acceso profesionales\s*</);
    }
  });
});

describe('Selector de tipo en acceso.html', () => {
  const html = leer('acceso.html');
  const formulario = (id) => {
    const encontrado = html.match(new RegExp(`<form[^>]*\\bid=["']${id}["'][\\s\\S]*?</form>`));
    return encontrado ? encontrado[0] : '';
  };
  const radios = (trozo) => (trozo.match(/<input\b[^>]*>/g) || []).filter((i) => /\btype=["']radio["']/.test(i));
  const valores = (trozo) => radios(trozo).map((i) => (i.match(/\bvalue=["']([^"']*)["']/) || [])[1]).sort();

  test('«Crear cuenta» tiene las dos opciones', () => {
    expect(valores(formulario('form-registro'))).toEqual(['cliente', 'profesional']);
  });

  test('Junto al botón de Google hay otro selector con las dos opciones', () => {
    const resto = html.replace(formulario('form-registro'), '').replace(formulario('form-login'), '');
    expect(valores(resto)).toEqual(['cliente', 'profesional']);
  });

  test('Hay selector y ninguna opción viene marcada', () => {
    expect(radios(html).length).toBeGreaterThanOrEqual(4);
    for (const radio of radios(html)) expect(radio).not.toMatch(/\schecked\b/);
  });

  test('El inicio de sesión con correo no lleva selector', () => {
    // La primera condición evita que la prueba pase solo porque aún no hay ningún selector
    expect(radios(html).length).toBeGreaterThan(0);
    expect(formulario('form-login')).not.toBe('');
    expect(radios(formulario('form-login'))).toEqual([]);
  });
});
