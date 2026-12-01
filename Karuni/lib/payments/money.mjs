const DECIMAL=/^(0|[1-9]\d*)(?:\.(\d+))?$/;

export function ceilBufferedIdr(creditIdr,bufferBps){
 if(!Number.isSafeInteger(creditIdr)||creditIdr<=0||!Number.isSafeInteger(bufferBps)||bufferBps<0||bufferBps>=10000)throw Error('Invalid payment amount');
 const value=(BigInt(creditIdr)*10000n+BigInt(9999-bufferBps))/BigInt(10000-bufferBps);
 if(value>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Payment amount is too large');
 return Number(value);
}

export function decimalParts(value){
 const text=String(value),match=DECIMAL.exec(text);
 if(!match)throw Error('Invalid decimal amount');
 const fraction=match[2]||'';
 return {coefficient:BigInt(text.replace('.','')),scale:fraction.length,text};
}

export function compareDecimals(left,right){
 const a=decimalParts(left),b=decimalParts(right),scale=Math.max(a.scale,b.scale);
 const av=a.coefficient*10n**BigInt(scale-a.scale),bv=b.coefficient*10n**BigInt(scale-b.scale);
 return av<bv?-1:av>bv?1:0;
}

export function decimalRatioBps(numerator,denominator){
 const a=decimalParts(numerator),b=decimalParts(denominator);
 if(b.coefficient===0n)throw Error('Invalid decimal ratio');
 return Number(a.coefficient*10n**BigInt(b.scale)*10000n/(b.coefficient*10n**BigInt(a.scale)));
}

export function canonicalDecimal(value){
 const {text}=decimalParts(value),trimmed=text.includes('.')?text.replace(/0+$/,'').replace(/\.$/,''):text;
 return trimmed||'0';
}

export function idrToMicroCredits(amountIdr,rateMajorPerCredit){
 if(!Number.isSafeInteger(amountIdr)||amountIdr<=0)throw Error('Invalid payment amount');
 const rate=decimalParts(String(rateMajorPerCredit));if(rate.coefficient<=0n)throw Error('Invalid credit conversion');
 const result=BigInt(amountIdr)*1000000n*10n**BigInt(rate.scale)/rate.coefficient;
 if(result<=0n||result>1000000000000000n)throw Error('Invalid credit conversion');
 return Number(result);
}
