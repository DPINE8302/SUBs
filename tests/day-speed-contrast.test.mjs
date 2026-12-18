import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {CityCamera} from '../city-camera.ts';
import {visibleAtlasRoads} from '../atlas-road-culling.ts';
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
    return {rows,lineCap:'round',setTransform(){},beginPath(){path=[];},closePath(){},
        moveTo(x,y){path.push([{x,y}]);},lineTo(x,y){path.at(-1).push({x,y});},
        setLineDash(value){dash=[...value];},
        fill(){rows.push({ink:this.fillStyle,path});},
        stroke(){rows.push({ink:this.strokeStyle,width:this.lineWidth,dash:[...dash],path,...(this.lineCap==='butt'?{cap:'butt'}:{})});}};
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
    const env={ACTIVE_CITY:city,lines,SERVICE_SPEED,trackSpeedColor,paintSpeedPaths,speedPath,atlasInk,visibleAtlasRoads,darkAtlas:()=>false,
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
test('day speed outlines stay behind the existing selection and keep the Express dash gaps',()=>{
    const day=recorder();
    paintSpeedPaths(day,[first,active,second,express],false);
    assert.deepEqual(day.rows,[{path:[first.points,second.points],width:5.2,ink:'#183120',dash:[]},
        {...stroke(express,6.4,'#183120',[5,3.5]),cap:'butt'},
        stroke(active,8.4,'#145746'),stroke(express,4.4,'#faf8f5'),stroke(active,4.8,'#faf8f5'),...fills]);
    assert.equal(day.lineCap,'round');
});
test('selected Express in Day and all existing Night traces keep their prior paint',()=>{
    const day=recorder(),night=recorder(),selected={...express,selected:true};paintSpeedPaths(day,[selected],false);
    assert.deepEqual(day.rows,[stroke(selected,8.4,'#145746'),stroke(selected,4.8,'#faf8f5'),stroke(selected,3,selected.color,[5,3.5])]);
    paintSpeedPaths(night,[first,active,second,express],true);
    assert.deepEqual(night.rows,[stroke(active,8.4,'#a9eed3'),stroke(express,4.4,'#15191e'),
        stroke(active,4.8,'#15191e'),...fills]);
});


// Camera stamps from the actual Service Fit action with Stations disabled, on
// the stock packed route + ordinary Express in 390×740 and 667×390 layouts.
const fitted={
    bangkok:[
        [390,337,[100.49847184214003,13.736614212719553],7667.645253580106],
        [358.52,288,[100.50334864849827,13.735643554797198],5656.319933499695],
    ],
    'new-york':[
        [390,337,[-73.97686649593822,40.7289057982154],7527.508947521203],
        [358.52,288,[-73.97684230949012,40.72900062134412],6819.97084606217],
    ],
};
function distanceToPath(p,path){
    let d=Infinity;
    for(let i=1;i<path.length;i++){
        const a=path[i-1],b=path[i],x=b.x-a.x,y=b.y-a.y,n=x*x+y*y;
        const t=n?Math.max(0,Math.min(1,((p.x-a.x)*x+(p.y-a.y)*y)/n)):0;
        d=Math.min(d,Math.hypot(p.x-a.x-x*t,p.y-a.y-y*t));
    }
    return d;
}
function outlineWitness(shared,local,water,frame){
    const path=shared.path[0],period=shared.dash[0]+shared.dash[1];
    let seen=0,wet=0,land=0,gaps=0;
    for(let i=1;i<path.length;i++){
        const a=path[i-1],b=path[i],x=b.x-a.x,y=b.y-a.y,d=Math.hypot(x,y);
        if(!d)continue;
        const step=Math.ceil(d/.25);
        for(let j=0;j<step;j++){
            const k=(j+.5)/step,phase=(seen+k*d)%period;
            const p={x:a.x+x*k,y:a.y+y*k};
            if(p.x<4||p.x>frame[0]-4||p.y<4||p.y>frame[1]-4)continue;
            // Stay away from end caps; measure the visible edge, not a simulated raster.
            if(phase>shared.dash[0]+.6&&phase<period-.6){gaps+=d/step;continue;}
            if(phase<.6||phase>shared.dash[0]-.6)continue;
            const deltaX=-y/d*2.7,deltaY=x/d*2.7;
            for(const offset of [-1,1]){
                const q={x:p.x+offset*deltaX,y:p.y+offset*deltaY};
                const outer=distanceToPath(q,path);
                if(outer<=2.2+.05||outer>=3.2-.05||distanceToPath(q,local.path[0])<=local.width/2+.05)continue;
                if(water.path.some(r=>inRing(q,r)))wet+=d/step;else land+=d/step;
            }
        }
        seen+=d;
    }
    return {wet,land,gaps};
}
for(const [city,getLayout,asset] of [
    ['bangkok',blueCorridorLayout,'assets/bangkok-atlas.json.gz'],
    ['new-york',nycCorridorLayout,'assets/cities/NYC/nyc-overview.json.gz'],
])test(city+' fitted Day Express speed backing has a visible edge on river and land, without covering the primary service',()=>{
    const lines={features:getLayout().lines},parent=lines.features[0],coords=parent.geometry.coordinates;
    lines.features.push({...parent,id:2,properties:{...parent.properties,id:2,sharedWith:1,color:'#C44E25'}});
    const atlas=JSON.parse(gunzipSync(read(asset))),camera=new CityCamera();
    let speeds;
    const env={ACTIVE_CITY:city,lines,SERVICE_SPEED,trackSpeedColor,paintSpeedPaths,speedPath,atlasInk,visibleAtlasRoads,darkAtlas:()=>false,
        map:{getSource:()=>({})},speedToggle:{checked:true},updateDataSource(id,data){assert.equal(id,'lines-speed');speeds=data.features;}};
    vm.runInNewContext(code,env);env.refreshTrackSpeeds();
    const before=JSON.stringify(speeds);
    for(const [w,h,center,scale] of fitted[city]){
        camera.update(center,scale,CITY_PROFILES[city].longitudeScale,0,15,w,h);
        const background=recorder();
        Object.assign(env.base,{atlas,atlasKey:'',atlasCamera:new CityCamera(),scale,center,pitch:0,bearing:15,
            atlasLayer:{getContext:()=>background},camera,project:p=>camera.project(p)});
        env.base.paintAtlas({drawImage(){}},w,h,1);
        const water=background.rows.find(x=>x.ink==='#a8cfe7');
        assert.ok(water);
        const shape={features:()=>speeds,camera,speedParents:new Map([['1',speedParent(coords,2,false)],['2',speedParent(coords,2,true)]]),
            states:new Map()};
        const paint=(selected,night)=>{
            shape.states.clear();shape.states.set('lines:'+selected,{selected:true});
            const ctx=recorder();
            env.speedPass.call(shape,{id:'lines-speed'},night,ctx);
            assert.equal(ctx.lineCap,'round');return ctx.rows;
        };
        const day=paint(1,false),night=paint(1,true);
        const backing=day.find(x=>x.ink==='#183120'&&x.dash.length),primary=day.find(r=>r.ink==='#145746');
        const dashFill=day.find(r=>r.ink==='#65ca64'&&r.dash.length),other=day.find(r=>r.ink==='#faf8f5'&&r.width===4.4);
        assert.ok(backing&&primary&&dashFill&&other);
        assert.deepEqual(backing,{ink:'#183120',width:6.4,dash:[5,3.5],path:dashFill.path,cap:'butt'});
        assert.equal(day.indexOf(backing)<day.indexOf(primary),true,'never paints over the current local highlight');
        assert.deepEqual(other.path,dashFill.path);
        assert.equal((backing.width-other.width)/2,1);
        assert.ok(contrast(dashFill.ink,water.ink)<1.26&&contrast(other.ink,water.ink)<1.56);
        assert.ok(contrast(backing.ink,water.ink)>8.5&&contrast(backing.ink,env.dayBase(false))>12.29);
        const visible=outlineWitness(backing,primary,water,[w,h]);
        assert.ok(visible.wet>5&&visible.land>30&&visible.gaps>25,JSON.stringify({city,w,h,visible}));
        assert.ok(!night.some(r=>r.ink==='#183120'&&r.dash.length));
        assert.deepEqual(night.find(r=>r.ink==='#65ca64'&&r.dash.length),dashFill);
        const expressDay=paint(2,false),expressNight=paint(2,true);
        for(const [strokes,highlight] of [[expressDay,'#145746'],[expressNight,'#a9eed3']]){
            assert.ok(!strokes.some(r=>r.ink==='#183120'&&r.dash.length),'selected Express needs no added backing');
            assert.deepEqual(strokes.find(r=>r.ink===highlight).path,dashFill.path);
            assert.deepEqual(strokes.find(r=>r.ink==='#65ca64'&&r.dash.length),dashFill);
        }
        assert.equal(JSON.stringify(speeds),before);
    }
});
