import {FSRSAlgorithm, clipParameters, forgetting_curve, default_w} from './vendor/fsrs.mjs';

export function fitWeights(histories, shortTerm, relearningSteps, progress=()=>{}) {
  const train=[], test=[];
  let observations=0, misses=0;
  for (const h of histories) {
    if (h.length<2) continue;
    for (const [days,grade] of h.slice(1)) {
      if(days>0) {observations++;if(grade===1) misses++;}
    }
    ([...h[0][2]].reduce((hash,ch)=>Math.imul(hash^ch.charCodeAt(0),16777619),2166136261)>>>0)%5===0?test.push(h):train.push(h);
  }
  if(observations<100||misses<8||train.length<8||test.length<2) {
    throw new Error('Training needs at least 100 reviews spaced across different study days, including 8 forgotten answers and enough different cards for validation.');
  }
  const limit=12000;
  const take=(list)=>{
    let count=0;
    const output=[];
    for(const h of list) {if(count>=limit)break;output.push(h);count+=h.length;}
    return output;
  };
  const training=take(train), testing=take(test);
  const defaults=[...default_w];
  const loss=(params,sequences)=>{
    const engine=new FSRSAlgorithm({w:params,enable_fuzz:false,enable_short_term:shortTerm});
    let total=0,n=0;
    for(const history of sequences) {
      let state=null;
      for(const [days,grade] of history) {
        const recall=state?forgetting_curve(params,days,state.stability):undefined;
        if(state&&days>0) {
          const probability=Math.max(.0001,Math.min(.9999,recall));
          total-=grade===1?Math.log1p(-probability):Math.log(probability);n++;
        }
        state=engine.next_state(state,days,grade,recall);
      }
    }
    return n?total/n:Infinity;
  };
  const objective=params=>{
    const regularization=params.reduce((sum,value,i)=>sum+((value-defaults[i])/Math.max(.08,defaults[i]))**2,0);
    return loss(params,training)+regularization*.0007;
  };
  let fitted=defaults, best=objective(fitted);
  for (let pass=0;pass<4;pass++) {
    for(let i=0;i<fitted.length;i++) {
      if(!shortTerm&&i>=17&&i<=19)continue;
      const delta=Math.max(.015,defaults[i]*.28)*.6**pass;
      const pivot=fitted[i];
      for(const direction of [-1,1]) {
        const candidate=[...fitted];
        candidate[i]=pivot+delta*direction;
        const clipped=clipParameters(candidate,relearningSteps,shortTerm);
        const score=objective(clipped);
        if(score<best) {best=score;fitted=clipped;}
      }
    }
    progress((pass+1)*25);
  }
  const baseline=loss(defaults,testing), validated=loss(fitted,testing);
  return {parameters:fitted.map(x=>Number(x.toFixed(6))),baseline,validated,observations,improved:Number.isFinite(validated)&&validated+.00005<baseline};
}
if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope) {
  self.onmessage=({data})=>{
    try {self.postMessage({result:fitWeights(data.histories,data.shortTerm,data.relearningSteps,value=>self.postMessage({progress:value}))});}
    catch(error){self.postMessage({error:error.message});}
  };
}
