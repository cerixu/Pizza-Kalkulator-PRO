const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const hoursBetween=(a,b)=>(b-a)/3600000;
const gompertz=(t,A,mu,lambda)=>{
  const exponent=clamp((mu*Math.E/A)*(lambda-t)+1,-50,50);
  return A*Math.exp(-Math.exp(exponent));
};
function scoreFit(points,A,mu,lambda){
  let sse=0;
  for(const p of points){
    const predicted=gompertz(p.t,A,mu,lambda);
    const error=p.progress-predicted;
    sse+=error*error;
  }
  return sse;
}
function fitGompertz(points){
  const maxY=Math.max(...points.map(p=>p.progress));
  const minT=Math.min(...points.map(p=>p.t));
  const maxT=Math.max(...points.map(p=>p.t));
  const lowA=Math.max(maxY+3,15);
  const highA=Math.min(300,Math.max(maxY+35,maxY*2.15));
  if(highA<=lowA)return null;
  let best={sse:Infinity,A:lowA,mu:1,lambda:0};
  const evaluate=(A,mu,lambda)=>{
    if(A<=maxY||mu<=0)return;
    const sse=scoreFit(points,A,mu,lambda);
    if(sse<best.sse)best={sse,A,mu,lambda};
  };
  const aStep=Math.max(2,(highA-lowA)/18);
  for(let A=lowA;A<=highA+.001;A+=aStep){
    for(let lambda=minT-12;lambda<=maxT+3;lambda+=1.25){
      for(let mu=.5;mu<=18;mu+=.75)evaluate(A,mu,lambda);
    }
  }
  const coarse={...best};
  for(let A=Math.max(lowA,coarse.A-2*aStep);A<=Math.min(highA,coarse.A+2*aStep);A+=Math.max(.5,aStep/5)){
    for(let lambda=coarse.lambda-2.5;lambda<=coarse.lambda+2.5;lambda+=.25){
      for(let mu=Math.max(.15,coarse.mu-2.25);mu<=coarse.mu+2.25;mu+=.15)evaluate(A,mu,lambda);
    }
  }
  const mean=points.reduce((sum,p)=>sum+p.progress,0)/points.length;
  const total=points.reduce((sum,p)=>sum+(p.progress-mean)**2,0);
  const r2=total>0?1-best.sse/total:0;
  if(!Number.isFinite(best.sse)||!Number.isFinite(r2))return null;
  return {...best,r2:clamp(r2,-1,1)};
}
function timeAtProgress(fit,target){
  const {A,mu,lambda}=fit;
  if(target<=0||target>=A)return null;
  const k=mu*Math.E/A;
  const z=Math.log(-Math.log(target/A));
  const t=lambda+(1-z)/k;
  return Number.isFinite(t)?t:null;
}
export function analyzeFermentation(rawMeasurements=[],targetPct=100){
  const points=(Array.isArray(rawMeasurements)?rawMeasurements:[])
    .filter(p=>p&&p.at&&!Number.isNaN(new Date(p.at).getTime()))
    .map(p=>({...p,at:new Date(p.at).getTime(),progress:
      p.progress==="plateau"||p.progress==="decline"?p.progress:Number(p.progress),
      temp:p.temp===""||p.temp==null?null:Number(p.temp),
      phase:typeof p.phase==="string"?p.phase:"unknown"}))
    .filter(p=>p.progress==="plateau"||p.progress==="decline"||Number.isFinite(p.progress))
    .sort((a,b)=>a.at-b.at);

  const segments=[];
  for(const point of points){
    const current=segments[segments.length-1];
    const previous=current?.[current.length-1];
    const phaseChanged=previous&&point.phase!=="unknown"&&previous.phase!=="unknown"&&point.phase!==previous.phase;
    const temperatureChanged=previous&&Number.isFinite(point.temp)&&Number.isFinite(previous.temp)&&Math.abs(point.temp-previous.temp)>=4;
    if(!current||phaseChanged||temperatureChanged)segments.push([point]);
    else current.push(point);
  }
  const segment=segments[segments.length-1]||[];
  const observations=segment.filter(p=>Number.isFinite(p.progress));
  const allNumeric=points.filter(p=>Number.isFinite(p.progress));
  const explicitDecline=segment.find(p=>p.progress==="decline"||p.structure==="falling");
  const explicitPlateau=segment.find(p=>p.progress==="plateau");
  let observedPeak=null;
  if(explicitDecline){
    const before=segment.filter(p=>Number.isFinite(p.progress)&&p.at<explicitDecline.at).at(-1);
    observedPeak={from:before?.at??explicitDecline.at,to:explicitDecline.at,kind:"decline"};
  }else{
    for(let i=1;i<observations.length;i++){
      if(observations[i-1].progress-observations[i].progress>=10){
        observedPeak={from:observations[i-1].at,to:observations[i].at,kind:"drop"};
      }
    }
  }
  const relative=observations.map(p=>({...p,t:hoursBetween(observations[0]?.at??p.at,p.at)}));
  const uniqueLevels=new Set(relative.map(p=>Math.round(p.progress/5)*5)).size;
  const span=relative.length?relative[relative.length-1].t:0;
  let fit=null,curve=[],targetAt=null,plateauAt=null;
  const target=clamp(Number(targetPct)||100,5,200);
  let targetEstimate={status:"collecting"};
  let confidence="Za mało danych";
  let reason="Zbieraj obserwacje tej samej próbki. Model potrzebuje co najmniej 5 pomiarów, rozłożonych w czasie i pokazujących zmianę wzrostu.";
  if(observations.length>=5&&uniqueLevels>=3&&span>=2){
    fit=fitGompertz(relative);
    if(fit&&fit.r2>=.55){
      const targetTime=timeAtProgress(fit,target);
      const plateauTime=timeAtProgress(fit,fit.A*.9);
      const historicalReached=allNumeric.filter(p=>p.progress>=target).sort((a,b)=>a.at-b.at)[0];
      if(historicalReached){
        targetAt=historicalReached.at;
        targetEstimate={status:"reached"};
      }else if(explicitPlateau){
        targetEstimate={status:"plateau"};
      }else if(Number.isFinite(targetTime)){
        if(targetTime<=span){
          targetAt=observations[0].at+targetTime*3600000;
          targetEstimate={status:"estimated"};
        }else if(targetTime-span>72){
          targetEstimate={status:"too_far"};
        }else{
          targetAt=observations[0].at+targetTime*3600000;
          targetEstimate={status:"forecast"};
        }
      }else targetEstimate={status:"plateau"};
      if(explicitPlateau)plateauAt=explicitPlateau.at;
      else if(Number.isFinite(plateauTime)&&plateauTime>span&&plateauTime-span<=72)plateauAt=observations[0].at+plateauTime*3600000;
      const projectedEnd=Math.max(targetTime||0,plateauTime||0);
      const endT=Math.max(span,Math.min(span+36,projectedEnd||span+12));
      const startT=Math.max(0,relative[0].t);
      curve=Array.from({length:36},(_,i)=>{
        const t=startT+(endT-startT)*i/35;
        return {at:observations[0].at+t*3600000,progress:gompertz(t,fit.A,fit.mu,fit.lambda)};
      });
      confidence=fit.r2>=.85?"Dobre dopasowanie":fit.r2>=.7?"Umiarkowane dopasowanie":"Słabe dopasowanie";
      reason=fit.r2>=.7
        ?"Krzywa Gompertza pasuje do dotychczasowych obserwacji. Prognoza zakłada utrzymanie podobnych warunków w bieżącym etapie; po zmianie warunków zbieraj nową serię."
        :"Pomiary są nieregularne względem modelu. Nie traktuj przewidywanego czasu jako wiarygodnego terminu — potrzebne są kolejne obserwacje.";
    }else{
      confidence="Brak wiarygodnego dopasowania";
      reason="Pomiary nie układają się w stabilną krzywą wzrostu. Nie wyznaczam terminu z wymuszonej prostej — zbierz więcej obserwacji i sprawdź stan ciasta.";
      targetEstimate={status:"unstable"};
    }
  }else if(observations.length>=2){
    confidence="Dane wstępne · bez prognozy";
    reason="Są już pomiary, ale do dopasowania krzywej potrzeba co najmniej 5 obserwacji z zauważalną zmianą wzrostu i odstępem czasu. Na razie pokazuję wyłącznie dane rzeczywiste.";
  }
  if(explicitPlateau&&targetEstimate.status!=="reached"){
    targetEstimate={status:"plateau"};
    reason+=" Zapisano plateau — model nie ekstrapoluje wzrostu dalej poza ten punkt.";
  }
  if(observedPeak){
    reason+=" Zapisano oznakę opadania/spadku — to obserwacja po szczycie, nie prognoza chwili jego wystąpienia.";
  }
  const temps=segment.filter(p=>Number.isFinite(p.temp)).map(p=>p.temp);
  return {
    allObservations:points,observations,segment,segments,fit,curve,targetAt,plateauAt,targetEstimate,
    observedPeak,observedPlateau:explicitPlateau?.at??null,tempRange:temps.length?{min:Math.min(...temps),max:Math.max(...temps)}:null,
    confidence,reason,target,span
  };
}
