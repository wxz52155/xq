import assert from 'node:assert/strict';
import { Chess, DEFAULT_POSITION } from 'chess.js';
const origin = process.argv[2] || 'http://127.0.0.1:8787';
const sockets = [];
async function post(path, body, expected = 200) {
  const response = await fetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body) });
  const value = await response.json(); assert.equal(response.status, expected, JSON.stringify(value)); return value;
}
function connect({ code, token }) {
  const ws = new WebSocket(origin.replace(/^http/, 'ws') + `/api/rooms/${code}/socket`, ['yijian-room-v1', 'token.' + token]); sockets.push(ws);
  const queue = [], waiters = [];
  ws.addEventListener('message', event => {
    if (event.data === 'pong') return;
    const value = JSON.parse(event.data); if (process.env.DEBUG_ROOMS) console.log('事件',value.type,value.role,value.peerOnline,value.peerMic,value.session?.moves.length,value.pending?.action,value.message || ''); const index = waiters.findIndex(w => w.predicate(value));
    if (index >= 0) { const waiter = waiters.splice(index, 1)[0]; clearTimeout(waiter.timer); waiter.resolve(value); } else queue.push(value);
  });
  return { ws, clear() { queue.length = 0; }, send(value) { ws.send(JSON.stringify(value)); }, wait(predicate = m => m.type === 'sync') {
    const index = queue.findIndex(predicate); if (index >= 0) return Promise.resolve(queue.splice(index, 1)[0]);
    return new Promise((resolve, reject) => { const waiter = { predicate, resolve, timer: setTimeout(() => { waiters.splice(waiters.indexOf(waiter), 1); reject(new Error('等待房间事件超时')); }, 8000) }; waiters.push(waiter); });
  } };
}
try {
  const session = { version: 1, id: crypto.randomUUID(), kind: 'chess', mode: 'online', level: 3, player: 'w', initialFen: DEFAULT_POSITION, moves: [], createdAt: Date.now(), updatedAt: Date.now() };
  const hostCredentials = await post('/api/rooms', session, 201); assert.match(hostCredentials.code, /^\d{6}$/);
  const roomPath = `/api/rooms/${hostCredentials.code}`;
  const host = connect(hostCredentials); const waiting = await host.wait(); assert.equal(waiting.peerOnline, false);
  const guestCredentials = await post(roomPath + '/join', {});
  await post(roomPath + '/join', {}, 400);
  await post(roomPath + '/join', { token: 'a'.repeat(64) }, 400);
  const guest = connect(guestCredentials);
  let h = await host.wait(m => m.type === 'sync' && m.peerOnline), g = await guest.wait(m => m.type === 'sync' && m.peerOnline);
  assert.equal(h.session.player, 'w'); assert.equal(g.session.player, 'b');
  const chess = new Chess();
  const command = (type, snapshot, extra = {}) => ({ type, id: snapshot.session.id, ply: snapshot.session.moves.length, before: chess.fen(), ...extra });
  guest.send(command('move', g, { uci: 'e2e4', after: 'fake' })); assert.match((await guest.wait(m => m.type === 'error')).message, /轮到/);
  const before = chess.fen(); chess.move('e4'); host.send({ type: 'move', id: h.session.id, ply: 0, before, uci: 'e2e4', after: chess.fen() });
  h = await host.wait(m => m.type === 'sync' && m.session.moves.length === 1); g = await guest.wait(m => m.type === 'sync' && m.session.moves.length === 1);
  assert.deepEqual(h.session.moves, g.session.moves);
  host.send(command('request', h, { token: 'undo-test', action: 'undo' }));
  await guest.wait(m => m.type === 'sync' && m.pending?.action === 'undo');
  guest.send(command('reply', g, { token: 'undo-test', accepted: true }));
  h = await host.wait(m => m.type === 'sync' && !m.pending && m.session.moves.length === 0);
  g = await guest.wait(m => m.type === 'sync' && !m.pending && m.session.moves.length === 0); chess.undo();
  guest.send({ type: 'microphone', enabled: true }); assert.equal((await host.wait(m => m.type === 'sync' && m.peerMic)).peerMic, true);
  guest.send({ type: 'signal', signal: { restart: true } }); assert.equal((await host.wait(m => m.type === 'signal')).signal.restart, true);
  guest.ws.close(); await host.wait(m => m.type === 'sync' && !m.peerOnline); host.clear();
  const resumed = await post(roomPath + '/join', { token: guestCredentials.token });
  console.log('检查重连'); const guest2 = connect(resumed); g = await guest2.wait(m => m.type === 'sync' && m.peerOnline); h = await host.wait(m => m.type === 'sync' && m.peerOnline && !m.peerMic);
  assert.equal(g.session.moves.length, 0); assert.equal(h.peerMic, false);
  const oldId = h.session.id;
  console.log('检查重开'); host.send(command('request', h, { token: 'restart-test', action: 'restart' })); await guest2.wait(m => m.type === 'sync' && m.pending?.action === 'restart');
  guest2.send(command('reply', g, { token: 'restart-test', accepted: true }));
  h = await host.wait(m => m.type === 'sync' && m.session.id !== oldId); assert.equal(h.code, hostCredentials.code);
  console.log('房间端到端通过：6 位码、双席位、满员与无效凭据、轮次校验、同步走棋、协商悔棋、语音信令、断线状态、凭据重连、同房间重开。');
} finally { for (const ws of sockets) ws.close(); }
