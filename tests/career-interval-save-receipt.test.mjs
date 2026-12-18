import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {normalizeLayout} from '../scenario-storage.ts';
import {manualSaveMessage} from '../save-shortcut.ts';
import {departureInterval,INTERVAL_OPTIONS} from '../service-fleet.ts';
import {createServiceScheduleFeedback} from '../service-schedule-feedback.ts';
import {emptyFareComparison} from '../fare-policy.ts';

async function bundle(name){
    const url=new URL('../'+name+'.ts',import.meta.url),text=readFileSync(url,'utf8'),deps={};
    for(const {fileName:key} of ts.preProcessFile(text).importedFiles){
        if(!key.startsWith('.'))continue;
        const path=new URL((key.endsWith('.json')||key.endsWith('.ts'))?key:key+'.ts',url);
        deps[key]=await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined);
    }
    return {text,script:new vm.Script(ts.transpile(text.replaceAll('import.meta.url',JSON.stringify(url.href)),
        {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS})),deps};
}
const worker=await bundle('simulation.worker'),storageModule=await bundle('scenario-storage');
const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
function part(a,b){const i=app.indexOf(a),j=app.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return app.slice(i,j);}
const picker='select[aria-label="Departure interval"]';
const markup=part('                <label class="fleet-picker schedule-picker">','                <dl class="fleet-metrics">');
const bind=part('        const intervalPicker=','        for (const btn of container.querySelectorAll<HTMLButtonElement>');
const render=part("    if(CAREER_MODE){\n        const note=container.querySelector<HTMLElement>('#career-interval-save');",
    "    const liveTimetableKnown=");
const branch=part("        } else if (type === 'SERVICE_STATE') {","        } else if (type === 'TICK') {").split('\n').slice(1).join('\n');
const controller=ts.transpile(part('function currentLayout()','function runManualSave()')+
    part('function changeInterval(','function updateFundingDisplay(')+
    '\nfunction shelf(){return '+String.fromCharCode(96)+markup+String.fromCharCode(96)+';}'+
    '\nfunction wire(){const displayedRevision=simulationRevision;'+bind+'}\nfunction renderRouteDetailsPanel(){const interval=departureInterval(line.properties.interval);'+render+'}'+
    '\n'+part('function takeExpressMarkerReset(', 'function clearTrainsFromCurrentServiceSnapshot(')+
    '\nfunction receive(data){const owner=simulationWorker,e={data},payload=data.payload;'+branch+"}\nglobalThis.probe={shelf,wire,receive,renderRouteDetailsPanel};",
    {target:ts.ScriptTarget.ES2022});

async function game(city,scenario){
    let timer,ready,seed=627;
    const packets=[],loaded=new Promise(resolve=>ready=resolve),math=Object.create(Math);
    math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const self={postMessage(raw){const m=structuredClone(raw);packets.push(m);
        if(m.type==='PLACEMAP_DATA'||m.type==='NYC_DATA_STATE'&&m.payload.state==='ready')ready();},
        setInterval(f){timer=f;return 1;},clearInterval(){timer=undefined;},
        async fetch(url){return new Response(gunzipSync(readFileSync(url)));}};
    worker.script.runInNewContext({self,Math:math,URL,TextDecoder,TextEncoder,Response,Blob,DecompressionStream,
        exports:{},require:n=>worker.deps[n]});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    send('SET_CAREER');send('SET_CITY',{city});
    send('RESTORE_PROGRESS',scenario.progress);send('UPDATE_NETWORK',{...scenario.layout,revision:1,persist:false});send('GET_DEMAND_GRID');
    await loaded;
    return {send,packets,run(n){send('START');for(let i=0;i<n;i++)timer();send('PAUSE');
        return packets.findLast(m=>m.type==='TICK').payload;}};
}
function slot(city){
    const exports={};
    storageModule.script.runInNewContext({exports,location:{search:'?city='+city+'&rules=career'},
        require:n=>n==='./city-profile.ts'?{...storageModule.deps[n],ACTIVE_CITY:city}:storageModule.deps[n]});
    assert.equal(exports.DRAFT_KEY,'metro-atlas.'+city+'.career.v1');
    return exports;
}
function service(w,layout,storageApi,storage,progress,career=true){
    const draftWriteGuard=storageApi.createDraftWriteGuard(storage);
    assert.ok(draftWriteGuard.load());
    const line=layout.lines[0],note={hidden:true,textContent:''},servicePicker={value:'',disabled:false,isConnected:true};
    const find=s=>s===picker?servicePicker:s==='#career-interval-save'?note:null;
    const container={querySelector:find},messages=[],draftStatus={textContent:''};
    const ctx={pendingExpressMarkerReset:undefined,line,servicePicker,container,routeDetailsPanel:container,draftStatus,simulationProgress:progress,simulationRevision:1,
        CAREER_MODE:career,ARL_MODE:false,RUSH_MODE:false,panelOpen:true,leftPanelMode:'route-details',
        rushStarted:false,pendingCareerStop:null,pendingCareerTrack:undefined,CAREER_STOP_PENDING:'Pending Career Stop',showErrorBanner(){},lines:{features:layout.lines},stations:{features:layout.stations},currentService:()=>line,
        serviceScheduleFeedback:createServiceScheduleFeedback(),normalizeLayout,draftWriteGuard,manualSaveMessage,
        departureInterval,INTERVAL_OPTIONS,emptyFareComparison,estimateFare:{},pendingFareReset:undefined,
        suppressSave:false,lastSavedTimestamp:0,savedMinute:0,lastProgressSave:0,serviceCounts:{},
        pendingImportedLineRidership:undefined,pendingRetainedFare:undefined,trainsCountDisplay:{},
        simulationWorker:{postMessage(m){messages.push(structuredClone(m));w.send(m.type,m.payload);}},
        invalidateTrip(){},renderRush(){},clearTrainsFromCurrentServiceSnapshot(){}};
    vm.runInNewContext(controller,ctx);ctx.probe.wire();
    return {ctx,note,draftStatus,messages,servicePicker,...ctx.probe,change(value){servicePicker.value=String(value);servicePicker.onchange();}};
}

for(const [city,failure,reloadDeparture] of [['bangkok','quota',26160],['new-york','peer',26100],['bangkok',null,26400]]){
    test(city+' Career actual SET_INTERVAL '+(failure??'durable success')+' is truthful in mounted Service',{timeout:15000},async()=>{
        const layout=normalizeLayout(city==='bangkok'?blueCorridorLayout():nycCorridorLayout());
        layout.lines[0].properties.interval=240;
        const opening={simTime:25200,budget:3e9},api=slot(city),w=await game(city,{layout,progress:opening});
        const last=w.run(74),progress={simTime:last.simTime,budget:last.budget,careerClock:last.careerClock};
        const values=new Map(),key=api.DRAFT_KEY;let mode=failure,attempts=0;
        const storage={getItem:k=>values.get(k)??null,setItem(k,v){
            attempts++;if(mode==='quota')throw new DOMException('test storage quota','QuotaExceededError');values.set(k,v);
        }};
        const initial={version:2,savedAt:1234,layout:structuredClone(layout),progress};
        values.set(key,JSON.stringify(initial));
        const ui=service(w,layout,api,storage,progress);
        if(failure==='peer'){
            const peer=structuredClone(initial);peer.layout.lines[0].properties.interval=180;
            const RamPeer={getItem:storage.getItem,setItem:(k,v)=>values.set(k,v)};
            api.saveDraft(RamPeer,peer.layout,peer.progress,initial.savedAt);
        }
        const before=values.get(key),prior=w.packets.length;
        if(!failure){
            ui.servicePicker.disabled=true;ui.change(120);ui.servicePicker.disabled=false;
            ui.ctx.pendingCareerStop={};ui.change(120);ui.ctx.pendingCareerStop=null;
            assert.equal(ui.servicePicker.value,'240');
            assert.equal(ui.messages.length,0);
            assert.equal(attempts,0);
            ui.ctx.CAREER_MODE=false;assert.doesNotMatch(ui.shelf(),/career-interval-save/);ui.ctx.CAREER_MODE=true;
        }
        assert.match(ui.shelf(),/aria-describedby="career-interval-save"/);
        assert.match(ui.shelf(),/id="career-interval-save"[^>]*role="status"/);
        ui.change(600);
        assert.equal(ui.note.hidden,true,'no failure claim ahead of a matching accepted interval');
        const packet=w.packets.slice(prior).find(m=>m.type==='SERVICE_STATE');
        assert.deepEqual(packet.scheduleAck,{id:1,request:1,interval:600});
        ui.receive(packet);
        assert.equal(w.packets.findLast(m=>m.type==='TICK').payload.simTime,last.simTime);
        assert.equal(w.packets.findLast(m=>m.type==='TICK').payload.budget,last.budget);
        assert.equal(ui.messages.length,1,'no extra worker command');
        const stored=api.loadDraft(storage);
        if(failure){
            assert.equal(values.get(key),before,'prior durable bytes untouched');
            assert.equal(attempts,failure==='quota'?1:0);
            assert.equal(stored.layout.lines[0].properties.interval,failure==='quota'?240:180);
            assert.equal(ui.note.hidden,false);
            assert.match(ui.note.textContent,failure==='quota'?/changed here, but this save failed/:/another tab updated/);
        }else{
            assert.equal(attempts,1);
            assert.equal(stored.layout.lines[0].properties.interval,600);
            assert.equal(ui.note.hidden,true);
        }
        const cold=await game(city,stored),replayed=cold.run(30);
        const first=cold.packets.filter(m=>m.type==='TICK').flatMap(m=>m.payload.services[1].recent)
            .find(d=>d.stationId===1);
        assert.equal(first?.at,reloadDeparture);
        assert.ok(replayed.simTime>last.simTime);
        if(failure==='quota'){
            mode=null;ui.change(180);
            assert.equal(ui.note.hidden,true,'new owned action supersedes prior result');
            ui.receive(packet);assert.equal(ui.note.hidden,true,'old same-revision request cannot revive it');
            ui.receive(w.packets.findLast(m=>m.type==='SERVICE_STATE'));
            assert.equal(api.loadDraft(storage).layout.lines[0].properties.interval,180);
            assert.equal(ui.note.hidden,true);
        }
        if(failure==='peer'){
            ui.ctx.simulationRevision=2;
            ui.renderRouteDetailsPanel();
            ui.receive(packet);
            assert.equal(ui.note.hidden,true,'replaced layout cannot borrow a stale receipt');
        }
    });
}

test('a different route/revision/choice does not own a save failure',()=>{
    const f=createServiceScheduleFeedback(),a=f.begin(3,1,120),b=f.begin(3,2,600);
    f.recordSave(a,'too-large');
    f.recordSave(b,'unavailable');
    assert.equal(f.saveFailure(3,1,120),undefined);
    f.observe(3,3,{...a,interval:600});
    assert.equal(f.saveFailure(3,1,120),undefined);
    f.observe(3,3,a);
    assert.equal(f.saveFailure(3,1,120),'too-large');
    assert.equal(f.saveFailure(3,2,600),undefined);
    const newer=f.begin(3,1,180);f.observe(3,3,newer);f.recordSave(a,'unavailable');
    assert.equal(f.saveFailure(3,1,180),undefined);
    f.observe(4,4);f.recordSave(b,'updated-elsewhere');f.observe(3,4,b);
    assert.equal(f.saveFailure(4,2,600),undefined);
});
