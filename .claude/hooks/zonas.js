// Limita en qué carpetas puede leer o escribir cada agente.
// Uso: node zonas.js <agente> <raíz del proyecto>; recibe la llamada por la entrada estándar.
// Salida 0: sin objeciones. Salida 2: bloqueado, y el motivo le llega al agente.
const { posix } = require('node:path');

const ZONAS = {
  orquestador: { escribe: ['docs/'] },
  tester: { escribe: ['test/'], noLee: ['servidor/'] },
  programador: { escribe: ['servidor/', 'cliente/'] }
};

function bloquear(motivo) {
  console.error(motivo);
  process.exit(2);
}

// Barras normales, sin «..» y en minúsculas, porque Windows no distingue mayúsculas
const limpiar = (ruta) => posix.normalize(String(ruta).replace(/\\/g, '/')).toLowerCase();

let entrada = '';
process.stdin.on('data', (trozo) => { entrada += trozo; });
process.stdin.on('end', () => {
  try {
    const [, , agente, raiz] = process.argv;
    const zona = ZONAS[agente];
    const { tool_name: herramienta, tool_input: datos, cwd } = JSON.parse(entrada);
    if (!zona || !raiz || !datos || !datos.file_path) bloquear('zonas.js: faltan datos para comprobar el permiso');

    const base = limpiar(raiz).replace(/\/$/, '') + '/';
    const esAbsoluta = /^([a-z]:)?[\\/]/i.test(datos.file_path);
    const ruta = limpiar(esAbsoluta ? datos.file_path : `${cwd || raiz}/${datos.file_path}`);
    const relativa = ruta.startsWith(base) ? ruta.slice(base.length) : null;
    const dentro = (carpetas) => relativa !== null && carpetas.some((c) => relativa.startsWith(c));

    if (herramienta === 'Read') {
      if (dentro(zona.noLee || [])) bloquear(`El ${agente} no puede leer ${relativa}: trabaja a partir de los criterios.`);
    } else if (!dentro(zona.escribe)) {
      bloquear(`El ${agente} solo puede escribir en ${zona.escribe.join(' y ')}.`);
    }
    process.exit(0);
  } catch (error) {
    bloquear(`zonas.js: ${error.message}`);
  }
});
