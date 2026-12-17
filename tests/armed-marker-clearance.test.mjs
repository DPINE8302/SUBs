import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {CityCamera} from '../city-camera.ts';
import {prepareTrackAlignment,reviewTrackBlueprint} from '../track-blueprint.ts';
import {createWaterSurvey} from '../water-survey.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import * as speed from '../track-speed-style.ts';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const app=read('index.tsx'),simple=read('schematic-map.ts');
function part(source,from,to){
    const a=source.indexOf(from),b=source.indexOf(to,a+from.length);
    assert.ok(a>=0&&b>a,from);
    return source.slice(a,b);
}
const sources=part(app,'function paintDraftOverlays(','function updateCostDisplay(');
const layout=part(simple,'        const annotationRects:number[][]=[];', '        for(const l of this.layers){');
const drafts=part(simple,"                if(l.id==='blueprint-speed-dots'", "                if(l.id==='starter-preview-rail')");
assert.ok(app.indexOf("map.addLayer({id:'blueprint-speed-dots'")<app.indexOf("map.addLayer({id:'blueprint-armed-handle'"));
const drawingLinePoints=[[100.4868,13.742],[100.492,13.7449],[100.4974,13.7449],[100.5006,13.7502]];
const alignment=prepareTrackAlignment(drawingLinePoints,{pinnedStationAnchors:blueCorridorLayout().stations.map(x=>x.geometry.coordinates)});
const water=createWaterSurvey(JSON.parse(read('assets/cities/BKK/water.json')))(alignment.coordinates);
const quote=reviewTrackBlueprint(alignment,{method:'tbm',elevation:-12,tracks:'parallel'},'unavailable',water,5e9);
const camera=new CityCamera();camera.update([100.4947,13.7455],58000,.97,0,0,390,740);
const point=(x,y,label)=>({geometry:{type:'Point',coordinates:[x,y]},properties:label?{label,speed:80,modeledColor:'#2ab859'}:{}});
const data=arm=>{
    const state=new Map(),ctx={...speed,drawingLinePoints,moveDraftHandle:arm,mode:'draw-track',seekAlignment:()=>alignment,
        updateDataSource:(k,v)=>state.set(k,v.features),quote};
    vm.runInNewContext(ts.transpile(sources+'paintDraftOverlays(quote);',{target:ts.ScriptTarget.ES2022}),ctx);
    return state;
};
const painted=ts.transpile("function render(layers,occupied){"+layout+
    "ordinaryRects.push(...occupied);if(armedAt)annotationRects.push(...occupied);"+
    "for(const l of layers) for(const f of this.features(l)){const prop=f.properties??{};"+drafts+"}}",
    {target:ts.ScriptTarget.ES2022});
function paint(markers,dots,{project=xy=>({x:xy[0],y:xy[1]}),w=390,h=740,occupied=[]}={}){
    const layers=[{id:'blueprint-speed-dots',values:dots},{id:'blueprint-armed-handle',values:markers}];
    const ops=[],ctx={
        beginPath(){this.shape=null;},save(){},restore(){},arc(x,y,r){this.shape={kind:'arc',x,y,r};},
        roundRect(left,top,width,height){this.shape={kind:'chip',left,top,right:left+width,bottom:top+height};},
        rect(left,top,width,height){ops.push({kind:'clipRect',left,top,width,height});},
        clip(rule){ops.push({kind:'clip',rule});},measureText(text){return {width:text.length*5.75};},
        fill(){ops.push({...this.shape,color:this.fillStyle});},
        fillText(text,x,y){ops.push({kind:'text',text,x,y});},
        stroke(){ops.push({...this.shape,kind:'stroke',color:this.strokeStyle});},
    };
    const context={ctx,w,h,night:true,DRAFT_SPEED_DOT_OUTLINE:speed.DRAFT_SPEED_DOT_OUTLINE};
    vm.runInNewContext(painted,context);
    context.render.call({project,features:l=>l.values,getLayer:id=>id==='lines-speed'?
        {layout:{visibility:'visible'}}:layers.find(l=>l.id===id)},layers,occupied);
    return {text:ops.filter(o=>o.kind==='text'),chips:ops.filter(o=>o.kind==='chip'),marker:ops.find(o=>o.kind==='arc'&&o.r===7),ops};
}

test('actual Bangkok curves: collision moves only the colliding speed chip, keeping the exact control and text',()=>{
    const stock=data(-1),armed2=data(1),armed3=data(2);
    const run=m=>paint(m.get('blueprint-armed-handle'),m.get('blueprint-speeds'),{project:xy=>camera.project(xy)});
    assert.equal(Math.round(quote.quote.total),53409246);
    for(const key of ['drawing-line','blueprint-conflicts','blueprint-speeds']){
        assert.equal(JSON.stringify(stock.get(key)),JSON.stringify(armed2.get(key)));
        assert.equal(JSON.stringify(stock.get(key)),JSON.stringify(armed3.get(key)));
    }
    const before=run(stock),second=run(armed2),third=run(armed3);
    assert.equal(before.text.length,2);
    assert.deepEqual(third.text,before.text);
    assert.deepEqual(second.text[1],before.text[1]);
    assert.equal(second.text[0].text,'≈80 km/h');
    assert.equal(second.text[0].x,before.text[0].x);
    assert.ok(Math.hypot(before.text[0].x-second.marker.x,before.text[0].y-second.marker.y)<7);
    assert.ok(second.marker.y-8-second.chips[0].bottom>=2.99);
    assert.ok(second.chips[0].top>=1&&second.chips[0].left>=1);
    assert.deepEqual({x:second.marker.x,y:second.marker.y},camera.project(drawingLinePoints[1]));
    assert.deepEqual({x:third.marker.x,y:third.marker.y},camera.project(drawingLinePoints[2]));
    assert.ok(!second.ops.some(o=>o.kind==='clip'));
});

test('near a viewport edge, a colliding speed chip stays in bounds without taking its neighbor',()=>{
    const result=paint([point(150,16)],[point(150,29,'≈80 km/h'),point(197,51,'≈25 km/h')],{w:320,h:320});
    assert.equal(result.text.length,2);
    assert.deepEqual(result.text[1],{kind:'text',text:'≈25 km/h',x:197,y:38.3});
    assert.ok(result.chips[0].right+3<result.chips[1].left||result.chips[0].left-3>result.chips[1].right);
    assert.ok(result.chips[0].top>=1&&result.chips[0].left>=1&&result.chips[0].right<=319);
    assert.deepEqual({x:result.marker.x,y:result.marker.y},{x:150,y:16});
});

test('when nearby layout has no slot, modeled text is kept and the marker cannot paint over it',()=>{
    const result=paint([point(42,16)],[point(42,29,'≈80 km/h')],
        {w:320,h:300,occupied:[[16,30,66,46],[76,5,135,27]]});
    assert.deepEqual(result.text,[{kind:'text',text:'≈80 km/h',x:42,y:16.3}]);
    const clip=result.ops.findIndex(o=>o.kind==='clip');
    assert.ok(clip>=0&&clip<result.ops.indexOf(result.marker));
    assert.equal(result.ops[clip].rule,'evenodd');
    const chip=result.chips[0];
    assert.deepEqual(result.ops[clip-1],{kind:'clipRect',left:chip.left,top:chip.top,width:chip.right-chip.left,height:chip.bottom-chip.top});
});
