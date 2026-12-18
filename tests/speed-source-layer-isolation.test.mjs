import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import maplibre from 'maplibre-gl';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';
import {buildQProposal} from '../nyc-q-corridor.ts';
import {normalizeLayout,loadDraft,saveDraft} from '../scenario-storage.ts';
import {prepareTrackAlignment} from '../track-blueprint.ts';
import {SERVICE_SPEED} from '../service-fleet.ts';
import {trackSpeedColor,TRACK_SPEED_BANDS,DRAFT_EDIT_SPEED_DOT} from '../track-speed-style.ts';
import {TRACK_ELEVATION_BANDS} from '../track-elevation.ts';
import {pickLayerFocus} from '../layers-focus.ts';

const read=n=>readFileSync(new URL('../'+n,import.meta.url),'utf8');
const app=read('index.tsx'),simple=read('schematic-map.ts');
const part=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const compile=s=>ts.transpile(s,{target:ts.ScriptTarget.ES2022});
const code=compile([
    'let tracksToggle,stationsToggle,trainsToggle,depthToggle,speedToggle,demandToggle,buildingsToggle;',
    part(app,'function updateDataSource(','function clearTrainsFromCurrentServiceSnapshot('),
    part(app,'function updateRidershipVisibility(){','function addPlaybackControls('),
    part(app,'    function createToggle(', '    attachNetworkPrint(rightPanel'),
    part(app,'function showPanel(', 'function selectStationForInspection('),
    part(app,'    let layerOpener:HTMLButtonElement','    layersTrigger.addEventListener(TOGGLE_LAYERS'),
    app.split('\n').find(line=>line.includes("closeLayers.onclick=()=>dismissLayer(true);")),
    'globalThis.probe={ready:()=>handleLayerToggle(),refresh:()=>refreshTrackSpeeds()};',
].join('\n'));
const sourceCode=compile('globalThis.SimpleSources=class{sources=new Map();draw(){}rebuildHeadings(){}'+part(simple,'    addSource(id:string','    addLayer(')+'}');
const qPack=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-brooklyn-broadway-brooklyn.json.gz',import.meta.url))));
const empty=()=>({type:'FeatureCollection',features:[]});
const digest=s=>createHash('sha256').update(s).digest('hex');

function restored(city,dense=false){
    const nyc=city==='new-york',start=nyc?nycCorridorLayout():blueCorridorLayout(),
        six=nyc?nycSixLayout(7,2):{lines:[],stations:[]},q=nyc?buildQProposal(qPack,17,3).layout:{lines:[],stations:[]};
    const stations=[...start.stations,...six.stations,...q.stations],lines=[...start.lines,...six.lines,...q.lines];
    const handles=nyc?[[-74.003,40.713],[-73.991,40.701],[-73.988,40.702]]:[[100.49,13.744],[100.505,13.744],[100.505,13.747067]];
    const alignment=prepareTrackAlignment(handles,{pinnedStationAnchors:stations.map(s=>s.geometry.coordinates)});
    assert.ok(alignment.curves.length&&!alignment.problems.length);
    lines.push({type:'Feature',id:10,geometry:{type:'LineString',coordinates:alignment.coordinates},properties:{id:10,color:'#12567a',
        speedZones:alignment.curves.map(q=>({fromIndex:q.fromIndex,toIndex:q.toIndex,speedKph:q.speedKph}))}});
    if(dense){
        const templates=lines.slice();
        for(let i=0;i<165;i++){
            const f=templates[i%templates.length],id=99+i;
            lines.push({...f,id,properties:{...f.properties,id},geometry:{type:'LineString',
                coordinates:f.geometry.coordinates.map(p=>[p[0]+.00031*(1+i%15),p[1]+.00048*(1+Math.floor(i/15))])}});
        }
    }
    const memory=new Map();
    saveDraft({setItem:(k,v)=>memory.set(k,v)},normalizeLayout({lines,stations}),{simTime:25200,budget:5e9},77);
    return {layout:loadDraft({getItem:k=>memory.get(k)??null}).layout,savedBytes:Buffer.byteLength([...memory.values()][0])};
}

function scene(city,layout,nativeKernel){
    const items=new Map(),writes=[],layers=new Map(),paints=new Map(),cues=[],noop=()=>{};
    let current,serial=0,active;
    class Item{attrs={};checked=false;children=[];isConnected=true;
        focus(){active=this;}
        appendChild(x){this.children.push(x);if(x.id)items.set(x.id,x);}
        setAttribute(k,v){this.attrs[k]=String(v);}
        getAttribute(k){return this.attrs[k]??null;}
        removeAttribute(k){delete this.attrs[k];}
    }
    const mock={};vm.runInNewContext(sourceCode,mock);
    function replace(){
        const owner=++serial;
        const record=raw=>{writes.push({owner,hash:digest(raw),bytes:Buffer.byteLength(raw),segments:JSON.parse(raw).features.length});};
        if(nativeKernel){
            const source=new maplibre.GeoJSONSource('lines-speed',{data:empty()},{getActor:()=>({sendAsync(message){
                record(message.data.data);return Promise.resolve({});
            }})},null);
            current={source,read:()=>source._data};
        }else{
            const renderer=new mock.SimpleSources();
            renderer.addSource('lines-speed',{data:empty()});
            const source=renderer.getSource('lines-speed'),set=source.setData.bind(source);
            source.setData=d=>{record(JSON.stringify(d));set(d);};
            current={source,read:()=>source.data};
        }
    }
    replace();
    const rightPanel=new Item(),layersTrigger=new Item(),closeLayers=new Item(),flags=new Set();
    rightPanel.inert=true;
    rightPanel.classList={contains:k=>flags.has(k),add:k=>flags.add(k),remove:k=>flags.delete(k)};
    rightPanel.querySelectorAll=()=>[closeLayers,...items.values()].filter(x=>x!==items.get('layer-track-overlay-note'));
    const width=nativeKernel?320:390;
    const ctx={SchematicMap:mock.SimpleSources,trains:empty(),NYC_MODE:city==='new-york',mode:'place-station',lines:{features:layout.lines},SERVICE_SPEED,trackSpeedColor,TRACK_SPEED_BANDS,DRAFT_EDIT_SPEED_DOT,TRACK_ELEVATION_BANDS,
        panelOpen:true,leftPanelMode:'route-details',selectedLineId:1,mapRidership:true,cohortOverlayActive:false,routeDetailsPanel:null,
        rightPanel,layersTrigger,closeLayers,pickLayerFocus,visibleLayerControl:el=>el.isConnected&&!el.hidden,
        matchMedia:q=>({matches:q==='(max-width:700px)'&&width<=700}),constructionBtn:null,closeMapLayers:null,
        leftPanelContainer:new Item(),uiContainer:{dataset:{panel:'open'},querySelector:()=>null},
        updateDraftOptionsToggle:noop,watchInspector:noop,trackLegend:new Item(),document:{createElement:()=>new Item()},
        escapeHtml:s=>String(s).replaceAll('<','&lt;'),
        clearTrackAnchorCue:()=>cues.push('cue'),refreshStopLayerHint:()=>cues.push('stop hint'),
        map:Object.assign(nativeKernel?{}:new mock.SimpleSources(),{getSource:id=>id==='lines-speed'?current.source:undefined,getLayer:id=>({id,layout:layers.get(id)}),
            setLayoutProperty(id,k,v){layers.set(id,{[k]:v});},setPaintProperty(id,k,v){paints.set(id+':'+k,v);}})};
    vm.runInNewContext(code,ctx);
    return {ctx,writes,layers,paints,cues,read:()=>JSON.stringify(current.read()),replace,
        openLayers(){layersTrigger.focus();layersTrigger.onclick();assert.equal(active,closeLayers);assert.equal(rightPanel.inert,false);},
        closeLayers(){closeLayers.onclick();assert.equal(active,layersTrigger);assert.equal(rightPanel.inert,true);},
        toggle(id,checked){
            const node=items.get('layer-'+id);assert.ok(node);
            node.checked=checked;node.onchange({type:'change',target:node,currentTarget:node});
        }};
}

for(const city of ['bangkok','new-york'])for(const nativeKernel of [false,true]){
    test(city+' '+(nativeKernel?'MapLibre actor':'Simple source')+' skips only the four unrelated Track speeds payloads',()=>{
        for(const dense of [false,true]){
            const {layout,savedBytes}=restored(city,dense),original=JSON.stringify(layout),f=scene(city,layout,nativeKernel);
            assert.ok(!dense||savedBytes>300_000&&savedBytes<2_000_000);
            f.toggle('track-speeds',true);assert.equal(f.writes.length,1);
            const payload=f.read(),first=f.writes[0],legend=f.ctx.trackLegend.innerHTML;
            assert.ok(first.segments>layout.lines.length);
            assert.ok(dense?first.bytes>300_000:first.bytes>3000);
            for(const [label,layer] of [['stations','stations-points'],['trains','trains-layer'],['demand','demand-bubbles'],['mapped-buildings','mapped-buildings']]){
                for(const shown of [false,true]){
                    f.toggle(label,shown);
                    assert.equal(f.layers.get(layer).visibility,shown?'visible':'none');
                    assert.equal(f.layers.get('lines-speed').visibility,'visible');
                    assert.equal(f.ctx.trackLegend.innerHTML,legend);
                    assert.equal(f.read(),payload);assert.equal(f.writes.length,1);
                }
            }
            assert.deepEqual(f.cues,['stop hint','cue','stop hint']);
            assert.equal(f.ctx.selectedLineId,1);assert.equal(JSON.stringify(layout),original);
            f.replace();assert.equal(f.read(),JSON.stringify(empty()));
            f.ctx.probe.ready();
            assert.deepEqual(f.writes[1],{...first,owner:2});assert.equal(f.read(),payload);

            const line=layout.lines[0],firstPoint=line.geometry.coordinates[0];
            const next={...line,geometry:{...line.geometry,coordinates:[[firstPoint[0]+.0001,firstPoint[1]],...line.geometry.coordinates.slice(1)]}};
            f.ctx.lines.features=[next,...layout.lines.slice(1)];
            f.ctx.probe.refresh();assert.equal(f.writes.length,3);assert.notEqual(f.read(),payload);

            f.toggle('tracks',false);assert.equal(f.layers.get('lines-speed').visibility,'none');assert.equal(f.writes.length,4);
            const note=f.ctx.rightPanel.children.find(item=>item.id==='layer-track-overlay-note');
            assert.equal(note.hidden,false);
            f.openLayers();
            assert.equal(f.ctx.panelOpen,false,'real compact opener hides the existing inspector at 320/390');
            assert.equal(f.ctx.uiContainer.dataset.panel,'map');
            const latentPayload=f.read();
            // Changing unrelated controls while the preferred overlay is latent must still skip its source.
            for(const control of ['stations','trains','demand','mapped-buildings']){
                f.toggle(control,false);f.toggle(control,true);
                assert.equal(note.hidden,false);assert.equal(f.layers.get('lines-speed').visibility,'none');
                assert.equal(f.writes.length,4);assert.equal(f.read(),latentPayload);
            }
            f.closeLayers();assert.equal(note.hidden,false,'closing Layers does not toggle its preference');
            f.openLayers();assert.equal(note.hidden,false);
            f.toggle('tracks',true);assert.equal(f.layers.get('lines-speed').visibility,'visible');assert.equal(f.writes.length,5);
            assert.equal(note.hidden,true);
            f.toggle('track-elevations',true);assert.equal(f.layers.get('lines-depth').visibility,'visible');assert.equal(f.writes.length,5);
            f.toggle('track-speeds',true);assert.equal(f.layers.get('lines-speed').visibility,'visible');assert.equal(f.writes.length,6);
        }
    });
}
