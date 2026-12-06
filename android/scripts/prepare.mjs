import fs from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
const root=path.resolve(import.meta.dirname,'../..');
const assets=path.join(root,'android/app/src/main/assets');
await fs.mkdir(assets,{recursive:true});
await fs.cp(path.join(root,'public/audio'),path.join(assets,'audio'),{recursive:true});
await fs.copyFile(path.join(root,'src/audio-catalog.json'),path.join(assets,'audio-catalog.json'));
await fs.mkdir(path.join(assets,'licenses'),{recursive:true});
await fs.copyFile(path.join(root,'LICENSE'),path.join(assets,'licenses/GPL-3.0.txt'));
await fs.copyFile(path.join(root,'public/audio/ATTRIBUTION.txt'),path.join(assets,'licenses/AUDIO-ATTRIBUTION.txt'));
const bundle=path.join(process.env.RUNNER_TEMP||'/tmp','xq-native-fixtures.mjs');
await build({entryPoints:[path.join(root,'src/game.ts')],bundle:true,platform:'node',format:'esm',outfile:bundle});
const {createSession,gameView,playMove}=await import(pathToFileURL(bundle));
const fixtures=[];
let seed=20261206;
const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
for(const kind of ['xiangqi','chess'])for(let match=0;match<6;match++){
 let game=createSession(kind,'local');
 for(let ply=0;ply<55;ply++){
  const view=gameView(game);if(view.outcome)break;
  const move=view.legal[Math.floor(random()*view.legal.length)];
  const after=gameView(playMove(game,move.uci));
  fixtures.push({kind,fen:view.fen,move:move.uci,after:after.fen,legal:view.legal.map(m=>m.uci).sort()});
  game=playMove(game,move.uci);
 }
}
for(const [kind,fen,moves]of[
 ['chess','r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1',['e1g1','e1c1']],
 ['chess','4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1',['e5d6']],
 ['chess','4k3/P7/8/8/8/8/8/4K3 w - - 0 1',['a7a8q','a7a8r','a7a8b','a7a8n']],
 ['xiangqi','4k4/9/9/9/4p4/9/9/p8/9/R3K4 w - - 0 1',['a0a2']]
])for(const move of moves){const game={...createSession(kind,'local'),initialFen:fen};const view=gameView(game);fixtures.push({kind,fen,move,after:gameView(playMove(game,move)).fen,legal:view.legal.map(m=>m.uci).sort()});}
const target=path.join(root,'android/app/src/test/resources');await fs.mkdir(target,{recursive:true});await fs.writeFile(path.join(target,'rules-fixtures.json'),JSON.stringify(fixtures));
console.log(`已为原生规则生成 ${fixtures.length} 个网页交叉校验局面，并准备离线音效。`);
