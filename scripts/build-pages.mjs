import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(process.env.PAGES_OUTPUT_DIR || resolve(root, '_site'));
const basePath = process.env.PAGES_BASE_PATH || '/games/who-first/';
const apiBase = process.env.ROOM_API_BASE || 'https://core.kmanweb.com/game/who-first-room';
const publicOrigin = process.env.PAGES_PUBLIC_ORIGIN || 'https://aeirya.github.io';

if (!basePath.startsWith('/') || !basePath.endsWith('/')) throw new Error('PAGES_BASE_PATH must start and end with /.');
if (!/^https:\/\//.test(apiBase)) throw new Error('ROOM_API_BASE must use HTTPS.');
if (!/^https:\/\//.test(publicOrigin)) throw new Error('PAGES_PUBLIC_ORIGIN must use HTTPS.');

mkdirSync(output, { recursive: true });
let html = readFileSync(resolve(root, 'index.html'), 'utf8');
const pagesConfig = `<base href="${basePath}"><script>window.WHO_FIRST_SITE_BASE=${JSON.stringify(basePath)};window.WHO_FIRST_API_BASE=${JSON.stringify(apiBase)};window.WHO_FIRST_PUBLIC_ORIGIN=${JSON.stringify(publicOrigin)};</script>`;
html = html.replace('<head>', `<head>${pagesConfig}`);
writeFileSync(resolve(output, 'index.html'), html);
writeFileSync(resolve(output, '404.html'), html);
cpSync(resolve(root, 'avatars'), resolve(output, 'avatars'), { recursive: true });
console.log(`Built Pages site at ${output} for ${publicOrigin}${basePath}`);
