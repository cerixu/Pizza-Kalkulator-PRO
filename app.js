import { FLOURS, STYLES } from "./flours.js";

const $ = (id) => document.getElementById(id);
const state = {
  mode:"balls",balls:4,ballWeight:250,flour:1000,style:"neapolitan",calcMode:"hybrid",autoOverrides:{},
  blendMode:"auto",blend:[{type:"pizzeria-blue",parts:100}],hydration:65,salt:2.8,oil:0,yeast:.2,yeastType:"fresh",
  leaven:"yeast",starterPct:.65,fermentationMode:"single",temp:20,hours:24,roomHours:7,roomTemp:20,fridgeHours:48,fridgeTemp:4
};
const yeastFactor={fresh:1,dry:.4,instant:.33};
const yeastName={fresh:"świeże",dry:"suche aktywne",instant:"instant"};
let dbPromise;
let lastResult=null;
let toastTimer;

function num(value,fallback=0){const n=Number(String(value??"").trim().replace(",","."));return Number.isFinite(n)?n:fallback;}
function fmt(value,dec=1){if(!Number.isFinite(value))return "—";return new Intl.NumberFormat("pl-PL",{maximumFractionDigits:dec}).format(value);}
function grams(value){return fmt(value,Math.abs(value)>=100?0:1)+" g";}
function escapeHTML(value){return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function showToast(message){const el=$("toast");el.textContent=message;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),2200);}
function openDB(){if(dbPromise)return dbPromise;dbPromise=new Promise((resolve,reject)=>{if(!("indexedDB"in window)){reject(new Error("IndexedDB niedostępne"));return;}const req=indexedDB.open("pizza-pro-db",1);req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains("profiles"))db.createObjectStore("profiles",{keyPath:"id",autoIncrement:true});if(!db.objectStoreNames.contains("settings"))db.createObjectStore("settings",{keyPath:"key"});};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});return dbPromise;}
async function dbGet(store,key){const db=await openDB();return new Promise((resolve,reject)=>{const tx=db.transaction(store,"readonly");const req=tx.objectStore(store).get(key);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function dbPut(store,value){const db=await openDB();return new Promise((resolve,reject)=>{const tx=db.transaction(store,"readwrite");tx.objectStore(store).put(value);tx.oncomplete=()=>resolve(true);tx.onerror=()=>reject(tx.error);});}
async function dbAll(store){const db=await openDB();return new Promise((resolve,reject)=>{const req=db.transaction(store,"readonly").objectStore(store).getAll();req.onsuccess=()=>resolve(req.result||[]);req.onerror=()=>reject(req.error);});}
async function dbDelete(store,key){const db=await openDB();return new Promise((resolve,reject)=>{const tx=db.transaction(store,"readwrite");tx.objectStore(store).delete(key);tx.oncomplete=()=>resolve(true);tx.onerror=()=>reject(tx.error);});}
async function persist(){try{await dbPut("settings",{key:"state",value:state});}catch(error){console.warn("Nie zapisano ustawień:",error);}}
let persistTimer;
function schedulePersist(){clearTimeout(persistTimer);persistTimer=setTimeout(persist,180);}
async function restore(){try{const saved=await dbGet("settings","state");if(saved?.value)Object.assign(state,saved.value);}catch(error){console.warn("Tryb bez trwałej bazy:",error);showToast("Pamięć lokalna niedostępna — sesja tymczasowa");}}

function equivalentHours(){
  const thermal=t=>Math.pow(2,(num(t,20)-20)/10);
  return state.fermentationMode==="split"
    ? Math.max(0,state.roomHours)*thermal(state.roomTemp)+Math.max(0,state.fridgeHours)*thermal(state.fridgeTemp)
    : Math.max(0,state.hours)*thermal(state.temp);
}
function yeastSuggestion(){
  const h=equivalentHours();if(h<=0)return null;
  return Math.max(.02,Math.min(3,6/h))*yeastFactor[state.yeastType];
}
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
  const suggested=yeastSuggestion()/ (yeastFactor[state.yeastType]||1);
  return {hydration,salt:style.salt,oil:style.oil,yeast:Number.isFinite(suggested)?suggested*(yeastFactor[state.yeastType]||1):state.yeast};
}
function syncAuto(){
  if(state.calcMode==="manual")return;
  const p=autoParameters();
  ["hydration","salt","oil","yeast"].forEach(key=>{
    if(state.leaven==="starter"&&key==="yeast")return;
    if(state.calcMode==="auto"||!state.autoOverrides?.[key])state[key]=Math.round(p[key]*100)/100;
  });
  updateControls();
}
function compute(){
  const h=Math.max(0,num(state.hydration)),saltPct=Math.max(0,num(state.salt)),oilPct=Math.max(0,num(state.oil));
  const y=state.leaven==="starter"?0:Math.max(0,num(state.yeast));
  const totalTarget=state.mode==="balls"?Math.max(0,num(state.balls))*Math.max(0,num(state.ballWeight)):0;
  const pctSum=100+h+saltPct+oilPct+y;
  const flour=state.mode==="flour"?Math.max(0,num(state.flour)):pctSum>0?totalTarget/(pctSum/100):0;
  const water=flour*h/100,salt=flour*saltPct/100,oil=flour*oilPct/100,yeast=flour*y/100;
  const starterSeed=state.leaven==="starter"?flour*Math.max(0,num(state.starterPct))/100:0;
  const starterFlour=starterSeed,starterWater=starterSeed*2,starterTotal=starterSeed*4;
  const starterMotherFlour=starterSeed/2,starterMotherWater=starterSeed/2;
  const starterFlourContribution=starterSeed*1.5,starterWaterContribution=starterSeed*2.5;
  const doughFlour=flour-starterFlourContribution,doughWater=water-starterWaterContribution;
  const total=flour+water+salt+oil+yeast;
  const balanceValid=doughFlour>=-1e-8&&doughWater>=-1e-8&&Math.abs(doughFlour+starterFlourContribution-flour)<1e-7&&Math.abs(doughWater+starterWaterContribution-water)<1e-7;
  const ballCount=state.mode==="flour"&&num(state.ballWeight)>0?Math.floor(total/num(state.ballWeight)):Math.max(0,Math.floor(num(state.balls)));
  const remainder=state.mode==="flour"&&num(state.ballWeight)>0?Math.max(0,total-ballCount*num(state.ballWeight)):0;
  return {flour,water,salt,oil,yeast,total,pctSum,starterSeed,starterFlour,starterWater,starterTotal,starterMotherFlour,starterMotherWater,starterFlourContribution,starterWaterContribution,doughFlour,doughWater,balanceValid,ballCount,remainder};
}
function updateControls(){
  $("style").value=state.style;$("calcModeInput").value=state.mode;$("mode").value=state.calcMode;$("leaven").value=state.leaven;
  $("balls").value=state.balls;$("ballWeight").value=String(state.ballWeight).replace(".",",");$("flourAmount").value=String(state.flour).replace(".",",");
  ["hydration","salt","oil","yeast","starterPct","temp","hours","roomHours","roomTemp","fridgeHours","fridgeTemp"].forEach(key=>{if($(key)&&document.activeElement!==$(key))$(key).value=String(state[key]).replace(".",",");});
  $("yeastType").value=state.yeastType;$("fermentationMode").value=state.fermentationMode;
  $("ballsFields").hidden=state.mode!=="balls";$("flourFields").hidden=state.mode!=="flour";
  $("starterFields").hidden=state.leaven!=="starter";$("yeastFields").hidden=state.leaven==="starter";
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
    amount.addEventListener("change",()=>{const next=normalizedBlend().map(({type,pct})=>({type,parts:pct}));next[index].parts=Math.max(.01,num(amount.value,row.pct));state.blend=next;state.blendMode="manual";persistAndRender();});
    const selectLabel=document.createElement("label");selectLabel.className="field";selectLabel.innerHTML="<span>Mąka "+(index+1)+"</span>";selectLabel.append(select);
    const pctLabel=document.createElement("label");pctLabel.className="field";pctLabel.innerHTML="<span>Udział <small>%</small></span>";pctLabel.append(amount);
    wrapper.append(selectLabel,pctLabel);
    if(state.blendMode==="manual"&&rows.length>1){const remove=document.createElement("button");remove.type="button";remove.className="text-button";remove.textContent="Usuń";remove.addEventListener("click",()=>{state.blend=normalizedBlend().filter((_,i)=>i!==index).map(({type,pct})=>({type,parts:pct}));persistAndRender();});holder.append(wrapper,remove);}else holder.append(wrapper);
  });
  $("blendHint").textContent=state.blendMode==="auto"?"Automat dobiera mieszankę do stylu i obciążenia fermentacją. W mieszanki jest estymacją średnią ważoną, nie pomiarem laboratoryjnym.":"Udziały własnej mieszanki są normalizowane do 100%. Zmiana dowolnego udziału natychmiast aktualizuje gramatury.";
}
function ingredientRow(name,amount,detail=""){return '<div class="ingredient-row"><span>'+escapeHTML(name)+(detail?'<small>'+escapeHTML(detail)+'</small>':"")+'</span><strong>'+grams(amount)+'</strong></div>';}
function paint(){
  const r=compute();lastResult=r;const sourdough=state.leaven==="starter",profile=blendProfile(),doughFlour=sourdough?r.doughFlour:r.flour;
  const metrics=[
    ["Mąka łącznie",r.flour],["Woda łącznie",r.water],["Masa ciasta",r.total],["Kulki",r.ballCount]
  ];
  $("summaryMetrics").innerHTML=metrics.map(([label,value])=>'<div class="metric"><span>'+label+'</span><strong>'+fmt(value,Math.abs(value)>=100?0:1)+(label==="Kulki"?" <small>szt.</small>":" <small>g</small>")+'</strong></div>').join("");
  const flourRows=profile.blend.map(row=>ingredientRow(FLOURS[row.type].label,doughFlour*row.pct/100,fmt(row.pct,1)+"% mieszanki · "+(Number.isFinite(FLOURS[row.type].wMin)?"W "+FLOURS[row.type].wMin+"–"+FLOURS[row.type].wMax:"W nieopublikowane"))).join("");
  let dough=flourRows+ingredientRow(sourdough?"Woda do dzieży":"Woda",sourdough?r.doughWater:r.water)+ingredientRow("Sól",r.salt)+ (r.oil>0?ingredientRow("Oliwa",r.oil):"")+(sourdough?"":ingredientRow("Drożdże "+yeastName[state.yeastType],r.yeast));
  let starter=sourdough?'<div class="recipe-section"><h3>ZAKWAS · DOKARMIENIE 1:1:2</h3>'+ingredientRow("Zakwas macierzysty · 100% hydracji",r.starterSeed)+ingredientRow("Mąka do zakwasu",r.starterFlour)+ingredientRow("Woda do zakwasu",r.starterWater)+ingredientRow("Aktywny zakwas · gotowy",r.starterTotal)+'</div>':"";
  $("recipeOutput").innerHTML='<div class="recipe-section"><h3>DO GŁÓWNEGO CIASTA</h3>'+dough+'</div>'+starter;
  const valid=!sourdough||r.balanceValid;
  $("balanceOutput").className="balance"+(valid?"":" invalid");
  $("balanceOutput").textContent=sourdough
    ?"Bilans mąki: "+grams(r.doughFlour)+" do dzieży + "+grams(r.starterFlour)+" do dokarmienia + "+grams(r.starterMotherFlour)+" z zakwasu macierzystego = "+grams(r.flour)+". Bilans wody: "+grams(r.doughWater)+" do dzieży + "+grams(r.starterWater)+" do dokarmienia + "+grams(r.starterMotherWater)+" z zakwasu macierzystego = "+grams(r.water)+". Aktywny zakwas: "+grams(r.starterTotal)+"."
    :"Hydracja "+fmt(r.water/Math.max(r.flour,1)*100,2)+"% · sól "+fmt(state.salt,2)+"% · "+(state.oil? "oliwa "+fmt(state.oil,2)+"% · ":"")+"procenty piekarskie liczone od całkowitej mąki.";
  const warnings=[];
  if(!valid)warnings.push("Zmniejsz udział zakwasu lub zwiększ hydrację — wkład zakwasu przekracza całkowitą wodę/mąkę receptury.");
  if(profile.wMin===null)warnings.push("Brak pełnych danych W dla co najmniej jednej mąki. Nie szacujemy W z samego białka.");
  if(profile.blend.some(row=>Number.isFinite(FLOURS[row.type].maxShare)&&row.pct>FLOURS[row.type].maxShare))warnings.push("Udział mąki przekracza zalecany limit startowy. Zweryfikuj zachowanie ciasta.");
  if(state.hydration<profile.hMin||state.hydration>profile.hMax)warnings.push("Hydracja poza orientacyjnym zakresem chłonności mieszanki ("+fmt(profile.hMin,1)+"–"+fmt(profile.hMax,1)+"%).");
  if(equivalentHours()>48)warnings.push("Długi proces: kontroluj temperaturę ciasta i siłę glutenu; sama wartość W nie przewidzi fermentacji.");
  $("warnings").innerHTML=warnings.length?warnings.map(x=>'<div class="warning">• '+escapeHTML(x)+'</div>').join(""):'<div class="warning">✓ Brak krytycznych odchyleń w podstawowych kontrolach.</div>';
  $("yeastSuggestion").textContent=sourdough?"Tryb zakwasu aktywny — drożdże są wyłączone. Dawkowanie zakwasu macierzystego liczone od całkowitej mąki.":"Orientacyjna dawka drożdży "+fmt(yeastSuggestion(),2)+"% ("+yeastName[state.yeastType]+"). Model jest punktem startowym, nie pomiarem aktywności.";
  paintBlend();updateControls();
}
function persistAndRender(){syncAuto();schedulePersist();paint();}
function setParameter(key,value){state[key]=value;if(state.calcMode==="auto")state.calcMode="hybrid";if(state.calcMode==="hybrid")state.autoOverrides[key]=true;persistAndRender();}
function bindNumber(id,key,{min=0,max=1000000,parameter=false}={}){
  $(id).addEventListener("input",event=>{const value=num(event.target.value,NaN);if(!Number.isFinite(value)||value<min||value>max)return;if(parameter)setParameter(key,value);else{state[key]=value;syncAuto();schedulePersist();paint();}});
}
function setTab(tab){document.querySelectorAll(".tab").forEach(btn=>btn.classList.toggle("active",btn.dataset.tab===tab));document.querySelectorAll(".tab-panel").forEach(panel=>{const active=panel.id===tab;panel.hidden=!active;panel.classList.toggle("active",active);});if(tab==="profiles")renderProfiles();if(tab==="flours")renderFlours();}
function renderFlours(){
  const q=($("flourSearch").value||"").toLocaleLowerCase("pl");
  $("flourLibrary").innerHTML=Object.entries(FLOURS).filter(([key,f])=>(key+" "+f.label+" "+f.brand).toLocaleLowerCase("pl").includes(q)).map(([key,f])=>'<article class="flour-card"><h3>'+escapeHTML(f.label)+'</h3><div class="flour-tags"><span>'+fmt(f.protein,1)+'% białka</span><span>'+(f.wMin===null?"W —": "W "+f.wMin+"–"+f.wMax)+'</span><span>'+f.hMin+"–"+f.hMax+'% H₂O</span></div><p>'+escapeHTML(f.why)+'</p>'+(f.dataNote?'<p>'+escapeHTML(f.dataNote)+'</p>':"")+(f.url?'<a href="'+escapeHTML(f.url)+'" target="_blank" rel="noopener noreferrer">Źródło danych ↗</a>':"")+'</article>').join("")||'<p class="empty-state">Brak wyników.</p>';
}
async function renderProfiles(){
  try{const items=await dbAll("profiles");$("profilesList").innerHTML=items.length?items.sort((a,b)=>b.createdAt-a.createdAt).map(item=>'<div class="profile-card"><div><strong>'+escapeHTML(item.name)+'</strong><p>'+escapeHTML(item.summary)+'</p></div><div><button data-load="'+item.id+'">Wczytaj</button> <button data-delete="'+item.id+'">Usuń</button></div></div>').join(""):'<p class="empty-state">Nie masz jeszcze zapisanych profili.</p>';}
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
  const lines=["PIZZA KALKULATOR PRO",STYLES[state.style].label,"Hydracja: "+state.hydration+"% · Sól: "+state.salt+"% · Oliwa: "+state.oil+"%","Mąka łącznie: "+grams(r.flour),"Woda łącznie: "+grams(r.water),"", "DO CIASTA",flour(sourdough?r.doughFlour:r.flour),"Woda: "+grams(sourdough?r.doughWater:r.water),"Sól: "+grams(r.salt)];
  if(sourdough)lines.push("DO ZAKWASU 1:1:2","Zakwas macierzysty: "+grams(r.starterSeed),"Mąka: "+grams(r.starterFlour),"Woda: "+grams(r.starterWater),"Aktywny zakwas: "+grams(r.starterTotal));
  else lines.push("Drożdże "+yeastName[state.yeastType]+": "+grams(r.yeast));
  if(r.oil)lines.push("Oliwa: "+grams(r.oil));lines.push("Masa ciasta: "+grams(r.total));
  navigator.clipboard?.writeText(lines.join("\n")).then(()=>showToast("Receptura skopiowana")).catch(()=>showToast("Schowek niedostępny"));
}
function fallbackCopy(value){try{const field=document.createElement("textarea");field.value=value;field.setAttribute("readonly","");field.style.position="fixed";field.style.opacity="0";document.body.append(field);field.select();const ok=document.execCommand("copy");field.remove();showToast(ok?"Receptura skopiowana":"Schowek niedostępny");}catch(_){showToast("Schowek niedostępny");}}\nfunction exportCSV(){
  const r=compute(),sourdough=state.leaven==="starter",profile=blendProfile(),rows=[["Sekcja","Składnik","Ilość","Jednostka"]];
  profile.blend.forEach(row=>rows.push(["Ciasto",FLOURS[row.type].label,(sourdough?r.doughFlour:r.flour)*row.pct/100,"g"]));
  rows.push(["Ciasto",sourdough?"Woda do dzieży":"Woda",sourdough?r.doughWater:r.water,"g"],["Ciasto","Sól",r.salt,"g"]);
  if(r.oil)rows.push(["Ciasto","Oliwa",r.oil,"g"]);
  if(sourdough)rows.push(["Zakwas","Zakwas macierzysty",r.starterSeed,"g"],["Zakwas","Mąka do zakwasu",r.starterFlour,"g"],["Zakwas","Woda do zakwasu",r.starterWater,"g"]);
  else rows.push(["Ciasto","Drożdże",r.yeast,"g"]);
  const csv="\uFEFF"+rows.map(row=>row.map(value=>'"'+String(value).replace(/"/g,'""')+'"').join(";")).join("\r\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="pizza-receptura.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
}
function renderPlanner(){
  const bake=new Date($("bakeAt").value);if(Number.isNaN(bake.getTime())){$("timeline").innerHTML='<p class="empty-state">Wybierz datę i godzinę wypieku.</p>';$("fermentStart").value="";return;}
  const events=[];
  const date=(d)=>new Intl.DateTimeFormat("pl-PL",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}).format(d);
  if(state.fermentationMode==="split"){
    const coldMs=state.fridgeHours*3600000,roomMs=state.roomHours*3600000;
    const coldStart=new Date(bake.getTime()-coldMs),roomStart=new Date(coldStart.getTime()-roomMs);
    events.push({at:roomStart,title:"Start fermentacji wstępnej",desc:state.roomHours+" h · "+state.roomTemp+"°C"});
    events.push({at:coldStart,title:"Podział / formowanie / lodówka",desc:state.fridgeHours+" h · "+state.fridgeTemp+"°C"});
  }else{
    const start=new Date(bake.getTime()-state.hours*3600000);
    events.push({at:start,title:"Start fermentacji",desc:state.hours+" h · "+state.temp+"°C"});
  }
  events.push({at:bake,title:"Wypiek",desc:"Docelowa godzina pieczenia"});
  $("fermentStart").value=(events[0].at.getFullYear()+"-"+String(events[0].at.getMonth()+1).padStart(2,"0")+"-"+String(events[0].at.getDate()).padStart(2,"0")+"T"+String(events[0].at.getHours()).padStart(2,"0")+":"+String(events[0].at.getMinutes()).padStart(2,"0"));
  $("timeline").innerHTML=events.map(e=>'<div class="timeline-item"><div class="timeline-time">'+date(e.at)+'</div><div class="timeline-line"></div><div class="timeline-copy"><strong>'+e.title+'</strong><p>'+e.desc+'</p></div></div>').join("");
}
function bindEvents(){
  document.querySelectorAll(".tab").forEach(btn=>btn.addEventListener("click",()=>setTab(btn.dataset.tab)));
  document.querySelectorAll("[data-blend]").forEach(btn=>btn.addEventListener("click",()=>{state.blendMode=btn.dataset.blend;if(state.blendMode==="manual")state.blend=normalizedBlend().map(({type,pct})=>({type,parts:pct}));persistAndRender();}));
  $("style").addEventListener("change",e=>{state.style=e.target.value;state.autoOverrides={};syncAuto();persistAndRender();});
  $("calcModeInput").addEventListener("change",e=>{state.mode=e.target.value;persistAndRender();});
  $("mode").addEventListener("change",e=>{state.calcMode=e.target.value;state.autoOverrides={};syncAuto();persistAndRender();});
  $("leaven").addEventListener("change",e=>{state.leaven=e.target.value;syncAuto();persistAndRender();});
  $("fermentationMode").addEventListener("change",e=>{state.fermentationMode=e.target.value;state.autoOverrides={};syncAuto();persistAndRender();renderPlanner();});
  bindNumber("balls","balls",{min:1,max:500});bindNumber("ballWeight","ballWeight",{min:1,max:5000});bindNumber("flourAmount","flour",{min:1,max:1000000});
  bindNumber("hydration","hydration",{min:0,max:100,parameter:true});bindNumber("salt","salt",{min:0,max:20,parameter:true});bindNumber("oil","oil",{min:0,max:30,parameter:true});bindNumber("yeast","yeast",{min:0,max:10,parameter:true});bindNumber("starterPct","starterPct",{min:0,max:35});
  bindNumber("temp","temp",{min:-5,max:45});bindNumber("hours","hours",{min:0,max:240});bindNumber("roomHours","roomHours",{min:0,max:240});bindNumber("roomTemp","roomTemp",{min:-5,max:45});bindNumber("fridgeHours","fridgeHours",{min:0,max:500});bindNumber("fridgeTemp","fridgeTemp",{min:-5,max:15});
  ["hydration","salt","oil","yeast"].forEach(key=>$(key).addEventListener("input",()=>{if(state.calcMode==="auto")state.calcMode="hybrid";if(state.calcMode==="hybrid")state.autoOverrides[key]=true;}));
  $("hydrationRange").addEventListener("input",e=>{setParameter("hydration",num(e.target.value));});
  $("yeastType").addEventListener("change",e=>{state.yeastType=e.target.value;syncAuto();persistAndRender();});
  $("addFlour").addEventListener("click",()=>{const used=new Set(normalizedBlend().map(r=>r.type));const next=Object.keys(FLOURS).find(k=>!used.has(k));if(next){state.blend=normalizedBlend().map(({type,pct})=>({type,parts:pct})).concat({type:next,parts:20});persistAndRender();}});
  $("saveProfile").addEventListener("click",saveProfile);$("copyRecipe").addEventListener("click",copyRecipe);$("exportRecipe").addEventListener("click",exportCSV);
  $("flourSearch").addEventListener("input",renderFlours);
  $("bakeAt").addEventListener("input",renderPlanner);
  $("profilesList").addEventListener("click",async e=>{const load=e.target.closest("[data-load]"),del=e.target.closest("[data-delete]");try{if(load){const item=(await dbAll("profiles")).find(p=>String(p.id)===load.dataset.load);if(item){Object.assign(state,item.state);syncAuto();persistAndRender();setTab("calculator");showToast("Profil wczytany");}}if(del){await dbDelete("profiles",Number(del.dataset.delete));renderProfiles();showToast("Profil usunięty");}}catch(_){showToast("Błąd pamięci profili");}});
  $("themeToggle").addEventListener("click",()=>{document.documentElement.classList.toggle("light");});
  window.addEventListener("online",()=>{$("connection").innerHTML="<i></i> Online";});window.addEventListener("offline",()=>{$("connection").innerHTML="<i></i> Offline ready";});
}
function initialize(){
  $("style").innerHTML=Object.entries(STYLES).map(([key,s])=>'<option value="'+key+'">'+escapeHTML(s.label)+'</option>').join("");
  bindEvents();\n  const defaultBake=new Date(Date.now()+48*3600000);\n  $("bakeAt").value=defaultBake.getFullYear()+"-"+String(defaultBake.getMonth()+1).padStart(2,"0")+"-"+String(defaultBake.getDate()).padStart(2,"0")+"T"+String(defaultBake.getHours()).padStart(2,"0")+":"+String(defaultBake.getMinutes()).padStart(2,"0");\n  updateControls();restore().then(()=>{syncAuto();paint();renderPlanner();});renderFlours();
  if("serviceWorker"in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"}).catch(()=>{}));
  $("appVersion").textContent="ENGINE 1.0.0 · "+Object.keys(FLOURS).length+" MĄK";
  $("connection").innerHTML=navigator.onLine?"<i></i> Online":"<i></i> Offline ready";
}
initialize();
