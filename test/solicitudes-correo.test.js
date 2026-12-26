// Tarea 3.4 (hito 3): el correo de nueva solicitud, con fetch falso. Nunca se llama a Brevo.
jest.mock('dotenv', () => ({ config: () => ({}) }));
jest.mock('dotenv/config', () => ({}));

process.env.JWT_SECRET = 'secreto-solo-para-pruebas';
process.env.BREVO_API_KEY = 'clave-falsa';
process.env.MAIL_FROM = 'pruebas@example.com';
process.env.APP_URL = 'https://oficios.test';
delete process.env.ADMIN_PASSWORD;
for (const nombre of Object.keys(process.env)) {
  if (nombre.startsWith('TURSO_')) delete process.env[nombre];
}

const fetchReal = global.fetch;
const fetchFalso = jest.fn();
global.fetch = fetchFalso;

jest.spyOn(require('express').application, 'listen').mockImplementation(() => {});
const logica = require('../servidor/logica');
// El adaptador real es el que api.js inyecta en la lógica al arrancar
const inyectar = jest.spyOn(logica, 'configurarCorreo');
require('../servidor/api');
const adaptador = inyectar.mock.calls[0][0];

afterAll(() => { global.fetch = fetchReal; });

beforeEach(() => {
  fetchFalso.mockReset();
  fetchFalso.mockResolvedValue({ ok: true, status: 201, json: async () => ({}), text: async () => '' });
});

async function enviar(contenido = { servicio: 'Reparar fugas', ciudad: 'Majadahonda' }) {
  await adaptador.enviarNuevaSolicitud('pro@example.com', contenido);
  expect(fetchFalso).toHaveBeenCalledTimes(1);
  const [url, opciones] = fetchFalso.mock.calls[0];
  return { url: String(url), opciones, cuerpo: JSON.parse(opciones.body) };
}

describe('enviarNuevaSolicitud', () => {
  test('Envía por Brevo al profesional, con el servicio, la ciudad y el enlace a su panel', async () => {
    const { url, opciones, cuerpo } = await enviar();

    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(opciones.method).toBe('POST');
    expect(cuerpo.to).toEqual([expect.objectContaining({ email: 'pro@example.com' })]);
    expect(cuerpo.subject).toBeTruthy();
    expect(cuerpo.htmlContent).toContain('Reparar fugas');
    expect(cuerpo.htmlContent).toContain('Majadahonda');
    expect(cuerpo.htmlContent).toContain('https://oficios.test/dashboard.html');
  });

  test('El título del servicio se escapa en el HTML', async () => {
    const { cuerpo } = await enviar({ servicio: '<img src=x onerror=alert(1)><a href="//mal.test">', ciudad: 'Madrid' });

    expect(cuerpo.htmlContent).not.toContain('<img src=x');
    expect(cuerpo.htmlContent).not.toContain('<a href="//mal.test">');
    expect(cuerpo.htmlContent).toContain('&lt;img');
  });

  test('Si Brevo rechaza el envío, lanza un error', async () => {
    fetchFalso.mockResolvedValue({ ok: false, status: 500, json: async () => ({}), text: async () => 'fallo' });

    expect(typeof adaptador.enviarNuevaSolicitud).toBe('function');
    await expect(adaptador.enviarNuevaSolicitud('pro@example.com', { servicio: 'Fugas', ciudad: 'Madrid' }))
      .rejects.toThrow();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });
});

describe('De la solicitud al correo real', () => {
  test('No lleva teléfono, dirección, descripción ni correo del cliente', async () => {
    const datos = require('../servidor/datos');
    const bcrypt = require('bcryptjs');
    await datos.limpiar();
    const password = await bcrypt.hash('123456', 4);
    const cuenta = async (email, rol) => {
      await datos.guardar({ email, password, rol, estado: 'activo' });
      return (await logica.iniciarSesion(email, '123456')).usuario;
    };
    const [madrid] = await logica.buscarCiudades('madrid');
    const sector = await logica.crearSector('Fontanería de prueba');
    const pro = await cuenta('pro@example.com', 'profesional');
    await logica.guardarPerfil(pro, {
      nombreComercial: 'Negocio', telefono: '600333444',
      sectores: [{ sectorId: sector.id, especialidad: 'General' }], ciudades: [madrid.id]
    });
    const servicio = await logica.crearServicio(pro, { sectorId: sector.id, titulo: 'Fugas', tipoPrecio: 'consultar' });
    const cli = await cuenta('cliente.privado@example.com', 'cliente');
    await logica.guardarCliente(cli, { nombre: 'Ana', telefono: '699888777', ciudadId: madrid.id });

    await logica.crearSolicitud(cli, {
      servicioId: servicio.id, descripcion: 'DescripcionPrivada', direccion: 'DireccionPrivada 7'
    });

    expect(fetchFalso).toHaveBeenCalledTimes(1);
    const enviado = fetchFalso.mock.calls[0][1].body;
    expect(JSON.parse(enviado).to[0].email).toBe('pro@example.com');
    expect(enviado).toContain('Fugas');
    expect(enviado).not.toMatch(/699\s?888\s?777|DescripcionPrivada|DireccionPrivada|cliente\.privado/);
  });
});
