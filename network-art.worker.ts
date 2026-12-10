import {networkPrint,type NetworkArt,type PrintOptions} from './network-art';
let layout:NetworkArt|undefined;
self.onmessage=(e:MessageEvent<{layout?:NetworkArt;options:PrintOptions;generation:number}>)=>{
 const {options,generation}=e.data;
 try{
  if(e.data.layout)layout=e.data.layout;
  if(!layout)throw Error('Open the map studio again to load your network.');
  self.postMessage({generation,...networkPrint(layout,options)});
 }catch(e){self.postMessage({generation,error:e instanceof Error?e.message:'Could not render this network.'});}
};
