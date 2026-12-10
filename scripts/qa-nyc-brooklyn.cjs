// End-to-end actual L -> 6 -> Q commissioning, not a fabricated saved layout.
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({args:process.env.HEADLESS_COMPAT==='1'?['--disable-webgl','--disable-gpu','--no-sandbox','--no-zygote','--single-process']:[]});
 const p=await browser.newPage({viewport:{width:1440,height:900}});p.setDefaultTimeout(14000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const btn=name=>p.getByRole('button',{name,exact:true});
 const save=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('metro-atlas.new-york.sandbox.v1')));
 const pause=async()=>{if(await btn('Pause').isVisible())await btn('Pause').click();};
 const build=async()=>{if(!await p.locator('#construction-panel').isVisible())await btn('Build').click();};
 try{
    await p.goto((process.env.APP_URL||'http://127.0.0.1:4173/')+'?city=new-york&map=simple');
    await btn('Start this line').click();await pause();await build();
    await p.getByRole('button',{name:/^Add the 6 · /}).click();await pause();await build();
    const baseline=await save();assert.equal(baseline.layout.lines.length,2);
    await btn('Review the Q to Brooklyn').click();
    const commit=p.getByRole('button',{name:/^Add the Q · /});await commit.waitFor();
    const quoted=await save();assert.equal(quoted.progress.budget,baseline.progress.budget);assert.equal(quoted.layout.lines.length,2);
    await commit.click();
    const loaded=await save();assert.equal(loaded.layout.lines.length,3);assert.equal(loaded.layout.stations.length,21);
    assert.deepEqual(loaded.layout.lines.slice(0,2),baseline.layout.lines);
    assert.equal(Math.round(baseline.progress.budget-loaded.progress.budget),198646800);
    await btn('Journey').click();
    for(const [purpose,name] of [['origin','Bedford Av'],['destination','Atlantic Av-Barclays Ctr']]){
       await p.locator('[data-pick-station='+purpose+']').click();
       const input=p.getByRole('combobox',{name:'Search stations by name or code'});
       await input.fill(name);await input.press('Enter');
    }
    const trip=p.locator('.journey-result[data-transfers="1"]');
    await trip.waitFor();
    const desc=await trip.innerText();
    assert.match(desc,/Bedford Av/);assert.match(desc,/Atlantic Av-Barclays Ctr/);assert.match(desc,/Transfer 3m 00s/);
    assert.ok((await trip.locator('.itinerary-line').allTextContents()).includes('Q'));
    if(process.env.QA_ARTIFACTS)await p.screenshot({path:process.env.QA_ARTIFACTS+'/brooklyn-q-player-trip.png'});
    await p.setViewportSize({width:390,height:844});await p.reload();await p.locator('#map[data-atlas-ready=true]').waitFor();
    const restored=await save();assert.equal(restored.layout.lines.length,3);assert.equal(restored.layout.stations.length,21);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({routes:3,stations:21,cost:198646800,quotedBeforeCharge:true,mobileRestored:true,desc}));
 }catch(e){console.error((await p.locator('body').innerText()).slice(0,14000));throw e;}
 finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
