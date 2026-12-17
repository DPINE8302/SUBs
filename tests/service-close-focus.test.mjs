import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {nycCorridorLayout} from '../nyc-corridor.ts';
import {stationServiceContext} from '../station-service-context.ts';
import {visibleLayerControl} from '../layers-focus.ts';

const file=name=>new URL('../'+name,import.meta.url);
const app=readFileSync(file('index.tsx'),'utf8');
const part=(from,to)=>{const a=app.indexOf(from),b=app.indexOf(to,a+from.length);assert.ok(a>=0&&b>a);return app.slice(a,b);};
const handlers=ts.transpile([
    part('function showPanel(', 'function selectStationForInspection('),
    part('function focusStationServiceReturn(', 'function renderStationDetails('),
    part('    let closePressed=false;', '    leftPanelContainer.appendChild(closePanel);'),
    part('    serviceBtn.onclick=event=>{', '    dockItem(layersTrigger,'),
].join('\n'),{target:ts.ScriptTarget.ES2022});

const workerPath=file('simulation.worker.ts'),raw=readFileSync(workerPath,'utf8'),deps=new Map();
for(const {fileName} of ts.preProcessFile(raw).importedFiles){
    if(!fileName.startsWith('.'))continue;
    const path=new URL(fileName.endsWith('.json')?fileName:fileName+'.ts',workerPath);
    deps.set(fileName,await import(path.href,path.pathname.endsWith('.json')?{with:{type:'json'}}:undefined));
}
const worker=ts.transpile(raw.replaceAll('import.meta.url',JSON.stringify(workerPath.href)),
    {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS});
function routedService(){
    const selected=nycCorridorLayout(),messages=new Map();let timer;
    const self={postMessage:m=>messages.set(m.type,structuredClone(m)),setInterval:f=>(timer=f,1),clearInterval:()=>{timer=undefined;}};
    vm.runInNewContext(worker,{self,URL,TextDecoder,Response,Blob,DecompressionStream,exports:{},require:n=>deps.get(n)});
    const send=(type,payload)=>self.onmessage({data:{type,payload}});
    send('SET_CITY',{city:'new-york'});
    send('UPDATE_NETWORK',{...selected,revision:1,persist:false});
    send('WATCH_INSPECTOR',{lineId:1});
    send('START');for(let i=0;i<20;i++)timer();
    const line=messages.get('INSPECTOR_TELEMETRY').payload.line;
    assert.equal(line.id,selected.lines[0].id);assert.equal(line.trains.length,3);
    return {line,stop:selected.stations[0]};
}

function exercise({line,stop},{width=320,detail=0,trusted=true,station=false,workspace='route-details',outside=false,
    duringClose=false,missingDock=false,hiddenDock=false,disabledDock=false,press=true,escape=false,blur='body'}={}){
    const doc={activeElement:null,body:{name:'BODY'}},focusLog=[],noop=()=>{};
    class Button{
        constructor(name){this.name=name;this.isConnected=true;this.disabled=false;}
        setAttribute(k,v){this[k]=v;}
        closest(){return this.name==='Close inspector'&&sheet.inert?sheet:null;}
        getClientRects(){return this.name==='Close inspector'&&sheet.hidden?[]:[{width:44,height:44}];}
        focus(options){focusLog.push([this.name,options?.preventScroll]);doc.activeElement=this;}
    }
    const closePanel=new Button('Close inspector'),serviceBtn=new Button('Service dock'),foreign=new Button('Map Layers');
    const back=new Button('Back to 8 Av');
    const sheet={hidden:true,_inert:true,contains:n=>n===closePanel||n===back,querySelector:()=>null,
        get inert(){return this._inert;},set inert(value){this._inert=value;if(value&&this.contains(doc.activeElement)){
            if(blur==='body')doc.activeElement=doc.body;
            if(blur==='null')doc.activeElement=null;
        }}};
    serviceBtn.disabled=disabledDock;
    const ctx={document:doc,closePanel,serviceBtn,visibleLayerControl,panelOpen:false,leftPanelMode:workspace,
        selectedLineId:line.id,leftPanelContainer:sheet,stationService:station?stationServiceContext(stop,line.id):null,
        uiContainer:{dataset:{panel:'map'},querySelector:q=>q==='#service-dock'&&!missingDock?serviceBtn:null},
        routeDetailsPanel:{scrollTop:30,querySelector:q=>q==='[data-station-return]'&&station?back:null},
        matchMedia:q=>({matches:q==='(max-width:700px)'?width<=700:false}),
        getComputedStyle:n=>({visibility:n===serviceBtn&&hiddenDock?'hidden':'visible'}),
        constructionBtn:null,eraseCohortOverlay:noop,updateDraftOptionsToggle:noop,updateRidershipVisibility:noop,
        closeMapLayers:noop,draftOptionsOpen:()=>false,map:null,setLeftPanelMode:noop,
        watchInspector(){if(duringClose&&!ctx.panelOpen)doc.activeElement=foreign;},
    };
    const old=globalThis.HTMLButtonElement;globalThis.HTMLButtonElement=Button;
    try{
        vm.createContext(ctx);vm.runInContext(handlers,ctx);
        if(workspace==='route-details')serviceBtn.onclick({detail:0});
        else ctx.showPanel(true);
        doc.activeElement=outside?foreign:closePanel;
        focusLog.length=0;
        if(escape)ctx.dismissInspector(); // Same function the stock Escape handler calls.
        else{
            if(press&&detail>0)closePanel.onpointerdown();
            closePanel.onclick({detail,isTrusted:trusted,currentTarget:closePanel});
        }
        return {focus:doc.activeElement?.name??null,focusLog,hidden:sheet.hidden,inert:sheet.inert,
            selected:ctx.selectedLineId,expanded:serviceBtn['aria-expanded']};
    }finally{
        if(old===undefined)delete globalThis.HTMLButtonElement;else globalThis.HTMLButtonElement=old;
    }
}

test('exact current NYC L Service close hands owned compact keyboard focus back to the existing dock',()=>{
    const service=routedService();
    for(const width of [320,390,700])for(const blur of ['body','null','deferred']){
        assert.deepEqual(exercise(service,{width,blur}),{
            focus:'Service dock',focusLog:[['Service dock',true]],hidden:true,inert:true,selected:1,expanded:'false'});
    }
});
test('ordinary wider, pointer, untrusted, Escape and unrelated panel dismissal do not gain a keyboard handoff',()=>{
    const service=routedService();
    for(const option of [{width:701},{width:768},{detail:1},{trusted:false},{escape:true},{workspace:'journey-planner'},
        {missingDock:true},{hiddenDock:true},{disabledDock:true}]){
        const x=exercise(service,option);
        assert.ok(x.hidden&&x.inert);assert.equal(x.focus,'BODY');assert.deepEqual(x.focusLog,[]);assert.equal(x.selected,1);
    }
    assert.equal(exercise(service,{detail:1,press:false}).hidden,false,'synthesized map touch still cannot close the inspector');
    for(const option of [{outside:true},{duringClose:true}]){
        const x=exercise(service,option);
        assert.equal(x.focus,'Map Layers');assert.deepEqual(x.focusLog,[]);
    }
});
test('station-origin Service still hands back exactly once through its existing path',()=>{
    const service=routedService();
    for(const option of [{width:320},{width:768},{escape:true},{detail:1}]){
        const x=exercise(service,{...option,station:true});
        assert.equal(x.focus,'Service dock');assert.deepEqual(x.focusLog,[['Service dock',true]]);
        assert.equal(x.selected,1);
    }
});
