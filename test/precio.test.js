const Precio = require('../cliente/precio');

describe('Precio (cliente): formato con unidad y referencia', () => {
  test('importeConUnidad: hora, unidad, fijo y desde', () => {
    expect(Precio.importeConUnidad({ tipoPrecio: 'hora', importe: 25 })).toBe(`${Precio.euros(25)}/hora`);
    expect(Precio.importeConUnidad({ tipoPrecio: 'unidad', importe: 22, unidad: 'm²' })).toBe(`${Precio.euros(22)}/m²`);
    expect(Precio.importeConUnidad({ tipoPrecio: 'fijo', importe: 40 })).toBe(Precio.euros(40));
    expect(Precio.importeConUnidad({ tipoPrecio: 'desde', importe: 40 })).toBe(Precio.euros(40));
  });

  test('importeConUnidad: texto literal esperado (espacios normalizados)', () => {
    const n = (t) => t.replace(/\s/g, ' ');
    expect(n(Precio.importeConUnidad({ tipoPrecio: 'hora', importe: 25 }))).toBe('25 €/hora');
    expect(n(Precio.importeConUnidad({ tipoPrecio: 'unidad', importe: 22, unidad: 'm²' }))).toBe('22 €/m²');
    expect(n(Precio.importeConUnidad({ tipoPrecio: 'fijo', importe: 40 }))).toBe('40 €');
  });

  test('importeConUnidad: decimales y miles como Precio.euros', () => {
    const n = (t) => t.replace(/\s/g, ' ');
    expect(n(Precio.importeConUnidad({ tipoPrecio: 'fijo', importe: 45.5 }))).toBe('45,50 €');
    expect(n(Precio.importeConUnidad({ tipoPrecio: 'fijo', importe: 3000 }))).toBe('3.000 €');
    expect(n(Precio.importeConUnidad({ tipoPrecio: 'hora', importe: 45.5 }))).toBe('45,50 €/hora');
  });

  test('texto sigue devolviendo lo de siempre para todos los tipos', () => {
    const n = (t) => t.replace(/\s/g, ' ');
    expect(n(Precio.texto({ tipoPrecio: 'fijo', importe: 45.5 }))).toBe('45,50 €');
    expect(n(Precio.texto({ tipoPrecio: 'hora', importe: 25 }))).toBe('25 €/hora');
    expect(n(Precio.texto({ tipoPrecio: 'unidad', importe: 22, unidad: 'm²' }))).toBe('22 €/m²');
    expect(n(Precio.texto({ tipoPrecio: 'desde', importe: 3000 }))).toBe('desde 3.000 €');
    expect(Precio.texto({ tipoPrecio: 'consultar' })).toBe('A consultar');
    expect(Precio.texto({ tipoPrecio: 'presupuesto', presupuestoGratis: true })).toBe('Presupuesto gratis');
    expect(n(Precio.texto({ tipoPrecio: 'presupuesto', precioVisita: 30 }))).toBe('Presupuesto, visita 30 €');
    expect(Precio.texto({ tipoPrecio: 'presupuesto' })).toBe('Presupuesto cerrado');
  });

  test('texto e importeConUnidad coinciden en fijo, hora y unidad', () => {
    for (const s of [
      { tipoPrecio: 'fijo', importe: 40 },
      { tipoPrecio: 'hora', importe: 25.5 },
      { tipoPrecio: 'unidad', importe: 22, unidad: 'm²' }
    ]) expect(Precio.importeConUnidad(s)).toBe(Precio.texto(s));
  });

  test('referencia: el servicio más barato entre los que tienen importe', () => {
    const barato = { tipoPrecio: 'hora', importe: 20 };
    const r = Precio.referencia([
      { tipoPrecio: 'fijo', importe: 300 },
      { tipoPrecio: 'consultar' },
      barato,
      { tipoPrecio: 'presupuesto' }
    ]);
    expect(r).toEqual(expect.objectContaining({ tipoPrecio: 'hora', importe: 20 }));
  });

  test('referencia: null sin importes o con lista vacía', () => {
    expect(Precio.referencia([])).toBeNull();
    expect(Precio.referencia([{ tipoPrecio: 'consultar' }, { tipoPrecio: 'presupuesto' }])).toBeNull();
  });

  test('referencia: en empate gana el primero del array', () => {
    const r = Precio.referencia([
      { tipoPrecio: 'unidad', importe: 20, unidad: 'm²' },
      { tipoPrecio: 'hora', importe: 20 },
      { tipoPrecio: 'fijo', importe: 50 }
    ]);
    expect(r.tipoPrecio).toBe('unidad');
  });

  test('referencia: cuenta también el tipo desde', () => {
    const r = Precio.referencia([{ tipoPrecio: 'fijo', importe: 50 }, { tipoPrecio: 'desde', importe: 10 }]);
    expect(r.tipoPrecio).toBe('desde');
  });
});
