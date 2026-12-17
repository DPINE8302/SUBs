import test from 'node:test';
import assert from 'node:assert/strict';
import {serviceBounds,serviceFitInsets} from '../service-fit.ts';
const route=(id,coordinates)=>({id,geometry:{coordinates}});
const tracks=[route('L',[[-74,40.7],[-73.94,40.72]]),route('6',[[-73.98,40.73],[-73.96,40.79]])];
test('selecting the 6 does not use the first route or include its other town bounds',()=>{
 assert.deepEqual(serviceBounds(tracks,'6'),{west:-73.98,south:40.73,east:-73.96,north:40.79,features:1});
 assert.deepEqual(serviceBounds(tracks,null),{west:-74,south:40.7,east:-73.94,north:40.79,features:2});
 assert.equal(serviceBounds([tracks[1]],'L'),null);
 assert.equal(serviceBounds([],null),null);
});
test('desktop side panel and phone bottom sheet reserve their actual covered regions',()=>{
 const desktop={left:0,top:0,right:1363,bottom:936,width:1363,height:936};
 assert.deepEqual(serviceFitInsets(desktop,{left:9,top:9,right:335,bottom:749,width:326,height:740}),{top:62,right:56,bottom:48,left:353});
 const phone={left:0,top:0,right:390,bottom:844,width:390,height:844};
 assert.deepEqual(serviceFitInsets(phone,{left:8,top:420,right:382,bottom:740,width:374,height:320}),{top:62,right:56,bottom:442,left:28});
 assert.equal(serviceFitInsets(phone,{left:8,top:90,right:382,bottom:740,width:374,height:650}),null);
});
