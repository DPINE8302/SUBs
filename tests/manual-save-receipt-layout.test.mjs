import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';

const css=readFileSync(new URL('../atlas-appearance.css',import.meta.url),'utf8');
const component=readFileSync(new URL('../atlas-inspector-views.css',import.meta.url),'utf8');
const starter=readFileSync(new URL('../first-dispatch.ts',import.meta.url),'utf8');
const start=css.indexOf('/* A transient manual Save receipt'),end=css.indexOf('/* An elapsed forecast',start);
assert.ok(start>=0&&end>start);
const added=css.slice(start,end);
const thresholds=[...added.matchAll(/max-width:(\d+)px\) and \(min-height:(\d+)px\) and \(max-height:(\d+)px/g)].map(m=>m.slice(1).map(Number));
const tallTop=Number(added.match(/--manual-receipt-top:calc\(max\(7px,env\(safe-area-inset-top\)\) \+ (\d+)px/)[1]);
const shortTop=Number(added.match(/--manual-receipt-top:calc\(max\(7px,env\(safe-area-inset-top\)\) \+ (\d+)px/g).at(-1).match(/\+ (\d+)px/)[1]);
const rightGap=Number(added.match(/right:calc\(max\(7px,env\(safe-area-inset-right\)\) \+ (\d+)px/)[1]);
const cap=Number(added.match(/--manual-receipt-cap:(\d+)px/)[1]);
const verticalGap=Number(added.match(/- var\(--manual-receipt-cap\) - (\d+)px/)[1]);

// CSS rectangle projection, not a native renderer or a screenshot assertion.
function project(w,h,{live=true,persistent=false,manual=true,top=0,right=0,left=0,bottom=0}={}){
    const briefTop=Math.max(7,top),safeRight=Math.max(7,right),safeLeft=Math.max(8,left);
    const hitsRange=([width,minHeight,maxHeight])=>w<=width&&h>=minHeight&&h<=maxHeight;
    const compact=live&&hitsRange(thresholds[0]),short=live&&hitsRange(thresholds[1]);
    const enabled=compact&&manual&&!persistent;
    const cameraCols=short?4:compact?2:1;
    const camY=briefTop+(compact?45:50),camX2=w-safeRight;
    const camera=Array.from({length:cameraCols},(_,i)=>({left:camX2-48*i-44,right:camX2-48*i,top:camY,bottom:camY+44}));
    if(!enabled)return {enabled,camera,suppressesCardCap:false};
    const rx1=safeLeft,rx2=w-(short?Math.max(8,right):safeRight+rightGap),ry1=briefTop+(short?shortTop:tallTop);
    const banner={left:rx1,right:rx2,top:ry1,bottom:ry1+cap};
    const stack=48+54+bottom,cardBottom=h-stack-7,cardTopMin=banner.bottom+verticalGap;
    const intersects=camera.some(r=>Math.min(r.right,banner.right)>Math.max(r.left,banner.left)&&Math.min(r.bottom,banner.bottom)>Math.max(r.top,banner.top));
    return {enabled,camera,banner,intersects,cardTopMin,localCardCap:cardBottom-cardTopMin};
}

test('the receipt shelf is scoped to a genuinely live card and does not change stacking, motion, dismissal or other receipts',()=>{
    assert.deepEqual(thresholds,[[539,471,590],[539,471,530]]);
    assert.match(starter,/dispatch\.hidden=phase!=='live'/);
    for(const rule of added.split('html.atlas-console #ui-container').slice(1)){
        assert.match(rule,/^:has\((?:#metro-manual-save|\.ac-start:not\(\[hidden\]\))/);
        assert.match(rule,/:has\(\.ac-start:not\(\[hidden\]\) \[data-dispatch\]:not\(\[hidden\]\)\):not\(:has\(#metro-starter-save\)\)/);
    }
    assert.doesNotMatch(added,/animation|transition|z-index|display:\s*none|visibility:\s*hidden|pointer-events/);
    assert.match(component,/\.ai-map-banner[^}]*pointer-events:auto/);
    assert.match(css,/\.ai-map-banner button\{min-width:44px;min-height:44px\}/);
    assert.match(added,/max-block-size:var\(--manual-receipt-cap\);overflow:auto;align-items:flex-start/);
});

test('short compact grid and taller compact columns leave the receipt and live card outside the camera bounds',()=>{
    const short=project(320,501),tall=project(390,540);
    assert.equal(short.camera.length,4);assert.equal(tall.camera.length,2);
    assert.equal(short.enabled,true);assert.equal(tall.enabled,true);
    assert.equal(short.intersects,false);assert.equal(tall.intersects,false);
    assert.deepEqual(short.banner,{left:8,right:312,top:102,bottom:214});
    assert.deepEqual(tall.banner,{left:8,right:287,top:57,bottom:169});
    assert.equal(short.cardTopMin,220);assert.equal(tall.cardTopMin,175);
    assert.ok(short.localCardCap>44&&tall.localCardCap>44);
    for(const [width,height] of [[320,501],[390,540]]){
        const inset=project(width,height,{top:17,right:22,left:11,bottom:12});
        assert.equal(inset.intersects,false);assert.ok(inset.localCardCap>44);
    }
});

test('resolved, persistent, non-live, ordinary-height and desktop layouts are untouched by the transient shelf',()=>{
    for(const [w,h,opts] of [[390,640,{}],[1280,900,{}],[390,540,{live:false}],[320,501,{manual:false}],[320,501,{persistent:true}]]){
        assert.equal(project(w,h,opts).enabled,false);
        assert.equal(project(w,h,opts).suppressesCardCap,false);
    }
});
