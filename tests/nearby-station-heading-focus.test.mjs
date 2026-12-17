import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import vm from 'node:vm';
import ts from 'typescript';
import {blueCorridorLayout} from '../blue-corridor.ts';
import {nycCorridorLayout,nycSixLayout} from '../nyc-corridor.ts';
import {nycInterchanges,nycInterchangeServedIds,NYC_PLATFORM,samePlatformPoint} from '../nyc-interchanges.ts';
import {indexTrackStops,walkTrackChainage} from '../rail-stop-index.ts';
import {servedStops} from '../shared-service.ts';
import {NYC_Q_HEADER,buildQProposal} from '../nyc-q-corridor.ts';
import {normalizeLayout,saveDraft,loadDraft} from '../scenario-storage.ts';
import {stationQueueHeadline,stationLive} from '../atlas-inspector-views.ts';

const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const app=read('index.tsx'),layers=read('layers-focus.ts');
const slice=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,a);return s.slice(i,j);};
const code=ts.transpile([
    slice(app,'const unionL=','const usesUnion='),
    slice(app,'function nycLayoutInterchanges(){','function refreshSix(){'),
    slice(app,'function turfDistance(','function updateDataSource('),
    slice(app,'function escapeHtml(', 'function changeFleet('),
    slice(app,'function serviceName(', 'function createExpress('),
    slice(app,'let inspectorTelemetry:', 'function draftOptionsOpen('),
    slice(app,'function selectStationForInspection(','function stationServiceStop('),
    slice(app,'function renderStationDetails(){','function ownsCompactRemoveFocus'),
    slice(app,'function serviceStopIndex(){','function publishServiceRidership('),
    layers.slice(layers.indexOf('function visibleLayerControl')),
    'function observe(payload){',
    slice(app,'            if(payload.revision!==simulationRevision)return;\n            // A watch for the previous tab', "        } else if(type==='NYC_EXTENDED_UNAVAILABLE')"),
    '}', 'globalThis.p={renderStationDetails,observe};',
].join('\n'),{target:ts.ScriptTarget.ES2022});

function fixture({ny=false,reverse=[],nullBlur=false,sourceInvisible=false,resultInvisible=false,resultHidden=false,
                   holdActivation=false,externalDuringPaint=false,sourceHidden=false,changeWorkspace=false,staleSelection=false,
                   savedLayout,selected=3}={}){
    const l=savedLayout??(ny?nycCorridorLayout():blueCorridorLayout());
    const six=ny&&!savedLayout?nycSixLayout(l.stations.length+1,2):{lines:[],stations:[]};
    const stations={features:[...l.stations,...six.stations]},lines={features:[...l.lines,...six.lines]};
    for(const line of lines.features)if(reverse.includes(line.id))line.geometry.coordinates.reverse();
    const watched=[],highlights=[],focus=[],scene=[],root={hidden:false};let active=null,writes=0,distances=0;
    class Node{
        constructor(name,options={}){this.name=name;this.visibility=options.visibility??'visible';this.hidden=!!options.hidden;
            this.isConnected=true;this.dataset={};this.disabled=false;this.textContent=name;}
        getClientRects(){return this.isConnected?[{width:44,height:22}]:[];}
        closest(){return this.hidden||root.hidden?root:null;}
        querySelector(){return null;}
        focus(opts){focus.push([this.name,{...opts}]);active=this;}
    }
    class Button extends Node{}
    const body=new Node('BODY'),outside=new Button('Map layers');
    const document={body,get activeElement(){return active;}};active=body;
    let heading,rows,plan,observed,count,caption,html='';
    const containsOld=el=>!!rows&&[heading,plan,observed,count,caption,...rows].includes(el);
    const panel={scrollTop:120,querySelector(q){return {'[data-station-heading]':heading,'.sf-plan':plan,'[data-observed-station]':observed,
        '[data-station-queue]':count,'[data-station-queue-label]':caption}[q]??null;},
        querySelectorAll(q){return q==='[data-nearby-station]'?rows:[];},
        get innerHTML(){return html;},
        set innerHTML(value){
            html=value;const rebuilding=writes++>0;
            if(rows&&!holdActivation){
                const missing=containsOld(active);
                for(const n of [heading,plan,observed,count,caption,...rows])n.isConnected=false;
                if(missing)active=nullBlur?null:body;
            }
            if(rebuilding&&externalDuringPaint)active=outside;
            if(rebuilding&&changeWorkspace)ctx.leftPanelMode='construction';
            if(rebuilding&&staleSelection)ctx.selectedStationId=1;
            const title=html.match(/<h3 tabindex="-1" data-station-heading>([^<]+)<\/h3>/)[1];
            heading=new Node(title,{visibility:rebuilding&&resultInvisible?'hidden':'visible',hidden:rebuilding&&resultHidden});
            rows=[...html.matchAll(/data-nearby-station="(\d+)"><span>([^<]+)<small>([^<]+)/g)].map(([,i,name,sub])=>{
                const btn=new Button(name,{visibility:!rebuilding&&sourceInvisible?'hidden':'visible',hidden:!rebuilding&&sourceHidden});
                btn.caption=sub;btn.dataset.nearbyStation=i;return btn;
            });
            plan=new Button('Plan a trip from here');observed=new Node('live');observed.ownerDocument=document;
            count=new Node('');caption=new Node('Count pending');
        }};
    const ctx={document,HTMLButtonElement:Button,getComputedStyle:n=>({visibility:n.visibility}),stationDetailsPanel:panel,
        selectedStationId:selected,selectedLineId:null,stationSignature:'',simulationRevision:8,panelOpen:true,leftPanelMode:'station-details',
        NYC_MODE:ny,ARL_MODE:false,RUSH_MODE:false,stations,lines,NYC_PLATFORM,samePlatformPoint,NYC_Q_HEADER,nycInterchanges,nycInterchangeServedIds,indexTrackStops,servedStops,stationQueueHeadline,stationLive,
        walkTrackChainage:(coords,anchors,measure)=>walkTrackChainage(coords,anchors,(a,b)=>{distances++;return measure(a,b);}),
        simulationProgress:{simTime:25200},simulationWorker:{postMessage:m=>watched.push([m.type,{...m.payload}])},
        map:{getSource:id=>id==='stations'?{}:null,setFeatureState:(id,change)=>highlights.push([id.id,change.selected]),
            fitBounds:()=>scene.push('fit bounds'),setCenter:()=>scene.push('set center'),resize:()=>scene.push('resize')},
        showPanel:v=>{ctx.panelOpen=v;},renderRouteDetailsPanel(){}};
    vm.runInNewContext(code,ctx);ctx.p.renderStationDetails();
    return {ctx,panel,watched,highlights,scene,focus,outside,body,get chainageDistances(){return distances;},
        get transferTitle(){return html.match(/<div><h3[^>]*>[^<]+<\/h3><small>([^<]+)/)?.[1];},get active(){return active;},get rows(){return rows;},get title(){return heading;},
        key(btn,{detail=0,trust=true,target=btn,owner=btn}={}){
            active=owner;btn.onclick({isTrusted:trust,detail,currentTarget:target});
        }};
}

for(const ny of [false,true])test((ny?'NYC actual 3-min platform transfer':'Bangkok actual 873 m Nearby row')+' hands an owned keyboard press to its new heading without a map move',()=>{
    const f=fixture({ny,nullBlur:ny});
    assert.equal(f.title.name,ny?'14 St-Union Sq':'BL30 Sam Yot');
    const name=ny?'14 St-Union Sq (6)':'BL31 Sanam Chai',to=f.rows.find(n=>n.name===name);
    assert.ok(to);assert.equal(to.caption,ny?'MTA platform link · 3 min':'873 m straight-line');
    const next=f.ctx.stations.features.find(n=>n.properties.name===name).id;
    assert.deepEqual(f.watched,[['WATCH_INSPECTOR',{stationId:3}]]);
    f.key(to);
    assert.equal(to.isConnected,false);assert.equal(f.ctx.selectedStationId,next);
    assert.equal(f.title.name,name);assert.equal(f.active,f.title);assert.equal(f.panel.scrollTop,0);
    assert.deepEqual(f.focus,[[name,{preventScroll:true}]]);
    assert.deepEqual(f.highlights,[[3,false],[next,true]]);
    assert.deepEqual(f.watched,[['WATCH_INSPECTOR',{stationId:3}],['WATCH_INSPECTOR',{stationId:next}]]);
    const payload=(id,rev,waiting)=>({revision:rev,at:25320,station:{id,waiting,byLine:{},recent:[],upcoming:[]}});
    f.ctx.p.observe(payload(3,8,0));assert.equal(f.panel.querySelector('[data-station-queue-label]').textContent,'Count pending');
    f.ctx.p.observe(payload(next,7,9));assert.equal(f.panel.querySelector('[data-station-queue-label]').textContent,'Count pending');
    f.ctx.p.observe(payload(next,8,2));assert.equal(f.panel.querySelector('[data-station-queue]').textContent,'2');
    assert.deepEqual(f.focus,[[name,{preventScroll:true}]],'worker refresh does not move station heading focus');
    assert.deepEqual(f.scene,[]);
});

test('Nearby does not commandeer pointer, untrusted, hidden, unrelated or externally moved focus',()=>{
    const cases=[
        ['pointer',{},(f,b)=>({detail:1})],['untrusted',{},(f,b)=>({trust:false})],
        ['unowned focus',{},f=>({owner:f.outside})],['different action',{},f=>({target:f.outside})],
        ['external focus during render',{externalDuringPaint:true}],['old button retained',{holdActivation:true}],
        ['source visibility hidden',{sourceInvisible:true}],['source has hidden ancestor',{sourceHidden:true}],
        ['new heading visibility hidden',{resultInvisible:true}],['new heading has hidden ancestor',{resultHidden:true}],
        ['workspace changes during render',{changeWorkspace:true}],['station superseded during render',{staleSelection:true}],
        ['closed before click',{},f=>{f.ctx.panelOpen=false;return {}; }],
    ];
    for(const [name,options,settings] of cases){
        const f=fixture(options),b=f.rows.find(x=>x.name==='BL31 Sanam Chai');
        f.key(b,settings?.(f,b)??{});
        assert.deepEqual(f.focus,[],name);assert.deepEqual(f.scene,[],name);
        if(name==='unowned focus'||name==='external focus during render')assert.equal(f.active,f.outside);
    }
});


test('mapped Union Square transfers keep their timed link when custom route names cannot be inferred',()=>{
    for(const [reverse,title] of [
        [[], 'L ↔ 6 · MTA minimum 3 min'],
        [[1], 'Mapped platform link · MTA minimum 3 min'],
        [[1,2], 'Mapped platform link · MTA minimum 3 min'],
    ]){
        const f=fixture({ny:true,reverse});
        assert.equal(f.transferTitle,title);
        assert.equal(f.rows.find(n=>n.name==='14 St-Union Sq (6)').caption,'MTA platform link · 3 min');
    }
});


function restored(layout){
    const memory=new Map();
    saveDraft({setItem:(key,value)=>memory.set(key,value)},normalizeLayout(layout),{simTime:25200,budget:5e9,fareCents:120},81);
    return loadDraft({getItem:key=>memory.get(key)??null}).layout;
}

function realNYC(){
    const l=nycCorridorLayout(),six=nycSixLayout(7,2);
    const pack=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-brooklyn-broadway-brooklyn.json.gz',import.meta.url))));
    const q=buildQProposal(pack,17,3).layout;
    return {lines:[...l.lines,...six.lines,...q.lines],stations:[...l.stations,...six.stations,...q.stations]};
}

test('restored NYC Station cards only walk all alignments for potential mapped transfer anchors',()=>{
    const stock=realNYC(),linkedIds=[3,11,15,18,19];
    const extra=Array.from({length:190},(_,i)=>{
        const line=stock.lines[i%stock.lines.length],id=901+i;
        const coordinates=line.geometry.coordinates.map(c=>[c[0]+.000392*(i%18+1),c[1]-.000517*(Math.floor(i/18)+1)]);
        return {...line,id,properties:{...line.properties,id},geometry:{type:'LineString',coordinates}};
    });
    for(const [lines,fullChainage,expected] of [[stock.lines,358,1790],[[...stock.lines,...extra],22933,114665]]){
        const savedLayout=restored({...stock,lines});
        let total=0;
        for(const station of savedLayout.stations){
            const f=fixture({ny:true,savedLayout,selected:station.id});
            total+=f.chainageDistances;
            assert.equal(f.title.name,station.properties.name);
            assert.deepEqual(f.watched,[['WATCH_INSPECTOR',{stationId:station.id}]]);
            assert.deepEqual(f.scene,[]);assert.deepEqual(f.focus,[]);
            if(linkedIds.includes(station.id)){
                assert.equal(f.chainageDistances,fullChainage);
                assert.match(f.transferTitle,/MTA minimum 3 min/);
                assert.ok(f.rows.some(row=>row.caption==='MTA platform link · 3 min'));
            }else{
                assert.equal(f.chainageDistances,0);
                assert.doesNotMatch(f.transferTitle,/MTA minimum/);
                assert.ok(f.rows.every(row=>row.caption.endsWith('m straight-line')));
            }
        }
        assert.equal(total,expected);
    }
    const bangkok=fixture({savedLayout:restored(blueCorridorLayout())});
    assert.equal(bangkok.chainageDistances,0);
    assert.equal(bangkok.rows.find(row=>row.name==='BL31 Sanam Chai').caption,'873 m straight-line');
});

test('co-located and near-precision aliases retain the actual ownership and no false bridge',()=>{
    const stock=realNYC(),union=stock.stations.find(station=>station.id===3);
    const aliases=[0,.00000005,.0000002].map((shift,i)=>({...union,id:900+i,
        properties:{...union.properties,id:900+i,name:'Dormant alias '+i},
        geometry:{type:'Point',coordinates:[union.geometry.coordinates[0]+shift,union.geometry.coordinates[1]]}}));
    const savedLayout=restored({...stock,stations:[...stock.stations,...aliases]});
    for(const [id,cost] of [[900,358],[901,358],[902,0]]){
        const f=fixture({ny:true,savedLayout,selected:id});
        assert.equal(f.chainageDistances,cost);
        assert.doesNotMatch(f.transferTitle,/MTA minimum/);
        assert.match(f.panel.innerHTML,/No service yet/);
        assert.ok(f.rows.every(row=>row.caption.endsWith('m straight-line')));
    }
    const actual=fixture({ny:true,savedLayout,selected:union.id});
    assert.equal(actual.chainageDistances,358);
    assert.match(actual.transferTitle,/L ↔ 6 ↔ Q · MTA minimum 3 min/);
});
