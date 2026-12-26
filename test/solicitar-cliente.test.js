// Tarea 3.4 (hito 3): el botón «Solicitar», la pantalla nueva y la vuelta al formulario tras entrar.
// No hay navegador: del HTML y los scripts solo se comprueba lo estable.
const fs = require('node:fs');
const path = require('node:path');
const { destinoTrasEntrar, rutaPanel } = require('../cliente/publico');

const ruta = (archivo) => path.join(__dirname, '..', 'cliente', archivo);
const leer = (archivo) => fs.readFileSync(ruta(archivo), 'utf8').replace(/<!--[\s\S]*?-->/g, '');

describe('destinoTrasEntrar', () => {
  test.each([[1], [57], ['57']])('Un cliente con el servicio %p vuelve a su formulario', (id) => {
    expect(destinoTrasEntrar('cliente', id)).toBe(`/solicitar.html?servicio=${id}`);
  });

  test.each([
    [undefined], [null], [''], [0], ['0'], [-1], ['-1'], [1.5], ['1.5'], ['abc'], ['5abc'],
    ['5&otro=1'], ['5#x'], ['//mal.test'], ['https://mal.test'], ['javascript:alert(1)'], ['/admin.html'], [NaN], [Infinity]
  ])('Un cliente con un id no válido (%p) va a su panel', (id) => {
    expect(destinoTrasEntrar('cliente', id)).toBe('/cliente.html');
  });

  test.each(['profesional', 'admin', 'otro', undefined])('El rol %p ignora el servicio', (rol) => {
    expect(destinoTrasEntrar(rol, 5)).toBe(rutaPanel(rol));
  });

  test('acceso.js la usa para decidir a dónde se va tras entrar', () => {
    expect(leer('acceso.js')).toMatch(/destinoTrasEntrar\(/);
    expect(leer('acceso.js')).not.toMatch(/['"`]\/solicitar\.html/);
  });
});

describe('Botón «Solicitar» en la ficha', () => {
  test('Está, y lleva al acceso o al formulario según haya sesión', () => {
    const codigo = leer('ficha.js');
    expect(codigo).toMatch(/['"`]Solicitar['"`]/);
    expect(codigo).toMatch(/\/acceso\.html\?servicio=|destinoTrasEntrar\(/);
    expect(codigo).toMatch(/\/solicitar\.html\?servicio=|destinoTrasEntrar\(/);
    expect(codigo).not.toMatch(/innerHTML/);
  });
});

describe('Pantalla solicitar.html', () => {
  test('Carga rest.js antes que solicitar.js', () => {
    const html = leer('solicitar.html');
    const posicion = (archivo) => html.search(new RegExp(`<script[^>]+src=["']/?${archivo.replace('.', '\\.')}["']`));
    expect(posicion('rest.js')).toBeGreaterThan(-1);
    expect(posicion('solicitar.js')).toBeGreaterThan(posicion('rest.js'));
  });

  test('Usa las rutas de la solicitud, pide fotos y no usa innerHTML', () => {
    const codigo = leer('solicitar.js');
    expect(codigo).toMatch(/\/api\/servicios\//);
    expect(codigo).toMatch(/\/api\/solicitudes/);
    expect(codigo).not.toMatch(/innerHTML/);
    expect(leer('solicitar.html') + codigo).toMatch(/['"]file['"]/);
  });

  test('El aviso de perfil incompleto enlaza con el perfil del cliente', () => {
    expect(leer('solicitar.html') + leer('solicitar.js')).toMatch(/\/?cliente\.html/);
  });
});
