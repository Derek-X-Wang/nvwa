'use strict';

// A machine-independent pow and exp made of whole-number arithmetic only, so
// two machines can each state how far their own Math result is from the same
// value. Used for measuring only; the solver never sees it.
const assert=require('node:assert/strict');
const P=192n,ONE=1n<<P,TERMS=48n;
const f64=new Float64Array(1),u64=new BigUint64Array(f64.buffer);
const bits=x=>{f64[0]=x;return u64[0];};
function fixed(x) {
  if(x===0)return 0n;
  const b=bits(Math.abs(x)),e=Number(b>>52n);
  assert.ok(e>0&&e<2047,'Not a normal number '+x);
  const m=(b&((1n<<52n)-1n))|(1n<<52n),shift=BigInt(e-1075)+P;
  assert.ok(shift>=0n,'Too small '+x);
  return x<0?-(m<<shift):m<<shift;
}
const times=(a,b)=>(a*b)>>P;
function atanhTwice(s) {
  const square=times(s,s);let power=s,sum=0n;
  for(let k=0n;k<TERMS;k++){sum+=power/(2n*k+1n);power=times(power,square);}
  return 2n*sum;
}
const LN2=atanhTwice(ONE/3n);
function ln(x) {
  assert.ok(x>0);
  let v=fixed(x),k=0n;
  while(2n*v>3n*ONE){v>>=1n;k++;}
  while(4n*v<3n*ONE){v<<=1n;k--;}
  return atanhTwice(((v-ONE)<<P)/(v+ONE))+k*LN2;
}
function exponential(t) {
  let n=t/LN2,r=t-n*LN2;
  if(2n*r>LN2){n++;r-=LN2;}else if(2n*r<-LN2){n--;r+=LN2;}
  let term=ONE,sum=ONE;
  for(let k=1n;k<TERMS;k++){term=times(term,r)/k;sum+=term;}
  let value=Number(sum); // rounded once, to nearest
  for(let i=0;i<Number(P);i++)value*=.5;
  for(let i=n;i>0n;i--)value*=2;
  for(let i=n;i<0n;i++)value*=.5;
  return value;
}
const exp=x=>exponential(fixed(x));
const powFromLn=(lnx,y)=>exponential(times(fixed(y),lnx));
// How many representable numbers `actual` lies above the reference.
function offset(actual,reference) {
  if(actual===reference)return 0;
  assert.ok(Number.isFinite(actual)&&actual>0&&reference>0);
  const d=Number(bits(actual)-bits(reference));
  assert.ok(Math.abs(d)<=127,'Far from the reference: '+actual+' '+reference);
  return d;
}
function shifted(reference,d) {f64[0]=reference;u64[0]+=BigInt(d);return f64[0];}

assert.equal(exp(1),Math.E);assert.equal(exp(0),1);
assert.equal(powFromLn(ln(2),.5),Math.SQRT2);assert.equal(powFromLn(ln(2),-.5),Math.SQRT1_2);
assert.equal(powFromLn(ln(4),.5),2);assert.equal(powFromLn(ln(3),2),9);assert.equal(powFromLn(ln(.75),1),.75);
module.exports={ln,exp,powFromLn,offset,shifted};
