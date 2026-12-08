const { Contacto } = require('../cliente/publico');

describe('enlace de WhatsApp de la ficha pública', () => {
  test.each([
    ['+376 600123', '376600123'],
    ['600 111 222', '34600111222'],
    ['+34 600 111 222', '34600111222'],
    ['+44 7911123456', '447911123456'],
  ])('%s enlaza a wa.me/%s', (entrada, destino) => {
    expect(Contacto.whatsapp(entrada)).toBe('https://wa.me/' + destino);
  });
});
