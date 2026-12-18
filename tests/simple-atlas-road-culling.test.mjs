import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {gunzipSync} from 'node:zlib';
import ts from 'typescript';
import {CityCamera,fitGroundPoints} from '../city-camera.ts';
import {CITY_PROFILES} from '../city-profile.ts';
import {visibleAtlasRoads} from '../atlas-road-culling.ts';

const read=file=>readFileSync(new URL('../'+file,import.meta.url));
const json=file=>JSON.parse(read(file));
const packed=file=>JSON.parse(gunzipSync(read(file)));
const source=read('schematic-map.ts').toString();
const renderer=source.slice(source.indexOf('    private paintAtlas('),source.indexOf('    private paintBuildings('));
const palette=source.match(/^    private paletteChanged=.*$/m)[0];
const motion=read('city-motion.ts').toString().replace(/^import .*?\n/,'').replace('export function','function');
const compile=Function('ACTIVE_CITY','darkAtlas','atlasInk','performance','visibleAtlasRoads',ts.transpile(
    motion+'\nreturn class {\n'+palette+'\ndraw(){this.draws++;}\n'+renderer+'}',{target:ts.ScriptTarget.ES2022}));
const noop=()=>{};
const pairs=[
    {city:'bangkok',file:'assets/bangkok-atlas.json.gz',
        route:'assets/bangkok-blue-corridor.json', stop:[100.5099045,13.7422014],total:137658},
    {city:'new-york',file:'assets/cities/NYC/nyc-overview.json.gz',
        route:'assets/cities/NYC/nyc-l-14st-bedford.json',stop:[-73.981628,40.730953],total:91872}
];
const layoutAssets={
    bangkok:{corridor:packed('assets/bangkok-arl-context.json.gz')},
    'new-york':{parks:packed('assets/cities/NYC/nyc-parkland.json.gz')},
};
function painter(city,atlas,cull,extra={}){
    let groups=[],transforms=[],blits=[],projections=0,now=0,night=false,group;
    const C=compile(city,()=>night,{canal:'#408090'},{now:()=>now},cull?visibleAtlasRoads:p=>p);
    const ctx={
        setTransform(...v){transforms.push(v);},
        beginPath(){group={paths:[],closes:0};},
        moveTo(x,y){group.paths.push([[x,y]]);},
        lineTo(x,y){group.paths.at(-1).push([x,y]);},
        closePath(){group.closes++;},
        fill(rule){groups.push({...group,kind:'fill',color:this.fillStyle,rule});},
        stroke(){groups.push({...group,kind:'stroke',color:this.strokeStyle,width:this.lineWidth,
            join:this.lineJoin,cap:this.lineCap});},
    };
    const target={drawImage(_canvas,...args){blits.push(args);},save:noop,restore:noop,beginPath:noop,
        moveTo:noop,lineTo:noop,closePath:noop,clip:noop,transform(...v){blits.push(v);}};
    const map=Object.assign(new C(),{atlas,atlasKey:'',atlasLayer:{width:0,height:0,getContext:()=>ctx},
        atlasCamera:new CityCamera(),camera:new CityCamera(),motionUntil:0,draws:0,...extra,
        project(p){projections++;return this.camera.project(p);}});
    return {
        map,clock(t){now=t;},mode(value){night=value;map.paletteChanged();},
        draw(w,h,dpr,center,scale,pitch,bearing){
            groups=[];transforms=[];blits=[];projections=0;
            map.camera.update(center,scale,CITY_PROFILES[city].longitudeScale,pitch,bearing,w,h);
            Object.assign(map,{center,scale,pitch,bearing});
            map.paintAtlas(target,w,h,dpr);
            return {groups,blits,projections,transforms,res:[map.atlasLayer.width,map.atlasLayer.height]};
        },
    };
}
// Independent line/rectangle clipping: checks every removed subpath, including the
// chords with BOTH endpoints outside, not just point visibility or a bounding box.
function clipped(a,b,[left,top,right,bottom]){
    const x=b[0]-a[0],y=b[1]-a[1];let lo=0,hi=1;
    for(const [p,q] of [[-x,a[0]-left],[x,right-a[0]],[-y,a[1]-top],[y,bottom-a[1]]]){
        if(p===0){if(q<0)return false;continue;}
        if(p<0)lo=Math.max(lo,q/p);else hi=Math.min(hi,q/p);
        if(lo>hi)return false;
    }
    return true;
}
const samePath=(a,b)=>a&&a.length===b.length&&b.every(([x,y],i)=>Object.is(x,a[i][0])&&Object.is(y,a[i][1]));
const roadWidths=new Set([.76,.91,1.85]);
function equalVisible(before,after,w,h,dpr,corridor){
    assert.equal(after.groups.length,before.groups.length);
    assert.deepEqual(after.transforms,before.transforms);
    assert.deepEqual(after.res,before.res);
    assert.deepEqual(after.blits,before.blits);
    const margin=2,rect=[-margin,-margin,Math.round(w*dpr)/dpr+margin,Math.round(h*dpr)/dpr+margin];
    let thirdPartyStrokes=corridor?3:0,crossings=0,omitted=0;
    for(const [i,{paths:old,...state}] of before.groups.entries()){
        const {paths:next,...now}=after.groups[i];
        assert.deepEqual(now,state);
        if(state.kind==='fill'||thirdPartyStrokes||!roadWidths.has(state.width)){
            if(state.kind==='stroke'&&thirdPartyStrokes)thirdPartyStrokes--;
            assert.deepEqual(next,old,'no change to water, parks or separate airport context');
            continue;
        }
        let j=0;
        for(const points of old){
            if(samePath(next[j],points)){
                const out=([x,y])=>x<0||x>w||y<0||y>h;
                if(points.some((p,k)=>k&&out(p)&&out(points[k-1])&&clipped(points[k-1],p,[0,0,w,h])))crossings++;
                j++;continue;
            }
            omitted++;
            assert.ok(points.every((p,k)=>!clipped(points[Math.max(0,k-1)],p,rect)),
                'no offscreen optimization may drop a painted road segment near the backing store');
        }
        assert.equal(j,next.length,'retained whole subpaths (including every projected vertex) match in original order');
    }
    return {omitted,crossings};
}
for(const {city,file,route,stop,total} of pairs){
    test(city+' packed roads conserve exact visible commands at Home, Service Fit, tilted maximum zoom and broad view',()=>{
        const data=packed(file),cfg=CITY_PROFILES[city],path=json(route).track;
        const fixtures=[
            [390,740,2,cfg.center,cfg.scale,0,0,true],
            [667,390,2,cfg.center,cfg.scale,29,17,true],
            [390,740,2,stop,64000,29,17,true],
            [320,440,1,stop,370000,59,178,true],
            [327,639,1.27,stop,64000,53,105,true],
            [1120,680,1,cfg.center,3800,0,0,false],
            [1120,680,1,cfg.center,1700,59,-138,false],
        ];
        for(const [w,h,bearing,pitch] of [[390,740,0,0],[667,390,-36,42]]){
            const c=new CityCamera();
            c.update(cfg.center,cfg.scale,cfg.longitudeScale,pitch,bearing,w,h);
            const v=fitGroundPoints(c,path,{left:28,right:w-55,top:63,bottom:h-(w===390?360:58)},1700,370000);
            assert.ok(v);fixtures.push([w,h,2,v.center,v.zoomScale,pitch,bearing,true]);
        }
        const a=painter(city,data,false),b=painter(city,data,true);
        for(const [idx,[w,h,dpr,center,scale,pitch,bearing,reduced]] of fixtures.entries()){
            a.mode(idx%2);b.mode(idx%2);
            const args=[w,h,dpr,center,scale,pitch,bearing],old=a.draw(...args),next=b.draw(...args);
            const check=equalVisible(old,next,w,h,dpr,false);
            if(scale>3300)assert.equal(old.projections,total);
            if(reduced){
                assert.ok(next.projections<old.projections*.74,[city,w,scale,next.projections,old.projections].join(' '));
                assert.ok(check.omitted>0);
            }else{
                assert.equal(check.omitted,0);
                assert.equal(next.projections,old.projections);
            }
            if(idx===3)assert.ok(check.crossings>0,'real packed roads with both end vertices offscreen remain visible');
        }
        // Separate survey/context layers also produce exactly the same paths, even when
        // the shared base pack drops many roads here.
        const args=fixtures[2].slice(0,7),extra=layoutAssets[city];
        equalVisible(painter(city,data,false,extra).draw(...args),painter(city,data,true,extra).draw(...args),
            ...args.slice(0,3),!!extra.corridor);
    });
    test(city+' atlas cache, affine and mesh reprojection retain the settled canvas and road filtering only reruns on redraw',()=>{
        const cfg=CITY_PROFILES[city],data=packed(file),a=painter(city,data,false),b=painter(city,data,true);
        const w=390,h=740,dpr=1.67,s=64000,initial=[w,h,dpr,stop,s,29,17];
        for(const subject of [a,b]){
            assert.ok(subject.draw(...initial).projections);
            assert.equal(subject.draw(...initial).projections,0);
            subject.map.motionUntil=120;
        }
        const [x,y]=stop;
        for(const [delta,images] of [[4,1],[30,12]]){
            const args=[w,h,dpr,[x+delta/s,y],s,29,17];
            const orig=a.draw(...args),next=b.draw(...args);
            assert.equal(orig.projections,0);assert.equal(next.projections,0);
            assert.deepEqual(next,orig);
            assert.equal(next.blits.filter(call=>call.length===4).length,images);
        }
        const redraw=[w,h,dpr,[x+30/s,y],s,29,17];
        for(const subject of [a,b])subject.clock(121);
        assert.ok(equalVisible(a.draw(...redraw),b.draw(...redraw),w,h,dpr,false).omitted);
        assert.equal(b.draw(...redraw).projections,0);
        for(const subject of [a,b])subject.mode(true);
        const nightA=a.draw(...redraw),nightB=b.draw(...redraw);
        assert.ok(equalVisible(nightA,nightB,w,h,dpr,false).omitted);
        assert.ok(nightB.groups.some(g=>g.color==='#343740'));
        assert.equal(b.map.draws,1);
        const resize=[391,741,1.13,...redraw.slice(3)];
        equalVisible(a.draw(...resize),b.draw(...resize),...resize.slice(0,3),false);
        assert.equal(b.draw(...resize).projections,0);
    });
}

test('round stroke margin, extreme denominator, unsupported view and unknown packed coordinate preservation',()=>{
    const c=new CityCamera(),origin=[0,0];
    c.update(origin,100000,1,0,0,320,440);
    const edge=[[161,-20],[161,-50]],outside=[[166,-20],[166,-50]],hidden=[[166,6000],[170,6001]],
        crosses=[[-166,0],[166,0]],unknown=[[630.25,0],[720,20]],blank=[];
    const paths=[edge,unknown,outside,crosses,hidden,blank];
    const kept=visibleAtlasRoads(paths,c,origin,320,440,1.25);
    assert.deepEqual(kept,[edge,unknown,crosses,blank]);
    for(const path of kept)assert.ok(paths.includes(path),'no replacement of actual pack path');
    assert.equal(visibleAtlasRoads(paths,c,origin,320,440,.25),paths,'unusual backing-store density stays unchanged');
    assert.equal(visibleAtlasRoads(paths,c,[NaN,0],320,440,1),paths);
    for(const bearing of [0,91,-155]){
        c.update(origin,370000,1,59,bearing,320,440);
        const projected=hidden.map(([dx,dy])=>c.project([dx/1e5,dy/1e5]));
        assert.ok(projected.every(({x,y})=>!clipped([x,y],[x,y],[-2,-2,322,442])));
        const positive=visibleAtlasRoads(paths,c,origin,320,440,1);
        assert.ok(!positive.includes(hidden), 'far-behind/polyline cannot leak into an unsupported camera approximation');
    }
});
