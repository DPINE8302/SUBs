type Key = Pick<KeyboardEvent,'key'|'ctrlKey'|'metaKey'|'altKey'|'shiftKey'|'isComposing'|'repeat'|'defaultPrevented'>;
export function manualSaveKey(e:Key, ready:boolean, editing:boolean, modal:boolean){
    return ready&&!editing&&!modal&&!e.repeat&&!e.isComposing&&!e.defaultPrevented
        &&(e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='s';
}
export type SaveOutcome='saved'|'updated-elsewhere'|'unavailable'|'too-large'|'skipped';
export function manualSaveMessage(outcome:SaveOutcome,unbuiltPoints:number,savedMessage='Layout, balance, and clock saved on this device.'){
    if(outcome==='saved')return savedMessage+(unbuiltPoints>0?' Unfinished drawing was not saved.':'');
    if(outcome==='updated-elsewhere')return 'Save stopped: this mode’s save changed in another tab. Keep this tab open. Export layout before reloading; the export includes tracks and stations, not cash or time.';
    if(outcome==='unavailable')return 'Save failed. Your existing save was not replaced. Keep this tab open. Export layout keeps tracks and stations, not balance or time.';
    if(outcome==='too-large')return 'This layout is too large to save. Keep this tab open, remove or simplify track, then choose Save now.';
    return 'Saving is not available right now.';
}
