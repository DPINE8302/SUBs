// Actual 3-click construction in the mapped Union Square window. No injected state.
const assert=require('node:assert/strict'),fs=require('node:fs/promises');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({args:process.env.HEADLESS_COMPAT==='1'?['--disable-webgl','--disable-gpu','--no-sandbox','--no-zygote','--single-process']:[]});
 const p=await browser.newPage({viewport:{width:1440,height:900}});
 p.setDefaultTimeout(15000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const btn=name=>p.getByRole('button',{name,exact:true});
 try{
    await p.goto((process.env.APP_URL||'http://127.0.0.1:4173/')+'?city=new-york&map=simple');
    await p.waitForFunction(()=>Number(document.querySelector('#map').dataset.extrudedBuildings)>900);
    if(await btn('Tilt city map').getAttribute('aria-pressed')==='true')await btn('Tilt city map').click();
    await btn('Reset north').click();
    await btn('Build my own').click();await btn('Build tracks').click();
    const canvas=p.locator('.schematic-canvas');
    for(const [x,y] of [[644,513],[733,547],[778,439]])await canvas.click({position:{x,y}});
    await p.waitForFunction(()=>document.querySelector('[data-alignment-review]')?.textContent.includes('mapped building exposures'));
    const text=await p.locator('[data-alignment-review]').innerText();assert.match(text,/modeled, radius/);
    const cost=Number(await p.locator('[data-quote-total]').getAttribute('data-quote-total'));
    assert.ok(cost>1000000);
    await p.getByLabel('Next map click').selectOption('1');
    await canvas.click({position:{x:752,y:574}});
    await p.waitForFunction(old=>{const n=Number(document.querySelector('[data-quote-total]').dataset.quoteTotal);return n>0&&n!==old;},cost);
    await p.locator('#construction-options').getByRole('button',{name:'Undo',exact:true}).click();
    await p.waitForFunction(old=>Number(document.querySelector('[data-quote-total]').dataset.quoteTotal)===old,cost);
    await p.getByRole('button',{name:'Redo edit'}).click();
    await p.waitForFunction(old=>{const n=Number(document.querySelector('[data-quote-total]').dataset.quoteTotal);return n>0&&n!==old;},cost);
    await p.locator('#construction-options').getByRole('button',{name:'Undo',exact:true}).click();
    await p.waitForFunction(old=>Number(document.querySelector('[data-quote-total]').dataset.quoteTotal)===old,cost);
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('metro-atlas.new-york.sandbox.v1'))?.layout.lines.length??0),0);
    await btn('Map layers').click();await p.getByRole('checkbox',{name:'Track elevations'}).check();
    await p.getByRole('complementary',{name:'Track legend'}).getByText('Built rail elevation').waitFor();
    await p.getByRole('complementary',{name:'Track legend'}).getByText('Relative to local ground.').waitFor();
    if(process.env.QA_ARTIFACTS)await p.screenshot({path:process.env.QA_ARTIFACTS+'/02-real-dark-quote.png'});
    await btn('Close map layers').click();await btn('Tilt city map').click();
    await btn('Day or night map').click();
    await p.waitForFunction(()=>document.documentElement.dataset.mapPaper==='day');
    if(process.env.QA_ARTIFACTS)await p.screenshot({path:process.env.QA_ARTIFACTS+'/06-real-light-quote.png'});
    await p.locator('#construction-options').getByRole('button',{name:'Finish',exact:true}).click();
    const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem('metro-atlas.new-york.sandbox.v1')));
    assert.equal(saved.layout.lines.length,1);assert.ok(saved.layout.lines[0].geometry.coordinates.length>3);
    assert.equal(saved.layout.lines[0].properties.speedZones.length,1);
    assert.equal(saved.layout.lines[0].properties.cost,cost);
    assert.equal(saved.progress.budget,5000000000-cost);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({quote:cost,builtVertices:saved.layout.lines[0].geometry.coordinates.length,
        speedZones:saved.layout.lines[0].properties.speedZones,observed:text,noPageErrors:true}));
 }catch(e){console.error((await p.locator('body').innerText()).slice(0,14000));if(process.env.QA_ARTIFACTS)await p.screenshot({path:process.env.QA_ARTIFACTS+'/06-quote-failure.png'});throw e;}
 finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
