#!/usr/bin/env node

const PROJECT_REF = process.env.PROJECT_REF || 'rwavsfyjjqfwefabcfvv';
const SUPABASE_ACCESS_TOKEN = process.env.SUPABASE_ACCESS_TOKEN;
const SMTP_PASS = process.env.SMTP_PASS || process.env.RESEND_API_KEY;
const SMTP_ADMIN_EMAIL = process.env.SMTP_ADMIN_EMAIL || 'no-reply@playelector.com';
const SMTP_SENDER_NAME = process.env.SMTP_SENDER_NAME || 'Elector';
const SMTP_HOST = process.env.SMTP_HOST || 'smtp.resend.com';
const SMTP_PORT = process.env.SMTP_PORT || '465';
const SMTP_USER = process.env.SMTP_USER || 'resend';

const AUTH_CONFIG_URL = `https://api.supabase.com/v1/projects/${PROJECT_REF}/config/auth`;

function requiredEnv(name, value) {
  if (!value) {
    console.error(`Missing ${name}.`);
    process.exitCode = 1;
  }
}

requiredEnv('SUPABASE_ACCESS_TOKEN', SUPABASE_ACCESS_TOKEN);
requiredEnv('RESEND_API_KEY or SMTP_PASS', SMTP_PASS);

if (process.exitCode) {
  console.error('\nExample:');
  console.error('  SUPABASE_ACCESS_TOKEN=... RESEND_API_KEY=... npm run supabase:auth:smtp');
  process.exit();
}

async function request(method, body) {
  const response = await fetch(AUTH_CONFIG_URL, {
    method,
    headers: {
      Authorization: `Bearer ${SUPABASE_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await response.text();
  let payload;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = { message: text };
  }

  if (!response.ok) {
    const detail = payload.message || payload.error || text || response.statusText;
    throw new Error(`${method} ${AUTH_CONFIG_URL} failed (${response.status}): ${detail}`);
  }

  return payload;
}

function templateHasOtpAndLink(template) {
  if (typeof template !== 'string' || template.length === 0) return true;
  return template.includes('{{ .ConfirmationURL }}') && template.includes('{{ .Token }}');
}

const current = await request('GET');

if (!templateHasOtpAndLink(current.mailer_templates_magic_link_content)) {
  throw new Error(
    'Magic Link email template is missing {{ .ConfirmationURL }} or {{ .Token }}. ' +
      'Fix the template before applying SMTP so passwordless sign-in keeps both link and code paths.',
  );
}

const patch = {
  external_email_enabled: true,
  mailer_autoconfirm: false,
  mailer_otp_exp: 900,
  mailer_otp_length: 8,
  mailer_secure_email_change_enabled: true,
  smtp_admin_email: SMTP_ADMIN_EMAIL,
  smtp_host: SMTP_HOST,
  smtp_port: SMTP_PORT,
  smtp_user: SMTP_USER,
  smtp_pass: SMTP_PASS,
  smtp_sender_name: SMTP_SENDER_NAME,
};

console.log(`Configuring Supabase Auth SMTP for ${PROJECT_REF}...`);
console.log(`Sender: ${SMTP_SENDER_NAME} <${SMTP_ADMIN_EMAIL}>`);
console.log(`SMTP: ${SMTP_USER}@${SMTP_HOST}:${SMTP_PORT}`);

const result = await request('PATCH', patch);

console.log('Supabase Auth SMTP update requested.');
if (Object.hasOwn(result, 'appliedSuccessfully')) {
  console.log(`Applied successfully: ${result.appliedSuccessfully}`);
}

const updated = await request('GET');
const checks = {
  external_email_enabled: updated.external_email_enabled,
  mailer_autoconfirm: updated.mailer_autoconfirm,
  mailer_otp_exp: updated.mailer_otp_exp,
  mailer_otp_length: updated.mailer_otp_length,
  smtp_admin_email: updated.smtp_admin_email,
  smtp_host: updated.smtp_host,
  smtp_port: updated.smtp_port,
  smtp_user: updated.smtp_user,
  smtp_sender_name: updated.smtp_sender_name,
};

console.log(JSON.stringify(checks, null, 2));
