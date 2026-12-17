import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const src=readFileSync(new URL('../index.tsx',import.meta.url),'utf8');
function part(start,end,after=0){
    const a=src.indexOf(start,after),b=src.indexOf(end,a+start.length);
    assert.ok(a>=0&&b>a);
    return src.slice(a,b);
}
const shortcuts=part("    document.addEventListener('keydown', event => {","\n}\n\nfunction setupMapLayers",src.indexOf('    renderJourneyPlannerPanel(); // Initial render'));
const source=ts.transpile([
    "let mode='draw-track',leftPanelMode='construction',panelOpen=true,stationService=null,selectedStationId=null;",
    "let suppressSave=false,ordinaryResetComplete=false,drawingLinePoints=[1,2];",
    part('function draftOptionsOpen(', 'function showPanel('),
    part('function dismissInspector(', 'function renderStationDetails('),
    "function showPanel(next){panelOpen=next;}",
    "function setMode(next){mode=next;if(next==='none')drawingLinePoints=[];}",
    shortcuts,
    "globalThis.result=()=>({open:panelOpen,mode,points:drawingLinePoints.length});",
].join('\n'),{target:ts.ScriptTarget.ES2022});

function fixture(){
    let listener;
    class Element{
        constructor(name,scope,editing=false){Object.assign(this,{name,scope,editing});}
        closest(){return this.editing?this:null;}
        focus(){document.activeElement=this;}
    }
    const inside=new Element('Radio','inspector',true),camera=new Element('Reset north','outside'),
        outsideField=new Element('Other editor','outside',true),canvas=new Element('Map','outside'),options=new Element('Options','actions');
    const document={activeElement:inside,querySelector:()=>null,addEventListener(_key,handler){listener=handler;}};
    const context={Element,document,manualSaveKey:()=>false,
        leftPanelContainer:{contains:item=>item?.scope==='inspector'},
        mapActions:{contains:item=>item?.scope==='actions',querySelector:()=>options},
        map:{getSource:()=>true,getCanvas:()=>canvas}};
    vm.runInNewContext(source,context);
    function escape(target,override={}){
        document.activeElement=target;
        const event={key:'Escape',target,preventDefault(){this.defaultPrevented=true;},...override};
        listener(event);
        return {open:context.result().open,mode:context.result().mode,points:context.result().points,focus:document.activeElement?.name,handled:!!event.defaultPrevented};
    }
    return {inside,camera,outsideField,options,escape};
}

test('Escape inside Track options closes the pane before it can cancel a two-point draft',()=>{
    const f=fixture();
    assert.deepEqual(f.escape(f.inside),{open:false,mode:'draw-track',points:2,focus:'Options',handled:true});
    assert.deepEqual(f.escape(f.options,{repeat:true}),{open:false,mode:'draw-track',points:2,focus:'Options',handled:false});
    assert.deepEqual(f.escape(f.options),{open:false,mode:'none',points:0,focus:'Map',handled:true});
});

test('the higher-priority Layers event and unrelated input keep their scope; outside focus is not stolen',()=>{
    const f=fixture();
    assert.deepEqual(f.escape(f.camera,{defaultPrevented:true}),{open:true,mode:'draw-track',points:2,focus:'Reset north',handled:true});
    assert.deepEqual(f.escape(f.outsideField),{open:true,mode:'draw-track',points:2,focus:'Other editor',handled:false});
    assert.deepEqual(f.escape(f.camera),{open:false,mode:'draw-track',points:2,focus:'Reset north',handled:true});
});
