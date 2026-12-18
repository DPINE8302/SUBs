import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {CITY_PROFILES} from '../city-profile.ts';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {arlCorridorLayout,ARL_BASE_BUDGET} from '../arl-corridor.ts';
import {rushStarterLayout} from '../rush-advisor.ts';
import {RUSH_BUDGET,rushOpeningProgress} from '../rush-hour.ts';
import {connectedTrackCount} from '../first-service.ts';
import {manualSaveKey,manualSaveMessage} from '../save-shortcut.ts';
import {fareCents} from '../fare-policy.ts';
import {DRAFT_KEY,MAX_IMPORT_BYTES,createDraftWriteGuard,loadDraft,saveDraft,normalizeLayout,normalizeProgress} from '../scenario-storage.ts';

const file=name=>new URL('../'+name,import.meta.url);
const app=readFileSync(file('index.tsx'),'utf8'),simple=readFileSync(file('schematic-map.ts'),'utf8');
const workerUrl=file('simulation.worker.ts'),source=readFileSync(workerUrl,'utf8'),deps=new Map();
for(const {fileName} of ts.preProcessFile(source).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const url=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerUrl);
    deps.set(fileName,await import(url.href,url.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const workerCode=ts.transpile(source.replaceAll('import.meta.url',JSON.stringify(workerUrl.href)),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
const cut=(s,a,b,from=0)=>{const i=s.indexOf(a,from),j=s.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return s.slice(i,j);};
const code=ts.transpile([
    'class SchematicMap{paletteChanged=()=>{};',
    cut(simple,'    constructor(private host: HTMLElement) {','        this.labelLayer=document.createElement'),
    '} on(){} remove(){this.removed=true;} getSource(){return {};} }',
    cut(app,'function syncRendererButton(){', 'function rememberRendererView('),
    app.split('\n').find(line=>line.includes("mapModeButton.textContent='City atlas';mapModeButton.onclick=")),
    cut(app,'function removeActiveRenderer(){','async function reloadMap('),
    cut(app,'async function handleSaveApiConfig(', 'function showApiConfigPanel('),
    cut(app,'function showApiConfigPanel()', 'function showAboutPanel('),
    app.split('\n').find(line=>line.includes("settingsBtn.onclick = showApiConfigPanel;")),
    app.split('\n').find(line=>line.includes("document.getElementById('save-api-config').onclick = handleSaveApiConfig;")),
    cut(app,'async function reloadMap(', 'function showMapUnavailable('),
    cut(app,'function showMapUnavailable(','async function loadPublicBasemap('),
    cut(app,'async function loadPublicBasemap(', 'function initSimulationWorker('),
    cut(app,'function setPlaying(play: boolean) {','function handleHudPlaybackKey('),
    ...app.match(/^    (?:play|pause)Btn\.onclick = .*;$/gm),
    cut(app,'function showPanel(open:boolean){','function selectStationForInspection('),
    cut(app,'function currentLayout(','function showStarterSaveReceipt('),
    cut(app,'function handleExportScenario(','let latestImportSelection'),
    cut(app,"    document.addEventListener('keydown', event => {",'\n}\n\nfunction setupMapLayers',app.indexOf('    renderJourneyPlannerPanel(); // Initial render')),
    'const streetGeneration=mapGeneration; const current=()=>map===street&&mapGeneration===streetGeneration;const instance=street;',
    // This fixture starts with an already-ready Street; declared Settings reload uses the real initMap below.
    'const useSimple=owner=>startSchematic(owner);',
    app.split('\n').find(line=>line.includes("instance.on('webglcontextlost',")),
    'function checkpoint(type,payload){',
    cut(app,"if (type === 'CHECKPOINT') {","        } else if(type==='INSPECTOR_TELEMETRY'){"),
    '}}',
].join('\n'),{target:ts.ScriptTarget.ES2022});

async function play(city,{condition='fatal',career=false,protectedMode='',mapped=false,olderBoard=false,settings=null,atlas=null,toStreet=null}={}){
    const layout=condition==='empty'?{lines:[],stations:[]}:protectedMode==='rush'?rushStarterLayout():protectedMode==='arl'?arlCorridorLayout():
        city==='bangkok'?blueCorridorLayout():nycCorridorLayout();
    const budget=career?3e9:protectedMode==='rush'?RUSH_BUDGET:protectedMode==='arl'?ARL_BASE_BUDGET:5e9;
    let tick,timer,interval=0,seed=627,ready,key,focus=null;
    const preferences=new Map(),streetAttempts=[],timeouts=[],pendingStreets=[],styleFetches=[],mapBanners=[];
    const math=Object.create(Math);math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    const received=[],commands=[],contexts=[],checkpoints=[],recorded=[],downloads=[],readyPack=new Promise(resolve=>ready=resolve);
    const worker={postMessage(packet){
        if(packet.type==='TICK')tick=structuredClone(packet.payload);
        if(packet.type==='CHECKPOINT')received.push(structuredClone(packet.payload));
        if(city==='bangkok'&&packet.type==='PLACEMAP_DATA')ready(packet.payload.footprints.length);
        if(city==='new-york'&&packet.type==='NYC_DATA_STATE'&&packet.payload.state==='ready')ready(packet.payload.jobs);
    },setInterval(fn,ms){timer=fn;interval=ms;return 1;},clearInterval(){timer=null;}};
    if(mapped)worker.fetch=async url=>{
        assert.equal(url.protocol,'file:');const data=readFileSync(url);
        return new Response(url.pathname.endsWith('.gz')?gunzipSync(data):data);
    };
    vm.runInNewContext(workerCode,{self:worker,Math:math,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:name=>deps.get(name)});
    const send=(type,payload)=>worker.onmessage({data:{type,payload}});
    if(career)send('SET_CAREER');
    send('SET_CITY',{city});
    if(protectedMode==='rush')send('SET_RUSH',{enabled:true});
    if(protectedMode==='arl')send('SET_ARL',{enabled:true});
    const initial={simTime:25200,budget,fareCents:career?300:60};
    send('RESTORE_PROGRESS',initial);send('UPDATE_NETWORK',{...layout,revision:1,persist:false});
    if(mapped){send('GET_DEMAND_GRID');assert.ok(await readyPack>0);}
    send('SET_SPEED',{speed:4});received.length=0;
    const storage=new Map();
    let quota=false;
    const port={getItem:k=>storage.get(k)??null,setItem(k,raw){
        if(quota)throw new Error('fixture quota');
        storage.set(k,raw);recorded.push(raw);
    }};
    saveDraft(port,normalizeLayout(olderBoard?{...layout,stations:layout.stations.slice(0,-1)}:layout),initial,10);
    const guard=createDraftWriteGuard(port);guard.load();recorded.length=0;
    quota=condition==='quota';
    const street={events:new Map(),removed:false,on(k,fn){this.events.set(k,fn);},
        getSource(){return condition==='no lines'?undefined:{};},remove(){this.removed=true;}};
    class Node{
        constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.dataset={};this.style={};this.inert=false;}
        append(...nodes){for(const node of nodes){if(node instanceof Node)node.parent=this;this.children.push(node);}}
        appendChild(n){this.append(n);}
        get isConnected(){return this===root||!!this.parent?.isConnected;}
        contains(n){return this===n||this.children.some(node=>node instanceof Node&&node.contains(n));}
        byId(id){return this.id===id?this:this.children.map(n=>n instanceof Node?n.byId(id):null).find(Boolean);}
        remove(){if(this.parent){this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=undefined;}}
        querySelector(k){return k==='button'?this.btn??=new Node('button'):null;}
        click(){assert.equal(this.tag,'a');downloads.push({...this.attrs});}
        setAttribute(k,v){this.attrs[k]=v;}
        removeAttribute(k){delete this.attrs[k];}
        closest(k){return k==='button,a'&&this.tag==='button'?this:null;}
        focus(){
            focus=this;
            if((condition==='newer ready'||settings==='reentrant replacement')&&this===notice()?.btn){
                ctx.map={getSource:()=>({})};ctx.mapGeneration++;root.dataset.mapReady='true';
                notice().remove();
            }
            if(toStreet==='ready notice foreign Worker'&&this===notice()?.btn)ctx.simulationWorker={...ctx.simulationWorker};
        }
        getContext(kind){contexts.push(kind);return condition==='success'||condition==='setup error'||settings==='healthy fallback'||
            toStreet&&(contexts.length===1||['healthy fallback','ready Canvas works'].includes(toStreet))?{}:null;}
    }
    const root=new Node('ui'),host=new Node('map'),hud=new Node('HUD'),run=new Node('button'),paused=new Node('button'),pane=new Node('pane');
    const layers=new Node('div'),modeButton=new Node('button'),settingsBtn=new Node('button');
    modeButton.id='map-mode';layers.id='network-layers';layers.append(settingsBtn,modeButton);root.append(layers);
    if(atlas==='hidden'||toStreet==='hidden')modeButton.style.visibility='hidden';
    if(atlas==='retired'||toStreet==='retired button')modeButton.remove();
    const notice=()=>root.byId('map-unavailable');
    const action=()=>notice()?.children.find(n=>n?.textContent==='Export layout');
    const report=()=>root.byId('map-recovery-export-status');
    const settingsModal=new Node('div'),saveSettings=new Node('button'),styleInput={value:' https://fixture.invalid/style '},tokenInput={value:''};
    saveSettings.id='save-api-config';settingsModal.append(saveSettings);root.append(settingsModal);
    hud.append(run);hud.append(paused);root.append(hud);root.append(pane);focus=paused;
    root.dataset.mapReady=condition==='unready'||atlas&&condition==='cold'?'false':'true';
    const noop=()=>{},ctx={map:condition==='cold'||toStreet?undefined:street,street,mapGeneration:1,pendingMapView:null,preferredBasemapLoaded:true,
        trackAnchorCue:undefined,streetRendererHost:{remove(){}},uiContainer:root,CITY:CITY_PROFILES[city],NYC_MODE:city==='new-york',
        RUSH_MODE:protectedMode==='rush',ARL_MODE:protectedMode==='arl',CAREER_MODE:career,
        document:{body:root,get activeElement(){return focus;},querySelector:q=>q==='#map'?host:(atlas==='modal'||toStreet==='modal')&&q.includes('dialog[open]')?pane:null,
            getElementById:id=>id==='map'?host:id==='style-url-input'?styleInput:id==='access-token-input'?tokenInput:root.byId(id),
            createElement:tag=>new Node(tag),addEventListener:(e,fn)=>{if(e==='keydown')key=fn;}},
        Element:Node,manualSaveKey,leftPanelContainer:pane,leftPanelMode:'construction',panelOpen:false,constructionBtn:null,suppressSave:false,ordinaryResetComplete:false,isPlaying:false,
        mapModeButton:modeButton,settingsBtn,prefetchingStreet:atlas==='already loading',
        lines:{features:layout.lines},stations:{features:layout.stations},connectedTrackCount,
        playBtn:run,pauseBtn:paused,mode:'none',matchMedia:()=>({matches:false}),
        location:{search:settings==='successor during fetch'?'?map=street':'?map=simple',
            href:'https://fixture.invalid/?map=simple',reload:()=>assert.fail('neither startup nor pause navigates')},
        URLSearchParams,AbortSignal,OPENFREEMAP_STYLE:'https://fixture.invalid/public-style',
        fetch(url){assert.equal(url,'https://fixture.invalid/public-style');return new Promise(resolve=>styleFetches.push(resolve));},
        readMapSetting:key=>preferences.get(key)??null,localStorage:{getItem:key=>preferences.get(key)??null,setItem(key,value){preferences.set(key,value);}},
        HTMLButtonElement:Node,apiConfigModal:settingsModal,
        visibleLayerControl:node=>node.isConnected&&!node.inert&&!node.disabled,
        getComputedStyle:node=>({visibility:node.style.visibility??'visible'}),
        showBanner:(...args)=>mapBanners.push(args),practiceButton:{},demoButton:{},expressDemoButton:{},blueCorridorButton:{},
        setTimeout:(fn,ms)=>{assert.equal(ms,7500);timeouts.push(fn);},
        maplibregl:{Map:class{
            events=new Map();
            rails={};
            constructor({style}){
                streetAttempts.push(style);
                if(toStreet==='constructor failure'||!toStreet&&!settings?.startsWith('successor')&&
                    !['timeout','loading loss','ready','stale timeout','later fallback','ready loss','superseded'].includes(settings))
                    throw new Error('synthetic Street context failure');
                pendingStreets.push(this);
            }
            on(k,fn){this.events.set(k,fn);}
            fire(k,p={}){this.events.get(k)?.(p);}
            remove(){}
            getSource(){return this.rails;}
        }},
        window:{addEventListener:noop},removePracticeSites:noop,rememberRendererView:noop,rememberRetiringCanvasFocus:noop,
        stopNycBuildingViewport:noop,cancelPendingCanvasFocus:noop,onMapClick:noop,onMapMouseMove:noop,
        initializeLayers(){if(condition==='setup error')throw new Error('fixture setup failed');root.dataset.mapReady='true';ctx.syncRendererButton();},
        updateApiBanner:noop,watchInspector:noop,updateDraftOptionsToggle:noop,updateRidershipVisibility:noop,closeMapLayers:noop,
        renderFirstService:noop,renderRush:noop,renderArl:noop,updateProgressDisplay:noop,updateJourneyAge:noop,
        simulationProgress:normalizeProgress(initial),simulationRevision:1,draftStatus:{},draftWriteGuard:condition==='unadopted'?undefined:guard,lastSavedTimestamp:0,savedMinute:0,lastProgressSave:0,
        normalizeLayout,normalizeProgress,manualSaveMessage,rushOpeningProgress,rushCapitalBudget:budget,pendingSandboxFare:undefined,fareCents,
        ACTIVE_CITY:city,MAX_IMPORT_BYTES,TextEncoder,
        simulationWorker:{postMessage(m){commands.push(m.type);send(m.type,m.payload);}},
    };
    vm.runInNewContext(code,ctx);
    if(toStreet){ctx.startSchematic();assert.equal(modeButton.textContent,'Street map');}
    if(protectedMode){ctx.isPlaying=true;send('START');}
    else if(!['cold','empty'].includes(condition))ctx.setPlaying(true);
    if(timer)for(let i=0;i<(settings||atlas||toStreet?74:1);i++)timer();
    const before=tick;
    if(condition==='paused')ctx.setPlaying(false);
    if(condition==='peer save'){
        const newer=JSON.parse(storage.get(DRAFT_KEY));newer.savedAt+=1;newer.progress.budget+=1;
        storage.set(DRAFT_KEY,JSON.stringify(newer));
    }
    const beforeRaw=storage.get(DRAFT_KEY);
    const deliver=()=>{for(const packet of received.splice(0)){ctx.checkpoint('CHECKPOINT',packet);checkpoints.push(packet);}};
    if(condition==='paused')deliver();
    const beforeCommands=commands.length,beforeCheckpoints=checkpoints.length,beforeWrites=recorded.length;
    if(condition==='retired'){ctx.map={getSource:()=>({})};ctx.mapGeneration++;}
    if(atlas){
        assert.equal(modeButton.textContent,'City atlas');
        const currentTarget=atlas==='wrong button'?pane:modeButton;
        if(atlas==='no event')modeButton.onclick();
        else modeButton.onclick({isTrusted:atlas!=='untrusted',detail:atlas==='pointer'?1:0,currentTarget});
        await Promise.resolve();
    }else if(toStreet){
        const oldSimple=ctx.map;
        if(toStreet==='missing old source')oldSimple.getSource=()=>undefined;
        if(toStreet==='unready opener')root.dataset.mapReady='false';
        modeButton.focus();
        modeButton.onclick({isTrusted:!['untrusted','settings handoff unsigned Street'].includes(toStreet),detail:toStreet==='loading loss'?1:0,
            currentTarget:toStreet==='wrong target'?pane:modeButton});
        assert.equal(styleFetches.length,toStreet==='unready opener'?0:1);
        if(toStreet!=='unready opener'){
            assert.equal(ctx.map,oldSimple,'the working atlas stays installed during style fetch');
            assert.equal(oldSimple.removed,undefined);
            assert.equal(modeButton.textContent,'Loading map…');
            if(toStreet==='worker changed during fetch')ctx.simulationWorker={...ctx.simulationWorker};
            styleFetches[0](toStreet==='fetch failure'?{ok:false}:{ok:true,json:()=>({version:8,sources:{openmaptiles:{}},layers:[]})});
            for(let i=0;i<12;i++)await Promise.resolve();
            const candidate=pendingStreets[0];
            if(['fetch failure','constructor failure'].includes(toStreet)){
                assert.equal(candidate,undefined);
                assert.equal(ctx.map,oldSimple);assert.equal(oldSimple.removed,undefined);
                assert.equal(root.dataset.mapReady,'true');
                assert.equal(modeButton.textContent,'Street map');assert.equal(mapBanners.length,1);
            }else{
                assert.equal(ctx.map,candidate);assert.equal(oldSimple.removed,true);
                assert.equal(root.dataset.mapReady,'false');assert.equal(notice(),undefined);
                if(toStreet==='worker changed after install')ctx.simulationWorker={...ctx.simulationWorker};
                if(toStreet==='reset')ctx.ordinaryResetComplete=true;
                if(toStreet.startsWith('settings handoff')){
                    assert.equal(settingsBtn.isConnected,true);assert.equal(settingsBtn.disabled,undefined);
                    if(toStreet.includes('after ready'))candidate.fire('load');
                    if(toStreet.includes('paused')){paused.focus();paused.onclick({isTrusted:true,detail:0,currentTarget:paused});assert.equal(timer,null);}
                    if(toStreet==='settings handoff foreign Worker')ctx.simulationWorker={...ctx.simulationWorker};
                    if(toStreet==='settings handoff reset')ctx.ordinaryResetComplete=true;
                    if(toStreet==='settings handoff retired'){
                        ctx.map={getSource:()=>undefined,remove(){}};ctx.mapGeneration++;root.dataset.mapReady='false';
                    }
                    const settingsSave=async(value)=>{
                        settingsBtn.focus();settingsBtn.onclick();
                        assert.equal(settingsModal.style.display,'flex');
                        styleInput.value=value;
                        if(toStreet==='settings handoff hidden save')saveSettings.style.visibility='hidden';
                        await saveSettings.onclick({isTrusted:toStreet!=='settings handoff unsigned Save',
                            currentTarget:toStreet==='settings handoff wrong Save'?settingsBtn:saveSettings});
                        assert.equal(settingsModal.style.display,'none');
                    };
                    await settingsSave('https://fixture.invalid/second');
                    if(toStreet==='settings handoff third')await settingsSave('https://fixture.invalid/third');
                    if(toStreet.includes('then Run')){
                        run.focus();run.onclick({isTrusted:true,detail:0,currentTarget:run});assert.ok(timer);
                    }
                    assert.equal(pendingStreets.length,toStreet==='settings handoff third'?3:2);
                    assert.equal(ctx.map,pendingStreets.at(-1));
                    assert.equal(root.dataset.mapReady,'false');
                    for(let i=0;i<timeouts.length-1;i++){
                        timeouts[i]();pendingStreets[i].fire('webglcontextlost');assert.equal(notice(),undefined);
                    }
                    timeouts.at(-1)();timeouts.at(-1)();pendingStreets.at(-1).fire('webglcontextlost');
                }else{
                    if(toStreet==='stale timeout'){
                        ctx.map={getSource:()=>({})};ctx.mapGeneration++;root.dataset.mapReady='true';
                    }
                    const readyTiles=['ready tile loss','ready tile timeout','ready healthy tile','ready foreign Worker','ready foreign rails',
                        'ready missing rails','ready Canvas works','ready notice foreign Worker','ready retired'];
                    if(toStreet==='ready missing rails')candidate.rails=undefined;
                    if(['ready','ready loss',...readyTiles].includes(toStreet)){
                        candidate.fire('load');assert.equal(root.dataset.mapReady,'true');
                        assert.equal(modeButton.textContent,'City atlas');
                    }
                    if(toStreet==='ready foreign Worker')ctx.simulationWorker={...ctx.simulationWorker};
                    if(toStreet==='ready foreign rails')candidate.rails={};
                    if(toStreet==='ready retired'){ctx.map={getSource:()=>({})};ctx.mapGeneration++;}
                    if(['loading loss','ready loss'].includes(toStreet))candidate.fire('webglcontextlost');
                    if(toStreet==='tile failure'||readyTiles.includes(toStreet)){
                        candidate.fire('error',{sourceId:'openmaptiles'});
                        if(toStreet==='ready healthy tile')candidate.fire('sourcedata',{sourceId:'openmaptiles',tile:{state:'loaded'}});
                        else if(toStreet!=='ready tile timeout')candidate.fire('error',{sourceId:'openmaptiles'});
                    }
                    timeouts[0]();timeouts[0]();
                    if(!['ready','ready healthy tile'].includes(toStreet))candidate.fire('webglcontextlost');
                }
            }
        }
    }else if(settings?.startsWith('successor')){
        const press=async(style,trust=true,from=saveSettings)=>{
            ctx.showApiConfigPanel();
            assert.equal(settingsModal.style.display,'flex');
            styleInput.value=style;
            await saveSettings.onclick({isTrusted:trust,currentTarget:from});
            assert.equal(settingsModal.style.display,'none');
        };
        if(settings==='successor during fetch'){
            const first=press('');
            assert.equal(styleFetches.length,1);
            assert.equal(ctx.map,undefined);
            await press('https://fixture.invalid/latest');
            styleFetches[0]({ok:false});await first;
            assert.equal(pendingStreets.length,1);
            assert.deepEqual(streetAttempts,['https://fixture.invalid/latest']);
        }else{
            await press('https://fixture.invalid/first');
            assert.equal(pendingStreets.length,1);
            if(['successor after ready missing rails','successor after fresh ready'].includes(settings)){
                pendingStreets[0].fire('load');
                if(settings==='successor after ready missing rails')pendingStreets[0].getSource=()=>undefined;
            }
            const pausedDuring=settings.startsWith('successor paused'),single=settings==='successor paused single';
            const third=settings==='successor three'||settings==='successor paused three then resume';
            if(pausedDuring){
                paused.focus();paused.onclick({isTrusted:true,detail:0,currentTarget:paused});
                assert.equal(timer,null,'user Pause on the real HUD while the renderer is loading');
                assert.equal(run.style.display,'block');
            }
            if(settings==='successor changed worker'||settings==='successor paused different worker')
                ctx.simulationWorker={...ctx.simulationWorker};
            if(settings==='successor replaced candidate')ctx.map={getSource:()=>({})};
            if(!single)await press('https://fixture.invalid/second',settings!=='successor untrusted',settings==='successor stale button'?new Node('button'):saveSettings);
            if(third)await press('https://fixture.invalid/latest');
            if(pausedDuring&&settings.endsWith('then resume')){
                run.focus();run.onclick({isTrusted:true,detail:0,currentTarget:run});
                assert.ok(timer,'the existing explicit Run remains available');
                assert.equal(root.dataset.mapReady,'false','actual candidate is still loading');
            }
            assert.equal(pendingStreets.length,single?1:third?3:2);
        }
        assert.equal(notice(),undefined);
        for(let i=0;i<timeouts.length-1;i++){
            timeouts[i]();pendingStreets[i].fire('webglcontextlost');
            assert.equal(notice(),undefined,'superseded generation cannot produce terminal UI');
        }
        timeouts.at(-1)();timeouts.at(-1)();pendingStreets.at(-1).fire('webglcontextlost');
    }else if(settings){
        await ctx.handleSaveApiConfig();
        assert.deepEqual([...preferences],[['mapStyleUrl','https://fixture.invalid/style'],['mapAccessToken','']]);
        assert.deepEqual(streetAttempts,['https://fixture.invalid/style']);
        if(pendingStreets.length){
            const candidate=pendingStreets[0];
            assert.equal(root.dataset.mapReady,'false');
            assert.equal(notice(),undefined);
            assert.equal(timeouts.length,1);
            if(['ready','later fallback','ready loss'].includes(settings))candidate.fire('load');
            if(settings==='later fallback'){candidate.fire('error',{sourceId:'openmaptiles'});candidate.fire('error',{sourceId:'openmaptiles'});}
            if(settings==='loading loss'||settings==='ready loss')candidate.fire('webglcontextlost');
            if(settings==='superseded'){
                await ctx.handleSaveApiConfig(); // The newer Settings attempt has no old ready map.
                assert.equal(pendingStreets.length,2);
                timeouts[0]();assert.equal(notice(),undefined);
                timeouts[1]();
            }
            if(settings==='stale timeout'){ctx.map={getSource:()=>({})};ctx.mapGeneration++;root.dataset.mapReady='true';}
            timeouts[0]();timeouts[0]();if(settings!=='ready')candidate.fire('webglcontextlost');
        }
    }else if(['cold','manual'].includes(condition))ctx.startSchematic();
    else{
        const fail=street.events.get('webglcontextlost');fail();fail(); // A retired repeat cannot send another pause.
    }
    if(!atlas&&!settings&&!toStreet&&!protectedMode&&condition==='fatal'){
        assert.equal(hud.inert,true);assert.equal(focus,notice()?.btn);
        const event={key:'r',target:root,isTrusted:true,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;}};
        key(event);assert.equal(event.defaultPrevented,false);
    }
    deliver();
    const after=timer?(timer(),tick):tick;
    return {layout,root,hud,notice:notice(),focus,contexts,before,after,playing:ctx.isPlaying,running:!!timer,interval,
        action:action(),report:report(),downloads,get focused(){return focus;},
        counts:()=>[commands.length,recorded.length],
        replaceNotice(){notice()?.remove();const fresh=new Node('section');fresh.id='map-unavailable';root.append(fresh);},
        installNewRenderer(){ctx.map={};ctx.mapGeneration++;root.dataset.mapReady='true';},
        replaceWorker(){ctx.simulationWorker={...ctx.simulationWorker};},
        commitReset(){ctx.ordinaryResetComplete=true;},
        commands:commands.slice(beforeCommands),checkpoints:checkpoints.slice(beforeCheckpoints),writes:recorded.slice(beforeWrites),
        stored:loadDraft(port),keptPeer:beforeRaw===storage.get(DRAFT_KEY),state:ctx.simulationProgress,street,saveCopy:ctx.draftStatus.textContent};
}

for(const city of ['bangkok','new-york']){
    test(city+' actual mapped Worker pauses at the genuine failed fallback and checkpoints once',async()=>{
        for(const career of [true,false]){
            const f=await play(city,{career,mapped:true});
            assert.deepEqual(f.contexts,['2d']);assert.equal(f.interval,25);
            assert.equal(f.before.simTime,25212);assert.equal(f.before.trains.features.length,city==='bangkok'?4:3);
            assert.equal(f.after,f.before);assert.equal(f.playing,false);assert.equal(f.running,false);
            assert.equal(f.hud.inert,true);assert.equal(f.focus,f.notice.btn);
            assert.deepEqual(f.commands,['PAUSE']);assert.equal(f.checkpoints.length,1);
            assert.deepEqual([f.checkpoints[0].reason,f.checkpoints[0].revision],['pause',1]);
            assert.equal(f.writes.length,1);assert.deepEqual(f.stored.layout,normalizeLayout(f.layout));
            assert.deepEqual(f.stored.progress,normalizeProgress(f.checkpoints[0].progress));
            assert.equal(f.stored.progress.simTime,f.before.simTime);assert.equal(f.stored.progress.budget,f.before.budget);
        }
    });

    test(city+' terminal pause does not touch successful, unrelated or superseded renderer paths',async()=>{
        for(const condition of ['success','paused','cold','unready','no lines','retired','newer ready','setup error','manual']){
            const f=await play(city,{condition});
            assert.deepEqual(f.commands,[],condition);assert.deepEqual(f.checkpoints,[],condition);assert.deepEqual(f.writes,[],condition);
            assert.equal(f.running,!['paused','cold'].includes(condition),condition);
            if(f.running)assert.equal(f.after.simTime,f.before.simTime+12,condition);
            if(condition==='success'){assert.equal(f.notice,undefined);assert.equal(f.hud.inert,false);assert.equal(f.root.dataset.mapReady,'true');}
            if(condition==='retired')assert.deepEqual(f.contexts,[]);
            assert.equal(!!f.action,condition==='paused',condition);
        }
    });
}

test('the genuine terminal checkpoint still obeys the newer-save guard',async()=>{
    const f=await play('new-york',{condition:'peer save',career:true});
    assert.deepEqual(f.commands,['PAUSE']);assert.equal(f.checkpoints[0].reason,'pause');
    assert.equal(f.running,false);assert.equal(f.keptPeer,true);assert.deepEqual(f.writes,[]);
    assert.match(f.saveCopy,/Save stopped/);
});
test('protected Bangkok modes retain their own playback on the same terminal browser failure',async()=>{
    for(const protectedMode of ['rush','arl']){
        const f=await play('bangkok',{protectedMode});
        assert.ok(f.notice);assert.equal(f.action,undefined);assert.equal(f.hud.inert,true);assert.equal(f.running,true);
        assert.deepEqual(f.commands,[]);assert.deepEqual(f.checkpoints,[]);assert.equal(f.after.simTime,f.before.simTime+12);
    }
});


for(const city of ['bangkok','new-york'])test(city+' terminal layout export is explicit and current across all real checkpoint outcomes',async()=>{
    for(const condition of ['fatal','quota','peer save','unadopted']){
        const f=await play(city,{condition,career:true,olderBoard:true});
        assert.equal(f.running,false);assert.deepEqual(f.commands,['PAUSE']);
        assert.ok(f.notice&&f.action&&f.report);
        assert.equal(f.notice.dataset.layoutRecovery,'true');
        assert.equal(f.focus,f.notice.btn);assert.equal(f.action.type,'button');
        assert.equal(f.action.attrs['aria-describedby'],f.report.id);assert.equal(f.report.attrs.role,'status');
        assert.equal(f.report.textContent,'The export does not include balance, clock or unfinished track.');
        assert.equal(f.stored.layout.stations.length,condition==='fatal'?6:5);
        assert.equal(f.keptPeer,condition!=='fatal');
        assert.deepEqual(f.downloads,[],'nothing is exported automatically');
        f.action.focus();
        f.action.onclick({currentTarget:f.action,isTrusted:false,detail:0});
        f.action.onclick({currentTarget:f.notice.btn,isTrusted:true,detail:0});
        assert.deepEqual(f.downloads,[]);
        const counts=f.counts(),before=JSON.stringify(f.layout);
        f.action.onclick({currentTarget:f.action,isTrusted:true,detail:0});
        const requested=f.downloads[0];
        assert.equal(requested.download,'Metro-Atlas-'+city+'-scenario.json');
        const payload=JSON.parse(decodeURIComponent(requested.href.split(',')[1]));
        assert.deepEqual(payload,normalizeLayout(f.layout));
        assert.deepEqual(Object.keys(payload),['lines','stations']);
        assert.match(f.report.textContent,/^Layout download requested\./,'no claim native download succeeded');
        assert.equal(f.focused,f.action);assert.deepEqual(f.counts(),counts);assert.equal(JSON.stringify(f.layout),before);
        f.installNewRenderer();
        f.action.onclick({currentTarget:f.action,isTrusted:true,detail:1});
        assert.equal(f.downloads.length,1,'a retired map generation cannot export from its old recovery control');
    }
});

const reloadAdvice='<p id="map-recovery-reload-note">Reload may open an earlier save. Export your layout first to keep the current tracks and stations.</p>';
for(const city of ['bangkok','new-york'])test(city+' recovery explains what reloading may lose without claiming a save result',async()=>{
    for(const condition of ['fatal','quota','peer save','unadopted','paused']){
        const f=await play(city,{condition,career:true,mapped:true,olderBoard:true});
        assert.ok(f.notice.innerHTML.includes(reloadAdvice));
        assert.doesNotMatch(f.notice.innerHTML,/not saved|has been saved|Reload to try again/);
        assert.equal(f.notice.btn.attrs['aria-describedby'],'map-recovery-reload-note');
        assert.strictEqual(f.focus,f.notice.btn);assert.ok(f.action&&f.report);
        assert.equal(f.report.textContent,'The export does not include balance, clock or unfinished track.');
        assert.deepEqual(f.commands,condition==='paused'?[]:['PAUSE']);
        assert.equal(f.writes.length,condition==='fatal'?1:0);
        const actions=f.counts();const stable=f.notice.innerHTML;
        f.action.onclick({isTrusted:true,currentTarget:f.action});
        assert.equal(f.downloads.length,1);assert.deepEqual(f.counts(),actions);
        assert.equal(f.notice.innerHTML,stable,'export receipt never replaces the Reload advice');
    }
    for(const condition of ['cold','empty','unready','manual','no lines']){
        const f=await play(city,{condition,career:true});
        assert.ok(f.notice?.innerHTML.includes('<p>Reload to try again.</p>'));
        assert.equal(f.notice.btn.attrs['aria-describedby'],undefined);
        assert.equal(f.action,undefined);
    }
});

test('an empty terminal board and a replaced alert do not expose or activate stale export',async()=>{
    const empty=await play('bangkok',{condition:'empty'});
    assert.ok(empty.notice);assert.equal(empty.action,undefined);assert.equal(empty.report,undefined);
    assert.equal(empty.notice.dataset.layoutRecovery,undefined);
    assert.equal(empty.focus,empty.notice.btn);assert.deepEqual(empty.downloads,[]);
    const old=await play('bangkok',{olderBoard:true,condition:'peer save'});
    assert.ok(old.action);old.replaceNotice();
    old.action.onclick({currentTarget:old.action,isTrusted:true,detail:1});
    assert.deepEqual(old.downloads,[]);
});


test('only the recovery variant gains a compact scroll surface and both actions retain the existing touch size',()=>{
    const css=readFileSync(file('index.css'),'utf8');
    assert.match(css,/#ui-container:has\(#map-unavailable\) \{ display:grid; place-items:center; padding:24px; \}/);
    assert.match(css,/#map-unavailable\[data-layout-recovery\]\{max-height:calc\(100dvh - 48px\);overflow:auto\}/);
    assert.match(css,/#map-unavailable button\{min-height:44px/);
});


for(const city of ['bangkok','new-york'])test(city+' current active Settings terminal stops real Career upkeep and offers the existing layout export',async()=>{
    for(const settings of ['constructor','timeout','loading loss']){
        const f=await play(city,{settings,career:true,mapped:true,olderBoard:true});
        assert.equal(f.before.simTime,26088);
        assert.deepEqual(f.contexts,['2d']);
        assert.equal(f.after,f.before);
        assert.equal(f.hud.inert,true);assert.equal(f.running,false);assert.equal(f.playing,false);
        assert.equal(f.root.dataset.mapReady,'false');
        assert.equal(f.focus,f.notice.btn);
        assert.deepEqual(f.commands,['PAUSE'],settings);
        assert.equal(f.checkpoints.length,1);assert.equal(f.writes.length,1);
        assert.deepEqual(f.stored.layout,normalizeLayout(f.layout));
        assert.equal(f.stored.progress.simTime,26088);
        assert.equal(f.stored.progress.budget,f.before.budget);
        assert.ok(f.action&&f.report);
        const writes=f.counts();
        f.action.onclick({isTrusted:true,currentTarget:f.action});
        assert.equal(f.downloads.length,1);
        const data=f.downloads[0].href;
        assert.ok(data.startsWith('data:text/json;charset=utf-8,'));
        const copy=JSON.parse(decodeURIComponent(data.split(',')[1]));
        assert.deepEqual(copy,normalizeLayout(f.layout));
        assert.deepEqual(f.counts(),writes,'explicit layout export must not save twice or restart');
    }
});

test('healthy, ownerless, superseded, and protected Settings controls never acquire a new terminal pause',async()=>{
    for(const [settings,condition,protectedMode] of [
        ['healthy fallback','fatal',''],['ready','fatal',''],['stale timeout','fatal',''],
        ['constructor','unready',''],['constructor','cold',''],['constructor','paused',''],
        ['constructor','fatal','rush'],['constructor','fatal','arl'],
        ['superseded','fatal',''],['reentrant replacement','fatal',''],
    ]){
        const f=await play('bangkok',{settings,condition,protectedMode});
        assert.deepEqual(f.commands,[],settings);assert.deepEqual(f.checkpoints,[],settings);assert.deepEqual(f.writes,[],settings);
        assert.equal(f.running,!['cold','paused'].includes(condition),settings);
        assert.equal(!!f.action,false,settings);
        if(f.running)assert.equal(f.after.simTime,f.before.simTime+12,settings);
    }
    for(const settings of ['ready loss','later fallback']){
        // Settings authority is consumed at readiness. The later genuinely ready Street owns this failure.
        const readyStreet=await play('bangkok',{settings,mapped:true});
        assert.deepEqual(readyStreet.commands,['PAUSE']);
        assert.ok(readyStreet.action);
    }
});

test('Settings terminal recovery preserves quota refusal and conflicting save bytes while still pausing',async()=>{
    for(const condition of ['quota','peer save','unadopted']){
        const f=await play('new-york',{settings:'constructor',career:true,mapped:true,condition,olderBoard:true});
        assert.deepEqual(f.commands,['PAUSE']);
        assert.equal(f.checkpoints.length,1);
        assert.deepEqual(f.writes,[]);
        assert.equal(f.keptPeer,true);
        assert.equal(f.after,f.before);
        assert.ok(f.action&&f.report);
        f.action.onclick({isTrusted:true,currentTarget:f.action});
        assert.equal(f.downloads.length,1);
    }
});


for(const city of ['bangkok','new-york'])test(city+' latest explicit Settings save inherits only current live pending recovery',async()=>{
    for(const settings of ['successor two','successor three','successor during fetch','successor after fresh ready']){
        const f=await play(city,{settings,career:true,mapped:true,olderBoard:true});
        assert.equal(f.before.simTime,26088);
        assert.equal(f.after,f.before);
        assert.equal(f.running,false);
        assert.deepEqual(f.contexts,['2d']);
        assert.deepEqual(f.commands,['PAUSE']);
        assert.equal(f.checkpoints.length,1);
        assert.equal(f.writes.length,1);
        assert.equal(f.stored.progress.budget,f.before.budget);
        assert.deepEqual(f.stored.layout,normalizeLayout(f.layout));
        assert.equal(f.focus,f.notice?.btn);
        assert.ok(f.action);
        f.action.onclick({isTrusted:true,currentTarget:f.action});
        assert.equal(f.downloads.length,1);
        assert.deepEqual(JSON.parse(decodeURIComponent(f.downloads[0].href.split(',')[1])),normalizeLayout(f.layout));
    }
});

test('untrusted, stale-button, changed-worker or settled Settings saves cannot reuse the old authority',async()=>{
    for(const settings of ['successor untrusted','successor stale button','successor changed worker','successor replaced candidate','successor after ready missing rails']){
        const f=await play('bangkok',{settings,career:true,mapped:true});
        assert.deepEqual(f.commands,[],settings);
        assert.deepEqual(f.checkpoints,[],settings);
        assert.deepEqual(f.writes,[],settings);
        assert.equal(f.running,true,settings);
        assert.equal(f.after.simTime,f.before.simTime+12,settings);
        assert.ok(f.notice,settings);
        assert.equal(f.action,undefined,settings);
    }
});


for(const city of ['bangkok','new-york'])test(city+' Settings recovery survives real HUD Pause and a fresh Run in the same loading lineage',async()=>{
    for(const settings of ['successor paused single','successor paused second','successor paused second then resume','successor paused three then resume']){
        const f=await play(city,{settings,career:true,mapped:true,olderBoard:true});
        const resumed=settings.endsWith('then resume');
        assert.equal(f.before.simTime,26088);
        assert.equal(f.after,f.before,settings);
        assert.equal(f.running,false,settings);
        assert.deepEqual(f.commands,resumed?['PAUSE','START','PAUSE']:['PAUSE'],settings);
        assert.equal(f.checkpoints.length,resumed?2:1,settings);
        assert.equal(f.stored.progress.simTime,26088);
        assert.equal(f.stored.progress.budget,f.before.budget);
        assert.equal(f.focus,f.notice?.btn);
        assert.ok(f.action,settings);
        const counts=f.counts();
        f.action.onclick({isTrusted:true,currentTarget:f.action});
        assert.deepEqual(f.counts(),counts,'recovery does not restart or save again');
        assert.deepEqual(JSON.parse(decodeURIComponent(f.downloads[0].href.split(',')[1])),normalizeLayout(f.layout));
        if(resumed)f.replaceWorker();else f.commitReset();
        f.action.onclick({isTrusted:true,currentTarget:f.action});
        assert.equal(f.downloads.length,1,'retired Settings terminal action never exports another worker or reset state');
    }
});

test('paused Settings successor cannot inherit a different Worker',async()=>{
    const f=await play('bangkok',{settings:'successor paused different worker',career:true,mapped:true});
    assert.equal(f.after,f.before);
    assert.equal(f.running,false);
    assert.deepEqual(f.commands,['PAUSE'],'only the player’s original Pause');
    assert.equal(f.checkpoints.length,1);
    assert.ok(f.notice);
    assert.equal(f.action,undefined);
});


for(const city of ['bangkok','new-york'])test(city+' the genuine City atlas button recovers the exact active or paused Street player after a terminal Canvas failure',async()=>{
    for(const [atlas,condition] of [['keyboard','fatal'],['pointer','fatal'],['keyboard','paused']]){
        const f=await play(city,{atlas,condition,career:true,mapped:true,olderBoard:true});
        assert.equal(f.before.simTime,26088);
        assert.equal(f.after,f.before);
        assert.equal(f.running,false);
        assert.equal(f.root.dataset.mapReady,'false');
        assert.equal(f.hud.inert,true);
        assert.equal(f.focus,f.notice?.btn);
        assert.deepEqual(f.contexts,['2d']);
        const pause=condition==='paused'?0:1;
        assert.deepEqual(f.commands,pause?['PAUSE']:[]);
        assert.equal(f.checkpoints.length,pause);
        assert.equal(f.writes.length,pause);
        assert.equal(f.stored.progress.simTime,26088);
        assert.equal(f.stored.progress.budget,f.before.budget);
        assert.ok(f.action);
        const kept=f.counts();
        f.action.onclick({isTrusted:true,currentTarget:f.action});
        assert.deepEqual(f.counts(),kept);
        assert.deepEqual(JSON.parse(decodeURIComponent(f.downloads[0].href.split(',')[1])),normalizeLayout(f.layout));
        f.installNewRenderer();
        f.action.onclick({isTrusted:true,currentTarget:f.action});
        assert.equal(f.downloads.length,1,'a retired terminal export cannot touch the new renderer');
    }
});

test('City atlas does not broaden healthy, ownerless, cold, protected, or replaced renderer behavior',async()=>{
    for(const [atlas,condition,protectedMode] of [
        ['keyboard','success',''],['keyboard','cold',''],['keyboard','unready',''],['keyboard','no lines',''],
        ['keyboard','newer ready',''],['keyboard','setup error',''],['keyboard','fatal','rush'],['keyboard','fatal','arl'],
        ['hidden','fatal',''],['modal','fatal',''],['retired','fatal',''],['untrusted','fatal',''],
        ['wrong button','fatal',''],['no event','fatal',''],['already loading','fatal',''],
    ]){
        const f=await play('bangkok',{atlas,condition,protectedMode});
        assert.deepEqual(f.commands,[],atlas+condition+protectedMode);
        assert.deepEqual(f.checkpoints,[],atlas+condition+protectedMode);
        assert.deepEqual(f.writes,[],atlas+condition+protectedMode);
        assert.equal(f.action,undefined,atlas+condition+protectedMode);
        assert.equal(f.running,condition!=='cold');
        if(f.running)assert.equal(f.after.simTime,f.before.simTime+12);
        if(condition==='success'){
            assert.equal(f.notice,undefined);assert.equal(f.hud.inert,false);assert.equal(f.root.dataset.mapReady,'true');
        }
        if(['cold','unready'].includes(condition)||atlas==='already loading'){
            assert.deepEqual(f.contexts,[]);assert.equal(f.street.removed,false);
        }
    }
});


for(const city of ['bangkok','new-york'])test(city+' trusted ready Atlas to Street recovers the installed pre-ready replacement only on terminal Canvas failure',async()=>{
    for(const [toStreet,condition] of [['timeout','fatal'],['loading loss','quota'],['tile failure','fatal'],['timeout','paused']]){
        const f=await play(city,{toStreet,condition,career:true,mapped:true,olderBoard:true});
        const expected=condition==='paused'?[]:['PAUSE'];
        assert.equal(f.before.simTime,26088);assert.equal(f.after,f.before);
        assert.deepEqual(f.contexts,['2d','2d']);assert.deepEqual(f.commands,expected);
        assert.equal(f.checkpoints.length,expected.length);
        assert.equal(f.writes.length,condition==='fatal'?1:0);
        assert.equal(f.running,false);assert.equal(f.hud.inert,true);assert.equal(f.focus,f.notice?.btn);
        assert.equal(f.root.dataset.mapReady,'false');assert.ok(f.action&&f.report);
        if(condition==='quota'){assert.equal(f.keptPeer,true);assert.equal(f.stored.layout.stations.length,5);}
        const before=f.counts();f.action.onclick({isTrusted:true,currentTarget:f.action});
        assert.deepEqual(f.counts(),before);
        assert.deepEqual(JSON.parse(decodeURIComponent(f.downloads[0].href.split(',')[1])),normalizeLayout(f.layout));
        f.replaceWorker();f.action.onclick({isTrusted:true,currentTarget:f.action});
        assert.equal(f.downloads.length,1);
    }
});

test('working, already ready, automatic, foreign and protected Street attempts retain their original treatment',async()=>{
    for(const toStreet of ['fetch failure','constructor failure','ready','healthy fallback','stale timeout','unready opener',
        'untrusted','wrong target','hidden','retired button','modal','missing old source','worker changed during fetch','worker changed after install','reset','ready loss']){
        const f=await play('bangkok',{toStreet,career:true,mapped:true});
        const readyLoss=toStreet==='ready loss';
        assert.equal(f.running,!readyLoss,toStreet);
        assert.equal(f.after.simTime,readyLoss?26088:26100,toStreet);
        assert.deepEqual(f.commands,readyLoss?['PAUSE']:[],toStreet);
        assert.equal(!!f.action,readyLoss,toStreet);
        assert.equal(!!f.notice,!['fetch failure','constructor failure','ready','healthy fallback','stale timeout','unready opener'].includes(toStreet),toStreet);
    }
    for(const protectedMode of ['rush','arl']){
        const f=await play('bangkok',{toStreet:'timeout',protectedMode});
        assert.deepEqual(f.commands,[]);assert.equal(f.action,undefined);assert.ok(f.notice);assert.equal(f.running,true);
    }
});


for(const city of ['bangkok','new-york'])test(city+' terminal ready Street tile fallback preserves the real Worker clock and existing layout export',async()=>{
    for(const [toStreet,condition] of [['ready tile loss','fatal'],['ready tile timeout','quota'],['ready tile loss','paused']]){
        const f=await play(city,{toStreet,condition,career:true,mapped:true,olderBoard:true});
        assert.equal(f.before.simTime,26088);assert.equal(f.after,f.before);
        assert.deepEqual(f.contexts,['2d','2d']);assert.deepEqual(f.commands,condition==='paused'?[]:['PAUSE']);
        assert.equal(f.checkpoints.length,condition==='paused'?0:1);
        assert.equal(f.writes.length,condition==='fatal'?1:0);
        assert.equal(f.hud.inert,true);assert.equal(f.focus,f.notice?.btn);assert.ok(f.action&&f.report);
        if(condition==='quota'){assert.equal(f.keptPeer,true);assert.equal(f.stored.layout.stations.length,5);}
        const commandsAndSaves=f.counts();
        f.action.onclick({isTrusted:true,currentTarget:f.action});
        assert.deepEqual(f.counts(),commandsAndSaves);
        assert.deepEqual(JSON.parse(decodeURIComponent(f.downloads[0].href.split(',')[1])),normalizeLayout(f.layout));
        f.replaceWorker();f.action.onclick({isTrusted:true,currentTarget:f.action});
        assert.equal(f.downloads.length,1);
    }
});

test('automatic tile recovery never borrows a retired renderer, changed source, different Worker or healthy map',async()=>{
    for(const toStreet of ['ready healthy tile','ready foreign Worker','ready foreign rails','ready missing rails','ready Canvas works','ready notice foreign Worker','ready retired']){
        const f=await play('bangkok',{toStreet,career:true,mapped:true});
        assert.deepEqual(f.commands,[],toStreet);assert.deepEqual(f.writes,[],toStreet);
        assert.equal(f.before.simTime,26088);assert.equal(f.after.simTime,26100,toStreet);
        assert.equal(!!f.notice,!['ready healthy tile','ready Canvas works','ready retired'].includes(toStreet),toStreet);
        if(toStreet==='ready notice foreign Worker'){
            assert.ok(f.action);f.action.onclick({isTrusted:true,currentTarget:f.action});
            assert.deepEqual(f.downloads,[]);
        }else assert.equal(f.action,undefined,toStreet);
        assert.deepEqual(f.contexts,['ready healthy tile','ready retired'].includes(toStreet)?['2d']:['2d','2d'],toStreet);
    }
    for(const protectedMode of ['rush','arl']){
        const f=await play('bangkok',{toStreet:'ready tile loss',protectedMode});
        assert.deepEqual(f.commands,[]);assert.equal(f.action,undefined);assert.ok(f.notice);assert.equal(f.running,true);
    }
});


for(const city of ['bangkok','new-york'])test(city+' only the latest explicit Settings successor inherits the signed not-yet-ready Street owner',async()=>{
    for(const toStreet of ['settings handoff','settings handoff third','settings handoff paused','settings handoff paused then Run','settings handoff after ready']){
        const f=await play(city,{toStreet,condition:'quota',career:true,mapped:true,olderBoard:true});
        const resumed=toStreet.includes('then Run');
        assert.equal(f.before.simTime,26088);assert.equal(f.after,f.before);assert.equal(f.running,false,toStreet);
        assert.deepEqual(f.contexts,['2d','2d']);assert.deepEqual(f.commands,resumed?['PAUSE','START','PAUSE']:['PAUSE'],toStreet);
        assert.equal(f.checkpoints.length,resumed?2:1,toStreet);
        assert.equal(f.writes.length,0);assert.equal(f.keptPeer,true);assert.equal(f.stored.layout.stations.length,5);
        assert.equal(f.root.dataset.mapReady,'false');assert.equal(f.hud.inert,true);assert.equal(f.focus,f.notice?.btn);
        assert.ok(f.action&&f.report);
        const counts=f.counts();f.action.onclick({isTrusted:true,currentTarget:f.action});
        assert.deepEqual(f.counts(),counts);
        assert.deepEqual(JSON.parse(decodeURIComponent(f.downloads[0].href.split(',')[1])),normalizeLayout(f.layout));
        if(toStreet==='settings handoff third')f.commitReset();else f.replaceWorker();
        f.action.onclick({isTrusted:true,currentTarget:f.action});assert.equal(f.downloads.length,1,toStreet);
    }
});

test('a pending Street handoff cannot sign an unowned, reset, retired, new Worker or already-settled Settings attempt',async()=>{
    for(const toStreet of ['settings handoff unsigned Street','settings handoff unsigned Save','settings handoff wrong Save',
        'settings handoff hidden save','settings handoff retired','settings handoff foreign Worker','settings handoff reset','settings handoff after ready paused']){
        const f=await play('bangkok',{toStreet,career:true,mapped:true,condition:'quota'});
        const paused=toStreet==='settings handoff after ready paused';
        assert.equal(f.running,!paused,toStreet);assert.equal(f.after.simTime,paused?26088:26100,toStreet);
        assert.deepEqual(f.commands,paused?['PAUSE']:[],toStreet);
        assert.equal(f.writes.length,0);assert.ok(f.notice);assert.equal(f.action,undefined,toStreet);
    }
    for(const protectedMode of ['arl','rush']){
        const f=await play('bangkok',{toStreet:'settings handoff',protectedMode});
        assert.deepEqual(f.commands,[]);assert.equal(f.action,undefined);assert.ok(f.notice);assert.equal(f.running,true);
    }
});
