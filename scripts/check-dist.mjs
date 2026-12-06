import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const dist = new URL('../dist/', import.meta.url);
async function walk(folder, prefix = '') {
  const files = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) files.push(...await walk(new URL(`${entry.name}/`, folder), prefix + entry.name + '/'));
    else {
      const info = await stat(new URL(entry.name, folder));
      if (info.size > 25 * 1024 * 1024) throw new Error(`超出 Cloudflare 25 MiB 限制：${prefix}${entry.name}`);
      files.push('/' + prefix + entry.name);
    }
  }
  return files;
}
const files = await walk(dist);
const audio = JSON.parse(await readFile(new URL('audio/manifest.json', dist), 'utf8'));
for (const asset of audio.assets) {
  const bytes = await readFile(new URL(asset.path.slice(1), dist));
  if (!bytes.length || createHash('sha256').update(bytes).digest('hex') !== asset.sha256) throw new Error(`音效文件缺失或校验失败：${asset.path}`);
}
console.log(`趣味音效校验通过：${audio.assets.length} 个文件。`);
const resources = files.filter(f => !f.startsWith('/engines/') && !f.startsWith('/licenses/') && !f.startsWith('/audio/') && !['/_headers', '/_redirects', '/sw.js'].includes(f));
const version = createHash('sha256');
for (const f of [...files].sort()) version.update(await readFile(new URL(f.slice(1), dist)));
const sw = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
await writeFile(new URL('sw.js', dist), sw.replace('__BUILD_VERSION__', version.digest('hex').slice(0, 12)).replace('/*__PRECACHE__*/[]', JSON.stringify([...new Set(['/', ...resources])])));
console.log(`Cloudflare 检查通过：${files.length} 个文件，所有文件均小于 25 MiB；已生成离线缓存清单。`);
