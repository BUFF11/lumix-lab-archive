import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const out = join(root, 'public');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const files = ['index.html', 'assets', 'downloads'];
for (const name of files) {
  const source = join(root, name);
  if (!existsSync(source)) throw new Error('Missing ' + name);
  cpSync(source, join(out, name), { recursive: true });
}

console.log('Prepared public/ with index.html, assets/ and downloads/');