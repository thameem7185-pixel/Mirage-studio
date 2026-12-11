// Mirage Studio worker — Cactus WebAssembly + original Mirage model.
// Engine/runtime sources are fetched from the upstream Mirage Visual project.
importScripts("https://cdn.jsdelivr.net/gh/Hantuhan/mirage-visual@main/public/vendor/cactus/cactus.js");
const ENGINE_WASM = "https://cdn.jsdelivr.net/gh/Hantuhan/mirage-visual@main/public/vendor/cactus/cactus.wasm";
const MODEL_URL = "https://cdn.jsdelivr.net/gh/Hantuhan/mirage-visual@main/public/models/mirage.cact";
const MODEL_FALLBACK = "https://huggingface.co/Cactus-Compute/mirage/resolve/76c1e9e53381aca8fc3843c636216c96ff220122/mirage.cact";
const CACHE_NAME = "mirage-studio-model-76c1e9e";
const OUT_CAP = 16 * 1024 * 1024;
let M=null, outPtr=0;
const post=m=>self.postMessage(m);
function parseOutput(s){try{return JSON.parse(s)}catch{return JSON.parse(s.replace(/"(?:\\.|[^"\\])*"|(-?nan|-?inf(?:inity)?)/gi,(m,b)=>b?"null":m))}}
function lastError(){return M.UTF8ToString(M._cactus_last_error())||"Unknown Cactus engine error"}
async function getModel(){
 let cache=null;
 try{cache=await caches.open(CACHE_NAME);const hit=await cache.match(MODEL_URL);if(hit){post({type:"progress",phase:"cache"});return new Uint8Array(await hit.arrayBuffer())}}catch(e){cache=null}
 let response=await fetch(MODEL_URL).catch(()=>null);
 if(!response||!response.ok)response=await fetch(MODEL_FALLBACK).catch(e=>{throw new Error("Model download failed: "+e.message)});
 if(!response.ok)throw new Error("Model download failed (HTTP "+response.status+")");
 const total=Number(response.headers.get("content-length"))||0,reader=response.body.getReader(),chunks=[];let loaded=0,last=0;
 for(;;){const {done,value}=await reader.read();if(done)break;chunks.push(value);loaded+=value.length;const now=Date.now();if(now-last>120){post({type:"progress",phase:"download",loaded,total});last=now}}
 const bytes=new Uint8Array(loaded);let off=0;for(const c of chunks){bytes.set(c,off);off+=c.length}
 post({type:"progress",phase:"download",loaded,total:total||loaded});
 if(cache){try{await cache.put(MODEL_URL,new Response(bytes,{headers:{"content-type":"application/octet-stream"}}))}catch(e){post({type:"progress",phase:"cache-unavailable"})}}
 return bytes;
}
async function init(){
 post({type:"progress",phase:"engine"});
 const wasmResponse=await fetch(ENGINE_WASM);if(!wasmResponse.ok)throw new Error("Could not fetch Cactus WebAssembly engine: HTTP "+wasmResponse.status);
 M=await createCactus({wasmBinary:await wasmResponse.arrayBuffer()});
 const weights=await getModel();post({type:"progress",phase:"load"});
 const p=M._malloc(weights.length);if(!p)throw new Error("Not enough memory to allocate Mirage weights");
 M.HEAPU8.set(weights,p);const rc=M._cactus_load(p,BigInt(weights.length));M._free(p);
 if(rc<0)throw new Error(lastError());if(!(M._cactus_models()&4))throw new Error("The downloaded file is not a Mirage vision model");
 outPtr=M._malloc(OUT_CAP);if(!outPtr)throw new Error("Not enough memory for model output");
 post({type:"ready"});
}
const ready=init().catch(e=>{post({type:"error",error:e.message||String(e)});throw e});
function describe(payload){
 const rgb=new Uint8Array(payload.rgb),p=M._malloc(rgb.length);if(!p)throw new Error("Not enough memory for this frame");
 try{M.HEAPU8.set(rgb,p);const started=performance.now();const rc=M.ccall("cactus_describe","number",["number","number","number","string","string","string","number","number"],[p,payload.width,payload.height,JSON.stringify(payload.options||{sections:["scene","objects","text"],mask_format:"polygons"}),payload.language||null,null,outPtr,OUT_CAP]);const elapsed_ms=Math.round(performance.now()-started);if(rc<0)throw new Error(lastError());return {result:parseOutput(M.UTF8ToString(outPtr)),elapsed_ms}}
 finally{M._free(p)}
}
self.onmessage=async({data})=>{try{await ready;post({type:"result",id:data.id,...describe(data.payload)})}catch(e){post({type:"result",id:data.id,error:e.message||String(e)})}};
