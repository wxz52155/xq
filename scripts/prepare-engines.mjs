import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const assets = [
  ['pikafish', 'pikafish.js', '853b8b8489bb1f8b63b6ff39673f04ee2dbfc4009e732ed823dfa4f8033e9c3e', 'https://ai.pikafish.org/wasm/single/pikafish.js'],
  ['pikafish', 'pikafish.wasm', '625dbdd6cb7717204ec25fa0fc5e4ba9f6278ab901a52294ff29b975302cd9f6', 'https://ai.pikafish.org/wasm/single/pikafish.wasm'],
  ['pikafish', 'pikafish.data', 'd19746bb9eccbb8d65b5f7eaf9f5a9622a1ddde5847c12a0ef18afe864296ee2', 'https://ai.pikafish.org/wasm/data/pikafish.data'],
  ['stockfish', 'stockfish-19-lite-single.js', 'ccb130d7ff29408531c47d859a49f91d59d4f482d05a53eb1a3231a4f624c91a'],
  ['stockfish', 'stockfish-19-lite-single.wasm', 'ee4f115bdb2d32cadf96cada104a05b5ec257d7ad6f57582190b49bc71f096de'],
];
const sha = data => createHash('sha256').update(data).digest('hex');
await Promise.all(assets.map(async ([dir, name, hash, url]) => {
  const folder = new URL(`public/engines/${dir}/`, root);
  const target = new URL(name, folder); await mkdir(folder, { recursive: true });
  try { if (sha(await readFile(target)) === hash) return; } catch { /* first build */ }
  let bytes;
  if (url) {
    let lastError;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        bytes = Buffer.from(await response.arrayBuffer()); break;
      } catch (error) { lastError = error; }
    }
    if (!bytes) throw new Error(`下载 ${url} 失败：${lastError}`);
  } else bytes = await readFile(new URL(`node_modules/stockfish/bin/${name}`, root));
  if (sha(bytes) !== hash) throw new Error(`${name} SHA-256 不匹配，拒绝构建`);
  await writeFile(target, bytes);
  console.log(`已准备 ${name} (${(bytes.length / 1024 / 1024).toFixed(2)} MiB)`);
}));
await mkdir(new URL('public/licenses/', root), { recursive: true });
await copyFile(new URL('LICENSE', root), new URL('public/licenses/GPL-3.0.txt', root));
await copyFile(new URL('node_modules/chess.js/LICENSE', root), new URL('public/licenses/chess-js.txt', root));
await copyFile(new URL('node_modules/react/LICENSE', root), new URL('public/licenses/react.txt', root));
await copyFile(new URL('node_modules/lucide-react/LICENSE', root), new URL('public/licenses/lucide.txt', root));
await writeFile(new URL('public/engines/manifest.json', root), JSON.stringify(assets.map(([dir, name, hash]) => ({ path: `/engines/${dir}/${name}`, sha256: hash })), null, 2));
console.log(`引擎资源校验完成：${fileURLToPath(new URL('public/engines/', root))}`);
