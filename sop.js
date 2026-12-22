import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { extractText, getDocumentProxy } from 'unpdf';

// The SOP PDF lives in the same folder as this file.
const SOP_FILENAME = 'Cafe refund SOP.pdf';
const SOP_PATH = path.join(import.meta.dirname, SOP_FILENAME);

/**
 * Reads "Cafe refund SOP.pdf" and returns its text.
 * The chatbot uses this text as its only source of refund rules.
 */
export async function loadSop() {
  let pdfBytes;

  try {
    pdfBytes = await readFile(SOP_PATH);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error(
        `Missing required file "${SOP_FILENAME}". Please put "${SOP_FILENAME}" in this folder:\n${import.meta.dirname}`
      );
    }
    throw error;
  }

  const pdf = await getDocumentProxy(new Uint8Array(pdfBytes));

  try {
    const { text } = await extractText(pdf, { mergePages: true });
    const sopText = String(text).trim();

    if (!sopText) {
      throw new Error(
        `Could not read any text from "${SOP_FILENAME}". Please use a PDF that contains selectable text.`
      );
    }

    return sopText;
  } finally {
    await pdf.loadingTask.destroy();
  }
}
