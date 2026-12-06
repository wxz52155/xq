import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

async function requestAudio(range: string, cached: Response | undefined, network?: Response) {
  let fetchHandler!: (event: { request: Request; respondWith: (response: Promise<Response>) => void }) => void;
  const put = vi.fn(async () => {});
  runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), {
    self: { location: { origin: 'https://xq.nanpo.cc' }, addEventListener: (name: string, handler: typeof fetchHandler) => { if (name === 'fetch') fetchHandler = handler; } },
    caches: { open: async () => ({ match: async () => cached, put }) },
    fetch: async () => network, URL, Response, Headers,
  });
  let result!: Promise<Response>;
  fetchHandler({ request: new Request('https://xq.nanpo.cc/audio/sample.mp3', { headers: { Range: range } }), respondWith: response => { result = response; } });
  return { response: await result, put };
}
describe('Safari 音频范围请求', () => {
  it('从离线完整文件返回正确的 206 内容、长度与 MIME', async () => {
    const { response } = await requestAudio('bytes=2-4', new Response('0123456789', { headers: { 'Content-Type': 'audio/mpeg' } }));
    expect(response.status).toBe(206); expect(await response.text()).toBe('234');
    expect(response.headers.get('Content-Range')).toBe('bytes 2-4/10'); expect(response.headers.get('Content-Length')).toBe('3'); expect(response.headers.get('Content-Type')).toBe('audio/mpeg');
  });
  it('支持尾部范围，超出文件返回 416', async () => {
    const tail = await requestAudio('bytes=-3', new Response('0123456789')); expect(await tail.response.text()).toBe('789');
    const invalid = await requestAudio('bytes=20-', new Response('0123456789')); expect(invalid.response.status).toBe(416);
  });
  it('网络 206 直接交给播放器，不尝试写入 Cache API 导致整次请求失败', async () => {
    const { response, put } = await requestAudio('bytes=0-1', undefined, new Response('01', { status: 206, headers: { 'Content-Range': 'bytes 0-1/10' } }));
    expect(response.status).toBe(206); expect(await response.text()).toBe('01'); expect(put).not.toHaveBeenCalled();
  });
});
