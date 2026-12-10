export const SANDBOX_SERVICE_PAYMENT=2.40; // modeled contract payment per completed trip, not a fare
export type LineAccount={revenue:number;support:number;movement:number;crew:number;paidTrips:number};
export type TicketLeg={lineId:number|string;meters:number};
export function emptyLineAccount():LineAccount{return {revenue:0,support:0,movement:0,crew:0,paidTrips:0};}
// Split the single ticket among services according to ridden distance.
// The residual goes to the last eligible leg, so one fare reconciles to the cent.
export function ticketShares(total:number,legs:TicketLeg[]){
    const sum=legs.reduce((n,l)=>n+Math.max(0,l.meters),0);
    let allocated=0;
    return legs.map((leg,i)=>{
        const amount=i===legs.length-1?total-allocated:sum>0?total*Math.max(0,leg.meters)/sum:total/legs.length;
        allocated+=amount;
        return {lineId:leg.lineId,amount};
    });
}
