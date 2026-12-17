import test from 'node:test';
import assert from 'node:assert/strict';
import {pickLayerFocus} from '../layers-focus.ts';
const header={id:'ap-layers',visible:true}, dock={id:'layers-trigger',visible:true};
const usable=x=>x.visible;
test('close and escape can prefer each actual layer opener',()=>{
 assert.equal(pickLayerFocus(usable,header,dock)?.id,'ap-layers');
 assert.equal(pickLayerFocus(usable,dock,header)?.id,'layers-trigger');
});
test('a removed or hidden opener falls back to a usable equivalent',()=>{
 assert.equal(pickLayerFocus(usable,{id:'ap-layers',visible:false},dock)?.id,'layers-trigger');
 assert.equal(pickLayerFocus(usable,undefined,null),undefined);
});
