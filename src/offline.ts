import { searchMove } from './engine';
import { createSession, gameView } from './game';

export async function prepareOffline(note: (text: string) => void) {
  if (!import.meta.env.PROD) throw new Error('离线准备需在部署后或 npm run preview 的生产预览中进行。');
  if (!('serviceWorker' in navigator) || !('caches' in window)) throw new Error('当前浏览器不支持离线缓存，请使用新版浏览器并通过 HTTPS 打开。');
  const registration = await Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('页面离线服务未就绪，请刷新后重试')), 20_000))]);
  if (!registration.active) throw new Error('页面缓存尚未就绪，请刷新后重试');
  const manifest: { path: string; sha256: string }[] = await fetch('/engines/manifest.json').then(r => { if (!r.ok) throw new Error('读取引擎清单失败'); return r.json(); });
  // Validate the downloaded bytes before asking the service worker to retain them.
  for (const asset of manifest) {
    note(`正在校验 ${asset.path.split('/').at(-1)}…`);
    const response = await fetch(asset.path);
    if (!response.ok) throw new Error('引擎资源下载失败，请检查网络后重试');
    const hash = await crypto.subtle.digest('SHA-256', await response.arrayBuffer());
    const actual = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
    if (actual !== asset.sha256) throw new Error('离线资源校验失败，请清理本站缓存后重新准备');
  }
  note('正在保存离线引擎与趣味音效…');
  await new Promise<void>((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => { channel.port1.close(); reject(new Error('离线缓存超时，请重试')); }, 90_000);
    channel.port1.onmessage = event => { clearTimeout(timer); channel.port1.close(); event.data?.ok ? resolve() : reject(new Error(event.data?.error || '离线缓存失败')); };
    registration.active!.postMessage({ type: 'PREPARE_OFFLINE' }, [channel.port2]);
  });
  for (const kind of ['xiangqi', 'chess'] as const) {
    note(`正在自检${kind === 'xiangqi' ? '中国象棋' : '国际象棋'}引擎…`);
    const session = createSession(kind, 'ai', 1);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const uci = await searchMove(session, controller.signal, () => {});
      if (!gameView(session).legal.some(m => m.uci === uci)) throw new Error('引擎自检没有通过规则校验');
    } finally { clearTimeout(timer); }
  }
  await navigator.storage?.persist?.().catch(() => false);
}
