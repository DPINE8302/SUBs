// End-to-end NYC population inspector. Start a built preview and set APP_URL;
// set QA_ARTIFACTS for actual rendered evidence. No injected network fixtures,
// save edits, synthetic DOM events, or manually dispatched worker requests.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {gunzipSync}=require('node:zlib');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dir=path.join(__dirname,'../assets/cities/NYC');
const pack=JSON.parse(gunzipSync(fs.readFileSync(path.join(dir,'nyc-corridor-job-pairs-2024.json.gz'))));
const line=JSON.parse(fs.readFileSync(path.join(dir,'nyc-l-14st-bedford.json'),'utf8'));
const home='36047055500',work='36061003700',other='36061008300';
const idx=id=>pack.tracts.findIndex(([key])=>key===id);
const coords=id=>pack.tracts[idx(id)].slice(1);
const jobs=(h,w)=>pack.jobs.find(([a,b])=>a===idx(h)&&b===idx(w))[2];
const url=new URL(process.env.APP_URL||'http://127.0.0.1:4173/');url.searchParams.set('city','new-york');url.searchParams.set('map','simple');
(async()=>{
 const browser=await chromium.launch({args:process.env.HEADLESS_COMPAT==='1'?['--disable-webgl','--disable-gpu','--no-sandbox','--no-zygote','--single-process']:[]});
 const p=await browser.newPage({viewport:{width:1440,height:900}});p.setDefaultTimeout(15000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 // Listen to real app-worker responses to compare with the rendered controls.
 // The worker remains native, uses bundled sources and runs the actual model.
 await p.addInitScript(()=>{window.cohortEvidence={};
    const keys=new Set(['NYC_COHORT_RESULT','JOURNEY_PLAN_RESULT','DRIVE_PLAN_RESULT','FULL_WALK_RESULT']);
    const Native=window.Worker;
    window.Worker=class extends Native{constructor(...args){super(...args);this.addEventListener('message',e=>{
      if(keys.has(e.data?.type))window.cohortEvidence[e.data.type]=e.data.payload;
    });}};
 });
 const restore=async()=>p.evaluate(()=>JSON.parse(localStorage.getItem('metro-atlas.new-york.sandbox.v1')));
 const btn=name=>p.getByRole('button',{name,exact:true});
 const shot=async(name)=>{if(process.env.QA_ARTIFACTS){fs.mkdirSync(process.env.QA_ARTIFACTS,{recursive:true});await p.screenshot({path:path.join(process.env.QA_ARTIFACTS,name+'.jpg'),type:'jpeg',quality:88});}};
 const evidence=key=>p.evaluate(k=>window.cohortEvidence[k],key);
 const panel=p.locator('#demand-details-panel');
 async function openHome(){
    const target=coords(home),anchors=line.stations.map(s=>({name:s.name,geo:line.track[s.vertex]}));
    // Project the chosen tract via two visible, geographically fixed MTA labels,
    // not screen magic numbers. Select widely separated anchors that are not clipped.
    const pt=await p.evaluate(({target,anchors})=>{
       const canvas=document.querySelector('.schematic-canvas'),w=canvas.clientWidth;
       const rendered=[...document.querySelectorAll('.station-label')].map(el=>{
          const a=anchors.find(x=>x.name===el.textContent);
          return a&&{...a,x:parseFloat(el.style.left),y:parseFloat(el.style.top)+18};
       }).filter(a=>a&&a.x>50&&a.x<w-50).sort((a,b)=>a.x-b.x);
       const a=rendered[0],b=rendered.at(-1);
       if(!a||!b||a===b)throw Error('Not enough visible MTA map anchors to locate the Census point');
       return {x:a.x+(b.x-a.x)*(target[0]-a.geo[0])/(b.geo[0]-a.geo[0]),
               y:a.y+(b.y-a.y)*(target[1]-a.geo[1])/(b.geo[1]-a.geo[1])};
    },{target,anchors});
    await p.locator('.schematic-canvas').click({position:pt});
    await panel.getByRole('heading',{name:'Commute details'}).waitFor();
    assert.match(await panel.getByRole('region',{name:'Commute cohort'}).innerText(),/Brooklyn · Tract 555/);
 }
 async function getPair(w,reverse){
    const direction=panel.getByLabel('Trip direction');
    await panel.getByLabel('Work area').selectOption(w);
    if(await direction.inputValue()!==(reverse?'return':'out'))await direction.selectOption(reverse?'return':'out');
    await p.waitForFunction(({home,w,reverse})=>{const d=window.cohortEvidence.NYC_COHORT_RESULT?.cohort;
      return d?.home?.id===home&&d?.work?.id===w&&d?.reverse===reverse&&document.querySelector('#ai-cohort-work')?.value===w&&document.querySelector('#ai-cohort-direction')?.value===(reverse?'return':'out');
    },{home,w,reverse});
    const d=(await evidence('NYC_COHORT_RESULT')).cohort;
    assert.deepEqual([d.origin,d.destination],reverse?[coords(w),coords(home)]:[coords(home),coords(w)]);
    assert.equal(d.jobs,jobs(home,w));assert.equal(d.modeled.denominator,d.jobs);
    const rows=await panel.getByRole('region',{name:'Transportation choices'}).locator(':scope > .ai-mode-row').evaluateAll(els=>
       els.map(el=>({text:el.querySelector('strong').textContent,percent:Number(el.querySelector('progress').value)})));
    assert.equal(rows.length,3);
    let sum=0,totalPercent=0;
    for(const [i,m] of ['rail','car','walk'].entries()){
       assert.equal(rows[i].text,d.modeled.counts[m]+' · '+d.modeled.percentages[m].toFixed(1)+'%');
       assert.equal(rows[i].percent,d.modeled.percentages[m]);sum+=d.modeled.counts[m];totalPercent+=rows[i].percent;
    }
    assert.equal(sum,d.jobs);assert.equal(Math.round(10*totalPercent),1000);
    return d;
 }
 try{
    await p.goto(String(url));await p.locator('#map[data-atlas-ready=true]').waitFor();
    await btn('Start this line').click();await btn('Pause').click();
    const saved=await restore();assert.equal(saved.layout.stations.length,6);
    const camera=btn('Tilt city map');if(await camera.getAttribute('aria-pressed')==='true')await camera.click();
    await btn('Reset north').click();
    const close=btn('Close inspector');if(await close.isVisible())await close.click();
    await btn('Layers').click();await p.locator('label[for=layer-demand]').click();await btn('Close map layers').click();
    await openHome();
    const out=await getPair(work,false);assert.ok(out.modeled.counts.rail>0&&out.modeled.counts.car>0,'opening L service should attract some, not all, of this 66-job cohort');
    await panel.getByRole('status').getByText('Mapped driving path shown.').waitFor();
    assert.equal(await panel.getByRole('button',{name:'Driving',exact:true}).getAttribute('aria-pressed'),'true');
    await shot('05-cohort-outbound');
    await panel.getByRole('button',{name:'Transit',exact:true}).click();
    await panel.getByRole('status').getByText(/Transit path shown/).waitFor();
    await shot('05-cohort-inline-transit');
    const alternate=await getPair(other,false);
    assert.notEqual(alternate.jobs,out.jobs);assert.notEqual(alternate.walkMeters,out.walkMeters);
    const incoming=await getPair(work,true);
    assert.notDeepEqual(incoming.modeled.counts,out.modeled.counts,'opposite direction is a new model query, not swapped labels');
    assert.notEqual(incoming.driveMeters,out.driveMeters,'directed streets give different drive distances');
    await btn('Show trip options on the map').click();
    await p.locator('.journey-result').waitFor();await p.locator('.journey-result [data-walk-status]').waitFor();
    const jr=await evidence('JOURNEY_PLAN_RESULT');
    assert.ok(jr.route.legs.length>0&&jr.route.legs.every(l=>l.coords.length>1));
    assert.deepEqual(jr.route.legs[0].coords[0],line.track[line.stations[0].vertex]);
    assert.deepEqual(jr.route.legs.at(-1).coords.at(-1),line.track[line.stations.at(-1).vertex]);
    assert.match(await p.locator('.itinerary-steps').innerText(),/8 Av → Bedford Av/);
    assert.ok(jr.walkAccess.every(w=>w.state==='routed'&&w.coords.length>2),'both access paths must come from the street graph');
    await btn('Show whole trip on map').click();
    await btn('Compare a car trip').click();await btn('Compare walking').click();
    const drive=p.locator('[data-toggle-driving]'),walk=p.locator('[data-toggle-fullwalk]');
    await drive.waitFor();await walk.waitFor();
    const car=(await evidence('DRIVE_PLAN_RESULT')).road,foot=(await evidence('FULL_WALK_RESULT')).walk;
    assert.ok(car.coords.length>10&&foot.coords.length>10);
    assert.ok(Math.abs(car.meters-incoming.driveMeters)<=1&&Math.abs(foot.meters-incoming.walkMeters)<=1);
    // Toggle each overlay while paused and verify the pixels actually changed.
    const canvas=p.locator('.schematic-canvas');
    const raster=()=>canvas.evaluate(c=>c.toDataURL());
    const before=await raster();await drive.click();await p.waitForFunction(b=>document.querySelector('.schematic-canvas').toDataURL()!==b,before);
    assert.equal(await drive.getAttribute('aria-pressed'),'true');
    const withCar=await raster();await walk.click();await p.waitForFunction(b=>document.querySelector('.schematic-canvas').toDataURL()!==b,withCar);
    assert.equal(await walk.getAttribute('aria-pressed'),'true');
    await shot('05-cohort-return-paths');assert.deepEqual(errors,[]);
    console.log(JSON.stringify({jobs:out.jobs,outbound:out.modeled.counts,return:incoming.modeled.counts,alternateJobs:alternate.jobs,
       driveMeters:incoming.driveMeters,walkMeters:incoming.walkMeters,railVertices:jr.route.legs.reduce((n,l)=>n+l.coords.length,0),
       walkVertices:foot.coords.length,carVertices:car.coords.length,routeOverlaysPainted:true,pageErrors:errors}));
 }catch(e){console.error((await p.locator('body').innerText()).slice(0,14000));await shot('05-cohort-failure');throw e;}
 finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
