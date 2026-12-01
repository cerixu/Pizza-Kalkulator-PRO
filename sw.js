const VERSION = "pizza-engine-v32";
const CORE = ["./","./index.html","./styles.css","./app.js","./flours.js","./engine.js","./fermentation.js","./manifest.webmanifest","./icon.svg","./apple-touch-icon.png"];
const ASSETS = new Set([".js",".css",".svg",".webmanifest",".png"]);
self.addEventListener("install",event=>{event.waitUntil((async()=>{const cache=await caches.open(VERSION);await cache.addAll(CORE);})());});
self.addEventListener("activate",event=>{event.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(k=>k.startsWith("pizza-engine-")&&k!==VERSION).map(k=>caches.delete(k)));await self.clients.claim();})());});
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
    event.respondWith((async()=>{const cache=await caches.open(VERSION);try{const response=await fetch(req);if(response.ok)cache.put(req,response.clone()).catch(()=>{});return response;}catch(_){return (await cache.match(req))||new Response("",{status:504});}})());
  }
});

