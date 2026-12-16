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

// Pendientes del issue #31. Esta lista solo puede encoger: no añadas archivos.
const FETCH_PENDIENTE = {
  'cliente/admin.js': 1,
  'cliente/buscador.js': 3,
  'cliente/ficha.js': 1,
  'cliente/perfil.js': 3,
  'cliente/publico.js': 1
};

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

  test('En el cliente, fetch solo está en rest.js (salvo lo pendiente del #31)', () => {
    const encontrados = {};
    for (const archivo of archivosJs('cliente').filter((a) => a !== 'cliente/rest.js')) {
      const veces = (leer(archivo).match(/\bfetch\s*\(/g) || []).length;
      if (veces > 0) encontrados[archivo] = veces;
    }
    // Si has quitado llamadas, baja el número o borra la línea de FETCH_PENDIENTE
    expect(encontrados).toEqual(FETCH_PENDIENTE);
  });
});
