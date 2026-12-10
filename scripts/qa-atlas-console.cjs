// APP_URL pointing at a local built preview. QA_ARTIFACTS is optional.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({args:process.env.HEADLESS_COMPAT==='1'?['--disable-webgl','--disable-gpu','--no-sandbox','--no-zygote','--single-process']:[]});
 const p=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
 p.setDefaultTimeout(6500);const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const url=process.env.APP_URL||'http://127.0.0.1:4173/';
 const btn=n=>p.getByRole('button',{name:n,exact:true});
 const shot=async(key)=>{if(process.env.QA_ARTIFACTS)await p.screenshot({type:'jpeg',quality:84,path:path.join(process.env.QA_ARTIFACTS,key+'.jpg')});};
 const box=async()=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),await p.evaluate(()=>innerWidth));
 const ready=()=>p.locator('#map[data-atlas-ready=true]').waitFor();
 const save=key=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)||'null'),key);
 const sk='metro-atlas.new-york.sandbox.v1';const bk='subway-builder.layout.v1';
 try{
  await p.goto(url+'?city=new-york');await ready();await btn('Start this line').waitFor();await box();
  assert.match(await p.title(),/Metro Atlas.*New York/);assert.ok(await p.locator('#budget-display').isVisible());await shot('console-briefing');
  await btn('Switch city: New York').click();assert.equal(await p.getByRole('dialog',{name:'Choose a city'}).getByRole('link').count(),2);await p.keyboard.press('Escape');
  await btn('Start this line').click();await p.locator('#playback-trigger').click();await p.locator('[data-pace="4"]').click();
  await p.waitForFunction(()=>document.querySelector('#ridership-display .value')?.textContent!=='0'&&document.querySelector('#ridership-display .value')?.textContent!=='',{timeout:30000});await btn('Pause').click();
  let saved=await save(sk);assert.equal(saved.layout.stations.length,6);assert.equal(saved.layout.lines[0].geometry.coordinates.length,22);
  await btn('Service').click();await p.getByLabel('Choose a line').selectOption('1');await btn('Timetable').click();
  const interval=p.getByRole('combobox',{name:'Departure interval'});await interval.selectOption('240');
  await p.waitForFunction(()=>document.querySelector('[data-headway]')?.textContent.includes('4'));
  await btn('Service').click();await btn('Service').click();await btn('Fit L corridor on map').click();
  await p.waitForTimeout(180);
  assert.ok(await p.locator('#route-details-panel').evaluate(e=>e.scrollTop<10));
  assert.equal(await p.locator('.ac-stop').count(),6);await shot('console-desktop');
  await btn('Inspect Bedford Av').click();await p.locator('#station-details-panel.active').getByRole('heading',{name:'Bedford Av'}).waitFor();
  await btn('Journey').click();for(const [purpose,search] of [['origin','8 Av'],['destination','Bedford Av']]){
    await p.locator('[data-pick-station='+purpose+']').click();const input=p.getByRole('combobox',{name:'Search stations by name or code'});await input.fill(search);await input.press('Enter');
  }
  await p.locator('.journey-result').waitFor();const journey=await p.locator('.journey-result').innerText();
  assert.match(journey,/Bedford Av/);assert.match(journey,/8 Av/);await shot('console-journey');
  await btn('Layers').click();await btn('Paper map').click();assert.equal(await p.locator('html').getAttribute('data-map-paper'),'day');
  await btn('Paper map').click();await btn('Export network map…').click();await p.getByText(/pixels · SVG stays sharp/).waitFor();
  const [dl]=await Promise.all([p.waitForEvent('download'),btn('Download SVG').click()]);const exported=await fs.readFile(await dl.path(),'utf8');assert.match(exported,/Bedford Av/);assert.match(exported,/STATION INDEX/);await btn('Close map export').click();await btn('Layers').click();await box();
  await p.setViewportSize({width:390,height:844});await p.reload();await ready();await box();assert.equal((await save(sk)).layout.stations.length,6);assert.ok(await p.locator('#budget-display').isVisible());
  await btn('Service').click();await p.getByLabel('Choose a line').selectOption('1');await btn('Timetable').click();assert.equal(await p.getByRole('combobox',{name:'Departure interval'}).inputValue(),'240');await shot('console-phone');
  await btn('Close inspector').click();await btn('Switch city: New York').click();await p.getByRole('dialog').getByRole('link',{name:/Bangkok/}).click();await ready();assert.match(await p.title(),/Bangkok/);
  assert.equal((await save(sk)).layout.stations.length,6);
  await btn('Track').click();
  const canvas=p.locator('.schematic-canvas'),rect=await canvas.boundingBox();const point=(lng,lat)=>({x:rect.width/2+(lng-100.5018)*6300,y:rect.height/2-(lat-13.7563)*6300});
  await canvas.click({position:point(100.492,13.739)});await canvas.click({position:point(100.511,13.743)});
  await p.waitForFunction(()=>document.querySelector('[data-map-hint]')?.textContent.includes('2 points'));await p.locator('[data-map-options]').click();await p.locator('label[for=method-tbm]').click();await p.waitForFunction(()=>document.querySelector('[data-site-survey]')?.textContent.includes('Bored alignment'));
  const price=Number(await p.locator('[data-quote-total]').getAttribute('data-quote-total'));await shot('console-phone-construction');await p.locator('#construction-options').getByRole('button',{name:'Finish',exact:true}).click();
  assert.equal((await save(bk)).layout.lines[0].properties.cost,price);assert.equal((await save(sk)).layout.stations.length,6);await box();assert.deepEqual(errors,[]);
  console.log(JSON.stringify({desktop:'1440x900',mobile:'390x844',nycStops:6,nycVertices:22,timetableSeconds:240,journey,svgBytes:exported.length,committedBangkokQuote:price,independentSaves:true,noHorizontalOverflow:true,pageErrors:errors},null,2));
 }catch(e){console.error(await p.locator('body').innerText());await shot('debug');throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
