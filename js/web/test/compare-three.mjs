// Component-by-component comparison of the cherry3d web runtime against
// three.js r188 (read-only vendor copy) on DamagedHelmet. Both engines share
// the same camera, clear colour, NoToneMapping/exposure 1, sRGB output, light
// direction/colour/intensity and hemisphere environment; maps are toggled
// identically on both sides. Nothing is tuned to hide a defect.
//
// Usage:
//   node js/web/test/compare-three.mjs --three <three-dir> --loader-dir <addons-dir> \
//     [--repo .] [--model films/showcase/assets/DamagedHelmet.glb] [--json]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
};
const flag = name => args.includes(name);
const REPO = path.resolve(arg('--repo', '.'));
const THREE_DIR = path.resolve(arg('--three', ''));
const LOADER_DIR = path.resolve(arg('--loader-dir', ''));
const MODEL = arg('--model', 'films/showcase/assets/DamagedHelmet.glb');
const ENV = arg('--env', '');
if (!THREE_DIR || !LOADER_DIR || !fs.existsSync(path.join(THREE_DIR, 'three.module.js'))
  || !fs.existsSync(path.join(LOADER_DIR, 'loaders', 'GLTFLoader.js'))) {
  console.error('compare-three: pass --three <three dir> and --loader-dir <three/addons dir>');
  process.exit(2);
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<style>canvas{width:512px;height:512px;display:block}</style>
<script type="importmap">{"imports":{"three":"/three/three.module.js"}}</script>
</head><body><canvas id="cc" width="512" height="512"></canvas>
<canvas id="tc" width="512" height="512"></canvas>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from '/addons/loaders/GLTFLoader.js';
import { HDRLoader } from '/addons/loaders/HDRLoader.js';
import { mount } from '/repo/js/web/index.js';
const I_MAT_COUNT=8195, DF_MAT_BASE=25600, DF_MAT_STRIDE=64, DU_MAT_TEX_BASE=4096, DU_MAT_TEX_STRIDE=6;
window.cherryShot = async (url, opts, envUrl) => {
  const c=document.getElementById('cc');
  if (window.cb) window.cb.dispose();
  window.cb=await mount(c,'/repo/js/web/dist/cherry3d-web.wasm',url,envUrl); window.cb.pause();
  const m=window.cb.exports.memory.buffer,s=window.cb.state;
  const sf=new Float32Array(m,s.sf,12288),df=new Float32Array(m,s.df,131072),du=new Uint32Array(m,s.du,65536);
  const si=new Uint32Array(m,s.si,16384);
  const mats=si[I_MAT_COUNT];
  for(let mi=0;mi<mats;mi++){
    const mf=DF_MAT_BASE+mi*DF_MAT_STRIDE,to=DU_MAT_TEX_BASE+mi*DU_MAT_TEX_STRIDE;
    if(!opts.base) du[to]=0;
    if(!opts.normal) du[to+1]=0;
    if(!opts.orm) du[to+2]=0;
    if(!opts.emissive){du[to+3]=0;df[mf+4]=0;df[mf+5]=0;df[mf+6]=0;}
    if(!opts.ao) du[to+4]=0;
  }
  sf[0]=0;sf[1]=0;
  if(!opts.direct){sf[19]=0;sf[20]=0;sf[21]=0;}
  if(!opts.ambient){sf[13]=0;sf[14]=0;sf[15]=0;si[8210]=0;}
  window.cb.frame(0);
  const gl=c.getContext('webgl2'),px=new Uint8Array(c.width*c.height*4);
  gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,px);
  return { png:c.toDataURL('image/png'), params:{yaw:sf[3],pitch:sf[4],dist:sf[5],tx:sf[6],ty:sf[7],tz:sf[8],fov:sf[9],near:sf[10],far:sf[11],amb:[sf[13],sf[14],sf[15]],ldir:[sf[16],sf[17],sf[18]],lcol:[sf[19],sf[20],sf[21]],clear:[sf[22],sf[23],sf[24]]} };
};
window.threeShot = async (url, opts, p, envUrl) => {
  const c=document.getElementById('tc');
  if(window.tr){window.tr.dispose();window.tr=null;}
  const renderer=new THREE.WebGLRenderer({canvas:c,antialias:false,alpha:false,preserveDrawingBuffer:true});
  renderer.setPixelRatio(1);renderer.setSize(512,512,false);
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.NoToneMapping;renderer.toneMappingExposure=1;
  renderer.setClearColor(new THREE.Color().setRGB(p.clear[0],p.clear[1],p.clear[2],THREE.SRGBColorSpace),1);
  const scene=new THREE.Scene(),cp=Math.cos(p.pitch);
  const cam=new THREE.PerspectiveCamera(p.fov*180/Math.PI,1,p.near,p.far);
  cam.position.set(p.tx+p.dist*cp*Math.sin(p.yaw),p.ty+p.dist*Math.sin(p.pitch),p.tz+p.dist*cp*Math.cos(p.yaw));
  cam.lookAt(p.tx,p.ty,p.tz);
  if(envUrl && opts.ambient){
    const hdr=await new HDRLoader().loadAsync(envUrl);
    const pmrem=new THREE.PMREMGenerator(renderer);
    const env=pmrem.fromEquirectangular(hdr).texture;
    scene.environment=env; scene.environmentIntensity=1;
    hdr.dispose(); pmrem.dispose();
  }
  if(opts.ambient && !envUrl){
    const h=new THREE.HemisphereLight();
    h.color.setRGB(p.amb[0]*1.25,p.amb[1]*1.25,p.amb[2]*1.25,THREE.LinearSRGBColorSpace);
    h.groundColor.setRGB(p.amb[0]*0.45,p.amb[1]*0.45,p.amb[2]*0.45,THREE.LinearSRGBColorSpace);
    h.intensity=Math.PI;scene.add(h);
  }
  let d=null;
  if(opts.direct){
    d=new THREE.DirectionalLight();
    d.color.setRGB(p.lcol[0],p.lcol[1],p.lcol[2],THREE.LinearSRGBColorSpace);d.intensity=1;
    d.position.set(p.ldir[0],p.ldir[1],p.ldir[2]).normalize().multiplyScalar(10);scene.add(d);
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
  }
  const gltf=await new GLTFLoader().loadAsync(url);
  gltf.scene.traverse(o=>{if(!o.isMesh)return;const m=o.material;
    if(!opts.base)m.map=null;if(!opts.normal)m.normalMap=null;
    if(!opts.orm){m.roughnessMap=null;m.metalnessMap=null;}
    if(!opts.ao)m.aoMap=null;
    if(!opts.emissive){m.emissiveMap=null;m.emissive.setRGB(0,0,0);}
    if(d){o.castShadow=true;o.receiveShadow=true;}
    m.needsUpdate=true;});
  if(d){
    const ld=new THREE.Vector3(p.ldir[0],p.ldir[1],p.ldir[2]).normalize();
    const bs=new THREE.Box3().setFromObject(gltf.scene).getBoundingSphere(new THREE.Sphere());
    const r=bs.radius||1, dist=r*2.5+0.5, ext=r*1.15+0.05;
    d.position.copy(bs.center).addScaledVector(ld,dist);d.target.position.copy(bs.center);scene.add(d.target);
    d.castShadow=true;d.shadow.mapSize.set(1024,1024);d.shadow.bias=-0.0015;
    const sc=d.shadow.camera;sc.left=-ext;sc.right=ext;sc.top=ext;sc.bottom=-ext;
    sc.near=Math.max(dist-r*1.6,0.01);sc.far=dist+r*1.6+0.1;sc.updateProjectionMatrix();
  }
  if(gltf.animations && gltf.animations.length){
    const mixer=new THREE.AnimationMixer(gltf.scene);
    mixer.clipAction(gltf.animations[0]).play(); mixer.setTime(0);
  }
  scene.add(gltf.scene);renderer.render(scene,cam);window.tr=renderer;
  return {png:c.toDataURL('image/png')};
};

window.compareScenario = async (url, opts, envUrl) => {
  const c = await window.cherryShot(url, opts, envUrl);
  const t = await window.threeShot(url, opts, c.params, envUrl);
  const cc=document.getElementById('cc'), tc=document.getElementById('tc');
  const read=(canvas)=>{const gl=canvas.getContext('webgl2');const p=new Uint8Array(canvas.width*canvas.height*4);gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,p);return p;};
  const a=read(cc), b=read(tc);
  let sum=0, fsum=0, fsq=0, fg=0;
  for(let i=0;i<a.length;i+=4){
    const da=Math.abs(a[i]-20)+Math.abs(a[i+1]-23)+Math.abs(a[i+2]-31);
    const db=Math.abs(b[i]-20)+Math.abs(b[i+1]-23)+Math.abs(b[i+2]-31);
    const isfg=da>18||db>18;
    for(let k=0;k<3;k++){const d=Math.abs(a[i+k]-b[i+k]);sum+=d;if(isfg){fsum+=d;fsq+=d*d;}}
    if(isfg)fg++;
  }
  const n=a.length/4;
  return {metrics:{mae:sum/(n*3),fgMae:fg?fsum/(fg*3):0,fgRmse:fg?Math.sqrt(fsq/(fg*3)):0,fgPx:fg}, pngC:c.png, pngT:t.png};
};
</script></body></html>`;

const mime={'.html':'text/html','.js':'text/javascript','.wasm':'application/wasm','.glb':'model/gltf-binary'};
const server=http.createServer((req,res)=>{
  const url=decodeURIComponent(req.url.split('?')[0]);let p,root;
  if(url==='/'||url==='/compare.html'){res.writeHead(200,{'Content-Type':'text/html'});res.end(PAGE);return;}
  if(url.startsWith('/three/')){root=THREE_DIR;p=path.join(THREE_DIR,url.slice(7));}
  else if(url.startsWith('/addons/')){root=LOADER_DIR;p=path.join(LOADER_DIR,url.slice(8));}
  else if(url.startsWith('/repo/')){root=REPO;p=path.join(REPO,url.slice(6));}
  else {res.writeHead(404);res.end('not found');return;}
  if(!p.startsWith(root)||!fs.existsSync(p)||fs.statSync(p).isDirectory()){res.writeHead(404);res.end('not found');return;}
  res.writeHead(200,{'Content-Type':mime[path.extname(p)]||'application/octet-stream'});
  fs.createReadStream(p).pipe(res);
});
const freePort=()=>new Promise(r=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p));});});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const hp=await freePort(),cp=await freePort(),profile=`${process.env.TMPDIR || '/tmp'}/chrome-compare-${process.pid}`;
await new Promise(r=>server.listen(hp,'127.0.0.1',r));
const chrome=spawn('google-chrome-stable',['--headless=new','--use-angle=gl','--no-sandbox','--disable-dev-shm-usage',`--remote-debugging-port=${cp}`,`--user-data-dir=${profile}`,'--window-size=1100,600','about:blank'],{stdio:['ignore','ignore','pipe']});
const cleanup=()=>{try{ws?.close();}catch{} chrome.kill('SIGTERM'); server.close(); setTimeout(()=>{try{fs.rmSync(profile,{recursive:true,force:true});}catch{}},200);};
process.on('exit',cleanup);
let ws;
try{
  let target=null;
  for(let i=0;i<60&&!target;i++){try{const l=await(await fetch(`http://127.0.0.1:${cp}/json/list`)).json();target=l.find(t=>t.type==='page');}catch{}if(!target)await sleep(100);}
  if(!target)throw new Error('Chrome CDP did not start');
  ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  let seq=0;const pending=new Map();const errors=[];
  ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pending.has(m.id)){const{r,j}=pending.get(m.id);pending.delete(m.id);m.error?j(new Error(JSON.stringify(m.error))):r(m.result);}else if(m.method==='Runtime.exceptionThrown'){errors.push(m.params.exceptionDetails.text+' '+(m.params.exceptionDetails.exception?.description||''));}};
  const cdp=(method,params={})=>new Promise((r,j)=>{const id=++seq;pending.set(id,{r,j});ws.send(JSON.stringify({id,method,params}));});
  const evalJS=async expr=>{const r=await cdp('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
  await cdp('Page.enable');await cdp('Runtime.enable');
  const base=`http://127.0.0.1:${hp}`;
  await cdp('Page.navigate',{url:`${base}/compare.html`});
  for(let i=0;i<40;i++){if(await evalJS(`typeof window.cherryShot==='function'`))break;await sleep(100);}
  const url=`${base}/repo/${MODEL}`;
  const scenarios=[
    ['base',{base:true,normal:false,orm:false,ao:false,emissive:false,direct:true,ambient:true}],
    ['+normal',{base:true,normal:true,orm:false,ao:false,emissive:false,direct:true,ambient:true}],
    ['+metalRough',{base:true,normal:true,orm:true,ao:false,emissive:false,direct:true,ambient:true}],
    ['+occlusion',{base:true,normal:true,orm:true,ao:true,emissive:false,direct:true,ambient:true}],
    ['+emissive',{base:true,normal:true,orm:true,ao:true,emissive:true,direct:true,ambient:true}],
    ['direct only',{base:true,normal:true,orm:true,ao:true,emissive:true,direct:true,ambient:false}],
    ['ambient only',{base:true,normal:true,orm:true,ao:true,emissive:true,direct:false,ambient:true}],
  ];
  const outDir = arg('--out', '');
  if (outDir) fs.mkdirSync(outDir, { recursive: true });
  const rows=[];
  for(const [name,opts] of scenarios){
    const envUrl=ENV ? `${base}/repo/${ENV}` : '';
    const r=await evalJS(`window.compareScenario(${JSON.stringify(url)},${JSON.stringify(opts)},${JSON.stringify(envUrl)})`);
    rows.push({name, ...r.metrics});
    if (outDir) {
      const slug=name.replace(/[^a-z0-9]+/gi,'').toLowerCase();
      fs.writeFileSync(path.join(outDir, `${slug}-cherry.png`), Buffer.from(r.pngC.split(',')[1], 'base64'));
      fs.writeFileSync(path.join(outDir, `${slug}-three.png`), Buffer.from(r.pngT.split(',')[1], 'base64'));
    }
  }
  if(errors.length) console.error('page errors:',errors.slice(0,3));
  if(flag('--json')) console.log(JSON.stringify(rows));
  else {
    console.log('scenario       MAE/255  fgMAE/255  fgRMSE  fgpx');
    for(const r of rows) console.log(`${r.name.padEnd(14)} ${r.mae.toFixed(2).padStart(6)}  ${r.fgMae.toFixed(2).padStart(9)}  ${r.fgRmse.toFixed(2).padStart(6)}  ${r.fgPx}`);
  }
}catch(e){console.error('compare-three:',e.stack||e);process.exitCode=1;}
cleanup();
