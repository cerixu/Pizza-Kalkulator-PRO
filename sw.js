const VERSION = "pizza-engine-v5";
const CORE = ["./","./index.html","./styles.css","./app.js","./flours.js","./engine.js","./manifest.webmanifest","./icon.svg","./apple-touch-icon.png"];
const ASSETS = new Set([".js",".css",".svg",".webmanifest",".png"]);
self.addEventListener("install",event=>{event.waitUntil((async()=>{const cache=await caches.open(VERSION);await cache.addAll(CORE);await self.skipWaiting();})());});
self.addEventListener("activate",event=>{event.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(k=>k.startsWith("pizza-pro-")&&k!==VERSION).map(k=>caches.delete(k)));await self.clients.claim();})());});
self.addEventListener("message",event=>{if(event.data?.type==="SKIP_WAITING")self.skipWaiting();if(event.data?.type==="GET_VERSION")event.ports?.[0]?.postMessage({version:VERSION});});
self.addEventListener("fetch",event=>{
  const req=event.request;
  if(req.method!=="GET")return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin)return;
  if(req.mode==="navigate"){
    event.respondWith((async()=>{try{const response=await fetch(req);if(response.ok){const cache=await caches.open(VERSION);cache.put("./index.html",response.clone()).catch(()=>{});}return response;}catch(_){return (await caches.match("./index.html"))||new Response("Offline",{status:503,headers:{"Content-Type":"text/plain"}});}})());
    return;
  }
  const ext=url.pathname.slice(url.pathname.lastIndexOf("."));
  if(ASSETS.has(ext)){
    event.respondWith((async()=>{const cache=await caches.open(VERSION);const cached=await cache.match(req);const update=fetch(req).then(res=>{if(res.ok)cache.put(req,res.clone()).catch(()=>{});return res;}).catch(()=>null);return cached||await update||new Response("",{status:504});})());
  }
});
