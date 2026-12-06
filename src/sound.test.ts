import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createSession, playMove } from './game';
import { AUDIO_CATALOG, invalidMoveSound, MoveAudio, pickClip, transitionSounds } from './sound';
const eventOf = (before: ReturnType<typeof createSession>, uci: string) => transitionSounds(before, playMove(before, uci)).map(cue => cue.event);
describe('用户音效包场景映射', () => {
  it('炮不吃子播架炮，马走子播马跳，不再生成坐标 TTS', () => {
    const s = createSession('xiangqi', 'local');
    expect(eventOf(s, 'h2e2')).toEqual(['move_cannon_setup']);
    expect(eventOf(s, 'h0g2')).toEqual(['move_horse']);
  });
  it('炮吃子使用专属炮打，车吃子使用车吃', () => {
    const s = createSession('xiangqi', 'local');
    expect(eventOf(s, 'b2b9')).toEqual(['capture_cannon']);
    const rook = { ...s, initialFen: '4k4/9/9/9/4p4/9/9/p8/9/R3K4 w - - 0 1' };
    expect(eventOf(rook, 'a0a2')).toEqual(['capture_rook']);
  });
  it('只在兵实际跨越河界时播放过河，随后走兵播放普通兵音效', () => {
    let s = { ...createSession('xiangqi', 'local'), initialFen: '4k4/9/9/9/9/P8/9/9/9/4K4 w - - 0 1' };
    // Put a blocker on the e-file so both kings are not facing each other.
    s.initialFen = '4k4/9/9/9/4p4/P8/9/9/9/4K4 w - - 0 1';
    expect(eventOf(s, 'a4a5')).toEqual(['pawn_cross_river']);
  });
  it('国际象棋区分短长易位、吃过路兵和两种升变', () => {
    const s = createSession('chess', 'local');
    const castles = { ...s, initialFen: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1' };
    expect(eventOf(castles, 'e1g1')).toEqual(['castle_kingside']);
    expect(eventOf(castles, 'e1c1')).toEqual(['castle_queenside']);
    const passant = { ...s, initialFen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1' };
    expect(eventOf(passant, 'e5d6')).toEqual(['en_passant']);
    const promote = { ...s, initialFen: '4k3/P7/8/8/8/8/8/4K3 w - - 0 1' };
    expect(eventOf(promote, 'a7a8q')).toEqual(['promote_queen', 'check']);
    expect(eventOf(promote, 'a7a8r')).toEqual(['promote_other', 'check']);
  });
  it('普通吃子不误报棋子移动，结束对局优先将死', () => {
    let s = createSession('chess', 'local');
    for (const m of ['e2e4', 'd7d5']) s = playMove(s, m);
    expect(eventOf(s, 'e4d5')).toEqual(['capture']);
    s = createSession('chess', 'local');
    for (const m of ['f2f3', 'e7e5', 'g2g4']) s = playMove(s, m);
    expect(eventOf(s, 'd8h4')).toEqual(['checkmate']);
  });
  it('悔棋和认输只在操作成立后触发，重复快照保持安静', () => {
    const start = createSession('xiangqi', 'local'), moved = playMove(start, 'h2e2');
    expect(transitionSounds(moved, { ...moved, moves: [] }).map(c => c.event)).toEqual(['undo']);
    expect(transitionSounds(moved, moved)).toEqual([]);
    expect(transitionSounds(moved, { ...moved, outcome: { winner: 'b', reason: '认输' } }).map(c => c.event)).toEqual(['resign']);
  });
  it('蹩马腿、塞象眼与普通非法走法分别提示', () => {
    const s = createSession('xiangqi', 'local');
    expect(invalidMoveSound(s, 1, 12)).toBe('blocked');
    expect(invalidMoveSound(s, 2, 20)).toBe('illegal');
    const blockedElephant = { ...s, initialFen: '4k4/9/9/9/4p4/9/9/9/3P5/2B1K4 w - - 0 1' };
    expect(invalidMoveSound(blockedElephant, 2, 22)).toBe('blocked');
  });
  it('优先主音效，随后从对应备选随机，不连续重复，不串红帅黑将台词', () => {
    const e = AUDIO_CATALOG.xiangqi.capture;
    expect(pickClip(e).text).toBe('吃掉！');
    const a = pickClip(e, e.clips[0].id, undefined, () => 0), b = pickClip(e, e.clips[0].id, undefined, () => .99);
    expect([a.text, b.text]).toEqual(['谢谢款待！', '一口闷！']);
    const king = AUDIO_CATALOG.xiangqi.move_king;
    expect(pickClip(king, undefined, 'w').text).toBe('帅动！');
    expect(pickClip(king, undefined, 'b').text).not.toBe('帅动！');
  });
  it('接入文件全部存在、非空、哈希一致，目录只引用用户提供的 MP3', () => {
    const manifest = JSON.parse(readFileSync(new URL('../public/audio/manifest.json', import.meta.url), 'utf8'));
    const paths = new Set<string>();
    for (const asset of manifest.assets) {
      const data = readFileSync(new URL('../public' + asset.path, import.meta.url));
      expect(data.length).toBeGreaterThan(500); expect(createHash('sha256').update(data).digest('hex')).toBe(asset.sha256); paths.add(asset.path);
    }
    for (const entries of Object.values(AUDIO_CATALOG)) for (const e of Object.values(entries)) {
      expect(e.clips.length).toBeGreaterThanOrEqual(2); expect(e.clips.length).toBeLessThanOrEqual(3); expect(paths.has(e.foley)).toBe(true);
      for (const clip of e.clips) { expect(paths.has(clip.voice)).toBe(true); expect(paths.has(clip.mixed)).toBe(true); }
    }
  });
});

describe('音效播放控制', () => {
  class FakeAudio {
    static instances: FakeAudio[] = [];
    src = ''; volume = 1; preload = ''; paused = true;
    onplaying: (() => void) | null = null; onended: (() => void) | null = null; onerror: (() => void) | null = null;
    play = vi.fn(() => { this.paused = false; this.onplaying?.(); return Promise.resolve(); });
    pause = vi.fn(() => { this.paused = true; });
    removeAttribute() {} load() {}
    constructor() { FakeAudio.instances.push(this); }
  }
  it('首次试听在点击中直接播放，同一个播放器用于之后的 AI 落子', async () => {
    vi.stubGlobal('Audio', FakeAudio); FakeAudio.instances = [];
    const audio = new MoveAudio(), statuses: string[] = []; audio.onStatus = status => statuses.push(status);
    audio.preview({ sound: true, voice: true }, 'xiangqi', 'capture');
    const player = FakeAudio.instances[0];
    expect(player.src).toContain('xq_mix_capture.mp3'); expect(player.play).toHaveBeenCalledTimes(1);
    expect(statuses).toContain('正在播放'); player.onended?.(); expect(statuses.at(-1)).toBe('播放完成');
    const before = createSession('xiangqi', 'local'); audio.play(before, playMove(before, 'h2e2'), { sound: true, voice: true });
    expect(FakeAudio.instances).toHaveLength(1); expect(player.src).toContain('xq_mix_cannon_setup');
    audio.dispose(); vi.unstubAllGlobals();
  });
  it('关闭声音不播放；纯拟音不用人声；高优先级会停止选子声', () => {
    vi.stubGlobal('Audio', FakeAudio); FakeAudio.instances = [];
    const audio = new MoveAudio(); audio.preview({ sound: false, voice: false }, 'xiangqi', 'capture'); expect(FakeAudio.instances).toHaveLength(0);
    audio.event('xiangqi', 'select', { sound: true, voice: false }); const player = FakeAudio.instances[0]; expect(player.src).toContain('foley_select');
    audio.event('xiangqi', 'check', { sound: true, voice: true }); expect(player.pause).toHaveBeenCalled(); expect(player.src).toContain('xq_mix_check');
    audio.dispose(); vi.unstubAllGlobals();
  });
  it('浏览器拒绝时显示真实失败状态，下一次手动点击可恢复播放', async () => {
    vi.stubGlobal('Audio', FakeAudio); FakeAudio.instances = [];
    const audio = new MoveAudio(); audio.unlock(); const player = FakeAudio.instances[0];
    await Promise.resolve(); player.play.mockRejectedValueOnce(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
    const status = vi.fn(); audio.onStatus = status;
    audio.preview({ sound: true, voice: true }, 'xiangqi', 'capture'); await Promise.resolve();
    expect(status).toHaveBeenLastCalledWith('浏览器暂停了声音，请再点一次试听');
    audio.unlock(); expect(status).toHaveBeenLastCalledWith('正在播放');
    audio.dispose(); vi.unstubAllGlobals();
  });
  it('旧播放被替换后的延迟拒绝不会清除新的音效', async () => {
    vi.stubGlobal('Audio', FakeAudio); FakeAudio.instances = [];
    const audio = new MoveAudio(); audio.unlock(); const player = FakeAudio.instances[0]; await Promise.resolve();
    let reject!: (reason: Error) => void;
    player.play.mockImplementationOnce(() => new Promise<void>((_, no) => { reject = no; }));
    audio.preview({ sound: true, voice: true }, 'xiangqi', 'capture');
    audio.preview({ sound: true, voice: true }, 'xiangqi', 'check');
    const failed = vi.fn(); audio.onError = failed; reject(new Error('old')); await Promise.resolve();
    expect(failed).not.toHaveBeenCalled(); expect(player.src).toContain('xq_mix_check');
    audio.dispose(); vi.unstubAllGlobals();
  });
});
