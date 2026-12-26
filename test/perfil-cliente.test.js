// Tarea 3.2 (hito 3): el perfil del cliente en la capa de lógica.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-solo-para-pruebas';

const logica = require('../servidor/logica');
const datos = require('../servidor/datos');
const bcrypt = require('bcryptjs');

const SOLO_CLIENTES = 'Solo los clientes tienen este perfil';
const VACIO = {
  nombre: '', telefono: '', ciudad: null,
  completo: false, faltan: ['el nombre', 'el teléfono', 'la ciudad']
};

let correo;
let madrid;
let vigo;

async function ciudad(texto) {
  const [{ id, nombre, provincia }] = await logica.buscarCiudades(texto);
  return { id, nombre, provincia };
}

beforeEach(async () => {
  await datos.limpiar();
  const enviados = [];
  correo = {
    enviados,
    enviarConfirmacion: async (email, token) => { enviados.push({ email, token }); },
    ultimoToken: () => enviados[enviados.length - 1].token
  };
  logica.configurarCorreo(correo);
  logica.configurarGoogle(null);
  madrid = await ciudad('madrid');
  vigo = await ciudad('vigo');
});

// Registra, confirma e inicia sesión; devuelve { id, email, rol }
async function crear(email = 'cli@example.com', rol = 'cliente') {
  if (rol === 'admin') {
    await datos.guardar({ email, password: await bcrypt.hash('123456', 10), rol, estado: 'activo' });
  } else {
    await logica.registrarUsuario(email, '123456', rol);
    await logica.confirmarCuenta(correo.ultimoToken());
  }
  const { token } = await logica.iniciarSesion(email, '123456');
  return logica.comprobarSesion(token);
}

const entrada = (cambios = {}) => ({ nombre: 'Ana García', telefono: '600111222', ciudadId: madrid.id, ...cambios });
const guardado = (cambios = {}) => ({
  nombre: 'Ana García', telefono: '+34 600 111 222', ciudad: madrid, completo: true, faltan: [], ...cambios
});

describe('Ver y guardar el perfil', () => {
  test('Una cuenta nueva no tiene datos y faltan los tres', async () => {
    const cliente = await crear();
    expect(await logica.obtenerCliente(cliente)).toEqual(VACIO);
  });

  test('Guardar, releer y editar', async () => {
    const cliente = await crear();
    expect(await logica.guardarCliente(cliente, entrada())).toEqual(guardado());
    expect(await logica.obtenerCliente(cliente)).toEqual(guardado());

    const nuevo = guardado({ nombre: 'Ana G. López', telefono: '+351 912345678', ciudad: vigo });
    const cambios = { nombre: 'Ana G. López', telefono: '+351 912345678', ciudadId: vigo.id };
    expect(await logica.guardarCliente(cliente, cambios)).toEqual(nuevo);
    expect(await logica.obtenerCliente(cliente)).toEqual(nuevo);
  });

  test('Guardar dos veces lo mismo da el mismo resultado', async () => {
    const cliente = await crear();
    await logica.guardarCliente(cliente, entrada());
    expect(await logica.guardarCliente(cliente, entrada())).toEqual(guardado());
  });

  test('El nombre se guarda sin espacios sobrantes ni caracteres de control', async () => {
    const cliente = await crear();
    const perfil = await logica.guardarCliente(cliente, entrada({ nombre: ' \u0001 Ana García\u0007\t\n ' }));
    expect(perfil.nombre).toBe('Ana García');
    expect((await logica.obtenerCliente(cliente)).nombre).toBe('Ana García');
  });

  test('El texto con HTML se guarda y se devuelve tal cual', async () => {
    const cliente = await crear();
    const nombre = '<img src=x onerror=alert(1)> & "Ana"';
    await logica.guardarCliente(cliente, entrada({ nombre }));
    expect((await logica.obtenerCliente(cliente)).nombre).toBe(nombre);
  });

  test('El nombre admite 80 caracteres', async () => {
    const cliente = await crear();
    const nombre = 'a'.repeat(80);
    expect((await logica.guardarCliente(cliente, entrada({ nombre }))).nombre).toBe(nombre);
  });

  test.each([
    ['600111222', '+34 600 111 222'],
    ['+34 600 11 12 22', '+34 600 111 222'],
    ['+34600111222', '+34 600 111 222'],
    ['+44 7911 123456', '+44 7911123456']
  ])('El teléfono %s se guarda como %s', async (telefono, esperado) => {
    const cliente = await crear();
    expect((await logica.guardarCliente(cliente, entrada({ telefono }))).telefono).toBe(esperado);
  });
});

describe('Datos que no se aceptan: error 400 y queda lo anterior', () => {
  const NOMBRE = 'El campo nombre es obligatorio';
  const TELEFONO = 'El campo teléfono es obligatorio';
  const CIUDAD = 'Elige una ciudad de la lista';
  const TEXTO = 'El campo nombre debe ser un texto';

  test.each([
    ['sin nombre', { nombre: undefined }, NOMBRE],
    ['nombre vacío', { nombre: '' }, NOMBRE],
    ['nombre de solo espacios', { nombre: '    ' }, NOMBRE],
    ['nombre de 81', { nombre: 'a'.repeat(81) }, 'El campo nombre no puede superar 80 caracteres'],
    ['nombre numérico', { nombre: 1234 }, TEXTO],
    ['nombre en lista', { nombre: ['Ana'] }, TEXTO],
    ['nombre objeto', { nombre: { valor: 'Ana' } }, TEXTO],
    ['sin teléfono', { telefono: undefined }, TELEFONO],
    ['teléfono vacío', { telefono: '' }, TELEFONO],
    ['teléfono de solo espacios', { telefono: '   ' }, TELEFONO],
    ['teléfono español corto', { telefono: '60011122' }, 'Un teléfono español (+34) tiene 9 cifras'],
    ['teléfono español largo', { telefono: '6001112223' }, 'Un teléfono español (+34) tiene 9 cifras'],
    ['teléfono con letras', { telefono: '600-abc' }, 'solo puede tener números'],
    ['prefijo de 4 cifras', { telefono: '+1234 5551234' }, 'de 1 a 3 cifras'],
    ['prefijo sin separar', { telefono: '+447911123456' }, 'prefijo del teléfono aparte'],
    ['extranjero corto', { telefono: '+1 12' }, 'número de cifras válido'],
    ['extranjero larguísimo', { telefono: '+44 123456789012345678' }, 'teléfono'],
    ['sin ciudad', { ciudadId: undefined }, CIUDAD],
    ['ciudad null', { ciudadId: null }, CIUDAD],
    ['ciudad vacía', { ciudadId: '' }, CIUDAD],
    ['ciudad inexistente', { ciudadId: 999999 }, CIUDAD],
    ['ciudad 0', { ciudadId: 0 }, CIUDAD],
    ['ciudad negativa', { ciudadId: -1 }, CIUDAD],
    ['ciudad decimal', { ciudadId: 1.5 }, CIUDAD],
    ['ciudad con texto', { ciudadId: 'Madrid' }, CIUDAD],
    ['ciudad en lista', { ciudadId: [1] }, CIUDAD],
    ['ciudad booleana', { ciudadId: true }, CIUDAD],
    ['ciudad objeto', { ciudadId: { id: 1 } }, CIUDAD]
  ])('%s', async (_, cambios, mensaje) => {
    const cliente = await crear();
    await logica.guardarCliente(cliente, entrada());
    // Los otros dos campos cambian y son válidos: no deben guardarse
    const intento = entrada({ nombre: 'Otro Nombre', telefono: '699000111', ciudadId: vigo.id, ...cambios });

    const error = await logica.guardarCliente(cliente, intento).then(() => null, (e) => e);

    expect(error).not.toBeNull();
    expect(error.status).toBe(400);
    expect(error.message).toContain(mensaje);
    expect(await logica.obtenerCliente(cliente)).toEqual(guardado());
  });

  // La interfaz no dice si "5" vale como 5: se admite rechazarlo o guardar esa misma ciudad
  test('Una ciudad como texto numérico se rechaza o guarda exactamente esa ciudad', async () => {
    const cliente = await crear();
    const error = await logica.guardarCliente(cliente, entrada({ ciudadId: String(vigo.id) })).then(() => null, (e) => e);
    if (error) {
      expect(error.status).toBe(400);
      expect(error.message).toBe(CIUDAD);
      expect(await logica.obtenerCliente(cliente)).toEqual(VACIO);
    } else {
      expect(await logica.obtenerCliente(cliente)).toEqual(guardado({ ciudad: vigo }));
    }
  });
});

describe('Permisos y aislamiento', () => {
  test.each(['profesional', 'admin'])('Un %s no puede ver ni guardar: 403 y no se guarda nada', async (rol) => {
    const usuario = await crear('otro@example.com', rol);
    const esperado = { status: 403, message: SOLO_CLIENTES };

    await expect(logica.obtenerCliente(usuario)).rejects.toMatchObject(esperado);
    await expect(logica.guardarCliente(usuario, entrada())).rejects.toMatchObject(esperado);
    expect(await logica.obtenerCliente({ ...usuario, rol: 'cliente' })).toEqual(VACIO);
  });

  test('Cada cliente ve y cambia solo lo suyo, aunque envíe el id de otro', async () => {
    const ana = await crear('ana@example.com');
    const luis = await crear('luis@example.com');
    await logica.guardarCliente(ana, entrada());
    expect(await logica.obtenerCliente(luis)).toEqual(VACIO);

    await logica.guardarCliente(luis, entrada({
      nombre: 'Luis', telefono: '699000111', ciudadId: vigo.id,
      id: ana.id, usuario_id: ana.id, usuarioId: ana.id, rol: 'admin'
    }));

    expect(await logica.obtenerCliente(ana)).toEqual(guardado());
    expect(await logica.obtenerCliente(luis)).toEqual(guardado({ nombre: 'Luis', telefono: '+34 699 000 111', ciudad: vigo }));
  });
});

describe('Base de datos', () => {
  test('datos.limpiar() no deja datos de cliente para las cuentas nuevas', async () => {
    const antes = await crear();
    await logica.guardarCliente(antes, entrada());

    await datos.limpiar();

    expect(await logica.obtenerCliente(antes)).toEqual(VACIO);
    expect(await logica.obtenerCliente(await crear())).toEqual(VACIO);
  });
});
