import { promises as fs } from 'node:fs';
import path from 'node:path';

// Logs live in a "logs" folder next to this file. The folder is created
// automatically and is ignored by git (.gitignore has "logs/").
const DEFAULT_LOGS_DIR = path.join(import.meta.dirname, 'logs');

function pad(number) {
  return String(number).padStart(2, '0');
}

function datePart(now) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function timePart(now) {
  return `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

// Keeps one decision on exactly one line even if the customer typed many lines.
function oneLine(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * Builds the single line written to the log file.
 */
export function buildLogLine({ now = new Date(), customerSaid, decision, action }) {
  return [
    `${datePart(now)} ${timePart(now)}`,
    `Customer said: ${oneLine(customerSaid) || '(nothing)'}`,
    `Decision: ${oneLine(decision) || 'NONE'}`,
    `Action: ${oneLine(action) || '(no action)'}`,
  ].join(' | ');
}

/**
 * Returns the log file path for a given date: logs/YYYY-MM-DD.txt
 */
export function getLogFilePath({ now = new Date(), logsDir = DEFAULT_LOGS_DIR } = {}) {
  return path.join(logsDir, `${datePart(now)}.txt`);
}

/**
 * Appends one line for a refund decision to today's log file.
 * Uses appendFile (never writeFile), so old lines are never deleted.
 */
export async function logDecision({
  customerSaid,
  decision,
  action,
  now = new Date(),
  logsDir = DEFAULT_LOGS_DIR,
}) {
  await fs.mkdir(logsDir, { recursive: true });
  const filePath = getLogFilePath({ now, logsDir });
  const line = buildLogLine({ now, customerSaid, decision, action });
  await fs.appendFile(filePath, `${line}\n`, 'utf8');
  return filePath;
}
