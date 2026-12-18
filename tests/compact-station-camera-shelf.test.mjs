import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const css=read('atlas-appearance.css'),consoleCss=read('atlas-console.css'),base=read('atlas-inspector-views.css');
const app=read('index.tsx'),intro=read('first-dispatch.ts');
const block=css.slice(css.indexOf('/* Keep the Station sheet unchanged.'),css.indexOf('/* Small first-run layouts'));
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,hi));
const rect=(x,y,w=44,h=44)=>({x,y,w,h});
const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*
    Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
const inRect=(x,y,r)=>r.x<=x&&x<r.x+r.w&&r.y<=y&&y<r.y+r.h;

// CSS geometry and stacking model; actual browser pointer verification is separate.
function model(w,h,{top=0,bottom=0,right=0,supportsRound=true,banner=false,mode='simple',pane='station-details',experience,open=true}={}){
    const stack=102+bottom, cap=h-stack-Math.max(58,top+54);
    const panelHeight=Math.min(w<=359&&h>=600?clamp(.4*h,248,276):clamp(.36*h,225,304),cap);
    const panelTop=h-stack-5-panelHeight;
    const cameraTop=Math.max(7,top)+50;
    const space=panelTop-cameraTop-6,room=Math.min(space,280-space);
    const enabled=supportsRound&&!banner&&mode==='simple'&&pane==='station-details'&&!experience&&open&&w>=300&&w<=539&&h>=501&&h<=720;
    const columns=enabled?1+Math.floor(clamp(room-44,0,48)/48):h<=500?2:1;
    const shelfFor=c=>{
        const width=44*c+4*(c-1);
        return ['Reset north','Tilt city map','Zoom in','Zoom out'].map((label,i)=>({
            label,box:rect(w-Math.max(7,right)-width+(i%c)*48,cameraTop+Math.floor(i/c)*48),
        }));
    };
    const sheet=rect(8,panelTop,w-16,panelHeight),close=rect(w-55,panelTop+2);
    const hit=buttons=>buttons.find(({box})=>inRect(close.x+22,close.y+22,box))?.label??'Close inspector';
    const current=shelfFor(columns),stock=shelfFor(h<=500?2:1);
    return {enabled,columns,sheet,close,current,stock,center:hit(current),oldCenter:hit(stock)};
}
test('Station-only CSS matches the actual compact sheet, camera, button and briefing owners',()=>{
    assert.match(css,/--atlas-status-h:48px;--atlas-tools-h:54px/);
    assert.match(css,/height:min\(clamp\(225px,36dvh,304px\),var\(--atlas-sheet-cap\)\)/);
    assert.match(css,/height:min\(clamp\(248px,40dvh,276px\),var\(--atlas-sheet-cap\)\)/);
    assert.match(css,/\.ai-camera\{top:calc\(max\(7px,env\(safe-area-inset-top\)\) \+ 50px\);right:max\(7px,env\(safe-area-inset-right\)\);bottom:auto;gap:4px}/);
    assert.match(css,/\.map-dismiss\{width:44px;min-height:44px;height:44px}/);
    assert.match(consoleCss,/\.map-dismiss\{top:1px;right:2px/);
    assert.match(base,/\.ai-camera\s*\{[^}]*z-index:4/);
    assert.match(app,/closePanel.setAttribute\('aria-label','Close inspector'\)/);
    assert.match(intro,/parent.dataset.panel==='open'/);
    assert.match(app,/uiContainer.append\(cameraControls,trackLegend\)/);
    assert.match(block,/@supports \(inline-size:round\(down,48px,48px\)\)/);
    assert.match(block,/\(min-width:300px\) and \(max-width:539px\) and \(min-height:501px\) and \(max-height:720px\)/);
    assert.match(block,/\[data-map-mode="simple"\]\[data-panel="open"\]\[data-inspector="station-details"\]:not\(\[data-experience\],:has\(> \.ai-map-banner:not\(\[hidden\]\)\)\) > \.ai-camera/);
    assert.match(block,/min\(var\(--station-shelf-sheet\),var\(--atlas-sheet-cap\)\)/);
    assert.match(block,/grid-template-columns:repeat\(auto-fit,44px\)/);
    assert.doesNotMatch(block,/^\s*(?:height|bottom|transform|pointer-events):|#map-inspector|\.map-dismiss/m);
});
test('both native red reference rectangles and the narrow modeled reference obtain a real 44px Close gap',()=>{
    for(const [w,h,before] of [[390,501,'Zoom in'],[390,540,'Zoom out'],[320,550,'Zoom out']]){
        const m=model(w,h);
        assert.equal(m.oldCenter,before);
        assert.equal(m.columns,2);
        assert.equal(m.center,'Close inspector');
        assert.ok(m.current.every(({box})=>box.w===44&&box.h===44&&!overlap(m.sheet,box)));
        assert.ok(m.current.every(({box})=>m.sheet.y-(box.y+box.h)>=6));
    }
});
test('safe-area alternatives only use two rows with measured room and preserve the ordinary stack otherwise',()=>{
    for(const [w,h] of [[390,590],[320,640],[320,700]]){
        const m=model(w,h,{top:59,bottom:34});
        assert.equal(m.columns,2);
        assert.equal(m.center,'Close inspector');
        assert.ok(m.current.every(({box})=>!overlap(m.sheet,box)));
    }
    for(const [w,h,opts] of [[390,500,{}],[390,590,{}],[390,700,{top:59,bottom:34}],
        [390,501,{top:59,bottom:34}],[320,740,{top:59,bottom:34}],
        [390,540,{banner:true}],[390,540,{mode:'street'}],[390,540,{pane:'route-details'}],
        [390,540,{pane:'journey-planner'}],[390,540,{pane:'construction'}],[390,540,{open:false}],
        [390,540,{experience:'rush'}],[390,540,{experience:'arl'}],[390,540,{supportsRound:false}]]){
        const m=model(w,h,opts);
        assert.deepEqual(m.current,m.stock);
    }
});
