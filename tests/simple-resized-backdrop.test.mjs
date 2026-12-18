import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {gunzipSync} from 'node:zlib';
import ts from 'typescript';
import {CityCamera} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {visibleAtlasRoads} from '../atlas-road-culling.ts';
import {decodeNycBuildings} from '../nyc-building-geometry.ts';

const read=file=>readFileSync(new URL('../'+file,import.meta.url));
const packed=file=>JSON.parse(gunzipSync(read(file)));
const simple=read('schematic-map.ts').toString();
const from=(a,b)=>{const i=simple.indexOf(a),j=simple.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return simple.slice(i,j);};
const source=file=>read(file).toString().replace(/^import .*?\n/,'').replace(/^export /gm,'');
const compile=Function('CityCamera','clamp','performance','window','darkAtlas','ACTIVE_CITY','CITY','visibleAtlasRoads',
    ts.transpile([
        source('city-motion.ts'),source('city-volumes.ts'),
        'class SchematicMap{draw(){this.queued=true;} getLayer(){return undefined;}',
        from('    private moving(){','    private observer'),
        from('    private relative(','    private emit('),
        from('    private syncCamera(){','    getBounds(){'),
        from('    resize(){','    setSceneView('),
        from('    setCityBuildings(data:','    setCityBuildingsVisible('),
        from('    private drawCityVolumes(','    focusJourney()'),
        from('    private paintAtlas(','    private paintBuildings('),
        'mount(){',from("        this.canvas.addEventListener('wheel'","        this.canvas.addEventListener('pointerdown'"),'}};',
        'return [SchematicMap,CityVolumes];',
    ].join('\n'),{target:ts.ScriptTarget.ES2022}));
const noop=()=>{},clamp=(v,a,b)=>Math.min(Math.max(v,a),b);
const cityCases=[
    ['bangkok','assets/bangkok-atlas.json.gz',[100.5099045,13.7422014],
        [[100.5181,13.73473],[100.49611,13.74731],[100.51738,13.73868],[100.4974,13.7453]]],
    ['new-york','assets/cities/NYC/nyc-overview.json.gz',[-73.981628,40.730953],
        [[-73.97319,40.73906],[-73.99326,40.72959],[-73.97192,40.72651],[-73.97164,40.72871]]],
];

function fixture(city,atlas,center,w,h,pitch,bearing){
    let now=1000,next=0;
    const CITY=CITY_PROFILES[city],timers=new Map(),scale=22000;
    const [MapCanvas,Volumes]=compile(CityCamera,clamp,{now:()=>now},{
        setTimeout(fn,delay){timers.set(++next,{fn,delay});return next;},clearTimeout(id){timers.delete(id);},
    },()=>false,city,CITY,visibleAtlasRoads);
    function buffer(){
        let count=0,matched=false,watch=null;
        const track=(x,y)=>{count++;if(watch?.x===x&&watch?.y===y)matched=true;};
        const context={setTransform:noop,moveTo:track,lineTo:track,beginPath:noop,closePath:noop,stroke:noop,fill:noop};
        return {count:()=>count,matched:()=>matched,watch(p){watch=p;matched=false;},
            image:{kind:'',width:0,height:0,getContext:()=>context}};
    }
    const ground=buffer(),roof=buffer();
    ground.image.kind='atlas';roof.image.kind='buildings';
    const canvas={clientWidth:w,clientHeight:h,
        getBoundingClientRect:()=>({left:11,top:13,width:canvas.clientWidth,height:canvas.clientHeight}),
        addEventListener(key,fn){assert.equal(key,'wheel');this.wheel=fn;}};
    const map=Object.assign(new MapCanvas(),{atlas,center,scale,pitch,bearing,scaleMin:1700,scaleMax:370000,
        atlasLayer:ground.image,volumeLayer:roof.image,atlasCamera:new CityCamera(),volumeCamera:new CityCamera(),
        cityVolumes:new Volumes(),cityVolumeVisibility:true,camera:new CityCamera(),atlasKey:'',volumeKey:'',
        motionTimer:0,motionUntil:0,canvas,host:{dataset:{}}});
    if(city==='new-york'){
        const decoded=decodeNycBuildings(packed('assets/cities/NYC/nyc-building-union-square.json.gz'),
            [center[0]-.012,center[1]-.009,center[0]+.012,center[1]+.009]);
        assert.ok(decoded.features.length>100);
        map.setCityBuildings(decoded);
    }
    map.mount();map.resize();
    return {
        map,timers,ground,roof,
        wheel(deltaY){
            let prevented=false;
            canvas.wheel({deltaY,deltaMode:0,clientX:canvas.clientWidth/2+11,clientY:canvas.clientHeight/2+13,
                preventDefault(){prevented=true;}});
            assert.ok(prevented);
        },
        resize(w,h){canvas.clientWidth=w;canvas.clientHeight=h;map.resize();},
        draw(dpr=2){
            assert.ok(map.queued);map.queued=false;
            const frames=[],target={drawImage(image,...args){frames.push([image.kind,...args]);},
                save:noop,restore:noop,beginPath:noop,moveTo:noop,lineTo:noop,closePath:noop,clip:noop,transform:noop};
            map.paintAtlas(target,canvas.clientWidth,canvas.clientHeight,dpr);
            map.drawCityVolumes(target,canvas.clientWidth,canvas.clientHeight,dpr,false);
            return frames;
        },
        settle(){
            now+=121;assert.equal(timers.size,1);
            const [[id,{fn,delay}]]=timers;assert.equal(delay,121);timers.delete(id);fn();
        },
    };
}
for(const [city,pack,center,witnesses] of cityCases){
    test(city+' responsive redraw uses the current viewport for '+(city==='new-york'?'packed roads and surveyed buildings':'packed streets')+' during a wheel gesture',()=>{
        const atlas=packed(pack),origin=atlas.meta?.originE5??[10045000,1370000];
        const dims=[[390,740,667,390],[667,390,359,288]];
        for(const [i,[w0,h0,w,h]] of dims.entries())for(const [j,[pitch,bearing]] of [[0,0],[37,-31]].entries()){
            const expected=witnesses[i*2+j],f=fixture(city,atlas,center,w0,h0,pitch,bearing),{map}=f;
            assert.ok(atlas.road.some(path=>path.some(([x,y])=>(origin[0]+x)/1e5===expected[0]&&(origin[1]+y)/1e5===expected[1])));
            const old=f.draw(),before=f.ground.count(),buildings=f.roof.count(),oldShown=map.project(expected);
            assert.ok(before>0);
            assert.equal(old.length,city==='new-york'?2:1);
            if(city==='new-york')assert.ok(buildings>0&&Number(map.host.dataset.visibleFootprints)>0);
            f.wheel(2);f.resize(w,h);const live=map.project(expected),state=[...map.center,map.scale,map.pitch,map.bearing];
            const oldStretch={x:oldShown.x*w/w0,y:oldShown.y*h/h0};
            assert.ok(Math.hypot(live.x-oldStretch.x,live.y-oldStretch.y)>70);
            f.ground.watch(live);
            const draw=f.draw();
            assert.deepEqual(draw,old.map(([kind])=>[kind,0,0,w,h]));
            assert.ok(f.ground.count()>before&&f.ground.matched(),'first exact resized paint includes the real road at its current projected point');
            assert.deepEqual([map.atlasCamera.cx,map.atlasCamera.cy],[w/2,h/2]);
            if(city==='new-york'){
                assert.ok(f.roof.count()>buildings,'the existing surveyed volume backing follows the same guard');
                assert.deepEqual([map.volumeCamera.cx,map.volumeCamera.cy],[w/2,h/2]);
            }
            assert.deepEqual([map.atlasLayer.width,map.atlasLayer.height],[w*2,h*2]);
            assert.deepEqual([...map.center,map.scale,map.pitch,map.bearing],state,'redraw does not write the view');
            const counts=[f.ground.count(),f.roof.count()];
            f.settle();
            assert.deepEqual(f.draw(),draw);
            assert.deepEqual([f.ground.count(),f.roof.count()],counts,'the one existing timer sees the now-current cached backing');
            assert.equal(map.motionUntil,0);
        }
    });
}
test('same CSS viewport retains affine, mesh and DPR-only settled behavior',()=>{
    const [city,pack,center]=cityCases[0],f=fixture(city,packed(pack),center,390,740,37,-31);
    f.draw();const original=f.ground.count();
    f.wheel(2);assert.equal(f.draw(1).length,1);
    assert.equal(f.ground.count(),original);
    assert.equal(f.map.atlasLayer.width,780,'DPR alone does not invalidate the existing in-motion behavior');
    f.wheel(30);assert.equal(f.draw(1).length,12);
    assert.equal(f.ground.count(),original);
    f.settle();assert.equal(f.draw(1).length,1);
    assert.ok(f.ground.count()>original);
    assert.equal(f.map.atlasLayer.width,390);
});
