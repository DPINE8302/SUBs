// Test a built preview with Playwright; set APP_URL to test another deployment.
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({args:process.env.HEADLESS_COMPAT==='1'?['--disable-webgl','--disable-gpu','--no-sandbox','--no-zygote','--single-process']:[]});
 const p=await browser.newPage({viewport:{width:1440,height:900}});
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const btn=name=>p.getByRole('button',{name,exact:true});
 const read=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('metro-atlas.new-york.sandbox.v1')));
 try{
  await p.goto((process.env.APP_URL||'http://127.0.0.1:4173/')+'?city=new-york');
  await btn('Start this line').click();await btn('Pause').click();
  const base=await read();
  await btn('Build').click();
  await p.getByRole('button',{name:/Add the 6 · /}).click();
  await p.locator('[data-nyc-jobs]').filter({hasText:'306,779 Census job links across the L and 6'}).waitFor({state:'attached'});
  const added=await read();
  assert.equal(added.layout.stations.length,16);
  assert.equal(added.layout.lines[1].geometry.coordinates.length,165);
  assert.equal(Math.round(base.progress.budget-added.progress.budget),294746650);
  assert.deepEqual(added.layout.lines[0],base.layout.lines[0]);
  await btn('Journey').click();
  for(const [purpose,search] of [['origin','Bedford Av'],['destination','Grand Central']]){
   await p.locator('[data-pick-station='+purpose+']').click();
   const input=p.getByRole('combobox',{name:'Search stations by name or code'});await input.fill(search);await input.press('Enter');
  }
  const route=p.locator('.journey-result[data-transfers="1"]');
  await route.waitFor({timeout:12000});
  const description=await route.innerText();
  assert.match(description,/Bedford Av/);assert.match(description,/Grand Central/);
  assert.match(description,/Transfer 3m 00s|Transfer 3m 0s|Transfer 3m/);
  if(process.env.QA_ARTIFACTS)await p.screenshot({path:process.env.QA_ARTIFACTS+'/nyc-union-square.jpg',type:'jpeg',quality:86});
  await p.setViewportSize({width:390,height:844});await p.reload();
  await p.locator('#map[data-atlas-ready=true]').waitFor();
  const restored=await read();assert.equal(restored.layout.stations.length,16);
  await p.locator('[data-nyc-jobs]').filter({hasText:'306,779 Census job links across the L and 6'}).waitFor({state:'attached'});
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({description,stations:16,sixVertices:165,additionCost:294746650,mobileRestored:true,pageErrors:errors}));
 }catch(e){console.log((await p.locator('body').innerText()).slice(0,16000));throw e;}
 finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
