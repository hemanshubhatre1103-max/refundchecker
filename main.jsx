// Load .env from this project folder before anything else runs.
import './env.js';
import React from 'react';
import { render } from 'ink';
import App from './app.jsx';
import { createAssistant } from './assistant.js';
import { loadSop } from './sop.js';

async function main() {
  // 1. Load the refund rules from the SOP PDF.
  //    If the PDF is missing, this tells the user which file is needed.
  let sopText;
  try {
    sopText = await loadSop();
  } catch (error) {
    console.error(`Cannot start the refund assistant: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  // 2. Read the Gemini API key from the local environment.
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.error('Cannot start the refund assistant: GEMINI_API_KEY is not set.');
    console.error('Add GEMINI_API_KEY=your-api-key-here to the .env file in this folder,');
    console.error('or run this in PowerShell before starting:');
    console.error('  $env:GEMINI_API_KEY = "your-api-key-here"');
    process.exitCode = 1;
    return;
  }

  // 3. Pick an available Gemini Flash model and start the chat screen.
  try {
    const assistant = await createAssistant({ apiKey, sopText });
    const app = render(<App assistant={assistant} />);
    await app.waitUntilExit();
  } catch (error) {
    console.error(`Cannot start the refund assistant: ${error.message}`);
    process.exitCode = 1;
  }
}

main();
