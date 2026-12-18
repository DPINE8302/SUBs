type State={points:number;geometryIssue?:string;waterBlocked:boolean;surveyPending:boolean;overBudget:boolean;ready:boolean};
export function trackGuidance(s:State){
    if(s.points<2)return {reason:'points',priceLabel:'No track yet',instructions:'Tap two or more points. Tap near a station to snap to it.'};
    if(s.geometryIssue)return {reason:'geometry',priceLabel:'Alignment needs edits',instructions:s.geometryIssue+' Use Undo or edit a handle.'};
    if(s.waterBlocked)return {reason:'water',priceLabel:'Water crossing blocked',instructions:'Water crossing blocked at this elevation. In Options, lower Cut & Cover below 0 m, choose Bored tunnel, or raise Viaduct above 0 m.'};
    if(s.surveyPending)return {reason:'survey',priceLabel:'Surveying…',instructions:'You can keep drawing or editing while the survey runs. Finish needs a current quote.'};
    if(s.overBudget)return {reason:'budget',priceLabel:'Over budget',instructions:'The quote exceeds your balance. Shorten the line or try another construction method.'};
    if(!s.ready)return {reason:'unavailable',priceLabel:'Quote unavailable',instructions:'The alignment needs revision before it can be built.'};
    return {reason:'ready',priceLabel:'',instructions:s.points>=500?'500-point limit. Finish, move a handle, or undo.':
        `${s.points} points placed. Finish to build, or add another point.`};
}
