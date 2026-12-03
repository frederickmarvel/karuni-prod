// Planned campaign only; never authorizes payment or settlement.
export const tiers=Object.freeze([[10000,1],[25000,3],[50000,5],[100000,10],[250000,12],[500000,15],[1000000,20]].map(Object.freeze));
export function quote([amount,percent]){const bonus=Math.round(amount*percent/100);return {amount,bonus,total:amount+bonus,factor:amount/(amount+bonus)}}
