import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {CityCamera} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {speedPath,speedParent,paintSpeedPaths} from '../city-track-render.ts';
import {atlasInk} from '../atlas-palette.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {SERVICE_SPEED} from '../service-fleet.ts';
import {TRACK_SPEED_BANDS,trackSpeedColor} from '../track-speed-style.ts';

const read=name=>readFileSync(new URL('../'+name,import.meta.url));
const app=read('index.tsx').toString(),simple=read('schematic-map.ts').toString();
const part=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const code=ts.transpile([
    part(app,'function refreshTrackSpeeds(){','function renderTrackLegend(){'),
    'function speedPass(layer,night,ctx){for(const l of [layer]){',
    part(simple,"            if(l.id==='lines-speed'){","            let features=this.features(l);"),'}}',
    'class BasePaint{',
    part(simple,'    private paintAtlas(','    private paintBuildings('),'}',
    'globalThis.base=new BasePaint();',
    'function dayBase(night){return '+part(simple,"ctx.fillStyle=night?'#24262c'",";ctx.fillRect(0,0,w,h)").slice('ctx.fillStyle='.length)+';}',
].join('\n'),{target:ts.ScriptTarget.ES2022});

function recorder(){
    let path=[],dash=[];
    const rows=[];
    return {rows,setTransform(){},beginPath(){path=[];},closePath(){},
        moveTo(x,y){path.push([{x,y}]);},lineTo(x,y){path.at(-1).push({x,y});},
        setLineDash(value){dash=[...value];},
        fill(){rows.push({ink:this.fillStyle,path});},
        stroke(){rows.push({ink:this.strokeStyle,width:this.lineWidth,dash:[...dash],path});}};
}
const inRing=({x,y},ring)=>{
    let inBounds=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
        const a=ring[i],b=ring[j];
        if((a.y>y)!==(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x)inBounds=!inBounds;
    }
    return inBounds;
};
const contrast=(a,b)=>{
    const l=hex=>[1,3,5].reduce((z,i,n)=>{const c=parseInt(hex.slice(i,i+2),16)/255;
        return z+[.2126,.7152,.0722][n]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);},0);
    const x=l(a),y=l(b);
    return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
};
function fixture(city,makeLayout,asset){
    const lines={features:makeLayout().lines},line=lines.features[0],coords=line.geometry.coordinates;
    const atlas=JSON.parse(gunzipSync(read(asset))),camera=new CityCamera(),w=390,h=740;
    camera.update(coords[Math.floor(coords.length/2)],10700,CITY_PROFILES[city].longitudeScale,0,0,w,h);
    let speeds;
    const env={ACTIVE_CITY:city,lines,SERVICE_SPEED,trackSpeedColor,paintSpeedPaths,speedPath,atlasInk,darkAtlas:()=>false,
        map:{getSource:()=>({})},speedToggle:{checked:true},updateDataSource(id,data){assert.equal(id,'lines-speed');speeds=data.features;}};
    vm.runInNewContext(code,env);env.refreshTrackSpeeds();
    const paint=recorder(),backdrop=recorder();
    env.speedPass.call({features:()=>speeds,camera,speedParents:new Map([[String(line.id),speedParent(coords,2,false)]]),states:new Map()},
        {id:'lines-speed'},false,paint);
    Object.assign(env.base,{atlas,atlasKey:'',atlasCamera:new CityCamera(),scale:10700,center:coords[0],pitch:0,bearing:0,
        atlasLayer:{getContext:()=>backdrop},camera,project:p=>camera.project(p)});
    env.base.paintAtlas({drawImage(){}},w,h,1);
    return {speeds,coords,camera,paint:paint.rows,dayLand:env.dayBase(false),backdrop:backdrop.rows};
}

for(const [city,layout,asset] of [
    ['bangkok',blueCorridorLayout,'assets/bangkok-atlas.json.gz'],
    ['new-york',nycCorridorLayout,'assets/cities/NYC/nyc-overview.json.gz'],
])test(city+' daylight Track speeds keeps the real river-crossing ribbon easy to distinguish',()=>{
    const f=fixture(city,layout,asset),[speed]=f.speeds,before=JSON.stringify(speed);
    assert.equal(f.speeds.length,1);assert.deepEqual(Array.from(speed.geometry.coordinates),f.coords);
    assert.equal(speed.properties.speedKph,3.6*SERVICE_SPEED);
    const fill=f.paint.at(-1),casing=f.paint.at(-2);
    assert.deepEqual(fill,{ink:'#65ca64',width:3,dash:[],path:[f.coords.map(p=>f.camera.project(p))]});
    const water=f.backdrop.find(x=>x.ink==='#a8cfe7');
    assert.ok(water?.path.length>0,'actual production Day water polygons were painted');
    const hasRiverCrossing=fill.path[0].some((p,i,pts)=>i>0&&water.path.some(r=>inRing({x:(p.x+pts[i-1].x)/2,y:(p.y+pts[i-1].y)/2},r)));
    assert.ok(hasRiverCrossing,'actual line samples cross mapped city water');
    assert.ok(contrast(fill.ink,water.ink)<1.26,'bare ribbon on local water is weakly separated');
    assert.ok(contrast(fill.ink,f.dayLand)<1.83,'bare ribbon on local land is weakly separated');
    assert.ok(casing,'plain daytime built speed ribbon needs an outline');
    assert.deepEqual(casing,{ink:'#183120',width:5.2,dash:[],path:fill.path});
    assert.ok(contrast(casing.ink,water.ink)>8.5&&contrast(casing.ink,f.dayLand)>12.29);
    for(const {color} of TRACK_SPEED_BANDS)assert.ok(contrast(casing.ink,color)>3.9);
    assert.equal(JSON.stringify(speed),before);
});

const x=n=>[{x:n,y:2},{x:n+1,y:7}];
const first={points:x(10),color:'#dfd436',shared:false,selected:false};
const second={points:x(20),color:'#65ca64',shared:false,selected:false};
const active={points:x(30),color:'#ed5152',shared:false,selected:true};
const express={points:x(40),color:'#f2a34c',shared:true,selected:false};
const stroke=(r,width,ink=r.color,dash=[])=>({path:[r.points],width,ink,dash});
const fills=[stroke(first,3),stroke(second,3),stroke(express,3,express.color,[5,3.5]),stroke(active,3)];
test('day speed outlines are one disconnected backdrop under the existing color and selection traces',()=>{
    const day=recorder();
    paintSpeedPaths(day,[first,active,second,express],false);
    assert.deepEqual(day.rows,[{path:[first.points,second.points],width:5.2,ink:'#183120',dash:[]},
        stroke(active,8.4,'#145746'),stroke(express,4.4,'#faf8f5'),stroke(active,4.8,'#faf8f5'),...fills]);
});
test('selected and shared-only Day, and ordinary Night, keep their exact traces',()=>{
    // Shared center dashes retain the existing light casing/gap; do not paint the new dark casing under them.
    const dayUnchanged=recorder(),night=recorder();paintSpeedPaths(dayUnchanged,[express,active],false);
    assert.deepEqual(dayUnchanged.rows,[stroke(active,8.4,'#145746'),stroke(express,4.4,'#faf8f5'),
        stroke(active,4.8,'#faf8f5'),...fills.slice(-2)]);
    paintSpeedPaths(night,[first,active,second,express],true);
    assert.deepEqual(night.rows,[stroke(active,8.4,'#a9eed3'),stroke(express,4.4,'#15191e'),
        stroke(active,4.8,'#15191e'),...fills]);
});
