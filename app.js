import { FLOURS, STYLES } from "./flours.js";
import { calculateDough, freshYeastPercent } from "./engine.js";
import { analyzeFermentation } from "./fermentation.js";

const $ = (id) => document.getElementById(id);
const state = {
  mode:"balls",balls:4,ballWeight:250,flour:1000,style:"neapolitan",calcMode:"hybrid",autoOverrides:{},
  blendMode:"auto",blend:[{type:"pizzeria-blue",parts:100}],hydration:65,salt:2.8,oil:0,yeast:.2,yeastType:"fresh",
  leaven:"yeast",starterPct:.65,lievitoPct:4,starterFlourType:"grassi-manitoba",fermentationMode:"single",temp:20,hours:24,roomHours:3,roomTemp:24,fridgeHours:24,fridgeTemp:4,ballHours:3,ballTemp:22,starterMatureHours:6,autolyseHours:30,mixMinutes:20,restMinutes:15,foldCount:2,foldInterval:20,plannerLog:{},plannerTimes:{},fermentationMeasurements:[],fermentationTargetPct:100
};
const yeastFactor={fresh:1,dry:.4,instant:.33};
const yeastName={fresh:"świeże",dry:"suche aktywne",instant:"instant"};
let dbPromise;
let lastResult=null;
let toastTimer;

function num(value,fallback=0){const n=Number(String(value??"").trim().replace(",","."));return Number.isFinite(n)?n:fallback;}
function fmt(value,dec=1){if(!Number.isFinite(value))return "—";return new Intl.NumberFormat("pl-PL",{maximumFractionDigits:dec}).format(value);}
function fixed(value,decimals=2){return Number.isFinite(value)?new Intl.NumberFormat("pl-PL",{minimumFractionDigits:decimals,maximumFractionDigits:decimals}).format(value):"—";}
function grams(value,decimals=null){const places=decimals??(Math.abs(value)>=100?0:1);return (decimals===null?fmt(value,places):fixed(value,places))+" g";}
function escapeHTML(value){return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function showToast(message){const el=$("toast");el.textContent=message;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),2200);}
function openDB(){if(dbPromise)return dbPromise;dbPromise=new Promise((resolve,reject)=>{if(!("indexedDB"in window)){reject(new Error("IndexedDB niedostępne"));return;}const req=indexedDB.open("pizza-pro-db",1);req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains("profiles"))db.createObjectStore("profiles",{keyPath:"id",autoIncrement:true});if(!db.objectStoreNames.contains("settings"))db.createObjectStore("settings",{keyPath:"key"});};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});return dbPromise;}
async function dbGet(store,key){const db=await openDB();return new Promise((resolve,reject)=>{const tx=db.transaction(store,"readonly");const req=tx.objectStore(store).get(key);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function dbPut(store,value){const db=await openDB();return new Promise((resolve,reject)=>{const tx=db.transaction(store,"readwrite");tx.objectStore(store).put(value);tx.oncomplete=()=>resolve(true);tx.onerror=()=>reject(tx.error);});}
async function dbAll(store){const db=await openDB();return new Promise((resolve,reject)=>{const req=db.transaction(store,"readonly").objectStore(store).getAll();req.onsuccess=()=>resolve(req.result||[]);req.onerror=()=>reject(req.error);});}
async function dbDelete(store,key){const db=await openDB();return new Promise((resolve,reject)=>{const tx=db.transaction(store,"readwrite");tx.objectStore(store).delete(key);tx.oncomplete=()=>resolve(true);tx.onerror=()=>reject(tx.error);});}
function applyPregoDefaults(profile){Object.assign(profile,{style:"prego",mode:"balls",balls:85,ballWeight:307,blendMode:"manual",blend:[{type:"pizzeria-blue",parts:70},{type:"saccorosso",parts:30}],hydration:63,salt:3,oil:1.5,calcMode:"manual",autoOverrides:{}});return profile;}
async function persist(){try{await dbPut("settings",{key:"state",value:state});if(state.style==="prego"){await dbPut("settings",{key:"pregoStyleProfile",value:structuredClone(state)});}}catch(error){console.warn("Nie zapisano ustawień:",error);}}
let persistTimer;
function schedulePersist(){clearTimeout(persistTimer);persistTimer=setTimeout(persist,180);}
async function restore(){try{const saved=await dbGet("settings","state");if(saved?.value)Object.assign(state,saved.value);let prego=await dbGet("settings","pregoStyleProfile");const version=await dbGet("settings","pregoStyleVersion");if((version?.value||0)<2){prego={value:applyPregoDefaults(structuredClone(prego?.value||state))};await dbPut("settings",{key:"pregoStyleProfile",value:prego.value});await dbPut("settings",{key:"pregoStyleVersion",value:2});}if(prego?.value&&state.style==="prego")Object.assign(state,structuredClone(prego.value));}catch(error){console.warn("Tryb bez trwałej bazy:",error);showToast("Pamięć lokalna niedostępna — sesja tymczasowa");}}

function equivalentHours(){
  const thermal=t=>Math.pow(2,(num(t,20)-20)/10);
  return state.fermentationMode==="split"
    ? Math.max(0,state.roomHours)*thermal(state.roomTemp)+Math.max(0,state.fridgeHours)*thermal(state.fridgeTemp)+Math.max(0,num(state.ballHours,3))*thermal(num(state.ballTemp,22))
    : Math.max(0,state.hours)*thermal(state.temp);
}
function yeastSuggestion(){return freshYeastPercent(equivalentHours(),state.yeastType);}
function targetW(){
  const progress=Math.max(0,Math.min(1,(equivalentHours()-8)/40));
  return ({neapolitan:260+progress*45,classic:240+progress*55,romana:240+progress*55,teglia:305+progress*25})[state.style]||275;
}
function recommendedBlend(){
  const target=targetW();
  if(state.style==="neapolitan"&&target>=270&&target<=290)return [{type:"nuvola",parts:100}];
  if(state.style==="teglia"&&target>=300&&target<=320)return [{type:"aria",parts:100}];
  const pair=state.style==="teglia"?["aria","nuvola-super"]:(state.style==="classic"||state.style==="romana")?["classica","saccorosso"]:["pizzeria-blue","saccorosso"];
  const [baseKey,strongKey]=pair,base=FLOURS[baseKey],strong=FLOURS[strongKey];
  const mid=f=>Number.isFinite(f.wMin)&&Number.isFinite(f.wMax)?(f.wMin+f.wMax)/2:null;
  const a=mid(base),b=mid(strong);
  if(a===null||b===null||b<=a||target<=a)return [{type:baseKey,parts:100}];
  const share=Math.max(0,Math.min(1,(target-a)/(b-a)));
  if(share<.005)return [{type:baseKey,parts:100}];
  if(share>.995)return [{type:strongKey,parts:100}];
  return [{type:baseKey,parts:(1-share)*100},{type:strongKey,parts:share*100}];
}
function normalizedBlend(){
  const rows=state.blendMode==="manual"&&state.blend?.length?state.blend:recommendedBlend();
  const clean=rows.filter(row=>FLOURS[row.type]).map(row=>({type:row.type,parts:Math.max(.01,num(row.parts,1))}));
  const total=clean.reduce((sum,row)=>sum+row.parts,0)||1;
  return clean.map(row=>({...row,pct:row.parts/total*100}));
}
function blendProfile(){
  const blend=normalizedBlend();
  const weighted=key=>{const known=blend.filter(row=>Number.isFinite(FLOURS[row.type][key]));const share=known.reduce((s,r)=>s+r.pct,0);return share?known.reduce((s,r)=>s+FLOURS[r.type][key]*r.pct,0)/share:null;};
  return {blend,protein:weighted("protein"),wMin:blend.every(r=>Number.isFinite(FLOURS[r.type].wMin))?weighted("wMin"):null,wMax:blend.every(r=>Number.isFinite(FLOURS[r.type].wMax))?weighted("wMax"):null,hMin:weighted("hMin"),hMax:weighted("hMax"),hydration:weighted("hydration")};
}
function autoParameters(){
  const style=STYLES[state.style]||STYLES.neapolitan,profile=blendProfile();
  const low=Math.max(profile.hMin,style.hydrationMin),high=Math.min(profile.hMax,style.hydrationMax);
  const hydration=low<=high?Math.max(low,Math.min(high,style.hydration)):Math.max(profile.hMin,Math.min(profile.hMax,style.hydration));
  const suggested=yeastSuggestion();
  return {hydration,salt:style.salt,oil:style.oil,yeast:Number.isFinite(suggested)?suggested:state.yeast};
}
function syncAuto(){
  if(state.calcMode==="manual")return;
  const p=autoParameters();
  ["hydration","salt","oil","yeast"].forEach(key=>{
    if((state.leaven==="starter"||state.leaven==="lievito")&&key==="yeast")return;
    if(state.calcMode==="auto"||!state.autoOverrides?.[key])state[key]=Math.round(p[key]*100)/100;
  });
  updateControls();
}
function compute(){return calculateDough({
  mode:state.mode,balls:state.balls,ballWeight:state.ballWeight,flour:state.flour,
  hydration:state.hydration,salt:state.salt,oil:state.oil,yeast:state.yeast,
  leaven:state.leaven,starterPct:state.starterPct,lievitoPct:state.lievitoPct
});}
function updateControls(){
  $("style").value=state.style;$("calcModeInput").value=state.mode;$("mode").value=state.calcMode;$("leaven").value=state.leaven==="starter"?"starter":state.leaven==="lievito"?"lievito":state.yeastType;
  $("balls").value=state.balls;$("ballWeight").value=String(state.ballWeight).replace(".",",");$("flourAmount").value=String(state.flour).replace(".",",");
  ["hydration","salt","oil","yeast","starterPct","lievitoPct","temp","hours","roomHours","roomTemp","fridgeHours","fridgeTemp","ballHours","ballTemp","starterMatureHours","autolyseHours","mixMinutes","restMinutes","foldCount","foldInterval"].forEach(key=>{if($(key)&&document.activeElement!==$(key))$(key).value=String(state[key]).replace(".",",");});
  if($("yeastType"))$("yeastType").value=state.yeastType;$("starterFlourType").value=state.starterFlourType||"grassi-manitoba";$("fermentationMode").value=state.fermentationMode;
  $("ballsCountField").hidden=state.mode!=="balls";$("flourFields").hidden=state.mode!=="flour";
  $("starterFields").hidden=state.leaven!=="starter";$("lievitoFields").hidden=state.leaven!=="lievito";$("yeastFields").hidden=state.leaven==="starter"||state.leaven==="lievito";
  $("singleFermentation").hidden=state.fermentationMode!=="single";$("splitFermentation").hidden=state.fermentationMode!=="split";
  $("hydrationRange").value=Math.min(85,Math.max(50,num(state.hydration)));$("hydrationRangeValue").textContent=fmt(state.hydration,1)+"%";
  document.querySelectorAll("[data-blend]").forEach(btn=>btn.classList.toggle("selected",btn.dataset.blend===state.blendMode));
  $("addFlour").hidden=state.blendMode!=="manual"||normalizedBlend().length>=Object.keys(FLOURS).length;
}
function paintBlend(){
  const rows=normalizedBlend(),holder=$("blendRows");holder.replaceChildren();
  rows.forEach((row,index)=>{
    const wrapper=document.createElement("div");wrapper.className="blend-row";
    const select=document.createElement("select");select.setAttribute("aria-label","Mąka "+(index+1));
    Object.entries(FLOURS).forEach(([key,flour])=>{const opt=document.createElement("option");opt.value=key;opt.textContent=flour.label;opt.selected=key===row.type;select.append(opt);});
    select.disabled=state.blendMode==="auto";
    select.addEventListener("change",()=>{const next=normalizedBlend().map(({type,parts})=>({type,parts}));next[index].type=select.value;state.blend=next;state.blendMode="manual";persistAndRender();});
    const amount=document.createElement("input");amount.type="text";amount.inputMode="decimal";amount.value=fmt(row.pct,1);amount.setAttribute("aria-label","Udział procentowy");
    amount.disabled=state.blendMode==="auto";
    amount.addEventListener("input",()=>{
      const entered=String(amount.value).trim(),value=num(entered,NaN);
      if(!Number.isFinite(value)||value<0||value>100)return;
      const next=state.blend.map(item=>({type:item.type,parts:num(item.parts)}));
      next[index].parts=value;
      const remaining=100-value,others=next.map((item,i)=>i).filter(i=>i!==index);
      if(others.length===1)next[others[0]].parts=remaining;
      else if(others.length>1){
        const previousTotal=others.reduce((sum,i)=>sum+Math.max(0,next[i].parts),0);
        others.forEach(i=>{next[i].parts=previousTotal>0?remaining*Math.max(0,next[i].parts)/previousTotal:remaining/others.length;});
      }
      state.blend=next;state.blendMode="manual";
      const inputs=[...holder.querySelectorAll(".blend-row input")];
      others.forEach(i=>{if(inputs[i])inputs[i].value=fmt(next[i].parts,1);});
      paint({preserveBlend:true});schedulePersist();
    });
    amount.addEventListener("change",()=>{persistAndRender();});
    const selectLabel=document.createElement("label");selectLabel.className="field";selectLabel.innerHTML="<span>Mąka "+(index+1)+"</span>";selectLabel.append(select);
    const pctLabel=document.createElement("label");pctLabel.className="field";pctLabel.innerHTML="<span>Udział <small>%</small></span>";pctLabel.append(amount);
    wrapper.append(selectLabel,pctLabel);
    if(state.blendMode==="manual"&&rows.length>1){const remove=document.createElement("button");remove.type="button";remove.className="text-button";remove.textContent="Usuń";remove.addEventListener("click",()=>{state.blend=normalizedBlend().filter((_,i)=>i!==index).map(({type,pct})=>({type,parts:pct}));persistAndRender();});holder.append(wrapper,remove);}else holder.append(wrapper);
  });
  $("blendHint").textContent=state.blendMode==="auto"?"Automat dobiera mieszankę do stylu i obciążenia fermentacją. W mieszanki jest estymacją średnią ważoną, nie pomiarem laboratoryjnym.":"Udziały własnej mieszanki są normalizowane do 100%. Zmiana dowolnego udziału natychmiast aktualizuje gramatury.";
}
function ingredientRow(name,amount,detail="",precision=null){return '<div class="ingredient-row"><span>'+escapeHTML(name)+(detail?'<small>'+escapeHTML(detail)+'</small>':"")+'</span><strong>'+grams(amount,precision)+'</strong></div>';}
function techniqueGuide(profile,sourdough){
  const style=STYLES[state.style]||STYLES.neapolitan;
  const flourNames=profile.blend.map(row=>FLOURS[row.type].label+" "+fmt(row.pct,1)+"%").join(" + ");
  const strength=profile.wMin===null?"siła mieszanki nie jest w pełni potwierdzona":"orientacyjne W "+Math.round(profile.wMin)+"–"+Math.round(profile.wMax);
  const hydrationNote=state.hydration>profile.hMax
    ?"Hydracja jest powyżej orientacyjnej chłonności mieszanki. Zostaw 5–8% wody i dolewaj tylko, jeśli ciasto ją wchłania."
    :state.hydration<profile.hMin
      ?"Hydracja jest poniżej typowego zakresu. Ciasto będzie zwarte; nie dolewaj wody na siłę."
      :"Hydracja mieści się w orientacyjnym zakresie. Odłóż około 5% wody i dolej ją, gdy gluten będzie już rozwinięty.";
  const method={
    neapolitan:"Bez oliwy. Podziel, zaokrąglij bez rozrywania powierzchni i zostaw do końcowego rozluźnienia. Formuj od środka na zewnątrz, nie dociskając rantu.",
    classic:"Po wyrobieniu daj ciastu odpocząć, podziel i zaokrąglij. Przed rozciąganiem pozwól kulkom się rozluźnić, żeby gluten przestał się kurczyć.",
    romana:"Oliwę dodaj pod koniec mieszania. Po fermentacji porcjuj i rozciągaj cienko; nie buduj wysokiego rantu.",
    teglia:"Wodę dodawaj etapami, a oliwę na końcu. Po fermentacji przełóż delikatnie do natłuszczonej blachy i rozciągaj etapami z przerwami."
  }[state.style];
  const fermentation=state.fermentationMode==="split"
    ?"Po wyrobieniu cała masa fermentuje w dzieży "+fmt(state.roomHours,1)+" h przy "+fmt(state.roomTemp,1)+"°C. Następnie cała dzieża trafia do lodówki na "+fmt(state.fridgeHours,1)+" h przy "+fmt(state.fridgeTemp,1)+"°C. Dopiero po chłodzeniu dzielisz i kulkujesz; kulki rozrastają się jeszcze "+fmt(num(state.ballHours,3),1)+" h przy "+fmt(num(state.ballTemp,22),1)+"°C."
    :"Fermentacja jednofazowa: "+fmt(state.hours,1)+" h przy "+fmt(state.temp,1)+"°C. Kontroluj wzrost objętości i strukturę, nie sam zegar.";
  const leaven=sourdough
    ?"Aktywny zakwas macierzysty 1:1:2: użyj go przy szczycie aktywności. Bilans 1:1:2 uwzględnia mąkę i wodę wniesione przez zakwas."
    :state.leaven==="lievito"
      ?"Molino Grassi Lievito Madre: suchy preparat z mąką pszenną, suszonym zakwasem z kiełków pszenicy, suszonymi drożdżami piekarskimi, glutenem i enzymami. Producent zaleca 4% względem masy mąki. Odważ preparat, wymieszaj go na sucho z całą mąką w dzieży, a następnie dodaj wodę. Nie dokarmiaj, nie buduj zaczynu 1:1:2, nie rozpuszczaj ani nie reaktywuj osobno. Nie dodawaj dodatkowych drożdży."
      :"Drożdże: rozprowadź równomiernie zgodnie z typem produktu. Przy długiej fermentacji trzymaj się dawki i temperatury — nie dosypuj drożdży tylko dlatego, że ciasto wolno rusza w pierwszej godzinie.";
  const why={
    neapolitan:"Brak oliwy i umiarkowana hydracja wspierają lekką strukturę. Rant pozostawiasz napowietrzony podczas formowania.",
    classic:"Umiarkowana hydracja ułatwia formowanie, a odpoczynek ogranicza sprężynowanie ciasta.",
    romana:"Umiarkowana hydracja i oliwa wspierają cienki, chrupiący spód.",
    teglia:"Wyższa hydracja daje lżejszy, bardziej otwarty miękisz; mocna mąka i etapowe dolewanie wody pomagają utrzymać gluten."
  }[state.style];
  return "<section class='technique-guide'><div class='technique-title'><span>INSTRUKCJA PRODUKCYJNA</span><strong>Jak zrobić to ciasto</strong></div>"
    +"<p class='technique-meta'>"+escapeHTML(style.label)+" · "+escapeHTML(flourNames)+" · "+escapeHTML(strength)+"</p>"
    +"<ol class='technique-steps'><li><strong>Przygotuj składniki.</strong> Odważ wszystko z receptury. Celuj zwykle w temperaturę ciasta około 23–25°C po mieszaniu. "+escapeHTML(leaven)+"</li>"
    +"<li><strong>Wyrabianie.</strong> Połącz mąkę z większością wody. Dodaj sól, potem stopniowo resztę wody. Wyrabiaj do gładkiej, elastycznej struktury; przerwij, jeśli ciasto zaczyna się grzać i mazać. "+escapeHTML(hydrationNote)+"</li>"
    +"<li><strong>Odpoczynek i fermentacja.</strong> Przykryj szczelnie, żeby powierzchnia nie obsychała. "+escapeHTML(fermentation)+"</li>"
    +"<li><strong>Podział i formowanie.</strong> Podziel według gramatury z kalkulatora, uformuj napięte, ale nie porwane kulki. "+escapeHTML(method)+"</li>"
    +"<li><strong>Wypiek.</strong> Dobrze rozgrzej piec i powierzchnię wypiekową. Wypiekaj do właściwego koloru spodu i rantu; nie oceniaj gotowości wyłącznie po czasie.</li></ol>"
    +"<p class='technique-why'><strong>Dlaczego tak?</strong> "+escapeHTML(why)+" Siła mąki: "+escapeHTML(strength)+". W nie przewiduje samodzielnie czasu fermentacji.</p>"
    +"<details class='troubleshoot'><summary>Co zrobić, gdy coś pójdzie nie tak?</summary><div class='trouble-list'>"
    +"<p><strong>Ciasto klei się i rozpływa:</strong> odstaw na 15–20 min, wykonaj delikatne składanie i schłodź. Przy następnej partii odłóż więcej wody; nie dosypuj od razu dużej ilości mąki.</p>"
    +"<p><strong>Ciasto jest twarde i rwie się:</strong> przykryj i daj mu 15–30 min odpoczynku. Sprawdź, czy hydracja nie jest zbyt niska.</p>"
    +"<p><strong>Kulki nie rosną:</strong> sprawdź temperaturę ciasta, świeżość drożdży lub aktywność zakwasu. Daj mu więcej czasu w umiarkowanej temperaturze; nie dosypuj drożdży do gotowego ciasta.</p>"
    +"<p><strong>Ciasto jest przefermentowane, płaskie i bez napięcia:</strong> schłodź je, obchodź się delikatnie i wypiecz możliwie szybko. Nie ratuj go dużą ilością mąki ani intensywnym ponownym wyrabianiem.</p>"
    +"<p><strong>Kulka kurczy się przy rozciąganiu:</strong> przykryj i odczekaj 10–20 min — gluten potrzebuje odpoczynku.</p>"
    +"<p><strong>Spód blady, góra gotowa:</strong> mocniej rozgrzej kamień/stal lub zwiększ udział ciepła od spodu. <strong>Spód się pali, góra blada:</strong> obniż temperaturę podłoża albo podnieś wypiek wyżej.</p>"
    +"</div></details></section>";
}
function paint({preserveBlend=false}={}){
  const r=compute();lastResult=r;const sourdough=state.leaven==="starter",lievito=state.leaven==="lievito",profile=blendProfile(),doughFlour=sourdough?r.doughFlour:r.flour;
  const metrics=[
    ["Mąka łącznie",r.flour],["Woda łącznie",r.water],["Masa ciasta",r.total],["Kulki × "+fmt(state.ballWeight,0)+" g",r.ballCount]
  ];
  $("summaryMetrics").innerHTML=metrics.map(([label,value])=>'<div class="metric"><span>'+label+'</span><strong>'+fmt(value,Math.abs(value)>=100?0:1)+(label.startsWith("Kulki")?" <small>szt.</small>":" <small>g</small>")+'</strong></div>').join("");
  const flourRows=profile.blend.map(row=>ingredientRow(FLOURS[row.type].label,doughFlour*row.pct/100,fmt(row.pct,1)+"% mieszanki · "+(Number.isFinite(FLOURS[row.type].wMin)?"W "+FLOURS[row.type].wMin+"–"+FLOURS[row.type].wMax:"W nieopublikowane"))).join("");
  let dough=flourRows+ingredientRow(sourdough?"Woda do dzieży":"Woda",sourdough?r.doughWater:r.water)+ingredientRow("Sól",r.salt)+ (r.oil>0?ingredientRow("Oliwa",r.oil):"")+(sourdough||lievito?"":ingredientRow("Drożdże "+yeastName[state.yeastType],r.yeast))+(lievito?ingredientRow("Molino Grassi Lievito Madre · suchy preparat",r.lievitoGrams,fmt(state.lievitoPct,2)+"% mąki · bez dokarmiania"):"");
  let starter=sourdough?'<div class="recipe-section"><h3>ZAKWAS · DOKARMIENIE 1:1:2</h3>'+ingredientRow("Zakwas macierzysty · 100% hydracji",r.starterSeed,"",2)+ingredientRow("Mąka do zakwasu · "+(FLOURS[state.starterFlourType]?.label||"Molino Grassi Manitoba"),r.starterFlour,"",2)+ingredientRow("Woda do zakwasu",r.starterWater,"",2)+ingredientRow("Aktywny zakwas · gotowy",r.starterTotal,"",2)+'</div>':"";
  const yieldInfo=state.mode==="flour"?'<div class="recipe-section"><h3>PODZIAŁ CIASTA</h3>'+ingredientRow("Pozostałość poza pełnymi kulkami",r.remainder)+'</div>':"";
  $("recipeOutput").innerHTML=yieldInfo+'<div class="recipe-section"><h3>DO GŁÓWNEGO CIASTA</h3>'+dough+'</div>'+starter+techniqueGuide(profile,sourdough);
  const valid=!sourdough||r.balanceValid;
  $("balanceOutput").className="balance"+(valid?"":" invalid");
  $("balanceOutput").textContent=lievito
    ?"Lievito Madre Molino Grassi: "+grams(r.lievitoGrams)+" ("+fmt(state.lievitoPct,2)+"% mąki). Preparat jest doliczony do masy ciasta, ale nie jest aktywnym zakwasem 1:1:2 — nie odejmujemy z tego powodu mąki ani wody z receptury."
    :sourdough
    ?"Bilans mąki: "+grams(r.doughFlour)+" do dzieży + "+grams(r.starterFlour,2)+" do dokarmienia + "+grams(r.starterMotherFlour,2)+" z zakwasu macierzystego = "+grams(r.flour)+". Bilans wody: "+grams(r.doughWater)+" do dzieży + "+grams(r.starterWater,2)+" do dokarmienia + "+grams(r.starterMotherWater,2)+" z zakwasu macierzystego = "+grams(r.water)+". Aktywny zakwas: "+grams(r.starterTotal,2)+"."
    :"Hydracja "+fmt(r.water/Math.max(r.flour,1)*100,2)+"% · sól "+fmt(state.salt,2)+"% · "+(state.oil? "oliwa "+fmt(state.oil,2)+"% · ":"")+"procenty piekarskie liczone od całkowitej mąki.";
  const warnings=[];
  if(!valid)warnings.push("Zmniejsz udział zakwasu lub zwiększ hydrację — wkład zakwasu przekracza całkowitą wodę/mąkę receptury.");
  if(profile.wMin===null)warnings.push("Brak pełnych danych W dla co najmniej jednej mąki. Nie szacujemy W z samego białka.");
  if(profile.blend.some(row=>Number.isFinite(FLOURS[row.type].maxShare)&&row.pct>FLOURS[row.type].maxShare))warnings.push("Udział mąki przekracza zalecany limit startowy. Zweryfikuj zachowanie ciasta.");
  if(state.hydration<profile.hMin||state.hydration>profile.hMax)warnings.push("Hydracja poza orientacyjnym zakresem chłonności mieszanki ("+fmt(profile.hMin,1)+"–"+fmt(profile.hMax,1)+"%).");
  if(equivalentHours()>48)warnings.push("Długi proces: kontroluj temperaturę ciasta i siłę glutenu; sama wartość W nie przewidzi fermentacji.");
  $("warnings").innerHTML=warnings.length?warnings.map(x=>'<div class="warning">• '+escapeHTML(x)+'</div>').join(""):'<div class="warning">✓ Brak krytycznych odchyleń w podstawowych kontrolach.</div>';
  $("yeastSuggestion").textContent=lievito?"Lievito Madre Molino Grassi: "+fmt(state.lievitoPct,2)+"% mąki · "+grams(r.lievitoGrams)+". Suchy preparat zawiera suszony zakwas i suszone drożdże — bez osobnego dokarmiania i bez dodatkowych drożdży.":sourdough?"Tryb zakwasu aktywny — drożdże są wyłączone. Dawkowanie zakwasu macierzystego liczone od całkowitej mąki.":"Orientacyjna dawka drożdży "+fmt(yeastSuggestion(),2)+"% ("+yeastName[state.yeastType]+"). Model jest punktem startowym, nie pomiarem aktywności.";
  if(!preserveBlend)paintBlend();updateControls();
}
function persistAndRender(){syncAuto();schedulePersist();paint();}
function setParameter(key,value){state[key]=value;if(state.calcMode==="auto")state.calcMode="hybrid";if(state.calcMode==="hybrid")state.autoOverrides[key]=true;persistAndRender();}
function bindNumber(id,key,{min=0,max=1000000,parameter=false}={}){
  $(id).addEventListener("input",event=>{const value=num(event.target.value,NaN);if(!Number.isFinite(value)||value<min||value>max)return;if(parameter)setParameter(key,value);else{state[key]=value;syncAuto();schedulePersist();paint();}if($("bakeAt")?.value)renderPlanner();});
}
function setTab(tab){document.querySelectorAll(".tab").forEach(btn=>btn.classList.toggle("active",btn.dataset.tab===tab));document.querySelectorAll(".tab-panel").forEach(panel=>{const active=panel.id===tab;panel.hidden=!active;panel.classList.toggle("active",active);});if(tab==="profiles")renderProfiles();if(tab==="flours")renderFlours();}
function renderFlours(){
  const q=($("flourSearch").value||"").toLocaleLowerCase("pl");
  $("flourLibrary").innerHTML=Object.entries(FLOURS).filter(([key,f])=>(key+" "+f.label+" "+f.brand).toLocaleLowerCase("pl").includes(q)).map(([key,f])=>'<article class="flour-card"><h3>'+escapeHTML(f.label)+'</h3><div class="flour-tags"><span>'+(Number.isFinite(f.protein)?fmt(f.protein,1)+'% białka':'Białko —')+'</span><span>'+(f.wMin===null?"W —": "W "+f.wMin+"–"+f.wMax)+'</span><span>'+f.hMin+"–"+f.hMax+'% H₂O</span></div><p>'+escapeHTML(f.why)+'</p>'+(f.dataNote?'<p>'+escapeHTML(f.dataNote)+'</p>':"")+(f.url?'<a href="'+escapeHTML(f.url)+'" target="_blank" rel="noopener noreferrer">Źródło danych ↗</a>':"")+'</article>').join("")||'<p class="empty-state">Brak wyników.</p>';
}

const STARTER_PRESETS=[
  {name:"Neapolitańska · 24 h",summary:"Bezpośrednia · 24 h · 20°C · Caputo Pizzeria",state:{style:"neapolitan",mode:"balls",balls:4,ballWeight:250,calcMode:"hybrid",blendMode:"manual",blend:[{type:"pizzeria-blue",parts:100}],hydration:63,salt:2.8,oil:0,leaven:"yeast",yeastType:"fresh",yeast:.12,fermentationMode:"single",temp:20,hours:24}},
  {name:"Neapolitańska · 48 h na zimno",summary:"Wstępna 2 h + 46 h · 4°C · mocniejsza mieszanka",state:{style:"neapolitan",mode:"balls",balls:4,ballWeight:250,calcMode:"hybrid",blendMode:"manual",blend:[{type:"pizzeria-blue",parts:80},{type:"saccorosso",parts:20}],hydration:65,salt:2.8,oil:0,leaven:"yeast",yeastType:"fresh",yeast:.08,fermentationMode:"split",roomHours:2,roomTemp:20,fridgeHours:46,fridgeTemp:4}},
  {name:"Pizza romana · tonda",summary:"Cienka i chrupiąca · 24 h · 2% oliwy",state:{style:"romana",mode:"balls",balls:4,ballWeight:250,calcMode:"hybrid",blendMode:"manual",blend:[{type:"classica",parts:70},{type:"saccorosso",parts:30}],hydration:64,salt:2.8,oil:2,leaven:"yeast",yeastType:"fresh",yeast:.12,fermentationMode:"single",temp:20,hours:24}},
  {name:"Teglia · wysoka hydracja",summary:"Blacha · 72 h · 4°C · Caputo Aria",state:{style:"teglia",mode:"balls",balls:2,ballWeight:500,calcMode:"hybrid",blendMode:"manual",blend:[{type:"aria",parts:80},{type:"nuvola-super",parts:20}],hydration:78,salt:2.5,oil:3,leaven:"yeast",yeastType:"fresh",yeast:.06,fermentationMode:"split",roomHours:2,roomTemp:20,fridgeHours:70,fridgeTemp:4}},
  {name:"Neapolitańska · aktywny zakwas 1:1:2",summary:"Zakwas 0,65% · 24 h · 20°C",state:{style:"neapolitan",mode:"balls",balls:4,ballWeight:250,calcMode:"hybrid",blendMode:"manual",blend:[{type:"pizzeria-blue",parts:80},{type:"saccorosso",parts:20}],hydration:63,salt:2.8,oil:0,leaven:"starter",starterPct:.65,yeastType:"fresh",yeast:.1,fermentationMode:"single",temp:20,hours:24}}
];
async function seedStarterPresets(){
  try{
    const seeded=await dbGet("settings","starterPresetsV1");
    if(seeded?.value)return;
    const existing=await dbAll("profiles");
    const timestamp=Date.now();
    for(let i=0;i<STARTER_PRESETS.length;i++){
      const preset=STARTER_PRESETS[i];
      await dbPut("profiles",{name:preset.name,summary:preset.summary,state:{...structuredClone(state),...preset.state},createdAt:timestamp-i,preset:true});
    }
    await dbPut("settings",{key:"starterPresetsV1",value:true});
  }catch(error){console.warn("Nie udało się dodać gotowych receptur:",error);}
}

async function renderProfiles(){
  try{const items=await dbAll("profiles");$("profilesList").innerHTML=items.length?items.sort((a,b)=>b.createdAt-a.createdAt).map(item=>'<div class="profile-card"><div><strong>'+escapeHTML(item.name)+(item.preset?' <span class="preset-tag">START</span>':'')+'</strong><p>'+escapeHTML(item.summary)+'</p></div><div><button data-load="'+item.id+'">Wczytaj</button> <button data-delete="'+item.id+'">Usuń</button></div></div>').join(""):'<p class="empty-state">Nie masz jeszcze zapisanych profili.</p>';}
  catch(_){$("profilesList").innerHTML='<p class="empty-state">IndexedDB jest niedostępne w tej sesji.</p>';}
}
function makeSummary(){const r=compute();return STYLES[state.style].label+" · "+grams(r.flour)+" mąki · "+fmt(state.hydration,1)+"% hydracji · "+fmt(equivalentHours(),1)+" h eq. 20°C";}
async function saveProfile(){
  const name=prompt("Nazwa profilu","Pizza · "+STYLES[state.style].label);if(!name)return;
  try{await dbPut("profiles",{name:name.trim(),summary:makeSummary(),state:structuredClone(state),createdAt:Date.now()});showToast("Profil zapisany");}
  catch(_){showToast("Nie udało się zapisać profilu w IndexedDB");}
}
function copyRecipe(){
  const r=compute(),sourdough=state.leaven==="starter",profile=blendProfile(),flour=doughFlour=>profile.blend.map(row=>FLOURS[row.type].label+": "+grams(doughFlour*row.pct/100)).join("\n");
  const lines=["PIZZA ENGINE PRO",STYLES[state.style].label,"Hydracja: "+state.hydration+"% · Sól: "+state.salt+"% · Oliwa: "+state.oil+"%","Mąka łącznie: "+grams(r.flour),"Woda łącznie: "+grams(r.water),"", "DO CIASTA",flour(sourdough?r.doughFlour:r.flour),"Woda: "+grams(sourdough?r.doughWater:r.water),"Sól: "+grams(r.salt)];
  if(sourdough)lines.push("DO ZAKWASU 1:1:2","Zakwas macierzysty: "+grams(r.starterSeed,2),"Mąka: "+grams(r.starterFlour,2),"Woda: "+grams(r.starterWater,2),"Aktywny zakwas: "+grams(r.starterTotal,2));
  else lines.push("Drożdże "+yeastName[state.yeastType]+": "+grams(r.yeast));
  if(r.oil)lines.push("Oliwa: "+grams(r.oil));lines.push("Masa ciasta: "+grams(r.total));
  const value=lines.join("\n");
  if(navigator.clipboard?.writeText){navigator.clipboard.writeText(value).then(()=>showToast("Receptura skopiowana")).catch(()=>fallbackCopy(value));}
  else fallbackCopy(value);
}
function fallbackCopy(value){try{const field=document.createElement("textarea");field.value=value;field.setAttribute("readonly","");field.style.position="fixed";field.style.opacity="0";document.body.append(field);field.select();const ok=document.execCommand("copy");field.remove();showToast(ok?"Receptura skopiowana":"Schowek niedostępny");}catch(_){showToast("Schowek niedostępny");}}
function exportCSV(){
  const r=compute(),sourdough=state.leaven==="starter",profile=blendProfile(),rows=[["Sekcja","Składnik","Ilość","Jednostka"]];
  profile.blend.forEach(row=>rows.push(["Ciasto",FLOURS[row.type].label,(sourdough?r.doughFlour:r.flour)*row.pct/100,"g"]));
  rows.push(["Ciasto",sourdough?"Woda do dzieży":"Woda",sourdough?r.doughWater:r.water,"g"],["Ciasto","Sól",r.salt,"g"]);
  if(r.oil)rows.push(["Ciasto","Oliwa",r.oil,"g"]);
  if(state.leaven==="lievito")rows.push(["Ciasto","Molino Grassi Lievito Madre",r.lievitoGrams,"g"]);
  if(sourdough)rows.push(["Zakwas","Zakwas macierzysty",r.starterSeed.toFixed(2).replace(".",","),"g"],["Zakwas","Mąka do zakwasu",r.starterFlour.toFixed(2).replace(".",","),"g"],["Zakwas","Woda do zakwasu",r.starterWater.toFixed(2).replace(".",","),"g"]);
  else if(state.leaven!=="lievito")rows.push(["Ciasto","Drożdże",r.yeast,"g"]);
  const csv="\uFEFF"+rows.map(row=>row.map(value=>'"'+String(value).replace(/"/g,'""')+'"').join(";")).join("\r\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="pizza-receptura.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
}

function localDateTimeValue(d){const p=n=>String(n).padStart(2,"0");return d.getFullYear()+"-"+p(d.getMonth()+1)+"-"+p(d.getDate())+"T"+p(d.getHours())+":"+p(d.getMinutes());}
function renderFermentationCalibration(bulkStart,bake,date){
 const holder=$("fermentationCalibration");if(!holder)return;
 const raw=Array.isArray(state.fermentationMeasurements)?state.fermentationMeasurements:[];
 const result=analyzeFermentation(raw,state.fermentationTargetPct);
 const target=result.target;
 const fmtDate=value=>date(new Date(value));
 const targetLabel=result.targetEstimate.status==="forecast"&&result.targetAt
   ?"Prognoza celu · "+fmtDate(result.targetAt)
   :result.targetEstimate.status==="reached"&&result.targetAt
     ?"Cel zaobserwowany · "+fmtDate(result.targetAt)
     :result.targetEstimate.status==="estimated"&&result.targetAt
       ?"Szacowany moment · "+fmtDate(result.targetAt)
       :result.targetEstimate.status==="plateau"?"Plateau / próg poza plateau"
       :result.targetEstimate.status==="too_far"?"Poza horyzontem prognozy (72 h)"
         :result.targetEstimate.status==="unstable"?"Brak stabilnego dopasowania":"Zbieram pomiary";
 const plateauLabel=result.observedPlateau?"Plateau zaobserwowane · "+fmtDate(result.observedPlateau):result.plateauAt?"Modelowane wypłaszczenie · "+fmtDate(result.plateauAt):"Nieoszacowane";
 const peakLabel=result.observedPeak
   ?"Oznaki opadania · "+fmtDate(result.observedPeak.to)
   :"Niepotwierdzony obserwacją";
 const fitLabel=result.fit?"R² "+fmt(result.fit.r2*100,0)+"%":"—";
 const tempLabel=result.tempRange?fmt(result.tempRange.min,1)+"–"+fmt(result.tempRange.max,1)+"°C":"brak danych";
 const activeCount=result.observations.length;
 const nextAction=activeCount===0
   ?"Teraz: po zakończeniu mieszania włóż małą próbkę z tej samej partii do prostego pojemnika. Zaznacz jej poziom startowy gumką. Zapisz 0%."
   :activeCount<5
     ?"Dalej: obserwuj tę samą próbkę w tym samym etapie. Zapisz kolejny poziom wzrostu. Do pierwszej prognozy brakuje "+(5-activeCount)+" obserwacji."
     :result.fit&&result.fit.r2>=.7
       ?"Dalej: porównuj prognozę z próbką. Po zmianie etapu na lodówkę lub temperowanie zacznij nową serię."
       :"Dalej: dodaj kolejne obserwacje. Model nie dopasował jeszcze wiarygodnej krzywej.";
 const isLievito=state.leaven==="lievito";
 const instructions=isLievito
   ?'<div class="ferment-how"><strong>Co robić przy Molino Grassi — krok po kroku</strong><ol><li><b>Po mieszaniu:</b> odłóż małą próbkę z tej samej partii. Zaznacz poziom startowy. Etap: pokój / blat, wzrost 0%.</li><li><b>Po 30 min w dzieży:</b> oceń próbkę i zapisz wzrost.</li><li><b>Po 30–60 min na blacie:</b> zapisz kolejny wzrost, zanim podzielisz i zaokrąglisz ciasto.</li><li><b>Przy włożeniu kulek do lodówki:</b> zmień etap na „Lodówka” i rozpocznij serię od 0% dla tego etapu.</li><li><b>W lodówce:</b> sprawdź próbkę przy wkładaniu oraz po 12, 24, 36 i 48 godzinach. Wybierz wzrost z listy — bez miarki i bez temperatury, jeśli jej nie znasz.</li><li><b>Przed wypiekiem:</b> oceń strukturę. Plateau oznacza, że wzrost wyhamował; „Opada” oznacza, że szczyt najpewniej minął.</li></ol><p>Prognozę dla 48 godzin w lodówce budujemy z serii lodówkowej, a nie mieszamy jej z pomiarami z blatu.</p></div>'
   :'<div class="ferment-how"><strong>Jak prowadzić pomiary</strong><ol><li>Zaznacz poziom startowy tej samej próbki.</li><li>Przy każdej kontroli wybierz wzrost z listy.</li><li>Po zmianie warunków wybierz nowy etap.</li><li>Po minimum 5 obserwacjach w jednym etapie pojawi się prognoza.</li></ol></div>';
 const graphPoints=result.allObservations.filter(p=>Number.isFinite(p.progress));
 // Focus the plot on this series; the planner window can flatten it across days.
 const minTime=graphPoints.length?graphPoints[0].at:(new Date()).getTime();
 const projectedTimes=[...graphPoints.map(p=>p.at),...(result.curve||[]).map(p=>p.at),result.targetAt,result.plateauAt].filter(Number.isFinite);
 const naturalMax=projectedTimes.length?Math.max(...projectedTimes):minTime+6*3600000;
 const maxTime=Math.max(minTime+6*3600000,naturalMax);
 const span=maxTime-minTime;
 const maxRise=Math.max(100,target,...graphPoints.map(p=>p.progress),...(result.curve||[]).map(p=>p.progress));
 const yMax=Math.min(300,Math.max(100,Math.ceil(maxRise/25)*25));
 const x=t=>58+(new Date(t).getTime()-minTime)/span*542;
 const y=p=>198-(Math.max(0,Math.min(yMax,p))/yMax)*158;
 const tickLabel=t=>new Intl.DateTimeFormat("pl-PL",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}).format(new Date(t));
 let chart='<svg class="curve-chart" viewBox="0 0 640 250" role="img" aria-label="Wykres wzrostu próbki w czasie; oś pionowa pokazuje procent wzrostu, pozioma datę i godzinę">';
 for(let v=0;v<=yMax;v+=25)chart+='<line x1="58" y1="'+y(v)+'" x2="600" y2="'+y(v)+'" class="curve-grid"/><text x="50" y="'+(y(v)+3)+'" text-anchor="end">+'+v+'%</text>';
 for(let i=0;i<4;i++){const t=minTime+span*i/3;const px=x(t);chart+='<line x1="'+px+'" y1="40" x2="'+px+'" y2="198" class="curve-grid curve-grid-time"/><text x="'+px+'" y="220" text-anchor="'+(i===0?"start":i===3?"end":"middle")+'">'+escapeHTML(tickLabel(t))+'</text>';}
 chart+='<path d="M58 40V198H600" class="curve-axis"/><text x="58" y="237">CZAS POMIARU</text>';
 if(result.curve.length)chart+='<polyline points="'+result.curve.map(p=>x(p.at)+","+y(p.progress)).join(" ")+'" class="curve-fit"/>';
 result.segments.forEach((segment,index)=>{
   const plotted=segment.filter(p=>Number.isFinite(p.progress));
   if(!plotted.length)return;
   chart+='<polyline points="'+plotted.map(p=>x(p.at)+","+y(p.progress)).join(" ")+'" class="'+(index===result.segments.length-1?"curve-line":"curve-prior")+'"/>';
   plotted.forEach(p=>chart+='<circle cx="'+x(p.at)+'" cy="'+y(p.progress)+'" r="5" class="curve-dot"/>');
 });
 chart+='<line x1="52" y1="'+y(target)+'" x2="600" y2="'+y(target)+'" class="curve-target"/><text x="595" y="'+(y(target)-5)+'" text-anchor="end" class="curve-note">CEL +'+target+'%</text>';
 if(result.targetAt&&["forecast","estimated"].includes(result.targetEstimate.status)){const px=x(result.targetAt);chart+='<line x1="'+px+'" y1="25" x2="'+px+'" y2="202" class="curve-marker target-marker"/>';}
 if(result.observedPeak){const px=x(result.observedPeak.to);chart+='<line x1="'+px+'" y1="25" x2="'+px+'" y2="202" class="curve-marker decline"/>';}
 chart+='</svg>';
 const phaseName={room:"Pokój / blat",fridge:"Lodówka",tempering:"Temperowanie przed wypiekiem",unknown:"Warunki nieoznaczone"};
 const rows=result.allObservations.map((p,index)=>{
   const progress=p.progress==="plateau"?"plateau wzrostu":p.progress==="decline"?"opadanie":(Number(p.progress)>=0?"+":"")+fmt(Number(p.progress),0)+"% wzrostu";
   const structure=({firm:"zwarte",elastic:"sprężyste",loose:"luźne, zachowuje kształt",falling:"opada / zapada się"}[p.structure]||"struktura nieoceniona");
   const temp=p.temp!==null&&Number.isFinite(p.temp)?" · "+fmt(p.temp,1)+"°C":" · bez temperatury";
   return '<div class="ferment-observation"><span><strong>'+new Intl.DateTimeFormat("pl-PL",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}).format(new Date(p.at))+'</strong><small>'+escapeHTML(progress)+' · '+escapeHTML(structure)+' · '+escapeHTML(phaseName[p.phase]||phaseName.unknown)+temp+'</small></span><button type="button" data-remove-measurement="'+index+'">Usuń</button></div>';
 }).join("");
 const reason=result.reason;
 holder.innerHTML='<section class="fermentation-curve calibration-card">'
  +'<div class="curve-head"><div><small>MONITOR FERMENTACJI · MODEL EMPIRYCZNY</small><strong>Krzywa wzrostu tej partii</strong></div><span class="curve-tag">'+result.observations.length+' POM.</span></div>'
  +chart
  +'<div class="curve-legend"><span><i class="rise"></i>Twoje pomiary</span><span><i class="fit-key"></i>Prognoza modelu</span><span><i class="target-key"></i>Wybrany próg</span></div>'
  +'<div class="ferment-next"><small>CO TERAZ ZROBIĆ</small><strong>'+escapeHTML(nextAction)+'</strong><span>'+activeCount+'/5 obserwacji w aktualnym etapie</span></div>'
  +instructions
  +'<div class="curve-stats"><div><small>Osiągnięcie wybranego wzrostu</small><strong>'+escapeHTML(targetLabel)+'</strong></div><div><small>Przewidywane wypłaszczenie</small><strong>'+escapeHTML(plateauLabel)+'</strong></div><div><small>Opadanie / szczyt</small><strong>'+escapeHTML(peakLabel)+'</strong></div><div><small>Dopasowanie krzywej</small><strong>'+escapeHTML(result.confidence)+' · '+escapeHTML(fitLabel)+'</strong></div><div><small>Temperatura bieżącej serii</small><strong>'+escapeHTML(tempLabel)+'</strong></div></div>'
  +'<p class="planner-note">'+escapeHTML(reason)+'</p>'
  +'<div class="ferment-measure-form">'
  +'<label class="field"><span>Wzrost względem poziomu startowego</span><select id="measurementProgress"><option value="0">0% · poziom początkowy</option><option value="25">+25% · lekki wzrost</option><option value="50">+50% · wyraźny wzrost</option><option value="75">+75% · mocno napuszone</option><option value="100">+100% · około 2× wysokości</option><option value="150">+150% · około 2,5× wysokości</option><option value="plateau">Plateau · bez dalszego wzrostu</option><option value="decline">Opada · szczyt prawdopodobnie minął</option></select></label>'
  +'<label class="field"><span>Warunki próbki</span><select id="measurementPhase"><option value="room">Pokój / blat</option><option value="fridge">Lodówka</option><option value="tempering">Temperowanie przed wypiekiem</option></select></label>'
  +'<label class="field"><span>Temperatura samego ciasta <small>°C · opcjonalnie</small></span><input id="measurementTemp" type="text" inputmode="decimal" placeholder="np. 4,5"></label>'
  +'<label class="field"><span>Docelowy wzrost do prognozy</span><select id="fermentationTargetPct"><option value="50" '+(target===50?"selected":"")+'>+50%</option><option value="75" '+(target===75?"selected":"")+'>+75%</option><option value="100" '+(target===100?"selected":"")+'>+100%</option><option value="150" '+(target===150?"selected":"")+'>+150%</option></select></label>'
  +'<label class="field"><span>Stan struktury</span><select id="measurementStructure"><option value="firm">Zwarte</option><option value="elastic" selected>Sprężyste</option><option value="loose">Luźne, ale trzyma kształt</option><option value="falling">Opada / zapada się</option></select></label>'
  +'<details class="measurement-time"><summary>Wpisz inną datę i godzinę pomiaru</summary><input id="measurementAt" type="datetime-local" value="'+localDateTimeValue(new Date())+'"></details>'
  +'<button type="button" id="saveFermentationMeasurement" class="button-primary">＋ Zapisz obserwację</button>'
  +'<button type="button" id="resetFermentationSeries" class="button-secondary">Wyczyść pomiary / nowa partia</button>'
  +'</div>'
  +'<div class="ferment-observations">'+(rows||'<p class="planner-note">Brak pomiarów. Oznacz poziom startowy gumką lub kreską na prostym pojemniku, a potem wybieraj przyrost względem tej samej linii.</p>')+'</div>'
  +'<p class="planner-note">Bez miarki: przed fermentacją zaznacz poziom startowy gumką lub kreską na pojemniku o prostych ściankach. Oceniaj wzrost zawsze względem tej samej linii i tej samej próbki. Procenty są szacunkową skalą wizualną, nie pomiarem laboratoryjnym. Zmiana etapu (pokój / lodówka / temperowanie) rozpoczyna osobną serię, a temperatura pomaga ją opisać. Model Gompertza wymaga co najmniej 5 obserwacji i pokazuje przebieg wzrostu oraz przewidywany próg — nie uznaje automatycznie podwojenia wysokości za uniwersalny moment wypieku. O gotowości decydują także struktura, napięcie i podatność ciasta.</p>'
  +'</section>';
}
function renderPlanner(){
 const bake=new Date($("bakeAt").value);
 if(Number.isNaN(bake.getTime())){$("timeline").innerHTML='<p class="empty-state">Wybierz datę i godzinę wypieku.</p>'; $("fermentStart").value="";return;}
 const r=compute(),sourdough=state.leaven==="starter",lievito=state.leaven==="lievito",events=[];
 const date=d=>new Intl.DateTimeFormat("pl-PL",{weekday:"short",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}).format(d);
 const add=(at,key,phase,title,desc,detail="")=>events.push({at,key,phase,title,desc,detail});
 const minus=(d,h)=>new Date(d.getTime()-h*3600000),mins=(d,m)=>new Date(d.getTime()-m*60000);
 const ballAt=state.fermentationMode==="split"?minus(bake,num(state.ballHours,3)):bake;
  let bulkStart,fridgeAt,mixStart,foldTimes=[],benchRestAt=null,divideAt=null;
  const folds=lievito?0:Math.max(0,Math.floor(num(state.foldCount,2)));
  const mixDuration=num(state.mixMinutes,20);
  if(lievito){
    // Wyrabianie → 30 min w dzieży → 30–60 min na blacie → kulkowanie → 48 h chłodzenia.
    fridgeAt=minus(bake,48); divideAt=fridgeAt; benchRestAt=minus(divideAt,0.75);
    bulkStart=minus(benchRestAt,0.5); mixStart=mins(bulkStart,-mixDuration);
  }else if(state.fermentationMode==="split"){
    bulkStart=minus(minus(ballAt,num(state.fridgeHours,24)),num(state.roomHours,3));
    fridgeAt=minus(ballAt,num(state.fridgeHours,24));
    mixStart=mins(bulkStart,-(mixDuration+num(state.restMinutes,15)+folds*num(state.foldInterval,20)));
    foldTimes=Array.from({length:folds},(_,i)=>new Date(mixStart.getTime()+(mixDuration+num(state.restMinutes,15)+(i+1)*num(state.foldInterval,20))*60000));
  }else{
    bulkStart=minus(bake,num(state.hours,24));fridgeAt=null;
    mixStart=mins(bulkStart,-(mixDuration+num(state.restMinutes,15)+folds*num(state.foldInterval,20)));
    foldTimes=Array.from({length:folds},(_,i)=>new Date(mixStart.getTime()+(mixDuration+num(state.restMinutes,15)+(i+1)*num(state.foldInterval,20))*60000));
  }
  const autolyseStart=mins(mixStart,-(lievito?0:num(state.autolyseHours,30)));
  const activeStarterAt=mixStart;
  const feedAt=sourdough?minus(activeStarterAt,num(state.starterMatureHours,6)):null;
  if(sourdough){
    add(feedAt,"starter","01","Przygotuj zakwas","Odmierz zakwas macierzysty, mąkę i wodę. Wymieszaj i zostaw do aktywacji.", "Zakwas macierzysty: "+grams(r.starterSeed,2)+" · mąka: "+grams(r.starterFlour,2)+" · woda: "+grams(r.starterWater,2)+" · gotowy zakwas: "+grams(r.starterTotal,2)+". Użyj, gdy jest aktywny i napowietrzony.");
  }
  add(autolyseStart,"flour-water","02",lievito?"Połącz Molino Grassi z mąką":num(state.autolyseHours,30)>0?"Połącz mąkę z wodą":"Przygotuj składniki",lievito?"Wymieszaj na sucho całą mąkę z odważonym Molino Grassi Lievito Madre. Następnie dodaj wodę i rozpocznij wyrabianie. Nie przygotowuj osobnego zaczynu.":"Wsyp mąkę do dzieży i dolej wodę na początek. Wymieszaj tylko do połączenia składników. Bez soli i zakwasu.","Mąka: "+grams(sourdough?r.doughFlour:r.flour)+(lievito?" · Molino Grassi: "+grams(r.lievitoGrams):"")+" · woda na start: "+grams((sourdough?r.doughWater:r.water)*(lievito?.92:.9))+". Pozostałą wodę zostaw na później.");
  if(!lievito){if(num(state.autolyseHours,30)>0)add(mixStart,"leaven","03",sourdough?"Dodaj aktywny zakwas":"Dodaj drożdże","Dodaj zaczyn do ciasta i rozpocznij wyrabianie.",sourdough?"Aktywny zakwas: "+grams(r.starterTotal,2):"Drożdże: "+grams(r.yeast));
  else add(mixStart,"03",sourdough?"Dodaj zakwas i zacznij mieszać":"Dodaj drożdże i zacznij mieszać","Połącz składniki i rozpocznij wyrabianie.",sourdough?"Aktywny zakwas: "+grams(r.starterTotal,2):"Drożdże: "+grams(r.yeast));}
  add(mins(mixStart,-mixDuration*.45),"salt","04","Dodaj sól i wyrób ciasto","Dodaj sól po wstępnym połączeniu ciasta. Resztę wody dolewaj stopniowo, a oliwę dodaj pod koniec.","Sól: "+grams(r.salt)+(r.oil>0?" · oliwa: "+grams(r.oil):""));
  add(mins(mixStart,-mixDuration*.7),"water","05","Dolej pozostałą wodę","Dolewaj ją małymi porcjami i poczekaj, aż ciasto ją wchłonie.","Pozostała woda: "+grams((sourdough?r.doughWater:r.water)*(lievito?.08:.1)));
  if(r.oil>0)add(mins(mixStart,-mixDuration*.85),"oil","06","Dodaj oliwę","Dodaj ją pod koniec mieszania i poczekaj, aż ciasto ją wchłonie.","Oliwa: "+grams(r.oil));
  const mixDone=mins(mixStart,-mixDuration);
  add(mixDone,"mix-done","07","Zakończ wyrabianie","Ciasto powinno być jednolite i elastyczne. Nie przegrzewaj go.","Planowany czas: "+fmt(mixDuration,0)+" min.");
  if(lievito){
    add(mixDone,"bowl-rest","08","Odpoczynek ciasta w dzieży","Przykryj dzieżę i zostaw ciasto na 30 minut po zakończeniu wyrabiania.","30 min · temperatura pokojowa");
    add(benchRestAt,"bench-rest","09","Odpoczynek ciasta na blacie","Wyłóż całe ciasto na blat. Pozostaw je na 30–60 minut, bez dzielenia i kulkowania.","W planie przyjęto 45 min · zakres roboczy 30–60 min");
    add(divideAt,"divide","10","Podziel ciasto i uformuj kulki","Podziel na porcje według receptury i uformuj kulki. Przygotuj pojemniki do chłodzenia.","Liczba porcji: "+fmt(r.ballCount,0)+" · masa docelowa: "+grams(state.ballWeight));
    add(fridgeAt,"fridge","11","Wstaw kulki do lodówki","Ułóż kulki w pojemnikach, przykryj i od razu wstaw do lodówki. Fermentacja chłodnicza trwa 48 godzin.","48 h · lodówka");
  }else{
    if(folds)foldTimes.forEach((at,i)=>add(at,"fold-"+(i+1),"08","Złóż ciasto — etap "+(i+1),"Delikatnie złóż ciasto, napnij strukturę i ponownie przykryj.","Nie wyciskaj gazu i nie rozrywaj siatki glutenowej."));
    add(bulkStart,"bulk","09","Rozpocznij fermentację","Przykryj szczelnie całą dzieżę. Zostaw w temperaturze ustawionej w kalkulatorze.",state.fermentationMode==="split"?fmt(state.roomHours,1)+" h · "+fmt(state.roomTemp,1)+"°C":"Fermentacja jednofazowa · "+fmt(state.hours,1)+" h · "+fmt(state.temp,1)+"°C");
    if(state.fermentationMode==="split"){
      add(fridgeAt,"fridge","10","Wstaw dzieżę do lodówki","Nie dziel i nie kulkuj przed chłodzeniem. Szczelnie przykryj pojemnik.",fmt(state.fridgeHours,1)+" h · "+fmt(state.fridgeTemp,1)+"°C");
      add(ballAt,"divide","11","Podziel ciasto i uformuj kulki","Podziel na masy z receptury. Uformuj kulki z napiętą, nieporwaną powierzchnią.","Liczba porcji: "+fmt(r.ballCount,0)+" · masa docelowa: "+grams(state.ballWeight));
      add(ballAt,"balls-rest","12","Rozpocznij końcowy rozrost kulek","Zostaw kulki przykryte, aż będą napowietrzone i rozluźnione.",fmt(state.ballHours,1)+" h · "+fmt(state.ballTemp,1)+"°C");
    }
  }
  add(bake,"bake",lievito?"12":"13","Wypiek pizzy","Nagrzej piec i powierzchnię wypiekową odpowiednio wcześniej. Formuj i wypiekaj.","Planowana godzina: "+date(bake));
  events.forEach(e=>{const planned=state.plannerTimes?.[e.key];if(e.key!=="bake"&&planned){const parsed=new Date(planned);if(!Number.isNaN(parsed.getTime()))e.at=parsed;}});
 events.sort((a,b)=>a.at-b.at);
 const first=events[0].at;
 $("fermentStart").value=first.getFullYear()+"-"+String(first.getMonth()+1).padStart(2,"0")+"-"+String(first.getDate()).padStart(2,"0")+"T"+String(first.getHours()).padStart(2,"0")+":"+String(first.getMinutes()).padStart(2,"0");
 const localDateTime=d=>{const p=n=>String(n).padStart(2,"0");return d.getFullYear()+"-"+p(d.getMonth()+1)+"-"+p(d.getDate())+"T"+p(d.getHours())+":"+p(d.getMinutes());};
 $("timeline").replaceChildren();
 events.forEach((e,i)=>{
  const actual=state.plannerLog?.[e.key]||"";
  const article=document.createElement("article");article.className="pro-timeline-item planner-log-item"+(actual?" is-complete":"");
  const time=document.createElement("div");time.className="pro-time";time.textContent="Plan: "+date(e.at);
  const track=document.createElement("div");track.className="pro-track";
  const number=document.createElement("span");number.textContent=String(i+1).padStart(2,"0");track.append(number);
  const content=document.createElement("div");content.className="pro-event";
  const head=document.createElement("div");head.className="pro-event-head";
  const title=document.createElement("strong");title.textContent=e.title;
  const status=document.createElement("small");status.textContent=actual?"WYKONANE":"DO ZROBIENIA";head.append(title,status);
  const desc=document.createElement("p");desc.textContent=e.desc;content.append(head,desc);
  if(e.detail){const detail=document.createElement("p");detail.className="pro-detail";detail.textContent=e.detail;content.append(detail);}
  const controls=document.createElement("div");controls.className="planner-log-controls";
  const schedule=document.createElement("label");schedule.className="planner-schedule";schedule.innerHTML="<span>Planowana data i godzina</span>";
  const planInput=document.createElement("input");planInput.type="datetime-local";planInput.dataset.planTime=e.key;planInput.value=localDateTime(e.at);schedule.append(planInput);
  const savePlan=document.createElement("button");savePlan.type="button";savePlan.dataset.planAction=e.key;savePlan.textContent=e.key==="bake"?"Zapisz termin wypieku":"Zapisz termin";
  if(e.key==="bake"){controls.append(schedule,savePlan);}
  else{const details=document.createElement("details");details.className="planner-schedule-details";const summary=document.createElement("summary");summary.textContent="Zmień datę lub godzinę";details.append(summary,schedule,savePlan);controls.append(details);}
  if(actual){const saved=document.createElement("p");saved.className="planner-log-saved";saved.textContent="✓ Wykonano: "+date(new Date(actual));content.append(saved);const undo=document.createElement("button");undo.type="button";undo.dataset.logAction=e.key;undo.dataset.logUndo="1";undo.textContent="Cofnij wykonanie";controls.append(undo);}
  else if(e.key!=="bake"){const button=document.createElement("button");button.type="button";button.dataset.logAction=e.key;button.textContent="✓ Oznacz jako wykonane";controls.append(button);}
  content.append(controls);
  article.append(time,track,content);$("timeline").append(article);
 });
 const feed=sourdough?'<div class="planner-dose"><strong>Zakwas do przygotowania</strong><span>Macierzysty: '+grams(r.starterSeed,2)+' · Mąka: '+grams(r.starterFlour,2)+' · Woda: '+grams(r.starterWater,2)+' · Gotowy: '+grams(r.starterTotal,2)+'</span></div>':lievito?'<div class="planner-dose"><strong>Suchy preparat do dzieży</strong><span>Molino Grassi Lievito Madre: '+grams(r.lievitoGrams)+' · '+fmt(state.lievitoPct,2)+'% mąki · wymieszać na sucho z mąką</span></div>':"";
 const doughWater=sourdough?r.doughWater:r.water;
 $("plannerSummary").innerHTML='<div class="planner-summary-grid"><div><small>Start pracy</small><strong>'+date(first)+'</strong></div><div><small>Wypiek</small><strong>'+date(bake)+'</strong></div><div><small>Łączny czas procesu</small><strong>'+fmt((bake-first)/3600000,1)+' h</strong></div></div>'+feed+'<div id="fermentationCalibration"></div><p class="planner-note">Ilości wody w dolewce są częścią całkowitej wody z receptury. '+(lievito?'Suchy Lievito Madre miesza się z mąką — bez osobnej autolizy i bez przygotowania zaczynu. ':sourdough?'Woda z aktywnego zakwasu jest rozliczona osobno. ':'')+'Czasy są planem roboczym — o gotowości decyduje stan ciasta.</p>';
 renderFermentationCalibration(bulkStart,bake,date);
}
let appRegistration=null;
let reloadAfterUpdate=false;
async function refreshApplication(){
  const button=$("refreshApp");
  if(!("serviceWorker" in navigator)){showToast("Ta przeglądarka nie obsługuje aktualizacji PWA");return;}
  if(!navigator.onLine){showToast("Połącz się z internetem, aby sprawdzić aktualizacje");return;}
  button.disabled=true;
  button.innerHTML="↻ <span>Sprawdzam…</span>";
  try{
    appRegistration=appRegistration||await navigator.serviceWorker.getRegistration()||await navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"});
    await appRegistration.update();
    const worker=appRegistration.waiting||appRegistration.installing;
    if(!worker){showToast("Pizza Engine PRO jest aktualna");return;}
    const activate=()=>{
      if(worker.state!=="installed")return;
      reloadAfterUpdate=Boolean(navigator.serviceWorker.controller);
      worker.postMessage({type:"SKIP_WAITING"});
      if(!reloadAfterUpdate)showToast("Aktualizacja aktywowana");
    };
    if(worker.state==="installed")activate();
    else worker.addEventListener("statechange",activate);
  }catch(error){
    console.warn("Aktualizacja aplikacji nie powiodła się:",error);
    showToast("Nie udało się sprawdzić aktualizacji");
  }finally{
    if(!reloadAfterUpdate){
      button.disabled=false;
      button.innerHTML="↻ <span>Odśwież apkę</span>";
    }
  }
}
function bindEvents(){
  document.querySelectorAll(".tab").forEach(btn=>btn.addEventListener("click",()=>setTab(btn.dataset.tab)));
  document.querySelectorAll("[data-blend]").forEach(btn=>btn.addEventListener("click",()=>{state.blendMode=btn.dataset.blend;if(state.blendMode==="manual")state.blend=normalizedBlend().map(({type,pct})=>({type,parts:pct}));persistAndRender();}));
  $("style").addEventListener("change",async e=>{const selected=e.target.value;if(selected==="prego"){try{const saved=await dbGet("settings","pregoStyleProfile");if(saved?.value)Object.assign(state,structuredClone(saved.value));else applyPregoDefaults(state);}catch(_){state.style="prego";}state.style="prego";}else state.style=selected;state.autoOverrides=state.autoOverrides||{};syncAuto();persistAndRender();});
  $("calcModeInput").addEventListener("change",e=>{state.mode=e.target.value;persistAndRender();});
  $("mode").addEventListener("change",e=>{state.calcMode=e.target.value;state.autoOverrides={};syncAuto();persistAndRender();});
  $("leaven").addEventListener("change",e=>{const value=e.target.value;state.leaven=value==="starter"?"starter":value==="lievito"?"lievito":"yeast";if(value==="fresh"||value==="dry"||value==="instant")state.yeastType=value;syncAuto();persistAndRender();renderPlanner();});
  $("fermentationMode").addEventListener("change",e=>{state.fermentationMode=e.target.value;state.autoOverrides={};syncAuto();persistAndRender();renderPlanner();});
  bindNumber("balls","balls",{min:1,max:500});bindNumber("ballWeight","ballWeight",{min:1,max:5000});bindNumber("flourAmount","flour",{min:1,max:1000000});
  bindNumber("hydration","hydration",{min:0,max:100,parameter:true});bindNumber("salt","salt",{min:0,max:20,parameter:true});bindNumber("oil","oil",{min:0,max:30,parameter:true});bindNumber("yeast","yeast",{min:0,max:10,parameter:true});bindNumber("starterPct","starterPct",{min:0,max:1});bindNumber("lievitoPct","lievitoPct",{min:0,max:10});
  bindNumber("temp","temp",{min:-5,max:45});bindNumber("hours","hours",{min:0,max:240});bindNumber("roomHours","roomHours",{min:0,max:240});bindNumber("roomTemp","roomTemp",{min:-5,max:45});bindNumber("fridgeHours","fridgeHours",{min:0,max:500});bindNumber("fridgeTemp","fridgeTemp",{min:-5,max:15});bindNumber("ballHours","ballHours",{min:0,max:48});bindNumber("ballTemp","ballTemp",{min:-5,max:45});bindNumber("starterMatureHours","starterMatureHours",{min:1,max:36});bindNumber("autolyseHours","autolyseHours",{min:0,max:180});bindNumber("mixMinutes","mixMinutes",{min:5,max:180});bindNumber("restMinutes","restMinutes",{min:0,max:180});bindNumber("foldCount","foldCount",{min:0,max:8});bindNumber("foldInterval","foldInterval",{min:5,max:90});
  ["hydration","salt","oil","yeast"].forEach(key=>$(key).addEventListener("input",()=>{if(state.calcMode==="auto")state.calcMode="hybrid";if(state.calcMode==="hybrid")state.autoOverrides[key]=true;}));
  $("hydrationRange").addEventListener("input",e=>{setParameter("hydration",num(e.target.value));});
  
  $("starterFlourType").addEventListener("change",e=>{state.starterFlourType=e.target.value;persistAndRender();});
  $("addFlour").addEventListener("click",()=>{const used=new Set(normalizedBlend().map(r=>r.type));const next=Object.keys(FLOURS).find(k=>!used.has(k));if(next){state.blend=normalizedBlend().map(({type,pct})=>({type,parts:pct})).concat({type:next,parts:20});persistAndRender();}});
  $("saveProfile").addEventListener("click",saveProfile);$("copyRecipe").addEventListener("click",copyRecipe);$("exportRecipe").addEventListener("click",exportCSV);
  $("flourSearch").addEventListener("input",renderFlours);
  $("bakeAt").addEventListener("input",renderPlanner);
 $("plannerSummary").addEventListener("click",async event=>{
    const remove=event.target.closest("[data-remove-measurement]");
    if(remove){state.fermentationMeasurements.splice(Number(remove.dataset.removeMeasurement),1);await persist();renderPlanner();return;}
    if(event.target.id==="resetFermentationSeries"){
      state.fermentationMeasurements=[];await persist();renderPlanner();showToast("Pomiary wyczyszczone — nowa partia");return;
    }
    if(event.target.id==="saveFermentationMeasurement"){
      const at=$("measurementAt").value;
      const progressValue=$("measurementProgress").value;
      const tempRaw=$("measurementTemp").value.trim();
      const temp=tempRaw===""?null:num(tempRaw,NaN);
      const structure=$("measurementStructure").value;
      const phase=$("measurementPhase").value;
      if(!at||Number.isNaN(new Date(at).getTime())){showToast("Wybierz prawidłową datę i godzinę pomiaru");return;}
      if(tempRaw!==""&&(!Number.isFinite(temp)||temp< -5||temp>45)){showToast("Temperatura ciasta musi być w zakresie od -5 do 45°C");return;}
      if(!["room","fridge","tempering"].includes(phase)){showToast("Wybierz warunki próbki");return;}
      state.fermentationTargetPct=Math.max(5,Math.min(200,num($("fermentationTargetPct").value,100)));
      state.fermentationMeasurements=Array.isArray(state.fermentationMeasurements)?state.fermentationMeasurements:[];
      state.fermentationMeasurements.push({method:"visual",at,progress:progressValue==="plateau"||progressValue==="decline"?progressValue:Number(progressValue),structure,temp:temp===null?"":temp,phase});
      state.fermentationMeasurements.sort((a,b)=>new Date(a.at)-new Date(b.at));
      await persist();renderPlanner();showToast("Obserwacja zapisana");
    }
  });
  $("plannerSummary").addEventListener("change",async event=>{
    if(event.target.id==="fermentationTargetPct"){
      state.fermentationTargetPct=Math.max(5,Math.min(200,num(event.target.value,100)));
      await persist();renderPlanner();
    }
  });
  const savePlannedTime=async(key,input)=>{
    if(!input?.value||Number.isNaN(new Date(input.value).getTime())){showToast("Wybierz prawidłową datę i godzinę");return false;}
    if(key==="bake")$("bakeAt").value=input.value;
    else{state.plannerTimes=state.plannerTimes||{};state.plannerTimes[key]=input.value;}
    await persist();return true;
  };
  $("timeline").addEventListener("change",async event=>{
    const input=event.target.closest("[data-plan-time]");
    if(!input)return;
    const saved=await savePlannedTime(input.dataset.planTime,input);
    if(saved){renderPlanner();showToast("Planowany termin zapisany");}
  });
  $("timeline").addEventListener("click",async event=>{
    const planButton=event.target.closest("[data-plan-action]");
    if(planButton){
      const key=planButton.dataset.planAction;
      const input=[...$("timeline").querySelectorAll("[data-plan-time]")].find(el=>el.dataset.planTime===key);
      const saved=await savePlannedTime(key,input);
      if(!saved)return;
      renderPlanner();showToast(key==="bake"?"Termin wypieku zapisany":"Termin etapu zapisany");return;
    }
    const button=event.target.closest("[data-log-action]");
    if(!button)return;
    const key=button.dataset.logAction;state.plannerLog=state.plannerLog||{};
    if(button.dataset.logUndo){delete state.plannerLog[key];await persist();renderPlanner();showToast("Cofnięto wykonanie");return;}
    const article=button.closest(".planner-log-item");
    const plannedInput=article?.querySelector("[data-plan-time]");
    if(plannedInput?.value){const saved=await savePlannedTime(key,plannedInput);if(!saved)return;}
    state.plannerLog[key]=localDateTimeValue(new Date());await persist();renderPlanner();showToast("Etap oznaczony jako wykonany — planowany termin pozostaje zapisany");
  });
  $("profilesList").addEventListener("click",async e=>{const load=e.target.closest("[data-load]"),del=e.target.closest("[data-delete]");try{if(load){const item=(await dbAll("profiles")).find(p=>String(p.id)===load.dataset.load);if(item){Object.assign(state,item.state);syncAuto();persistAndRender();setTab("calculator");showToast("Profil wczytany");}}if(del){await dbDelete("profiles",Number(del.dataset.delete));renderProfiles();showToast("Profil usunięty");}}catch(_){showToast("Błąd pamięci profili");}});
  $("refreshApp").addEventListener("click",refreshApplication);
  $("themeToggle").addEventListener("click",()=>{
    const dark=document.documentElement.classList.toggle("dark");
    dbPut("settings",{key:"theme",value:dark?"dark":"light"}).catch(()=>{});
  });
  window.addEventListener("online",()=>{$("connection").innerHTML="<i></i> Online";});window.addEventListener("offline",()=>{$("connection").innerHTML="<i></i> Offline ready";});
}
function initialize(){
  $("style").innerHTML=Object.entries(STYLES).map(([key,s])=>'<option value="'+key+'">'+escapeHTML(s.label)+'</option>').join("")+'<option value="prego">Prego · własny styl</option>';
  bindEvents();
  const defaultBake=new Date(Date.now()+48*3600000);
  $("bakeAt").value=defaultBake.getFullYear()+"-"+String(defaultBake.getMonth()+1).padStart(2,"0")+"-"+String(defaultBake.getDate()).padStart(2,"0")+"T"+String(defaultBake.getHours()).padStart(2,"0")+":"+String(defaultBake.getMinutes()).padStart(2,"0");
  updateControls();

  // Render immediately: IndexedDB must never block the calculator UI.
  // Saved settings are hydrated afterwards and trigger a second render.
  try{syncAuto();paint();renderPlanner();}catch(error){console.error("Pierwsze renderowanie kalkulatora:",error);showToast("Błąd obliczeń — przywracam ustawienia domyślne");}
  renderFlours();

  (async()=>{
    try{
      await restore();
      try{const savedTheme=await dbGet("settings","theme");if(savedTheme?.value==="dark")document.documentElement.classList.add("dark");}
      catch(_){}
      await seedStarterPresets();
      try{syncAuto();}catch(error){console.error("Synchronizacja ustawień:",error);}
      paint();renderPlanner();renderProfiles();
    }catch(error){
      console.error("Odtwarzanie ustawień nie powiodło się:",error);
      showToast("Nie udało się wczytać zapisanych ustawień — kalkulator działa na bieżących danych");
      try{paint();renderPlanner();}catch(renderError){console.error("Renderowanie awaryjne:",renderError);}
    }
  })();
  if("serviceWorker"in navigator){
    navigator.serviceWorker.addEventListener("controllerchange",()=>{if(reloadAfterUpdate)window.location.reload();});
    window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"}).then(reg=>{appRegistration=reg;}).catch(()=>{}));
  }
  $("appVersion").textContent="PIZZA ENGINE 1.1 · "+Object.keys(FLOURS).length+" MĄK";
  $("connection").innerHTML=navigator.onLine?"<i></i> Online":"<i></i> Offline ready";
}
initialize();
