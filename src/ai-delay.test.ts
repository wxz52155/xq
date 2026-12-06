import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiDelayMilliseconds, normalizeAiDelay, pacedAiMove } from './ai-delay';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
describe('AI 出棋节奏', () => {
  it('老设置与无效值默认使用 2–5 秒随机，保留合法选项', () => {
    expect(normalizeAiDelay(undefined)).toBe('random'); expect(normalizeAiDelay(2)).toBe('random');
    expect(normalizeAiDelay('none')).toBe('none'); expect(normalizeAiDelay('3')).toBe('3');
    expect(aiDelayMilliseconds('random', () => 0)).toBe(2000); expect(aiDelayMilliseconds('random', () => .999)).toBe(5000);
    expect(aiDelayMilliseconds('5')).toBe(5000); expect(aiDelayMilliseconds('none')).toBe(0);
  });
  it('快速算出的走法也等到设定时间，每步重新抽取随机时间', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(.99);
    const waiting = vi.fn(), delivered = vi.fn(), signal = new AbortController().signal;
    const first = pacedAiMove(async () => 'h2e2', 'random', signal, waiting).then(delivered);
    await vi.advanceTimersByTimeAsync(1999); expect(delivered).not.toHaveBeenCalled(); expect(waiting).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1); await first; expect(delivered).toHaveBeenCalledWith('h2e2');
    const second = pacedAiMove(async () => 'b7e7', 'random', signal, waiting).then(delivered);
    await vi.advanceTimersByTimeAsync(4999); expect(delivered).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1); await second; expect(delivered).toHaveBeenCalledTimes(2);
  });
  it('等待与计算并行，耗时较长的计算完成后无需再额外等一轮', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const waiting = vi.fn(), delivered = vi.fn();
    const result = pacedAiMove(() => new Promise<string>(resolve => setTimeout(() => resolve('e2e4'), 3000)), '2', new AbortController().signal, waiting).then(delivered);
    await vi.advanceTimersByTimeAsync(3000); await result; expect(delivered).toHaveBeenCalledWith('e2e4'); expect(waiting).not.toHaveBeenCalled();
  });
  it('悔棋、重开或切换对局取消等待，不会随后冒出旧走法', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const controller = new AbortController(), delivered = vi.fn();
    const result = pacedAiMove(async () => 'h2e2', '5', controller.signal, () => {}).then(delivered);
    const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(1000); controller.abort(); await rejected;
    await vi.advanceTimersByTimeAsync(5000); expect(delivered).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });
  it('已取消时不启动计算，立即出棋不创建等待计时器', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const controller = new AbortController(); controller.abort(); const search = vi.fn(async () => 'e2e4');
    await expect(pacedAiMove(search, '2', controller.signal, () => {})).rejects.toMatchObject({ name: 'AbortError' }); expect(search).not.toHaveBeenCalled();
    await expect(pacedAiMove(search, 'none', new AbortController().signal, () => {})).resolves.toBe('e2e4'); expect(vi.getTimerCount()).toBe(0);
  });
});
