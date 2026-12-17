import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {Color,createExpression,latest} from '@maplibre/maplibre-gl-style-spec';
import {TRACK_ELEVATION_BANDS,TRACK_ELEVATION_STOPS,UNKNOWN_TRACK_ELEVATION_COLOR,trackElevationColor} from '../track-elevation.ts';
import {TRACK_SPEED_BANDS} from '../track-speed-style.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const simple=readFileSync(new URL('../schematic-map.ts',import.meta.url),'utf8');
const segment=(source,start,end)=>{
    const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
    assert.ok(a>=0&&b>a,start);return source.slice(a,b);
};
const packageColors={TRACK_ELEVATION_BANDS,TRACK_ELEVATION_STOPS,UNKNOWN_TRACK_ELEVATION_COLOR,trackElevationColor,TRACK_SPEED_BANDS};
const layer=segment(app,"id: 'lines-depth'","    map.addLayer({id:'lines-speed'");
const raw=segment(layer,"'line-color':",'\n        },').trim().replace(/^'line-color':/,'').replace(/,$/,'');
const vmStyle=vm.runInNewContext(raw,packageColors);
const compiled=createExpression(JSON.parse(JSON.stringify(vmStyle)),latest.paint_line['line-color']);
assert.equal(compiled.result,'success',JSON.stringify(compiled.errors??[]));
const native=f=>compiled.value.evaluate({zoom:14},{type:'LineString',properties:f.properties}).toString();
const branch=segment(simple,"else if(l.id==='lines-depth'){","else if(l.id==='nyc-interchange')");
const simpleDraw=ts.transpile('function tint(l,f,prop,state,night){if(false){}'+branch+'}',{target:ts.ScriptTarget.ES2022});
function canvas(f,night=false){
    let ribbon;
    const context={...packageColors,ctx:{},frameSamples:undefined,paintCorridor(_target,_camera,coordinates,color,tracks,shared,selected,n){ribbon={coordinates,color,tracks,shared,selected,night:n};}};
    vm.runInNewContext(simpleDraw,context);
    context.tint({id:'lines-depth'},f,f.properties,{selected:true},night);
    return ribbon;
}
const expected=['#9584dc','#db6978','#d5a354','#68ba87','#68bde9'];
const L=nycCorridorLayout().lines[0],blue=blueCorridorLayout().lines[0];
const rgb=value=>Color.parse(value).toString();
const synthetic=elevation=>({...L,properties:{...L.properties,elevation}});

function both(f,color){
    for(const night of [false,true]){
        const ribbon=canvas(f,night);
        assert.equal(ribbon.color,color);
        assert.strictEqual(ribbon.coordinates,f.geometry.coordinates);
        assert.equal(ribbon.selected,true);
        assert.equal(ribbon.night,night);
    }
    assert.equal(native(f),rgb(color));
}

test('existing legend swatches and exact thresholds match the actual Simple ribbon and Street expression',()=>{
    assert.equal(L.properties.elevation,-18);
    both(L,expected[0]);
    for(const [grade,band] of [[-40,0],[-16.01,0],[-16,1],[-8.01,1],[-8,2],[-4,2],[-.01,2],[0,3],[.99,3],[1,4],[12,4],[40,4]])both(synthetic(grade),expected[band]);
    for(const elevation of [undefined,null,'-18',Infinity,-Infinity,NaN])both(synthetic(elevation),UNKNOWN_TRACK_ELEVATION_COLOR);

    const trackLegend={attributes:{},setAttribute(k,v){this.attributes[k]=v;},removeAttribute(k){delete this.attributes[k];}};
    const escapeHtml=vm.runInNewContext(ts.transpile(segment(app,'function escapeHtml(', 'function changeFleet('))+';escapeHtml');
    const context={...packageColors,escapeHtml,trackLegend,speedToggle:{checked:false},depthToggle:{checked:true},tracksToggle:{checked:true}};
    vm.runInNewContext(segment(app,'function renderTrackLegend(){','function handleLayerToggle()')+';renderTrackLegend();',context);
    assert.equal(trackLegend.hidden,false);
    assert.deepEqual([...trackLegend.innerHTML.matchAll(/--ai-category:(#[0-9a-f]{6})/g)].map(m=>m[1]),expected);
    assert.match(trackLegend.innerHTML,/Below −16 m.*−16 to −9 m.*−8 to −1 m.*At ground.*Above ground/);
    assert.match(trackLegend.innerHTML,/<small>Modeled heights\. Zero may be a default\.<\/small>/);
    assert.equal(trackLegend.attributes['aria-describedby'],'track-elevation-description');
    assert.match(trackLegend.innerHTML,/<span id="track-elevation-description" hidden>[^<]+defaults, not measurements\.<\/span>/);
    assert.doesNotMatch(trackLegend.innerHTML,/tabindex/);
    context.speedToggle.checked=true;context.depthToggle.checked=false;context.renderTrackLegend();
    assert.match(trackLegend.innerHTML,/Modeled track limits/);
    assert.equal(trackLegend.attributes['aria-describedby'],undefined);
    context.speedToggle.checked=false;context.depthToggle.checked=true;context.renderTrackLegend();
    context.tracksToggle.checked=false;context.renderTrackLegend();assert.equal(trackLegend.hidden,true);
    assert.equal(trackLegend.attributes['aria-describedby'],undefined);
});

test('bundled Blue horizontal alignment retains its normalized default, without treating it as a surveyed height',()=>{
    assert.ok(blue.geometry.coordinates.every(p=>p.length===2));
    assert.equal(blue.properties.elevation,0);
    both(blue,expected[3]);
    both(synthetic(0),expected[3]); // A real modeled zero and an old default remain indistinguishable.
});
