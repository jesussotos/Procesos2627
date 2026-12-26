// Adaptador de correo: envía los emails mediante la API HTTP de Brevo.
// La lógica de negocio no conoce Brevo: solo llama a enviarConfirmacion(email, token) y a
// enviarNuevaSolicitud(email, { servicio, ciudad }).

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

// Lo que escribe un usuario no puede convertirse en etiquetas ni enlaces dentro del correo
const escaparHtml = (texto) => String(texto)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function crearCorreoBrevo({ apiKey, remitente, nombreRemitente, urlBase }) {
  if (!apiKey || !remitente) {
    throw new Error('Faltan BREVO_API_KEY o MAIL_FROM en las variables de entorno');
  }

  async function enviar(email, { subject, htmlContent, textContent }) {
    const respuesta = await fetch(BREVO_URL, {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'content-type': 'application/json',
        accept: 'application/json'
      },
      body: JSON.stringify({
        sender: { email: remitente, name: nombreRemitente || 'Procesos2627' },
        to: [{ email }],
        subject,
        htmlContent,
        textContent
      })
    });

    if (!respuesta.ok) {
      const detalle = await respuesta.text();
      throw new Error(`Brevo respondió ${respuesta.status}: ${detalle}`);
    }
  }

  return {
    enviarConfirmacion: async (email, token) => {
      const enlace = `${urlBase}/api/usuarios/confirmar?token=${encodeURIComponent(token)}`;

      await enviar(email, {
        subject: 'Confirma tu cuenta',
        htmlContent: `
          <p>Hola,</p>
          <p>Gracias por registrarte. Para activar tu cuenta pulsa en el siguiente enlace:</p>
          <p><a href="${enlace}">Confirmar mi cuenta</a></p>
          <p>El enlace caduca en 24 horas. Si no te has registrado, ignora este correo.</p>`,
        textContent: `Confirma tu cuenta abriendo este enlace (caduca en 24 horas): ${enlace}`
      });

      console.log(`[correo] Confirmación enviada a ${email}`);
    },

    // Aviso al profesional. Sin datos del cliente: los verá al entrar en su panel
    enviarNuevaSolicitud: async (email, { servicio, ciudad }) => {
      const enlace = `${urlBase}/dashboard.html`;

      await enviar(email, {
        subject: 'Tienes una solicitud nueva',
        htmlContent: `
          <p>Hola,</p>
          <p>Te han pedido el servicio «${escaparHtml(servicio)}» en ${escaparHtml(ciudad)}.</p>
          <p><a href="${enlace}">Ir a mi panel</a></p>`,
        textContent: `Te han pedido el servicio «${servicio}» en ${ciudad}. Tu panel: ${enlace}`
      });

      console.log(`[correo] Aviso de solicitud enviado a ${email}`);
    }
  };
}

module.exports = { crearCorreoBrevo };
