// Runs against a local build or an equivalent deployed Metro Atlas.
// Artifacts are private parity QA evidence, not release-ready proof.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({args:process.env.HEADLESS_COMPAT==='1'?['--disable-webgl','--disable-gpu','--no-sandbox','--no-zygote','--single-process']:[]});
 const p=await browser.newPage({viewport:process.env.QA_REFERENCE_SCALE==="1"?{width:2048,height:1245}:{width:1440,height:900}});
 p.setDefaultTimeout(12000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const btn=name=>p.getByRole('button',{name,exact:true});
 const shot=async key=>{if(process.env.QA_ARTIFACTS){await fs.mkdir(process.env.QA_ARTIFACTS,{recursive:true});await p.screenshot({path:path.join(process.env.QA_ARTIFACTS,key+'.png')});}};
 const ready=()=>p.locator('#map[data-atlas-ready=true]').waitFor();
 const read=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('metro-atlas.new-york.sandbox.v1')));
 try{
  await p.goto((process.env.APP_URL||'http://127.0.0.1:4173/')+'?city=new-york');
  await ready();
  await p.waitForFunction(()=>Number(document.querySelector('#map').dataset.buildingCount)>1000);
  await shot('04-pitched-real-buildings');
  await btn('Tilt city map').click();
  assert.equal(await btn('Tilt city map').getAttribute('aria-pressed'),'false');
  await btn('Tilt city map').click();
  assert.equal(await btn('Tilt city map').getAttribute('aria-pressed'),'true');
  await btn('Start this line').click();await btn('Pause').click();
  await btn('Build').click();await p.getByRole('button',{name:/Add the 6 · /}).click();
  if(await btn('Pause').isVisible())await btn('Pause').click();
  assert.equal((await read()).layout.stations.length,16);
  await btn('Service').click();await p.getByLabel('Choose a line').selectOption('2');
  const routePanel=p.locator('#route-details-panel');
  await routePanel.getByRole('region',{name:'Active trains'}).getByText(/Train \d+/).first().waitFor();
  const serviceControl=p.locator('#playback-trigger');
  await serviceControl.click();await p.locator('[data-pace="4"]').click();
  await btn('Run').click();
  await routePanel.getByRole('region',{name:'Station totals'}).locator('.ai-bar').filter({hasText:'Union Sq'}).first().waitFor({timeout:60000});
  await btn('Pause').click();await btn('Show ridership map').click();
  assert.equal(await btn('Hide ridership map').getAttribute('aria-pressed'),'true');
  await shot('03-route-ridership');
  await btn('Inspect 14 St-Union Sq (6)').click();
  const station=p.locator('#station-details-panel');
  await station.getByRole('region',{name:'Departures'}).waitFor();
  await station.getByText('L ↔ 6 · MTA minimum 3 min').waitFor();
  await station.getByRole('region',{name:'Station ridership'}).locator('.ai-bar').first().waitFor();
  await station.getByRole('button',{name:/14 St-Union Sq.*MTA platform link/}).click();
  assert.equal(await station.getByRole('heading',{level:3}).textContent(),'14 St-Union Sq');
  await shot('01-station');
  await btn('Build').click();await btn('Layers').click();
  assert.ok(await p.locator('#construction-panel').isVisible());assert.ok(await p.locator('#network-layers').isVisible());
  await shot('02-construction-layers');
  await btn('Close map layers').click();
  await p.setViewportSize({width:390,height:844});await p.reload();await ready();
  assert.equal((await read()).layout.stations.length,16);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
  await shot('mobile-390');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({workingDesktopControls:true,restoredMobile:true,observedStationAndRoute:true}));
 }catch(e){console.error((await p.locator('body').innerText()).slice(0,14000));await shot('reference-test-failure');throw e;}
 finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
