import path from 'node:path';
import dotenv from 'dotenv';

// Different people write .env names in slightly different ways.
// These aliases make sure the app understands the common ones.
const ENV_ALIASES = {
  GEMINI_API_KEY: ['gemini_api_key'],
  BOT_TONE: ['ASSISTANT_TONE', 'bot_tone', 'assistant_tone'],
  MANAGER_EMAIL: ['MANAGER_MAIL', 'manager_email', 'manager_mail'],
  SMTP_FROM: ['SENDER_MAIL', 'sender_mail', 'EMAIL_FROM', 'email_from'],
  SMTP_HOST: ['smtp_host', 'MAIL_HOST', 'mail_host'],
  SMTP_PORT: ['smtp_port', 'MAIL_PORT', 'mail_port'],
  SMTP_USER: ['SMTP_MAIL', 'smtp_user', 'mail_user'],
  SMTP_PASS: ['SMTP_PASSWORD', 'smtp_pass', 'mail_pass'],
  RESEND_API_KEY: ['resend_api_key'],
};

/**
 * Copies values from alias names to the main names used by the app.
 * Existing values are never overwritten.
 */
export function normalizeEnv() {
  for (const [target, aliases] of Object.entries(ENV_ALIASES)) {
    if (process.env[target]?.trim()) continue;

    for (const alias of aliases) {
      const value = process.env[alias]?.trim();
      if (value) {
        process.env[target] = value;
        break;
      }
    }
  }
}

/**
 * Loads variables from the project's .env file into process.env.
 * Variables already set in PowerShell are kept (dotenv does not override them).
 */
export function loadEnv(filePath = path.join(import.meta.dirname, '.env')) {
  const result = dotenv.config({ path: filePath, quiet: true });
  normalizeEnv();
  return result;
}

// Load .env as soon as this module is imported.
loadEnv();
