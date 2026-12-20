const nodemailer = require('nodemailer');

function verificationUrl(token) {
  const apiUrl = (process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
  return `${apiUrl}/verify-email?token=${encodeURIComponent(token)}`;
}

async function sendVerificationEmail({ email, nickname, token }) {
  const url = verificationUrl(token);
  const sendGridApiKey = process.env.SENDGRID_API_KEY;
  if (sendGridApiKey) {
    const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${sendGridApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        personalizations: [{ to: [{ email }] }],
        from: { email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME || 'Le Chat' },
        subject: 'Confirm your Le Chat registration',
        content: [
          { type: 'text/plain', value: `Hello, ${nickname}! Confirm your Le Chat registration: ${url}` },
          { type: 'text/html', value: `<p>Hello, ${nickname}!</p><p>Click the link below to confirm your Le Chat registration:</p><p><a href="${url}">Confirm registration</a></p><p>This link is valid for 24 hours.</p>` },
        ],
      }),
    });
    if (!response.ok) {
      const details = await response.text();
      const error = new Error(`SendGrid API error ${response.status}: ${details}`);
      error.code = 'SENDGRID_API_ERROR';
      throw error;
    }
    return { delivered: true, url };
  }
  const resendApiKey = process.env.RESEND_API_KEY;
  if (resendApiKey) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.RESEND_FROM || 'onboarding@resend.dev',
        to: [email],
        subject: 'Confirm your Le Chat registration',
        html: `<p>Hello, ${nickname}!</p><p>Click the link below to confirm your Le Chat registration:</p><p><a href="${url}">Confirm registration</a></p><p>This link is valid for 24 hours.</p>`,
        text: `Hello, ${nickname}! Confirm your Le Chat registration: ${url}`,
      }),
    });
    if (!response.ok) {
      const details = await response.text();
      const error = new Error(`Resend API error ${response.status}: ${details}`);
      error.code = 'RESEND_API_ERROR';
      throw error;
    }
    return { delivered: true, url };
  }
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
