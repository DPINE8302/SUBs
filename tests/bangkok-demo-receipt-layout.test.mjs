import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import postcss from 'postcss';
import ts from 'typescript';
import vm from 'node:vm';
import {pickLayerFocus} from '../layers-focus.ts';
import {TRACK_SPEED_BANDS} from '../track-speed-style.ts';
import {TRACK_ELEVATION_BANDS} from '../track-elevation.ts';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const appearance=read('atlas-appearance.css'), baseline=appearance.slice(0,appearance.indexOf('/* Only a failed Bangkok demo'));
const split=appearance.indexOf('/* Layers is a separate panel');
assert.ok(split>baseline.length);
const css=postcss.parse(appearance.slice(baseline.length,split));
const layersCss=postcss.parse(appearance.slice(split));
const selectors=[];
css.walkRules(rule=>selectors.push(rule));
const owner='#metro-starter-save[data-demo-save-receipt]';
const document='html.atlas-console #ui-container[data-map-mode="simple"][data-panel="map"]';
const card='.ac-start:not([hidden])';
const suffixes=new Set([
    ':has(> '+owner+')',':has(> '+owner+'):has('+card+')',
    ' > '+owner,' > '+owner+' > span',' > '+owner+' > button',':has(> '+owner+') '+card,
]);
const px=value=>{assert.match(value,/^-?\d+px$/);return Number(value.slice(0,-2));};
const gather=(rule,varName)=>rule.nodes.find(node=>node.prop===varName)?.value;
function mediaMatch(rule,w,h){
    const media=rule.parent;assert.equal(media.name,'media');
    return media.params.split(',').some(group=>{
        assert.match(group,/^\s*\((?:min|max)-(?:height|width):\d+px\)(?:\s+and\s+\((?:min|max)-(?:height|width):\d+px\))*\s*$/);
        return Array.from(group.matchAll(/\((min|max)-(width|height):(\d+)px\)/g)).every(([,op,dim,n])=>
            op==='min'?(dim==='width'?w:h)>=+n:(dim==='width'?w:h)<=+n);
    });
}
function noOverlap(a,b){return a.right<=b.left||a.left>=b.right||a.bottom<=b.top||a.top>=b.bottom;}
function model(w,h,{mode='simple',panel='map',variant='pending',visible=true,attached=true,safe=[0,0,0,0]}={}){
    // The selector conditions match the actual direct receipt and visible briefing nodes.
    const owned=(variant==='pending'||variant==='resolved')&&attached;
    const rules=selectors.filter(rule=>mode==='simple'&&panel==='map'&&owned&&mediaMatch(rule,w,h)&&
        (!rule.selector.includes(card)||visible));
    if(!rules.some(rule=>rule.selector.endsWith(' > '+owner)))return {enabled:false};
    const options={};
    for(const rule of rules){
        // Every later condition contributing a custom property is equal or higher specificity.
        for(const d of rule.nodes)if(d.type==='decl'&&d.prop.startsWith('--'))options[d.prop]=d.value;
    }
    const v=name=>options['--demo-'+name], [it,ir,ib,il]=safe;
    const bt=Math.max(7,it),br=Math.max(7,ir), dockBottom=48+54+ib;
    assert.equal(v('receipt-room'),'calc(100dvh - var(--atlas-stack) - var(--demo-receipt-top) - 13px)');
    assert.equal(v('receipt-cap'),'clamp(58px,calc(var(--demo-receipt-room) - var(--demo-card-reserve)),var(--demo-receipt-band))');
    let top=bt+ +v('receipt-top').match(/safe-area-inset-top\)\) \+ (\d+)px/)[1];
    const left=Math.max(il,+v('receipt-left').match(/max\((\d+)px/)[1])+(+(v('receipt-left').match(/\+ (\d+)px/)?.[1]??0));
    const right=w-(v('receipt-right').startsWith('max')?Math.max(8,ir):br+ +v('receipt-right').match(/\+ (\d+)px/)[1]);
    const available=h-dockBottom-top-13;
    const cap=Math.max(58,Math.min(available-px(v('card-reserve')),px(v('receipt-band'))));
    if(rules.some(rule=>gather(rule,'top')?.startsWith('min('))){
        assert.equal(gather(rules.find(rule=>gather(rule,'top')?.startsWith('min(')),'top'),
            'min(var(--demo-receipt-top),calc(100dvh - var(--atlas-stack) - var(--demo-receipt-cap) - 4px))');
        top=Math.min(top,h-dockBottom-cap-4);
    }
    const banner={left,top,right,bottom:top+cap};
    const columns=visible&&w<=539&&h>=471&&h<=530?4:(h<=500||visible&&w<=539&&h>=471&&h<=590?2:1);
    const grouped=visible&&w<=539&&h>=471&&h<=590;
    const camera=Array.from({length:4},(_,i)=>{
        const x=w-br-48*(columns-1-i%columns)-44,y=bt+(grouped?45:50)+Math.floor(i/columns)*(grouped?46:48);
        return {left:x,right:x+44,top:y,bottom:y+44};
    });
    // OSM text advance for Arial-compatible and DejaVu 8px + 10px padding measured
    // in Cloud fonts. Round the larger 90.1 right edge upward, not to the Arial width.
    const attribution={left:7,right:91,top:bt+50,bottom:bt+67};
    const briefFrame=visible?{
        left:8,right:8+Math.min(320,w-16),bottom:h-dockBottom-7,
        top:h-dockBottom-7-(rules.some(rule=>rule.selector.endsWith(' '+card))?available-cap:200)
    }:null;
    const topDismiss={left:right-53,right:right-9,top:top+7,bottom:top+51};
    return {enabled:true,banner,cap,camera,attribution,briefFrame,topDismiss,dockTop:h-dockBottom};
}

test('every rule requires the exact demo receipt on the closed Simple map; no edit to baseline banner or camera rules',()=>{
    assert.equal(selectors.length,12);
    for(const rule of selectors){
        assert.ok(rule.selector.startsWith(document));
        assert.ok(suffixes.has(rule.selector.slice(document.length)),rule.selector);
        assert.doesNotMatch(rule.toString(),/display:|visibility:|z-index:|pointer-events:|#map-inspector|animation|transition/);
    }
    assert.match(baseline,/\.ai-map-banner button\{min-width:44px;min-height:44px\}/);
    assert.match(read('index.tsx'),/uiContainer\.append\(banner\);banner\.classList\.add\('ai-map-banner'\)/);
    assert.match(read('index.tsx'),/dismiss\.setAttribute\('aria-label', 'Dismiss notice'\)/);
    assert.match(read('schematic-map.ts'),/credit\.textContent=.*'© OpenStreetMap'/);
    assert.equal((read('index.tsx').match(/const (?:north|cameraMode|plus|minus)=cameraButton\(/g)??[]).length,4);
    assert.match(baseline,/--atlas-status-h:48px;--atlas-tools-h:54px/);
    assert.match(baseline,/\.atlas-credit\{\n   left:7px;right:auto;top:calc\(max\(7px,env\(safe-area-inset-top\)\) \+ 50px\)/);
});

test('packed compact demo receipt keeps all four real 44px camera targets, the OSM link, and the briefing separate',()=>{
    for(const [w,h] of [[320,360],[320,470],[320,471],[320,501],[320,530],[320,531],[390,540],[390,590],[390,591],[390,640],
                        [539,501],[540,501],[667,300],[667,359],[667,360],[700,540]]){
        for(const visible of [true,false])for(const safe of [[0,0,0,0],[17,22,12,11]])for(const variant of ['pending','resolved']){
            const f=model(w,h,{visible,safe,variant});
            assert.ok(f.enabled,JSON.stringify({w,h,visible,safe,variant}));
            const description=JSON.stringify({w,h,visible,safe,variant,f});
            assert.ok(f.camera.every(btn=>noOverlap(f.banner,btn)&&btn.right-btn.left===44&&btn.bottom-btn.top===44),description);
            assert.ok(noOverlap(f.attribution,f.banner),description);
            if(f.briefFrame){
                assert.ok(noOverlap(f.banner,f.briefFrame),description);
                assert.ok(f.briefFrame.bottom-f.briefFrame.top>=68,description); // ≥44px content after ordinary padding.
            }
            assert.ok(f.banner.bottom<f.dockTop,description);
            assert.ok(f.topDismiss.bottom<=f.banner.bottom && f.topDismiss.left>f.banner.left,description);
            assert.equal(f.topDismiss.right-f.topDismiss.left,44);
        }
    }
    const short=model(320,501),middle=model(390,540);
    assert.deepEqual(short.banner,{left:8,right:312,top:102,bottom:206});
    assert.deepEqual(middle.banner,{left:8,right:287,top:81,bottom:215});
    assert.equal(short.briefFrame.top,212);
    assert.equal(middle.briefFrame.top,221);
});

test('long sender copy scrolls without cropping the overlaid Dismiss; excluded layouts retain stock rules',()=>{
    const receipt=selectors.find(rule=>rule.selector===document+' > '+owner);
    const text=selectors.find(rule=>rule.selector===document+' > '+owner+' > span');
    const button=selectors.find(rule=>rule.selector===document+' > '+owner+' > button');
    assert.equal(gather(receipt,'overflow'),'auto');
    assert.equal(gather(receipt,'overscroll-behavior'),'contain');
    assert.equal(gather(text,'overflow-wrap'),'anywhere');
    assert.equal(gather(button,'position'),'sticky');
    assert.equal(gather(button,'flex'),'none');
    // Large-type or a follow-up manual message can exceed the model's capped
    // geometry. Its text remains in the scroll flow, never nowrap or truncated.
    for(const [w,h] of [[320,471],[390,540],[667,300]]){
        const f=model(w,h);const suppliedTextHeight=350;
        assert.ok(suppliedTextHeight>f.cap);
        assert.doesNotMatch(receipt.toString()+text.toString(),/line-clamp|text-overflow|white-space:nowrap/);
        assert.ok(f.topDismiss.bottom<f.banner.bottom);
    }
    for(const [w,h,options] of [
        [390,540,{variant:'original-blue'}],[390,540,{variant:'original-nyc'}],[390,540,{variant:'manual'}],
        [390,540,{variant:'paid-6'}],[390,540,{attached:false}],[390,540,{mode:'street'}],
        [320,471,{panel:'open'}],[320,359,{}],[639,300,{}],[667,279,{}],[701,540,{}],[1280,960,{}],
    ])assert.equal(model(w,h,options).enabled,false,JSON.stringify({w,h,options}));
});

const layersOpen='#network-layers.open:not([inert],[hidden])';
const layerRules=[];
// The shared stylesheet also owns unrelated compact receipts. This model is
// specifically the existing starter receipt on its visible Layers shelf.
layersCss.walkRules(rule=>{if(rule.selector.includes(owner)&&rule.selector.includes(layersOpen))layerRules.push(rule);});
const leg='.ai-track-legend:not([hidden])';

function layersModel(w,h,{visible=true,inert=false,hidden=false,legend=false,safe=[0,0,0,0],...opts}={}){
    const before=model(w,h,{...opts,visible:false,safe}); // FirstDispatch hides while Layers opens.
    if(!before.enabled||!visible||inert||hidden)return {enabled:false,before,banner:before.banner};
    const rules=layerRules.filter(rule=>mediaMatch(rule,w,h)&&
        (!rule.selector.includes(leg)||(rule.selector.includes(':not(:has('+leg+'))')?!legend:legend)));
    const bottom=rules.find(rule=>gather(rule,'bottom')),side=rules.find(rule=>gather(rule,'right')?.includes('274px'));
    if(!bottom&&!side)return {enabled:false,before,banner:before.banner};
    const [it,ir,ib,il]=safe,bt=Math.max(7,it),stack=48+54+ib;
    const top=bt+50,layerRight=w-10,layerLeft=layerRight-268;
    const legendOnLeft=w>=540&&h<=500;
    const captionHeight=18 + Math.max(TRACK_ELEVATION_BANDS.length,TRACK_SPEED_BANDS.length)*(18+3) + 17 + 16;
    assert.ok(captionHeight<=160); // Title + real line count + note + padding, conservative stock-font upper bound.
    const legendWidth=w<540?w-20:legendOnLeft?165:245; // Portrait allows nearly full viewport width, not 165.
    const legendRect=legend?{
        left:legendOnLeft?Math.max(8,il):w-8-legendWidth,right:legendOnLeft?Math.max(8,il)+legendWidth:w-8,
        top:h-stack-7-captionHeight,bottom:h-stack-7,
    }:null;
    const stock=h-stack-(legend&&!legendOnLeft?203:64);
    let cap=stock,banner={...before.banner};
    if(bottom){
        const vars=rules.find(rule=>gather(rule,'--demo-layers-shelf'));
        const capRule=rules.find(rule=>rule.selector.endsWith(' > '+layersOpen));
        assert.equal(gather(vars,'--demo-layers-room'),
            'calc(100dvh - var(--atlas-stack) - max(7px,env(safe-area-inset-top)) - 50px - var(--demo-layers-lift))');
        assert.equal(gather(bottom,'bottom'),'calc(var(--atlas-stack) + 4px + var(--demo-layers-lift))');
        const lift=px(gather(vars,'--demo-layers-lift'));
        assert.equal(px(gather(vars,'--demo-layers-stock')),legend?203:64);
        assert.equal(gather(capRule,'max-block-size'),
            'min(calc(100dvh - var(--atlas-stack) - var(--demo-layers-stock)),calc(var(--demo-layers-room) - var(--demo-layers-shelf) - 7px))');
        const [minimum,rows,max]=[...gather(vars,'--demo-layers-shelf').matchAll(/(\d+)px/g)].map(m=>+m[1]);
        const room=h-stack-top-lift;
        const shelf=Math.max(minimum,Math.min(room-rows,max));
        cap=Math.min(stock,room-shelf-7);
        banner.bottom=h-stack-4-lift;
        banner.top=banner.bottom-shelf;
    }else{
        banner.right=w-(Math.max(11,ir)+274);
        if(legendOnLeft&&legend&&h>=360){
            assert.ok(rules.some(rule=>gather(rule,'left')==='calc(max(8px,env(safe-area-inset-left)) + 171px)'));
            banner.left=Math.max(8,il)+171;
        }
    }
    return {enabled:true,before,banner,legendRect,
        layer:{left:layerLeft,right:layerRight,top,bottom:top+cap},cap,stock,resized:!!bottom};
}

test('the contextual shelf checks the real visible Layers element, preserves existing controls and computes separate rectangles',()=>{
    assert.equal(layerRules.length,9);
    for(const rule of layerRules){
        assert.ok(rule.selector.startsWith(document)&&rule.selector.includes(owner)&&rule.selector.includes(layersOpen));
        assert.doesNotMatch(rule.toString(),/visibility:|pointer-events:|display:|z-index:|#map-inspector|scroll-padding|transition/);
    }
    assert.match(baseline,/scroll-padding-top:83px/);
    assert.match(baseline,/\.layer-toggle\{min-height:44px\}/);
    assert.match(baseline,/max-width:calc\(100vw - 20px\);font:650 11px\/1.3/);
    assert.match(read('index.tsx'),/Modeled heights\. Zero may be a default\./);
    for(const [w,h] of [[320,440],[320,471],[320,501],[320,640],[390,540],[390,640],[390,740],[539,591],[540,501],[599,501],
                        [600,440],[667,280],[667,300],[667,390],[700,540]]){
        for(const safe of [[0,0,0,0],[17,22,12,11],[59,0,34,0]])for(const legend of [false,true]){
            const f=layersModel(w,h,{legend,safe});
            const d=JSON.stringify({w,h,safe,legend,f});
            if(w<540&&h<640&&legend){assert.equal(f.enabled,false,d);continue;}
            assert.ok(f.enabled,d);
            assert.ok(noOverlap(f.layer,f.banner),d);
            assert.ok(noOverlap(f.before.attribution,f.banner),d);
            if(f.legendRect)assert.ok(noOverlap(f.legendRect,f.banner),d);
            assert.ok(f.before.camera.every(btn=>noOverlap(btn,f.banner)),d);
            assert.ok(f.banner.right-f.banner.left>=96 && f.banner.bottom-f.banner.top>=58,d);
            assert.ok(f.banner.bottom<f.before.dockTop,d);
            if(h<360){
                // Known Simple Bangkok masthead (the compact City button) is <176px from its safe left;
                // shifting the roomy side shelf upward cannot cover this control.
                assert.ok(f.banner.left>=Math.max(8,safe[3])+188,d);
            }
            const stockAtLeastOneRow=Math.min(f.stock,129);
            assert.ok(f.cap>=stockAtLeastOneRow,d); // Don't shrink away the existing sticky header or first full row.
            if(f.resized&&f.stock>=129){
                // Scroll jumps for the first and last native row have a 44px scrollport below the unchanged sticky region.
                const first=83,last=83+7*47,viewport=f.cap-2;
                const scrollInto=layerY=>Math.max(0,layerY+44-viewport);
                for(const row of [first,last]){
                    const shifted=row-scrollInto(row);
                    assert.ok(shifted>=83&&shifted+44<=viewport,d);
                }
            }
        }
    }
    const f=layersModel(390,740);
    assert.deepEqual(f.banner,{left:8,right:334,top:522,bottom:634});
    assert.deepEqual(f.layer,{left:112,right:380,top:57,bottom:519});
    assert.equal(layersModel(667,300,{legend:true}).resized,false);
    const depth=layersModel(390,740,{legend:true});
    assert.deepEqual(depth.banner,{left:8,right:334,top:350,bottom:462});
    assert.equal(depth.legendRect.top,475); // Width is irrelevant to these vertically disjoint rectangles.
    assert.equal(depth.layer.bottom,347);
    for(const [w,h,opts] of [[390,740,{hidden:true}],[390,740,{inert:true}],[390,740,{visible:false}],
                            [390,740,{mode:'street'}],[390,740,{panel:'open'}],[390,740,{variant:'original-blue'}],
                            [320,439,{}],[560,401,{legend:true}],[667,279,{}],[701,540,{}]]){
        assert.equal(layersModel(w,h,opts).enabled,false,JSON.stringify({w,h,opts}));
    }
});

test('actual repeated Layers callbacks keep focus/receipt ownership and restore the closed-map geometry, without dismissing the notice',()=>{
    const app=read('index.tsx');
    const section=(a,b)=>app.slice(app.indexOf(a),app.indexOf(b,app.indexOf(a)));
    const state={panel:'map',inspector:'construction'};
    const active=[],marks=new Set(),attrs=new Map();
    const node=name=>({name,isConnected:true,focus(opts){active.push({node:this,opts});},setAttribute(k,v){attrs.set(this.name+k,v);}});
    const dock=node('dock opener'),compact=node('compact opener'),close=node('Close map layers'),tracks=node('Tracks'),print=node('Print network');
    const receipt={variant:'pending',dismiss:node('Dismiss notice'),isConnected:true};
    const layers={inert:true,hidden:false,classList:{contains:k=>marks.has(k),add:k=>marks.add(k),remove:k=>marks.delete(k)},
        querySelectorAll:()=>[close,tracks,print]};
    const host={dataset:state,querySelector:key=>key==='#ap-layers'?compact:null};
    const ctx={uiContainer:host,rightPanel:layers,layersTrigger:dock,closeLayers:close,pickLayerFocus,visibleLayerControl:el=>el.isConnected,
        matchMedia:q=>({matches:q==='(max-width:700px)'}),panelOpen:false,leftPanelMode:'construction',constructionBtn:null,
        leftPanelContainer:{hidden:true,inert:true},mapActions:null,constructionPanel:null,
        clearMapLayers(){},watchInspector(){},updateRidershipVisibility(){},updateDraftOptionsToggle(){},closeMapLayers:null};
    const code=ts.transpile([section('function showPanel(', 'function selectStationForInspection('),
        section('    let layerOpener:HTMLButtonElement','    layersTrigger.onclick='),
        'globalThis.testLayers={toggleLayer,dismissLayer};'].join('\n'),{target:ts.ScriptTarget.ES2022});
    vm.runInNewContext(code,ctx);
    const at=()=>layersModel(390,740,{visible:marks.has('open'),inert:layers.inert,hidden:layers.hidden,variant:receipt.variant,panel:state.panel});
    const origin=at(),sameDismiss=receipt.dismiss;
    for(const opener of [compact,dock,compact]){
        opener.focus();ctx.testLayers.toggleLayer(opener);
        assert.equal(state.panel,'map');assert.equal(layers.inert,false);
        assert.equal(attrs.get(dock.name+'aria-expanded'),'true');
        assert.equal(active.at(-1).node,close);
        assert.equal(active.at(-1).opts.preventScroll,true);
        assert.ok(at().enabled);
        for(const control of [tracks,print,receipt.dismiss]){
            control.focus();assert.equal(active.at(-1).node,control);
        }
        receipt.variant='resolved';assert.equal(receipt.dismiss,sameDismiss);assert.ok(at().enabled);
        ctx.testLayers.dismissLayer(true);
        assert.equal(layers.inert,true);assert.equal(attrs.get(dock.name+'aria-expanded'),'false');
        assert.equal(active.at(-1).node,opener);assert.equal(active.at(-1).opts.preventScroll,true);
        assert.equal(at().enabled,false);
        assert.deepEqual(at().banner,origin.banner);
        assert.equal(receipt.dismiss,sameDismiss);assert.equal(receipt.isConnected,true);
        receipt.variant='pending';
    }
});
