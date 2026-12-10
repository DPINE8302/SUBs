// Regenerate from the shipped, attributed NYC job and graph packs.
// Usage: node --experimental-strip-types scripts/nyc/build-mode-matrix.mjs
import {readFileSync,writeFileSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {DriveGraph} from '../../drive-routing.ts';
import {WalkGraph,decodeWalkBytes} from '../../walk-routing.ts';
const path=f=>new URL('../../assets/cities/NYC/'+f,import.meta.url);
const read=f=>readFileSync(path(f));
const expanded=process.argv.includes('--l-and-6');
const jobs=read(expanded?'nyc-l-6-job-pairs-2024.json.gz':'nyc-corridor-job-pairs-2024.json.gz'),roads=read('nyc-drive.json.gz'),foot=read('nyc-walk.pack.gz');
const {tracts,jobs:weights}=JSON.parse(gunzipSync(jobs));
const car=new DriveGraph(JSON.parse(gunzipSync(roads))),walk=new WalkGraph(decodeWalkBytes(gunzipSync(foot)));
const points=tracts.map(([,x,y])=>[x,y]);const used=points.map(()=>new Set());
for(const [a,b] of weights){used[a].add(b);used[b].add(a);}
const rows=[];let carCount=0,walkCount=0,both=0;
for(let i=0;i<points.length;i++){
    const peers=[...used[i]].sort((a,b)=>a-b);
    const destinations=peers.map(j=>points[j]);
    const drive=car.summarize(points[i],destinations),footRoute=walk.plan(points[i],destinations,false,8000,false);
    for(let k=0;k<peers.length;k++){
        const d=drive[k],w=footRoute[k];
        const walking=w.state==='routed'?Math.round(w.meters):w.state==='disconnected'?-2:-1;
        const seconds=d?Math.round(d.seconds):-1;
        const meters=d?Math.round(d.meters):-1;
        carCount+=Number(!!d);walkCount+=Number(walking>=0);both+=Number(!!d&&walking>=0);
        rows.push([i,peers[k],meters,seconds,walking]);
    }
}
const corridors=['nyc-l-14st-bedford.json',...(expanded?['nyc-6-grand-central-brooklyn-bridge.json']:[])].map(f=>JSON.parse(read(f)));
const stationAccess=corridors.flatMap(corridor=>corridor.stations.map(s=>{
    const coord=corridor.track[s.vertex];
    const into=walk.plan(coord,points,true,1800,false);
    const out=walk.plan(coord,points,false,1800,false);
    const distance=w=>w.state==='routed'?Math.round(w.meters):w.state==='disconnected'?-2:-1;
    return [coord,into.map(distance),out.map(distance)];
}));
const hash=b=>createHash('sha256').update(b).digest('hex');
const meta={kind:'Offline network travel alternatives between NYC Census tract reference points, not exact addresses or traffic measurements.',
  jobsSHA256:hash(jobs),roadsSHA256:hash(roads),footSHA256:hash(foot),
  points:tracts.length,pairs:rows.length,carCount,walkCount,both};
writeFileSync(path(expanded?'nyc-l-6-ground-alternatives.json.gz':'nyc-ground-alternatives.json.gz'),gzipSync(JSON.stringify({meta,rows,stationAccess})));
console.log(JSON.stringify(meta,null,2));
