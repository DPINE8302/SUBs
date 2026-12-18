import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import maplibregl from 'maplibre-gl';
import {buildNycDemand} from '../nyc-demand.ts';
import {CityCamera,fitGroundBox} from '../city-camera.ts';

const app=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
const start=app.indexOf('function eraseCohortOverlay('),end=app.indexOf('let cohortRequest=0;',start);
assert.ok(start>=0&&end>start);
const code=ts.transpile(app.slice(start,end)+'\nglobalThis.open=drawCohortOverlay;globalThis.finish=receiveCohortPath;',{target:ts.ScriptTarget.ES2022});
const pack=JSON.parse(gunzipSync(readFileSync(new URL('../assets/cities/NYC/nyc-corridor-job-pairs-2024.json.gz',import.meta.url))));
const possible=buildNycDemand(pack).cohorts;
const codecs=['rail','car','walk'],oldMode='demand-details';
function fixture(width,height){
    const requests=[],fits=[],setSources=[],mapped=[],status={textContent:''};
    const camera=new CityCamera();camera.update([-73.9596,40.7147],21200,.78,0,0,width,height);
    const ctx={cohortMapRequest:0,cohortRequest:0,cohortOverlayActive:false,panelOpen:true,leftPanelMode:oldMode,maplibregl,
        NYC_MODE:true,ACTIVE_CITY:'new-york',nycDemandState:'ready',simulationRevision:1,dispatchRevision:0,
        matchMedia:query=>({matches:query==='(max-width:700px)'&&width<=700}),
        leftPanelContainer:{offsetWidth:285},demandDetailsPanel:{querySelector:()=>status},demandToggle:{checked:true},
        updateDataSource:(name,source)=>setSources.push({name,source}),
        showJourneyOnMap:(route,walks)=>mapped.push({route,walks}),
        simulationWorker:{postMessage:m=>requests.push(m)},
        map:{getLayer:()=>true,setLayoutProperty(){},fitBounds(bounds,options){
            const [west,south,east,north]=[bounds.getWest(),bounds.getSouth(),bounds.getEast(),bounds.getNorth()];
            const pad=options.padding,rect={left:pad.left,top:pad.top,right:width-pad.right,bottom:height-pad.bottom};
            const view=fitGroundBox(camera,[west,south,east,north],rect,1700,370000);
            if(view)camera.update(view.center,view.zoomScale,.78,0,0,width,height);
            fits.push({bounds:[west,south,east,north],rect,pad,view,options});
        }}};
    vm.runInNewContext(code,ctx);
    return {ctx,requests,fits,setSources,mapped,status,camera};
}
test('the same actual 91-job Census pair frames both signed directions with existing endpoint padding and request direction',()=>{
    for(const [hour,reverse] of [[8,false],[17,true]]){
        const pair=possible.select('36047055500','36061008300',hour);
        assert.equal(pair.jobs,91);
        const data={home:pair.home,work:pair.work,origin:pair.origin.coords,destination:pair.destination.coords,reverse};
        for(const mode of codecs){
            const f=fixture(390,844);
            f.ctx.open(data,mode);
            const [{view,bounds,rect,pad,options}]=f.fits;
            assert.ok(view);
            assert.deepEqual({...pad},{top:55,left:23,right:55,bottom:330});
            assert.equal(options.maxZoom,14.3);assert.equal(options.duration,0);assert.equal(options.retainPadding,false);
            assert.equal(f.requests.length,1);
            assert.equal(f.requests[0].type,mode==='rail'?'PLAN_JOURNEY':mode==='car'?'PLAN_DRIVE':'PLAN_FULL_WALK');
            assert.equal(f.requests[0].payload.origin,data.origin);assert.equal(f.requests[0].payload.destination,data.destination);
            assert.equal(f.setSources.at(-1).source.features[0].properties.cohort,reverse?'Work':'Home');
            assert.deepEqual(bounds,[Math.min(data.origin[0],data.destination[0]),Math.min(data.origin[1],data.destination[1]),
                Math.max(data.origin[0],data.destination[0]),Math.max(data.origin[1],data.destination[1])]);
            for(const pin of [data.origin,data.destination]){
                const {x,y}=f.camera.project(pin);
                assert.ok(x>=rect.left-.01&&x<=rect.right+.01&&y>=rect.top-.01&&y<=rect.bottom+.01);
            }
            if(mode==='rail'){
                const route={legs:[{coords:[data.origin,data.destination]}]};
                f.ctx.finish('JOURNEY_PLAN_RESULT',{request:f.requests[0].payload.request,route,walkAccess:[]});
                assert.equal(f.mapped[0].route,route);
                assert.equal(f.fits.length,1,'accepted rail reply still never refits or promises the whole line');
            }
        }
    }
});

test('invalid pins do not move the camera, and same-tract queries remain suppressed',()=>{
    const data={home:{id:'home'},work:{id:'work'},origin:[-73.9632608,40.7180846],destination:[-74.004453,40.7421983],reverse:false};
    for(const bad of [[-74,NaN],[-181,40],[-74,91],[-74]]){
        const f=fixture(390,844);
        f.ctx.open({...data,destination:bad},'rail');
        assert.equal(f.fits.length,0);
        assert.equal(f.requests.length,1,'selection and routing were not changed by a fit guard');
        assert.equal(f.requests[0].payload.destination,bad);
    }
    const local=fixture(390,844);
    local.ctx.open({...data,work:data.home},'rail');
    assert.equal(local.fits.length,0);assert.equal(local.requests.length,0);
    assert.equal(local.ctx.cohortOverlayActive,false);
});
