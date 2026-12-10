// Against an existing built preview: APP_URL=http://127.0.0.1:4173/ node scripts/qa-network-print.cjs
// Uses Playwright's Chromium. Set PLAYWRIGHT_MODULE or CHROMIUM_EXECUTABLE if not installed in this project.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:process.env.HEADLESS_COMPAT==='1'?['--disable-webgl','--disable-gpu','--no-sandbox','--no-zygote','--single-process']:[]});
 const p=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
 p.setDefaultTimeout(9000);
 try{
  const errors=[];p.on('pageerror',e=>errors.push(e.message));const url=process.env.APP_URL||'http://127.0.0.1:4173/';
  const button=n=>p.getByRole('button',{name:n,exact:true});
  async function studio(){await button('Layers').click();await button('Export network map…').click();await p.getByRole('dialog').waitFor();}
  async function close(){await button('Close map export').click();await button('Layers').click();}
  await p.goto(url);await p.locator('#map[data-atlas-ready=true]').waitFor();await studio();
  await p.getByText('Place a station or build some track before exporting a map.').waitFor();
  assert.ok(await button('Download PNG').isDisabled());await close();
  await button('Service').click();await button('Build & saves').click();await button('Play MRT Blue Line corridor').click();
  await button('Pause').click();await studio();await p.getByText(/pixels · SVG stays sharp/).waitFor();
  async function download(kind){const [dl]=await Promise.all([p.waitForEvent('download'),button('Download '+kind).click()]);assert.equal(await dl.failure(),null);assert.match(dl.suggestedFilename(),new RegExp('\\.'+kind+'$','i'));return fs.readFile(await dl.path());}
  const svg=(await download('SVG')).toString();
  const summary=await p.evaluate(s=>{
   const doc=new DOMParser().parseFromString(s,'image/svg+xml'),root=doc.documentElement;
   return {error:!!doc.querySelector('parsererror'),stops:[...doc.querySelectorAll('[data-station] title')].map(n=>n.textContent),vertices:doc.querySelector('[data-route] path').getAttribute('d').match(/[ML]/g).length,w:+root.getAttribute('width'),h:+root.getAttribute('height')};
  },svg);
  assert.equal(summary.error,false);assert.deepEqual(summary.stops,['BL28 Hua Lamphong','BL29 Wat Mangkon','BL30 Sam Yot','BL31 Sanam Chai','BL32 Itsaraphap','BL01 Tha Phra']);
  assert.equal(summary.vertices,90);assert.match(svg,/ODbL/);assert.match(svg,/STATION INDEX/);
  const png=await download('PNG');assert.equal(png.subarray(1,4).toString(),'PNG');assert.equal(png.readUInt32BE(16),summary.w);assert.equal(png.readUInt32BE(20),summary.h);
  if(process.env.PNG_PROOF)await fs.writeFile(process.env.PNG_PROOF,png);
  if(process.env.SCREENSHOT)await p.screenshot({path:process.env.SCREENSHOT,type:'jpeg',quality:84});
  await p.getByLabel('Paper').selectOption('night');await p.getByText(/pixels · SVG stays sharp/).waitFor();
  await p.getByLabel('Name stations on the map').uncheck();await p.getByText(/pixels · SVG stays sharp/).waitFor();
  const dark=(await download('SVG')).toString();assert.ok(dark.includes('fill="#152925"')&&!dark.includes('paint-order="stroke"'));assert.ok(dark.includes('>BL30 Sam Yot</text>'));
  await p.keyboard.press('Escape');await p.getByRole('dialog').waitFor({state:'hidden'});
  assert.ok(await button('Export network map…').isVisible());
  await p.setViewportSize({width:390,height:844});
  await button('Export network map…').click();await p.getByText(/pixels · SVG stays sharp/).waitFor();
  const box=await p.getByRole('dialog').boundingBox();assert.ok(box.x>=0&&box.x+box.width<=390&&box.y>=0&&box.height<=844);
  await download('PNG');await close();assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  // New URL must snapshot its own game network: eight stations and a completely different alignment.
  await p.goto(url+'?challenge=arl2018');await p.locator('[data-map-ready=true]').waitFor();await studio();await p.getByText(/pixels · SVG stays sharp/).waitFor();
  const arl=(await download('SVG')).toString();assert.match(arl,/ARL historical replay/);assert.match(arl,/Suvarnabhumi/);assert.equal((arl.match(/data-station="/g)||[]).length,8);
  assert.deepEqual(errors,[]);console.log(JSON.stringify({desktop:'1440x900',phone:'390x844',blueLine:summary,pngBytes:png.length,arlStops:8,pageErrors:errors},null,2));
 }catch(e){if(process.env.QA_DEBUG){console.error(await p.locator('body').innerText());await p.screenshot({path:process.env.QA_DEBUG,type:'jpeg'});}throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
