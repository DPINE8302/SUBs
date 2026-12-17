import test from 'node:test';
import assert from 'node:assert/strict';
import {manualSaveKey,manualSaveMessage} from '../save-shortcut.ts';
const evt=(opts={})=>({key:'s',ctrlKey:true,metaKey:false,altKey:false,shiftKey:false,isComposing:false,repeat:false,defaultPrevented:false,...opts});
test('manual save never captures a modified system chord, text entry or modal',()=>{
 assert.equal(manualSaveKey(evt(),true,false,false),true);
 assert.equal(manualSaveKey(evt({ctrlKey:false,metaKey:true,key:'S'}),true,false,false),true);
 for(const state of [[false,false,false],[true,true,false],[true,false,true]])assert.equal(manualSaveKey(evt(),...state),false);
 for(const flag of ['altKey','shiftKey','isComposing','repeat','defaultPrevented'])assert.equal(manualSaveKey(evt({[flag]:true}),true,false,false),false);
 assert.equal(manualSaveKey(evt({key:'ArrowDown'}),true,false,false),false);
});
test('manual save cannot misreport a rejected write or unfinished geometry',()=>{
 assert.doesNotMatch(manualSaveMessage('updated-elsewhere',0),/saved on/);
 assert.doesNotMatch(manualSaveMessage('unavailable',0),/saved on/);
 assert.match(manualSaveMessage('saved',1),/Unfinished drawing was not saved/);
 assert.match(manualSaveMessage('saved',0),/^Layout, balance, and clock saved/);
});

test('manual success preserves the active save policy supplied by the writer',()=>{
 const rush='Rush Hour setup saved. A reload restarts at 07:00.';
 assert.equal(manualSaveMessage('saved',0,rush),rush);
 assert.equal(manualSaveMessage('saved',2,rush),rush+' Unfinished drawing was not saved.');
 assert.doesNotMatch(manualSaveMessage('updated-elsewhere',0,rush),/Rush Hour setup saved/);
});
