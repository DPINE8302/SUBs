/** The compact menu and desktop dock control one disclosure. Restore to its actual opener. */
export const TOGGLE_LAYERS='metro:toggle-layers';
export const DISMISS_LAYERS='metro:dismiss-layers';

export function pickLayerFocus<T>(available:(node:T)=>boolean,...candidates:(T|null|undefined)[]):T|undefined{
    for(const candidate of candidates)if(candidate!=null&&available(candidate))return candidate;
}
export function visibleLayerControl(node:HTMLElement){
    return node.isConnected&&node.getClientRects().length>0&&!node.closest('[hidden],[inert]')&&!(node instanceof HTMLButtonElement&&node.disabled);
}
