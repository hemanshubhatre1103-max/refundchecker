import nodemailer from 'nodemailer';

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function readEnv(name) {
  return process.env[name]?.trim() || '';
}

/**
 * Resend is an email API. It needs only one key and a sender address.
 * It is used when RESEND_API_KEY is present in .env.
 */
function getResendConfig() {
  const apiKey = readEnv('RESEND_API_KEY');
  if (!apiKey) {
    return { configured: false };
  }

  const from =
    readEnv('SENDER_MAIL') ||
    readEnv('SMTP_FROM') ||
    'onboarding@resend.dev';

  return { configured: true, apiKey, from };
}

/**
 * Reads SMTP settings from the environment each time an email is sent.
 * Reading them here makes sure values loaded from .env are used.
 */
function readSmtpConfig() {
  const host = readEnv('SMTP_HOST');
  const portText = readEnv('SMTP_PORT');
  const user = readEnv('SMTP_USER');
  const pass = readEnv('SMTP_PASS');

  const hasAnySetting = Boolean(host || portText || user || pass);
  if (!hasAnySetting) {
    return { configured: false };
  }

  if (!host || !user || !pass) {
    return {
      configured: true,
      error:
        'SMTP settings are incomplete. Set SMTP_HOST, SMTP_USER, and SMTP_PASS in .env (and optionally SMTP_PORT), or use RESEND_API_KEY instead.',
    };
  }

  const port = Number(portText || 587);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    return {
      configured: true,
      error: `SMTP_PORT is not valid: "${portText}"`,
    };
  }

  return { configured: true, host, port, user, pass };
}

function createTransporter(smtpConfig) {
  if (!smtpConfig.configured) {
    // Simulation mode: no real email is sent when no email service is set up.
    return nodemailer.createTransport({ jsonTransport: true });
  }

  return nodemailer.createTransport({
    host: smtpConfig.host,
    port: smtpConfig.port,
    secure: smtpConfig.port === 465, // true for 465, false for other ports
    auth: {
      user: smtpConfig.user,
      pass: smtpConfig.pass,
    },
  });
}

function getSenderAddress() {
  return (
    readEnv('SMTP_FROM') ||
    readEnv('SENDER_MAIL') ||
    readEnv('SMTP_USER') ||
    'refunds@chaicornercafe.com'
  );
}

function getManagerEmail() {
  return readEnv('MANAGER_EMAIL') || readEnv('MANAGER_MAIL');
}

/**
 * Sends one email using the Resend API.
 */
async function sendWithResend(resendConfig, { to, subject, text }) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendConfig.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: resendConfig.from,
      to: [to],
      subject,
      text,
    }),
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    // The error response was not JSON; use the HTTP status below.
  }

  if (!response.ok) {
    const message =
      data?.message || data?.error?.message || `HTTP ${response.status}`;
    throw new Error(`Resend API error: ${message}`);
  }

  return { messageId: data?.id || null };
}

/**
 * Extracts an email address from text if the user provided one.
 */
export function extractEmail(text) {
  const match = String(text ?? '').match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return match ? match[0] : null;
}

/**
 * Builds the recipient, subject, and body for a refund decision email.
 * Returns { error } when the decision or required email address is missing.
 */
export function buildRefundEmail({
  decision,
  customerEmail,
  managerEmail = getManagerEmail(),
  assistantReply,
  customerQuery,
}) {
  if (!['APPROVE', 'REJECT', 'ASK_MANAGER'].includes(decision)) {
    return { error: 'unknown_decision' };
  }

  if (!customerEmail || !isValidEmail(customerEmail)) {
    return {
      error: 'no_customer_email',
      message: 'No valid customer email address was provided.',
    };
  }

  const email = customerEmail.trim();

  if (decision === 'APPROVE') {
    return {
      recipient: email,
      isManagerNotification: false,
      subject: 'Chai Corner Café - Refund Request Approved',
      text:
        `Hello,\n\n` +
        `Your refund request has been approved based on Chai Corner Café's refund policy.\n\n` +
        `Refund summary:\n${assistantReply}\n\n` +
        `Important: This email confirms only that the refund is approved. The refund has not been completed yet. ` +
        `Refunds are paid back the same way you paid (cash or UPI). Please contact the café to complete your refund.\n\n` +
        `Thank you,\nChai Corner Café`,
    };
  }

  if (decision === 'REJECT') {
    return {
      recipient: email,
      isManagerNotification: false,
      subject: 'Chai Corner Café - Refund Request Rejected',
      text:
        `Hello,\n\n` +
        `We are sorry, but your refund request was rejected based on Chai Corner Café's refund policy.\n\n` +
        `Reason:\n${assistantReply}\n\n` +
        `If you have any questions, please contact the café.\n\n` +
        `Thank you,\nChai Corner Café`,
    };
  }

  // Manual review: email the manager with the refund summary and customer query.
  if (!isValidEmail(managerEmail)) {
    return {
      error: 'missing_manager_email',
      message:
        'MANAGER_EMAIL is not configured. Set MANAGER_EMAIL (or MANAGER_MAIL) in .env or PowerShell.',
    };
  }

  return {
    recipient: managerEmail.trim(),
    isManagerNotification: true,
    subject: 'Manual Review Needed: Customer Refund Request',
    text:
      `Hello Manager,\n\n` +
      `A customer refund request needs manual review / manager approval according to the refund SOP.\n\n` +
      `Refund summary:\n${assistantReply}\n\n` +
      `Customer email: ${email}\n` +
      `Customer query:\n${customerQuery || '(not provided)'}\n\n` +
      `Please review the request and follow up with the customer.\n\n` +
      `Chai Corner Café Refund System`,
  };
}

/**
 * Sends an email notification according to the finalized refund decision.
 * Uses Resend if RESEND_API_KEY is set, then SMTP if configured,
 * otherwise simulation mode (no real email is sent).
 * Prevents duplicate emails for the same decision during a session.
 */
export async function sendRefundEmail({
  decision,
  customerEmail,
  managerEmail = getManagerEmail(),
  assistantReply,
  customerQuery,
  sessionState, // { sentDecisions: Set }
}) {
  // Avoid sending duplicate emails for the same decision in this session.
  const sentDecisions = sessionState?.sentDecisions;
  if (sentDecisions?.has(decision)) {
    return { sent: false, skipped: true, reason: 'duplicate', decision };
  }

  const emailContent = buildRefundEmail({
    decision,
    customerEmail,
    managerEmail,
    assistantReply,
    customerQuery,
  });

  if (emailContent.error) {
    if (emailContent.error === 'unknown_decision') {
      return { sent: false, reason: 'unknown_decision' };
    }
    return {
      sent: false,
      reason: emailContent.error,
      error: emailContent.message,
    };
  }

  const resendConfig = getResendConfig();
  const smtpConfig = readSmtpConfig();

  // Only report SMTP problems when Resend is not available.
  if (!resendConfig.configured && smtpConfig.configured && smtpConfig.error) {
    return { sent: false, recipient: emailContent.recipient, error: smtpConfig.error };
  }

  try {
    let provider = 'simulation';
    let simulated = true;
    let messageId = null;

    if (resendConfig.configured) {
      const info = await sendWithResend(resendConfig, {
        to: emailContent.recipient,
        subject: emailContent.subject,
        text: emailContent.text,
      });
      provider = 'resend';
      simulated = false;
      messageId = info.messageId;
    } else if (smtpConfig.configured) {
      const transporter = createTransporter(smtpConfig);
      const info = await transporter.sendMail({
        from: getSenderAddress(),
        to: emailContent.recipient,
        subject: emailContent.subject,
        text: emailContent.text,
      });
      provider = 'smtp';
      simulated = false;
      messageId = info.messageId;
    } else {
      // Simulation mode: nothing leaves this computer.
      const transporter = createTransporter(smtpConfig);
      const info = await transporter.sendMail({
        from: getSenderAddress(),
        to: emailContent.recipient,
        subject: emailContent.subject,
        text: emailContent.text,
      });
      messageId = info.messageId;
    }

    // Mark this decision as emailed only after delivery succeeded.
    sentDecisions?.add(decision);

    return {
      sent: true,
      recipient: emailContent.recipient,
      isManagerNotification: emailContent.isManagerNotification,
      messageId,
      provider,
      simulated,
    };
  } catch (error) {
    return {
      sent: false,
      recipient: emailContent.recipient,
      error: error.message || String(error),
    };
  }
}
