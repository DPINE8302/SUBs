import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {CITY_PROFILES} from '../city-profile.ts';

const read=n=>readFileSync(new URL('../'+n,import.meta.url),'utf8');
const app=read('index.tsx'),simple=read('schematic-map.ts');
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j);};
const code=ts.transpile([
    'let map,mapGeneration=0,pendingMapView=null,preferredBasemapLoaded=false;',
    'class SchematicMap{paletteChanged=()=>{};',
    // The actual Canvas capability gate, with a lightweight host for positive setup.
    cut(simple,'    constructor(private host: HTMLElement) {','        this.labelLayer=document.createElement'),
    '} on(){} getPitch(){return 0;} }',
    cut(app,'function startSchematic(','async function reloadMap('),
    cut(app,'function showMapUnavailable() {','async function loadPublicBasemap('),
    cut(app,'async function initMap(', 'function initSimulationWorker('),
    'globalThis.qa={initMap,showMapUnavailable,get map(){return map;}};',
].join('\n'),{target:ts.ScriptTarget.ES2022});

function setup(city,{canvas=true}={}){
    const contexts=[],actions=[],windowListeners=new Map();let focus=null;
    class Node{
        constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.dataset={};this.style={};this.inert=false;}
        append(n){n.parent=this;this.children.push(n);}
        remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}
        appendChild(n){this.append(n);}
        setAttribute(k,v){this.attrs[k]=v;}
        querySelector(q){assert.equal(q,'button');return this.btn??=new Node('button');}
        focus(){focus=this;}
        getContext(type){contexts.push(type);return canvas?{}:null;}
    }
    const root=new Node('div'),host=new Node('div'),dock=new Node('nav'),save=new Node('button');
    root.append(dock);root.append(save);focus=save;
    const noop=()=>{};
    const ctx={uiContainer:root,CITY:CITY_PROFILES[city==='New York'?'new-york':'bangkok'],NYC_MODE:city==='New York',RUSH_MODE:false,ARL_MODE:false,mapModeButton:{},isPlaying:false,
        maplibregl:{Map:class{constructor(){actions.push('Street attempt');throw new Error('fixture Street could not open');}}},
        window:{addEventListener:(event,listener)=>windowListeners.set(event,listener)},
        location:{search:'?map=simple',href:'https://fixture.invalid/?map=simple',reload(){actions.push('Reload');}},
        document:{createElement:tag=>new Node(tag),querySelector:q=>q==='#map'?host:null,
            getElementById:id=>id==='map'?host:root.children.find(n=>n.id===id)??null},
        matchMedia:()=>({matches:false}),readMapSetting:()=>null,URLSearchParams,practiceButton:{},demoButton:{},expressDemoButton:{},
        blueCorridorButton:{},syncRendererButton:noop,rememberRendererView:noop,removePracticeSites:noop,removeActiveRenderer:noop,
        initializeLayers(){root.dataset.mapReady='true';actions.push('Simple ready');},
        updateApiBanner:noop,onMapClick:noop,onMapMouseMove:noop,stopNycBuildingViewport:noop,cancelPendingCanvasFocus:noop,
        savedLayout:{route:1,stations:6,budget:5e9},storeLayout(){actions.push('unexpected save');},
    };
    vm.runInNewContext(code,ctx);
    return {ctx,dock,save,root,host,contexts,actions,
        init:ctx.qa.initMap,fail:ctx.qa.showMapUnavailable,
        get focus(){return focus;},none:()=>root.children.find(n=>n.id==='map-unavailable')??null};
}

for(const city of ['Bangkok','New York']){
    test(city+' Simple startup failure accurately describes the built-in map and retains Reload',async()=>{
        for(const streetAttempt of [false,true]){
            const f=setup(city,{canvas:false}),baseline=JSON.stringify(f.ctx.savedLayout);
            await f.init(streetAttempt,streetAttempt?{version:8,sources:{},layers:[]}:undefined);
            const note=f.none();assert.ok(note);
            assert.deepEqual(f.contexts,['2d']);
            assert.match(note.innerHTML,/<h1 id="map-unavailable-title">The built-in map couldn’t start\.<\/h1><p>Reload to try again\.<\/p>/);
            assert.doesNotMatch(note.innerHTML,/WebGL|hardware acceleration/);
            assert.match(note.innerHTML,/<button type="button">Reload map<\/button>/);
            assert.equal(note.attrs['aria-labelledby'],'map-unavailable-title');
            assert.equal(f.root.dataset.mapReady,'false');
            assert.ok(f.dock.inert&&f.save.inert&&!note.inert);
            assert.equal(f.focus,note.querySelector('button'));
            assert.deepEqual(f.actions,streetAttempt?['Street attempt']:[]);
            f.fail();assert.equal(f.none(),note);assert.equal(f.focus,note.btn);
            note.btn.onclick();assert.deepEqual(f.actions,streetAttempt?['Street attempt','Reload']:['Reload']);
            assert.equal(JSON.stringify(f.ctx.savedLayout),baseline);
        }
    });

    test(city+' successful Simple startup or Street-to-Simple fallback shows no failure notice',async()=>{
        for(const streetAttempt of [false,true]){
            const f=setup(city);
            await f.init(streetAttempt,streetAttempt?{version:8,sources:{},layers:[]}:undefined);
            assert.equal(f.none(),null);assert.equal(f.root.dataset.mapReady,'true');
            assert.equal(f.root.dataset.mapMode,'simple');assert.equal(f.focus,f.save);
            assert.deepEqual(f.contexts,['2d']);
            assert.deepEqual(f.actions,streetAttempt?['Street attempt','Simple ready']:['Simple ready']);
            assert.equal(f.dock.inert,false);assert.equal(f.save.inert,false);
        }
    });
}
