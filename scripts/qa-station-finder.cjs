// Run against "npm run build && npm run preview". Optional development dependency:
// PLAYWRIGHT_MODULE=/path/to/playwright APP_URL=http://127.0.0.1:4173/ node scripts/qa-station-finder.cjs
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const url=process.env.APP_URL||'http://127.0.0.1:4173/';
(async()=>{
 const browser=await chromium.launch({args:process.env.HEADLESS_COMPAT==='1'?['--disable-gpu','--disable-webgl','--no-sandbox','--no-zygote','--single-process']:[]});
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.setDefaultTimeout(10000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  const button=n=>page.getByRole('button',{name:n,exact:true});const query=page.getByRole('combobox',{name:'Search stations by name or code'});
  await page.goto(url);await page.locator('#map[data-atlas-ready=true]').waitFor();
  await page.keyboard.press('Control+k');await page.getByText('No stations built yet.',{exact:false}).waitFor();
  await page.keyboard.press('Escape');assert.equal(await query.isVisible(),false);
  await button('Service').click();await button('Build & saves').click();
  await button('Play MRT Blue Line corridor').click();
  await button('Pause').click();
  await page.keyboard.press('Control+k');await query.fill('nonexistent');await page.getByText('No station matches that search.').waitFor();
  await query.fill('sam yot');assert.equal(await page.getByRole('option').count(),1);
  await query.press('Enter');await page.getByRole('heading',{name:'BL30 Sam Yot'}).waitFor();
  assert.equal(await query.isVisible(),false);
  await button('Plan a trip from here').click();await page.getByRole('heading',{name:'Choose your destination'}).waitFor();
  await query.fill('tha phra');await query.press('Enter');
  await page.locator('.journey-result[data-transfers="0"]').waitFor();
  const itinerary=(await page.locator('.itinerary-steps').innerText()).replaceAll('\n',' · ');
  assert.match(itinerary,/BL30 Sam Yot → BL01 Tha Phra/);assert.match(await page.locator('.journey-result').innerText(),/Waiting time is estimated|Board ~|planned terminal slots/);
  await button('Search origin stations').click();await query.fill('BL');await query.press('ArrowDown');await query.press('Enter');
  await page.waitForFunction(()=>document.querySelector('.itinerary-steps')?.textContent.includes('BL29 Wat Mangkon → BL01 Tha Phra'));
  const timings=[];
  for(let i=0;i<12;i++){
   await page.keyboard.press('Control+k');await query.waitFor();
   const dt=await page.evaluate(()=>new Promise(resolve=>{
    const box=document.querySelector('#station-finder-input');const start=performance.now();
    box.value='BL30';box.dispatchEvent(new Event('input',{bubbles:true}));
    requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now()-start)));
   }));
   timings.push(dt);await query.press('Escape');await query.waitFor({state:'hidden'});
  }
  await button('Show whole trip on map').click();
  const label=page.locator('.schematic-labels .station-label');
  for(const name of ['BL29 Wat Mangkon','BL01 Tha Phra']){
   const rect=await label.filter({hasText:name}).boundingBox();
   const panel=await page.locator('#map-inspector').boundingBox();
   assert.ok(rect&&rect.x>panel.x+panel.width&&rect.x+rect.width<=1440&&rect.y>55&&rect.y<850,'Visible mapped endpoint '+name);
  }
  const zoom=await page.locator('.schematic-zoom').boundingBox();
  const inspector=await page.locator('#map-inspector').boundingBox();
  assert.ok(zoom.x>=inspector.x+inspector.width,'Map controls must not cover the left inspector');
  const trajectory=await page.locator('.journey-result').innerText();
  if(process.env.SCREENSHOT)await page.screenshot({path:process.env.SCREENSHOT,type:'jpeg',quality:83});
  await button('Close inspector').click();await button('Track').click();
  assert.equal(await page.locator('.station-find-trigger').isDisabled(),true);
  await page.keyboard.press('Control+k');assert.equal(await query.isVisible(),false);
  await page.keyboard.press('Escape');await page.locator('.station-find-trigger:not(:disabled)').waitFor();
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.locator('.station-find-trigger').getAttribute('data-compact-ready'),'true');
  await page.keyboard.press('Control+k');await query.waitFor();
  await query.fill('Tha Phra');assert.equal(await page.getByRole('option').count(),1);
  await page.getByRole('option',{name:'BL01 Tha Phra'}).click();
  await page.getByRole('heading',{name:'BL01 Tha Phra'}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({desktop:'1440x900',mobile:'390x844',route:itinerary,revised:trajectory,searchToNextPaintP95Ms:+timings.sort((a,b)=>a-b)[Math.ceil(timings.length*.95)-1].toFixed(2),samples:timings.length},null,2));
 }catch(e){
  if(process.env.QA_DEBUG_SHOT)await page.screenshot({path:process.env.QA_DEBUG_SHOT,type:'jpeg',quality:70});
  console.error((await page.locator('body').innerText()).slice(-4500));throw e;
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
