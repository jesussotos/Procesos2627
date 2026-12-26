// Tarea 3.2 (hito 3): lo que comparten los dos perfiles (ciudades y teléfono con prefijo).
// No hay navegador: del HTML y de los scripts de página solo se comprueba lo estable.
const fs = require('node:fs');
const path = require('node:path');

// Se carga en cada prueba para que cada una falle por separado mientras no exista
const Campos = () => require('../cliente/campos');

const leer = (archivo) => fs.readFileSync(path.join(__dirname, '..', 'cliente', archivo), 'utf8')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/^\s*\/\/.*$/gm, '');
const posicion = (html, script) => html.search(new RegExp(`<script[^>]+src=["']/?${script.replace('.', '\\.')}["']`));

describe('Campos.separarTelefono', () => {
  test.each([
    ['+34 600 111 222', ['+34', '600 111 222']],
    ['+351 912345', ['+351', '912345']],
    ['+34600111222', ['+34', '600111222']],
    ['600111222', ['+34', '600111222']],
    ['  +34 600 111 222  ', ['+34', '600 111 222']],
    ['+999912345', ['', '+999912345']],
    ['', ['+34', '']],
    [null, ['+34', '']],
    [undefined, ['+34', '']]
  ])('%j', (valor, esperado) => {
    expect(Campos().separarTelefono(valor)).toEqual(esperado);
  });
});

describe('Campos.unirTelefono', () => {
  test.each([
    ['+34', '600 111 222', '+34 600 111 222'],
    ['34', '600 111 222', '+34 600 111 222'],
    ['  +34 ', '  600 111 222  ', '+34 600 111 222'],
    ['', '600 111 222', '600 111 222'],
    ['   ', '600111222', '600111222'],
    ['+34', '', ''],
    ['+34', '    ', ''],
    ['', '', '']
  ])('prefijo %j y número %j', (prefijo, numero, esperado) => {
    expect(Campos().unirTelefono(prefijo, numero)).toBe(esperado);
  });
});

describe('Pantallas de los dos perfiles', () => {
  test.each(['rest.js', 'interfaz.js', 'campos.js', 'cliente.js'])('cliente.html carga %s', (script) => {
    expect(posicion(leer('cliente.html'), script)).toBeGreaterThan(-1);
  });

  test('dashboard.html carga campos.js antes de perfil.js', () => {
    const html = leer('dashboard.html');
    expect(posicion(html, 'campos.js')).toBeGreaterThan(-1);
    expect(posicion(html, 'campos.js')).toBeLessThan(posicion(html, 'perfil.js'));
  });

  test('cliente.html tiene el botón «Eliminar mi cuenta»', () => {
    expect(leer('cliente.html')).toMatch(/<button\b[^>]*>\s*Eliminar mi cuenta\s*<\/button>/);
  });

  test('cliente.js usa /api/cliente, la confirmación común y Campos, sin innerHTML', () => {
    const codigo = leer('cliente.js');
    expect(codigo).toMatch(/['"`]\/api\/cliente['"`]/);
    expect(codigo).toMatch(/Interfaz\.confirmar\(/);
    expect(codigo).toMatch(/\bCampos\./);
    expect(codigo).not.toMatch(/innerHTML/);
  });

  test('campos.js no usa innerHTML', () => {
    expect(leer('campos.js')).not.toMatch(/innerHTML/);
  });

  test('perfil.js usa Campos y no repite el teléfono ni la búsqueda de ciudades', () => {
    const codigo = leer('perfil.js');
    expect(codigo).toMatch(/\bCampos\./);
    expect(codigo).not.toMatch(/function\s+(separarTelefono|unirTelefono)\b/);
    expect(codigo).not.toContain('/api/ciudades');
  });
});
