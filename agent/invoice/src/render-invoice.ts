// Renders an invoice PDF with the dashboard's own template (src/lib/pdfTemplateGenerator.ts).
// Reads TemplateInvoiceData JSON on stdin, writes the PDF to stdout. Built by agent/invoice/build.sh.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { generateInvoiceFromTemplate } from '../../../src/lib/pdfTemplateGenerator';

const assets = path.join(path.dirname(fileURLToPath(import.meta.url)), 'assets');

// The template fetches its logo and font from the web app's public folder; serve them from disk instead.
globalThis.fetch = (async (input: string | URL | Request) => {
  const name = path.basename(String(input));
  try {
    return new Response(await readFile(path.join(assets, name)));
  } catch {
    return new Response(null, { status: 404 });
  }
}) as typeof fetch;

let raw = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) raw += chunk;
const pdf = await generateInvoiceFromTemplate(JSON.parse(raw));
process.stdout.write(Buffer.from(pdf));
