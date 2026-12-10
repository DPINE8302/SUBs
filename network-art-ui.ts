import type {NetworkArt} from './network-art';
import './network-art.css';
export function attachNetworkPrint(panel:HTMLElement,getLayout:()=>NetworkArt){
 const open=document.createElement('button');open.type='button';open.className='network-print-open';open.textContent='Export network map…';
 open.setAttribute('aria-haspopup','dialog');panel.append(open);
 const d=document.createElement('dialog');d.className='network-print-dialog';d.setAttribute('aria-labelledby','network-print-heading');
 d.innerHTML=`<div class="np-wrap"><header><div><small>NETWORK ATLAS</small><h2 id="network-print-heading">Export network map</h2></div><button type="button" class="np-close" aria-label="Close map export">×</button></header>
 <p>Take a geographic print of the network on your map. This exports artwork, not a saved game.</p>
 <div class="np-body"><figure><img alt="Preview of your network map"><figcaption>Preview · north is up</figcaption></figure>
 <div class="np-settings"><h3>Print settings</h3>
 <label>Paper <select data-theme><option value="paper">Daylight</option><option value="night">Night</option></select></label>
 <label class="np-check"><input type="checkbox" checked data-labels> Name stations on the map</label>
 <p>Every station is listed in the index, even where names overlap on the map.</p>
 <div class="np-actions"><button type="button" data-export="png">Download PNG</button><button type="button" data-export="svg">Download SVG</button></div>
 <output role="status" data-status></output></div></div></div>`;
 document.body.append(d);
 const img=d.querySelector('img')!,theme=d.querySelector<HTMLSelectElement>('[data-theme]')!,labels=d.querySelector<HTMLInputElement>('[data-labels]')!,status=d.querySelector('output')!;
 const buttons=Array.from(d.querySelectorAll<HTMLButtonElement>('[data-export]'));
 let worker:Worker|null=null,seq=0,url='',svg='',width=0,height=0;
 const ready=(value:boolean)=>buttons.forEach(b=>b.disabled=!value);
 const clear=()=>{svg='';img.hidden=true;img.removeAttribute('src');if(url)URL.revokeObjectURL(url);url='';ready(false);};
 function draw(layout?:NetworkArt){
   if(!worker)return;clear();status.textContent='Preparing your network map…';
   worker.postMessage({generation:++seq,options:{dark:theme.value==='night',labels:labels.checked},layout});
 }
 function start(){
  const layout=getLayout();clear();d.showModal();
  try{
   worker=new Worker(new URL('./network-art.worker.ts',import.meta.url),{type:'module'});
   worker.onerror=()=>{ready(false);status.textContent='Map export is unavailable. Close this window and try again.';};
   worker.onmessage=e=>{
    if(!d.open||e.data.generation!==seq)return;
    if(e.data.error){status.textContent=e.data.error;return;}
    svg=e.data.svg;width=e.data.width;height=e.data.height;
    url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}));
    const id=seq;
    img.onload=()=>{if(d.open&&seq===id&&img.naturalWidth){ready(true);status.textContent=width+' × '+height+' pixels · SVG stays sharp at any size.';}};
    img.onerror=()=>{if(seq===id){clear();status.textContent='The map preview could not be rendered.';}};
    img.src=url;img.hidden=false;
   };
   draw(layout);
  }catch{clear();status.textContent='Your browser could not start the map renderer.';}
 }
 function download(blob:Blob,ext:string){
  const out=URL.createObjectURL(blob),a=document.createElement('a');a.href=out;a.download='Metro-Atlas-'+(getLayout().city??'bangkok')+'-Network.'+ext;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(out),10000);
 }
 buttons.forEach(b=>b.onclick=async()=>{
   if(!svg||!d.open)return;
   if(b.dataset.export==='svg'){download(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}),'svg');status.textContent='SVG download started.';return;}
   const id=seq;ready(false);status.textContent='Rendering PNG…';
   try{
      const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
      const ctx=canvas.getContext('2d');if(!ctx)throw Error();ctx.drawImage(img,0,0,width,height);
      const blob=await new Promise<Blob|null>(r=>canvas.toBlob(r,'image/png'));
      canvas.width=canvas.height=1;if(!blob)throw Error();
      if(d.open&&seq===id){download(blob,'png');status.textContent='PNG download started.';}
   }catch{if(d.open&&seq===id)status.textContent='PNG rendering failed. SVG is still available.';}
   finally{if(d.open&&seq===id)ready(true);}
 });
 open.onclick=start;theme.onchange=()=>draw();labels.onchange=()=>draw();
 d.querySelector<HTMLButtonElement>('.np-close')!.onclick=()=>d.close();
 d.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();d.close();}else e.stopPropagation();});
 d.addEventListener('close',()=>{seq++;worker?.terminate();worker=null;clear();open.focus({preventScroll:true});});
}
