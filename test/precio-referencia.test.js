process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas';

const logica = require('../servidor/logica');
const datos = require('../servidor/datos');

describe('Tarea 2.2: precio de referencia con unidad (#40) y web sin credenciales (#37)', () => {
  const enviados = [];

  beforeEach(async () => {
    await datos.limpiar();
    enviados.length = 0;
    logica.configurarCorreo({ enviarConfirmacion: async (email, token) => { enviados.push({ email, token }); } });
    logica.configurarGoogle(null);
  });

  async function crearSesion(email) {
    await logica.registrarUsuario(email, '123456', 'profesional');
    await logica.confirmarCuenta(enviados[enviados.length - 1].token);
    const { token } = await logica.iniciarSesion(email, '123456');
    return { usuario: await logica.comprobarSesion(token) };
  }

  async function idCiudad(nombre) {
    const [ciudad] = await logica.buscarCiudades(nombre);
    return ciudad.id;
  }

  async function sector(nombre) {
    return (await logica.listarSectores({ incluirInactivos: true })).find(s => s.nombre === nombre)
      || await logica.crearSector(nombre);
  }

  async function publicar(email, { servicios = [], nombre } = {}) {
    const { usuario } = await crearSesion(email);
    const nombres = [...new Set(servicios.map(sv => sv.sector))];
    if (nombres.length === 0) nombres.push('Fontanería');
    const sectores = {};
    for (const n of nombres) sectores[n] = await sector(n);
    await logica.guardarPerfil(usuario, {
      nombreComercial: nombre || `Negocio de ${email}`,
      telefono: '600111222',
      sectores: nombres.map(n => ({ sectorId: sectores[n].id, especialidad: 'General' })),
      ciudades: [await idCiudad('madrid')]
    });
    for (const sv of servicios) await logica.crearServicio(usuario, { ...sv, sectorId: sectores[sv.sector].id });
  }

  const buscar = async (parametros) => logica.buscarProfesionales({ ciudad: await idCiudad('madrid'), ...parametros });
  const fon = (titulo, tipoPrecio, importe, extra = {}) => ({ sector: 'Fontanería', titulo, tipoPrecio, importe, ...extra });

  describe('precioReferencia en el buscador', () => {
    test('hora: devuelve importe y tipo', async () => {
      await publicar('a@example.com', { servicios: [fon('Hora', 'hora', 25)] });
      const p = (await buscar()).resultados[0].precioReferencia;
      expect(p).toEqual(expect.objectContaining({ importe: 25, tipoPrecio: 'hora' }));
    });

    test('unidad: incluye la unidad m²', async () => {
      await publicar('a@example.com', { servicios: [fon('Parqué', 'unidad', 22, { unidad: 'm²' })] });
      const p = (await buscar()).resultados[0].precioReferencia;
      expect(p).toEqual({ importe: 22, tipoPrecio: 'unidad', unidad: 'm²' });
    });

    test('fijo y desde sin unidad (null)', async () => {
      await publicar('a@example.com', { nombre: 'Fijo', servicios: [fon('A', 'fijo', 40)] });
      await publicar('b@example.com', { nombre: 'Desde', servicios: [fon('B', 'desde', 60)] });
      const r = (await buscar()).resultados;
      const de = (n) => r.find(x => x.nombreComercial === n).precioReferencia;
      expect(de('Fijo')).toEqual({ importe: 40, tipoPrecio: 'fijo', unidad: null });
      expect(de('Desde')).toEqual({ importe: 60, tipoPrecio: 'desde', unidad: null });
    });

    test('elige el servicio más barato aunque haya otros más caros', async () => {
      await publicar('a@example.com', { servicios: [
        fon('Caro', 'fijo', 300),
        fon('Barato', 'unidad', 12, { unidad: 'm²' }),
        fon('Medio', 'hora', 50)
      ] });
      expect((await buscar()).resultados[0].precioReferencia)
        .toEqual({ importe: 12, tipoPrecio: 'unidad', unidad: 'm²' });
    });

    test('null si solo hay «a consultar» o presupuesto', async () => {
      await publicar('a@example.com', { servicios: [fon('X', 'consultar'), fon('Y', 'presupuesto')] });
      expect((await buscar()).resultados[0].precioReferencia).toBeNull();
    });

    test('respeta los filtros de la búsqueda (tipo e importe máximo)', async () => {
      await publicar('a@example.com', { servicios: [fon('Hora', 'hora', 20), fon('Fijo', 'fijo', 80), fon('Grande', 'fijo', 500)] });
      expect((await buscar({ tipo: 'fijo' })).resultados[0].precioReferencia)
        .toEqual(expect.objectContaining({ importe: 80, tipoPrecio: 'fijo' }));
      expect((await buscar({ tipo: 'hora' })).resultados[0].precioReferencia)
        .toEqual(expect.objectContaining({ importe: 20, tipoPrecio: 'hora' }));
      expect((await buscar({ tipo: 'fijo', max: '100' })).resultados[0].precioReferencia.importe).toBe(80);
    });

    test('empate de importe: el primero del profesional según el orden de datos (nombre del sector, importe, id)', async () => {
      await publicar('a@example.com', { servicios: [
        { sector: 'Pintura', titulo: 'P', tipoPrecio: 'hora', importe: 30 },
        { sector: 'Fontanería', titulo: 'F', tipoPrecio: 'fijo', importe: 30 }
      ] });
      // Fontanería va antes que Pintura por nombre de sector
      expect((await buscar()).resultados[0].precioReferencia.tipoPrecio).toBe('fijo');
    });

    test('el orden por precio no cambia', async () => {
      await publicar('m@example.com', { nombre: 'Medio', servicios: [fon('A', 'fijo', 50)] });
      await publicar('c@example.com', { nombre: 'Consulta', servicios: [fon('B', 'consultar')] });
      await publicar('b@example.com', { nombre: 'Barato', servicios: [fon('C', 'fijo', 300), fon('D', 'hora', 20)] });
      const nombres = async (orden) => (await buscar({ orden })).resultados.map(r => r.nombreComercial);
      expect((await nombres('precio-asc')).slice(0, 2)).toEqual(['Barato', 'Medio']);
      expect((await nombres('precio-asc'))[2]).toBe('Consulta');
      expect((await nombres('precio-desc')).slice(0, 2)).toEqual(['Medio', 'Barato']);
    });
  });

  describe('web del perfil sin credenciales', () => {
    async function guardarConWeb(web) {
      const { usuario } = await crearSesion('web@example.com');
      const f = await sector('Fontanería');
      return logica.guardarPerfil(usuario, {
        nombreComercial: 'Fontanería Pérez',
        telefono: '600111222',
        web,
        sectores: [{ sectorId: f.id, especialidad: 'General' }],
        ciudades: [await idCiudad('cáceres')]
      });
    }

    const rechazadas = [
      'usuario@ejemplo.com',
      'https://user:pw@ejemplo.com',
      'http://user@ejemplo.com',
      'https://:pw@ejemplo.com',
      'user:pw@ejemplo.com',
      'https://ejemplo.com@malo.com'
    ];
    test.each(rechazadas)('rechaza %s', async (web) => {
      await expect(guardarConWeb(web)).rejects.toMatchObject({
        message: 'La web no tiene un formato válido',
        status: 400
      });
    });

    test('acepta ejemplo.com y lo guarda como https://ejemplo.com', async () => {
      expect((await guardarConWeb('ejemplo.com')).web).toBe('https://ejemplo.com');
    });
    test('acepta http://ejemplo.com', async () => {
      expect((await guardarConWeb('http://ejemplo.com')).web).toBe('http://ejemplo.com');
    });
    test('acepta https://www.ejemplo.com/ruta?x=1', async () => {
      expect((await guardarConWeb('https://www.ejemplo.com/ruta?x=1')).web).toBe('https://www.ejemplo.com/ruta?x=1');
    });
  });
});
