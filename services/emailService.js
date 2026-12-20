const nodemailer = require('nodemailer');

function verificationUrl(token) {
  const apiUrl = (process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
  return `${apiUrl}/verify-email?token=${encodeURIComponent(token)}`;
}

async function sendVerificationEmail({ email, nickname, token }) {
  const url = verificationUrl(token);
  const hasSmtp = process.env.SMTP_HOST && process.env.SMTP_PORT && process.env.SMTP_USER && process.env.SMTP_PASSWORD;

  if (!hasSmtp) {
    console.warn(`[email] SMTP is not configured. Verification link for ${email}: ${url}`);
    return { delivered: false, url };
  }

  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });

  await transport.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to: email,
    subject: 'Подтверждение регистрации в Le Chat',
    text: `Здравствуйте, ${nickname}! Подтвердите регистрацию: ${url}`,
    html: `<p>Здравствуйте, ${nickname}!</p><p>Чтобы подтвердить регистрацию в Le Chat, перейдите по ссылке:</p><p><a href="${url}">Подтвердить регистрацию</a></p><p>Ссылка действует 24 часа.</p>`,
  });
  return { delivered: true, url };
}

module.exports = { sendVerificationEmail };
