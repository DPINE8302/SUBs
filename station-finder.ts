// Station directory. A native modal keeps type-ahead, map hotkeys and
// focus separate. Data comes from the active layout, never a fixed city list.
export type FindPurpose='inspect'|'origin'|'destination';
type Row={id:string|number;name:string;anchor:readonly [number,number]};
type Options={
  host:HTMLElement; stations:()=>Row[];
  canOpen:(purpose:FindPurpose)=>boolean;
  select:(id:Row['id'],purpose:FindPurpose)=>void;
  cancel?:(purpose:FindPurpose,dialog:HTMLDialogElement)=>void;
};
export function createStationFinder({host,stations,canOpen,select,cancel}:Options) {
    const trigger=document.createElement('button');
    trigger.type='button';trigger.className='station-find-trigger';
    trigger.dataset.compactReady='true';
    trigger.setAttribute('aria-haspopup','dialog');
    trigger.setAttribute('aria-label','Find station');
    trigger.setAttribute('aria-keyshortcuts','Control+K Meta+K');
    const mac=/Mac|iPhone|iPad/.test(navigator.platform);
    trigger.innerHTML='<span>Find station</span><kbd>'+(mac?'⌘ K':'Ctrl K')+'</kbd>';
    const dialog=document.createElement('dialog');dialog.className='station-finder';
    dialog.setAttribute('aria-labelledby','station-finder-title');
    dialog.innerHTML=`<div class="sf-heading"><div><small>NETWORK DIRECTORY</small><h2 id="station-finder-title">Find a station</h2></div><button class="sf-close" type="button" aria-label="Close station finder">×</button></div>
      <input id="station-finder-input" type="search" autocomplete="off" spellcheck="false" aria-label="Search stations by name or code" placeholder="Search by station name or code…" role="combobox" aria-expanded="true" aria-controls="station-finder-list" aria-autocomplete="list">
      <div id="station-finder-list" role="listbox" aria-label="Matching stations"></div>
      <p class="sf-status" role="status"></p><footer><span>↑ ↓ to choose</span><span>Enter to select</span><span>Esc to close</span></footer>`;
    const input=dialog.querySelector('input')!;
    const list=dialog.querySelector<HTMLElement>('[role=listbox]')!;
    const status=dialog.querySelector<HTMLElement>('.sf-status')!;
    const term=(s:string)=>s.normalize('NFKC').trim().toLocaleLowerCase();
    let purpose:FindPurpose='inspect', all:Row[]=[], matches:Row[]=[], active=0;
    function choose(i:number){
        const shown=matches[i];
        if(!dialog.open||!shown)return;
        const current=stations(),station=current.find(row=>row.id===shown.id);
        // A file already being read can replace the layout while the directory is open.
        if(!station||station.name!==shown.name||station.anchor?.[0]!==shown.anchor?.[0]||station.anchor?.[1]!==shown.anchor?.[1]){
            all=current;render();
            status.textContent='The station list changed. Choose a station again. '+status.textContent;
            input.focus({preventScroll:true});
            return;
        }
        dialog.close();select(shown.id,purpose);
    }
    function dismiss(){
        if(!dialog.open)return;
        const canceled=purpose;
        dialog.close();
        cancel?.(canceled,dialog);
    }
    function mark(){
        input.removeAttribute('aria-activedescendant');
        Array.from(list.children).forEach((el,i)=>{
            el.setAttribute('aria-selected',String(i===active));
            if(i===active){input.setAttribute('aria-activedescendant',el.id);el.scrollIntoView({block:'nearest'});}
        });
    }
    function render(){
        const query=term(input.value), words=query.split(/\s+/);
        const filtered=all.filter(r=>words.every(w=>term(r.name).includes(w)));
        if(query)filtered.sort((a,b)=>Number(term(b.name).startsWith(query))-Number(term(a.name).startsWith(query)));
        matches=filtered.slice(0,40);active=0;list.replaceChildren();
        matches.forEach((r,i)=>{
            const item=document.createElement('div');item.setAttribute('role','option');item.id='sf-result-'+i;
            item.textContent=r.name;item.onclick=()=>{if(list.children[i]===item)choose(i);};list.append(item);
        });
        status.textContent=!all.length?'No stations built yet. Place a stop or load a corridor.':!matches.length?'No station matches that search.':filtered.length>matches.length?'Showing the first 40 of '+filtered.length+' results. Type to narrow them down.':filtered.length+' station'+(filtered.length===1?'':'s');
        mark();
    }
    function open(next:FindPurpose){
        if(!canOpen(next)||dialog.open)return false;
        purpose=next;all=stations();input.value='';
        dialog.querySelector('h2')!.textContent=next==='inspect'?'Find a station':next==='origin'?'Choose your origin':'Choose your destination';
        dialog.showModal();render();input.focus();return true;
    }
    input.oninput=render;
    input.onkeydown=e=>{
        if(e.isComposing)return;
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss();return;}
        if(e.key==='ArrowDown'||e.key==='ArrowUp'){
            e.preventDefault();active=Math.min(matches.length-1,Math.max(0,active+(e.key==='ArrowDown'?1:-1)));mark();
        }else if(e.key==='Enter'){e.preventDefault();if(!e.repeat)choose(active);}
    };
    dialog.querySelector<HTMLButtonElement>('.sf-close')!.onclick=dismiss;
    dialog.oncancel=e=>{if(purpose!=='inspect'){e.preventDefault();dismiss();}};
    dialog.onclick=e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dismiss()};
    trigger.onclick=()=>open('inspect');
    document.addEventListener('keydown',e=>{
        if(!e.repeat&&!e.altKey&&!e.shiftKey&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
            if(dialog.open){e.preventDefault();input.focus();}else if(open('inspect'))e.preventDefault();
        }
    });
    host.insertBefore(trigger,host.querySelector('.clock-slot'));document.body.append(dialog);
    return {open,trigger};
}
