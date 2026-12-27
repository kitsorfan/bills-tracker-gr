/**
 * Developer tool: dumps what pdf.js sees in each PDF (stream order and
 * rebuilt rows), to help write or fix a supplier parser.
 *
 *   npm run dump-pdf -- <pdf file or folder> <output folder>
 */
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { extractPdf } from '../src/main/pdfExtract';
import { rows, streamLines } from '../src/core/pdf/text';

async function listPdfs(target: string): Promise<string[]> {
  const s = await stat(target);
  if (s.isFile()) return [target];
  const out: string[] = [];
  for (const entry of await readdir(target, { withFileTypes: true })) {
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) out.push(...(await listPdfs(full)));
    else if (entry.name.toLowerCase().endsWith('.pdf')) out.push(full);
  }
  return out.sort();
}

async function main() {
  const [target, outDir] = process.argv.slice(2);
  if (!target || !outDir) {
    console.error('usage: dump-pdf-text <pdf|folder> <outDir>');
    process.exit(1);
  }
  await mkdir(outDir, { recursive: true });
  const base = (await stat(target)).isFile() ? path.dirname(target) : target;
  for (const file of await listPdfs(target)) {
    const doc = await extractPdf(file);
    let txt = `producer=${doc.meta.producer ?? ''}\n`;
    for (const p of doc.pages) {
      txt += `\n===== PAGE ${p.index + 1} (stream) =====\n` + streamLines(p).join('\n');
      txt += `\n\n===== PAGE ${p.index + 1} (rows) =====\n`;
      txt += rows(p)
        .map((r) => `[y=${r.y.toFixed(0)}] ` + r.items.map((i) => `${i.str.trim()}@${i.x.toFixed(0)}`).join(' | '))
        .join('\n');
    }
    const name = path.relative(base, file).replace(/[\\/]/g, '__') + '.txt';
    await writeFile(path.join(outDir, name), txt, 'utf8');
    console.log(`${path.relative(base, file)}: ${doc.pages.length} pages, ${doc.pages.reduce((a, p) => a + p.items.length, 0)} items`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
