// Módulo de comunicación del cliente (cliente/rest.js) con fetch y localStorage falsos.

function respuesta(status, cuerpo, { json = true } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: json ? async () => cuerpo : async () => { throw new SyntaxError('no es JSON'); }
  };
}

function storageFalso() {
  const datos = new Map();
  return {
    getItem: (k) => (datos.has(k) ? datos.get(k) : null),
    setItem: (k, v) => { datos.set(k, String(v)); },
    removeItem: (k) => { datos.delete(k); },
    clear: () => datos.clear()
  };
}

let Rest;
beforeEach(() => {
  global.localStorage = storageFalso();
  global.fetch = jest.fn();
  jest.isolateModules(() => { Rest = require('../cliente/rest.js'); });
});
afterEach(() => {
  delete global.fetch;
  delete global.localStorage;
});

const ultima = () => global.fetch.mock.calls[global.fetch.mock.calls.length - 1];

describe('Rest.publico', () => {
  test('envía ruta y método sin Authorization ni cuerpo, y devuelve el JSON', async () => {
    global.fetch.mockResolvedValue(respuesta(200, { a: 1 }));
    global.localStorage.setItem('jwt_token', 'abc');
    const datos = await Rest.publico('GET', '/api/x');
    expect(datos).toEqual({ a: 1 });
    const [ruta, opciones] = ultima();
    expect(ruta).toBe('/api/x');
    expect(opciones.method).toBe('GET');
    expect(opciones.headers.Authorization).toBeUndefined();
    expect(opciones.headers['Content-Type']).toBeUndefined();
    expect(opciones.body).toBeUndefined();
  });

  test('con cuerpo envía JSON y Content-Type', async () => {
    global.fetch.mockResolvedValue(respuesta(200, {}));
    await Rest.publico('POST', '/api/y', { email: 'a@b.c' });
    const [, opciones] = ultima();
    expect(opciones.method).toBe('POST');
    expect(opciones.headers['Content-Type']).toBe('application/json');
    expect(opciones.body).toBe(JSON.stringify({ email: 'a@b.c' }));
    expect(opciones.headers.Authorization).toBeUndefined();
  });

  test('un cuerpo vacío pero definido (objeto vacío) también se envía', async () => {
    global.fetch.mockResolvedValue(respuesta(200, {}));
    await Rest.publico('POST', '/api/y', {});
    expect(ultima()[1].body).toBe('{}');
  });
});

describe('Rest.conSesion', () => {
  test('añade Authorization con el token guardado', async () => {
    global.fetch.mockResolvedValue(respuesta(200, { ok: true }));
    Rest.sesion.guardar('tok123', 'admin');
    await Rest.conSesion('GET', '/api/z');
    const [ruta, opciones] = ultima();
    expect(ruta).toBe('/api/z');
    expect(opciones.method).toBe('GET');
    expect(opciones.headers.Authorization).toBe('Bearer tok123');
    expect(opciones.body).toBeUndefined();
    expect(opciones.headers['Content-Type']).toBeUndefined();
  });

  test('con cuerpo envía JSON, Content-Type y token', async () => {
    global.fetch.mockResolvedValue(respuesta(200, {}));
    Rest.sesion.guardar('t');
    await Rest.conSesion('PUT', '/api/z', { n: 2 });
    const [, opciones] = ultima();
    expect(opciones.method).toBe('PUT');
    expect(opciones.headers['Content-Type']).toBe('application/json');
    expect(opciones.body).toBe('{"n":2}');
    expect(opciones.headers.Authorization).toBe('Bearer t');
  });

  test('lee el token en el momento de la llamada', async () => {
    global.fetch.mockResolvedValue(respuesta(200, {}));
    Rest.sesion.guardar('uno');
    await Rest.conSesion('GET', '/a');
    Rest.sesion.guardar('dos');
    await Rest.conSesion('GET', '/a');
    expect(ultima()[1].headers.Authorization).toBe('Bearer dos');
  });
});

describe('Rest.subirImagen', () => {
  test('envía el blob tal cual con su tipo y el token', async () => {
    global.fetch.mockResolvedValue(respuesta(200, { id: 5 }));
    Rest.sesion.guardar('tk');
    const blob = { type: 'image/png', size: 3 };
    const datos = await Rest.subirImagen('POST', '/api/fotos', blob);
    expect(datos).toEqual({ id: 5 });
    const [ruta, opciones] = ultima();
    expect(ruta).toBe('/api/fotos');
    expect(opciones.method).toBe('POST');
    expect(opciones.body).toBe(blob);
    expect(opciones.headers['Content-Type']).toBe('image/png');
    expect(opciones.headers.Authorization).toBe('Bearer tk');
  });

  test('un 401 cierra la sesión', async () => {
    Rest.sesion.guardar('tk', 'profesional');
    global.fetch.mockResolvedValue(respuesta(401, { error: 'Sesión caducada' }));
    await expect(Rest.subirImagen('POST', '/f', { type: 'image/jpeg' })).rejects.toThrow('Sesión caducada');
    expect(Rest.sesion.token()).toBeNull();
    expect(Rest.sesion.rol()).toBeNull();
  });
});

describe('Rest.sesion', () => {
  test('sin nada guardado token y rol son null', () => {
    expect(Rest.sesion.token()).toBeNull();
    expect(Rest.sesion.rol()).toBeNull();
  });

  test('guarda token y rol en las claves de siempre', () => {
    Rest.sesion.guardar('t1', 'admin');
    expect(global.localStorage.getItem('jwt_token')).toBe('t1');
    expect(global.localStorage.getItem('rol')).toBe('admin');
    expect(Rest.sesion.token()).toBe('t1');
    expect(Rest.sesion.rol()).toBe('admin');
  });

  test('guardar sin rol no toca el rol existente', () => {
    Rest.sesion.guardar('t1', 'admin');
    Rest.sesion.guardar('t2');
    expect(Rest.sesion.token()).toBe('t2');
    expect(Rest.sesion.rol()).toBe('admin');
  });

  test('cerrar borra token y rol', () => {
    Rest.sesion.guardar('t1', 'admin');
    Rest.sesion.cerrar();
    expect(global.localStorage.getItem('jwt_token')).toBeNull();
    expect(global.localStorage.getItem('rol')).toBeNull();
    expect(Rest.sesion.token()).toBeNull();
  });
});

describe('Errores', () => {
  test('respuesta no ok lanza Error con el mensaje del servidor, status y datos', async () => {
    global.fetch.mockResolvedValue(respuesta(400, { error: 'Falta el nombre', campo: 'nombre' }));
    const error = await Rest.publico('POST', '/x', {}).catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('Falta el nombre');
    expect(error.status).toBe(400);
    expect(error.datos).toEqual({ error: 'Falta el nombre', campo: 'nombre' });
  });

  test('sin campo error usa el mensaje por defecto', async () => {
    global.fetch.mockResolvedValue(respuesta(500, { otra: 1 }));
    const error = await Rest.conSesion('GET', '/x').catch((e) => e);
    expect(error.message).toBe('Error en la petición');
    expect(error.status).toBe(500);
    expect(error.datos).toEqual({ otra: 1 });
  });

  test('cuerpo no JSON usa el mensaje por defecto y conserva el status', async () => {
    global.fetch.mockResolvedValue(respuesta(502, null, { json: false }));
    const error = await Rest.publico('GET', '/x').catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('Error en la petición');
    expect(error.status).toBe(502);
    expect(error.datos).toBeUndefined();
  });

  test('un 403 o 404 no cierra la sesión', async () => {
    Rest.sesion.guardar('t', 'admin');
    global.fetch.mockResolvedValue(respuesta(403, { error: 'Sin permiso' }));
    await expect(Rest.conSesion('GET', '/x')).rejects.toThrow('Sin permiso');
    expect(Rest.sesion.token()).toBe('t');
    expect(Rest.sesion.rol()).toBe('admin');
  });

  test('si fetch rechaza se propaga el mismo error', async () => {
    const fallo = new TypeError('Failed to fetch');
    global.fetch.mockRejectedValue(fallo);
    await expect(Rest.publico('GET', '/x')).rejects.toBe(fallo);
    await expect(Rest.conSesion('GET', '/x')).rejects.toBe(fallo);
  });
});

describe('Sesión caducada (401)', () => {
  test('conSesion: cierra la sesión, llama a la función registrada y luego lanza', async () => {
    Rest.sesion.guardar('viejo', 'profesional');
    const orden = [];
    Rest.alCaducarSesion(() => {
      orden.push(`aviso:${Rest.sesion.token()}`);
    });
    global.fetch.mockResolvedValue(respuesta(401, { error: 'Token caducado' }));
    const error = await Rest.conSesion('GET', '/x').catch((e) => { orden.push('error'); return e; });
    expect(error.message).toBe('Token caducado');
    expect(error.status).toBe(401);
    expect(Rest.sesion.token()).toBeNull();
    expect(Rest.sesion.rol()).toBeNull();
    expect(orden).toEqual(['aviso:null', 'error']);
  });

  test('conSesion: sin función registrada cierra la sesión y lanza igualmente', async () => {
    Rest.sesion.guardar('viejo', 'admin');
    global.fetch.mockResolvedValue(respuesta(401, { error: 'No autorizado' }));
    await expect(Rest.conSesion('GET', '/x')).rejects.toThrow('No autorizado');
    expect(Rest.sesion.token()).toBeNull();
  });

  test('publico: un 401 (login incorrecto) solo lanza, sin cerrar sesión ni avisar', async () => {
    Rest.sesion.guardar('vigente', 'admin');
    const aviso = jest.fn();
    Rest.alCaducarSesion(aviso);
    global.fetch.mockResolvedValue(respuesta(401, { error: 'Credenciales incorrectas' }));
    const error = await Rest.publico('POST', '/api/usuarios/login', { email: 'a', password: 'b' }).catch((e) => e);
    expect(error.message).toBe('Credenciales incorrectas');
    expect(error.status).toBe(401);
    expect(aviso).not.toHaveBeenCalled();
    expect(Rest.sesion.token()).toBe('vigente');
    expect(Rest.sesion.rol()).toBe('admin');
  });

  test('un error distinto de 401 no llama a la función registrada', async () => {
    const aviso = jest.fn();
    Rest.alCaducarSesion(aviso);
    global.fetch.mockResolvedValue(respuesta(500, { error: 'Fallo' }));
    await expect(Rest.conSesion('GET', '/x')).rejects.toThrow('Fallo');
    expect(aviso).not.toHaveBeenCalled();
  });
});

describe('Carga del módulo', () => {
  test('se puede cargar sin document ni window', () => {
    expect(typeof document).toBe('undefined');
    expect(typeof window).toBe('undefined');
    expect(typeof Rest.publico).toBe('function');
    expect(typeof Rest.conSesion).toBe('function');
    expect(typeof Rest.subirImagen).toBe('function');
  });
});
