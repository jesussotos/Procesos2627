// Comprueba que nadie se salta las capas. Lee el código, no lo ejecuta.
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.join(__dirname, '..');
const leer = (archivo) => fs.readFileSync(path.join(raiz, archivo), 'utf8');
const archivosJs = (carpeta) => fs.readdirSync(path.join(raiz, carpeta), { recursive: true })
  .map((a) => `${carpeta}/${String(a).replace(/\\/g, '/')}`)
  .filter((a) => a.endsWith('.js'));
const importa = (codigo, modulo) => new RegExp(`(require\\(|from\\s+)['"]${modulo}['"]`).test(codigo);

const SQL = /\b(SELECT\s[\s\S]{1,300}?\sFROM|INSERT\s+(OR\s+\w+\s+)?INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|(CREATE|ALTER|DROP)\s+TABLE)\s/;
const FETCH = /\bfetch\s*\(/;

describe('Arquitectura en capas', () => {
  test('Solo datos.js contiene SQL y usa el cliente de la base de datos', () => {
    const culpables = archivosJs('servidor').filter((a) => a !== 'servidor/datos.js')
      .filter((a) => SQL.test(leer(a)) || importa(leer(a), '@libsql/client'));
    expect(culpables).toEqual([]);
  });

  test('La API no accede a los datos: pasa siempre por la lógica', () => {
    expect(importa(leer('servidor/api.js'), './datos')).toBe(false);
  });

  test('La lógica no conoce HTTP ni los servicios externos', () => {
    const codigo = leer('servidor/logica.js');
    const prohibidos = ['express', './api', './correo', './google'].filter((m) => importa(codigo, m));
    expect(prohibidos).toEqual([]);
    expect(FETCH.test(codigo)).toBe(false);
  });

  test('Los datos no dependen de las capas superiores', () => {
    const codigo = leer('servidor/datos.js');
    expect(['express', './api', './logica'].filter((m) => importa(codigo, m))).toEqual([]);
  });

  test('En el cliente, fetch solo está en rest.js', () => {
    const encontrados = {};
    for (const archivo of archivosJs('cliente').filter((a) => a !== 'cliente/rest.js')) {
      const veces = (leer(archivo).match(/\bfetch\s*\(/g) || []).length;
      if (veces > 0) encontrados[archivo] = veces;
    }
    expect(encontrados).toEqual({});
  });

  test('rest.js no toca la pantalla: ni document ni window', () => {
    const codigo = leer('cliente/rest.js');
    expect(/\bdocument\b/.test(codigo)).toBe(false);
    expect(/\bwindow\b/.test(codigo)).toBe(false);
  });

  test('La pantalla de acceso vive en acceso.js, no en rest.js', () => {
    expect(fs.existsSync(path.join(raiz, 'cliente/acceso.js'))).toBe(true);
    const codigo = leer('cliente/rest.js');
    expect(codigo).not.toMatch(/addEventListener/);
    expect(codigo).not.toMatch(/getElementById/);
  });
});
