import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const distDir = join(root, 'dist');
const indexPath = join(distDir, 'index.html');

copyFileSync(join(root, 'public', 'og.jpg'), join(distDir, 'og.jpg'));

const ogTags = `
  <meta property="og:title" content="Clone Wars: Last Stand">
  <meta property="og:image" content="/og.jpg">
  <meta property="og:image:type" content="image/jpeg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
`;

let html = readFileSync(indexPath, 'utf8');
if (!html.includes('og:image')) {
  html = html.replace('</head>', `${ogTags}</head>`);
  writeFileSync(indexPath, html);
}