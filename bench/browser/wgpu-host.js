// WebGPU host: 18-import Wgpu ABI + HDR PBR (shadow_csm: texture_depth_2d_array).
const DEC=new TextDecoder('utf-8'),ENC=new TextEncoder(),HDR='rgba16float',DEP='depth24plus';
const VS=`struct O{@builtin(position) p:vec4f,@location(0) u:vec2f};@vertex fn vs(@builtin(vertex_index) v:u32)->O{let x=f32((v<<1u)&2u)*2.0-1.0;let y=f32(v&2u)*2.0-1.0;var o:O;o.p=vec4f(x,y,0,1);o.u=vec2f(x*.5+.5,.5-y*.5);return o;}`;
const EX=`@group(0) @binding(0) var t:texture_2d<f32>;@group(0) @binding(1) var s:sampler;@group(0) @binding(2) var<uniform> u:vec4f;@fragment fn fs(@location(0) q:vec2f)->@location(0) vec4f{let c=textureSample(t,s,q).rgb;let b=max(c.r,max(c.g,c.b));return vec4f(c*step(u.x,b),1);}`;
const BL=`@group(0) @binding(0) var t:texture_2d<f32>;@group(0) @binding(1) var s:sampler;@group(0) @binding(2) var<uniform> u:vec4f;@fragment fn fs(@location(0) q:vec2f)->@location(0) vec4f{let d=vec2f(u.y,u.z)/vec2f(textureDimensions(t))*2.0;return vec4f(textureSample(t,s,q).rgb*.4+(textureSample(t,s,q+d).rgb+textureSample(t,s,q-d).rgb)*.3,1);}`;
const TM=`@group(0) @binding(0) var t:texture_2d<f32>;@group(0) @binding(1) var b:texture_2d<f32>;@group(0) @binding(2) var s:sampler;@group(0) @binding(3) var<uniform> u:vec4f;fn aces(x:vec3f)->vec3f{return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),vec3f(0),vec3f(1));}fn agx(x:vec3f)->vec3f{return clamp(x/(x+vec3f(.2)),vec3f(0),vec3f(1));}fn srgb(x:vec3f)->vec3f{return select(1.055*pow(max(x,vec3f(0)),vec3f(1./2.4))-.055,x*12.92,x<=vec3f(.0031308));}@fragment fn fs(@location(0) q:vec2f)->@location(0) vec4f{var c=(textureSample(t,s,q).rgb+textureSample(b,s,q).rgb*u.z)*u.x;let k=u32(u.w+.5);if(k==1u){c=aces(c);}else if(k==2u){c=agx(c);}return vec4f(srgb(clamp(c,vec3f(0),vec3f(1))),1);}`;
const BLI=`@group(0) @binding(0) var t:texture_2d<f32>;@group(0) @binding(1) var s:sampler;@fragment fn fs(@location(0) q:vec2f)->@location(0) vec4f{return textureSample(t,s,q);}`;
function hashBytes(b){let a=0x811c9dc5;for(let i=0;i<b.length;i++)a=Math.imul(a^b[i],0x01000193);return b.length+':'+((a>>>0))}
function f16(b){let e=(b>>10)&31,m=b&1023;return e===0?Math.pow(2,-14)*(m/1024):e===31?1:Math.pow(2,e-15)*(1+m/1024)}
function halfToRgba8(src,out,n){let h=new Uint16Array(src.buffer,src.byteOffset,src.byteLength>>1),cr=Math.round(Math.min(1,f16(h[0]))*255),cg=Math.round(Math.min(1,f16(h[1]))*255),cb=Math.round(Math.min(1,f16(h[2]))*255),lit=0;for(let p=0;p<n;p++){let o=p*4;for(let c=0;c<3;c++)out[o+c]=Math.round(Math.min(1,f16(h[o+c]))*255);out[o+3]=255;if(Math.max(Math.abs(out[o]-cr),Math.abs(out[o+1]-cg),Math.abs(out[o+2]-cb))>24)lit++}return lit}
function vertexLayout(st,inst){let a=st===32?[{shaderLocation:0,offset:0,format:'float32x3'},{shaderLocation:1,offset:12,format:'float32x3'},{shaderLocation:2,offset:24,format:'float32x2'}]:st===24?[{shaderLocation:0,offset:0,format:'float32x3'},{shaderLocation:1,offset:12,format:'float32x3'}]:st===12?[{shaderLocation:0,offset:0,format:'float32x3'}]:null;if(!a)return null;let b=[{arrayStride:st,attributes:a}];if(inst)b.push({arrayStride:64,stepMode:'instance',attributes:[3,4,5,6].map((l,k)=>({shaderLocation:l,offset:k*16,format:'float32x4'}))});return b}
function pbrVertexLayout(st){if(st!==104)return null;let a=[['float32x3',0],['float32x3',12],['float32x2',24],['float32x2',32],['float32x4',40],['uint32x4',56],['float32x4',72],['float32x4',88]];return[{arrayStride:104,attributes:a.map(([format,offset],k)=>({shaderLocation:k,offset,format}))},{arrayStride:96,stepMode:'instance',attributes:[8,9,10,11,12,13].map((l,k)=>({shaderLocation:l,offset:k*16,format:'float32x4'}))}]}
function adapterStrings(a){let i=(a&&a.info)||{};return{vendor:i.vendor||'',architecture:i.architecture||'',description:i.description||i.device||''}}
export async function createWgpuHost(canvas,options={}){
let mem=null;
const host={ready:false,adapter:null,device:null,format:null,hasTimestamp:false,error:null,sessions:[]};
const fail=(s,m)=>{let t=String(m);host.error=t;if(s)s.lastError=t;return 0};
const S=x=>host.sessions[(x>>>0)-1]||null,A=(s,h)=>s?s.buffers[(h>>>0)-1]||null:null,
P=(s,h)=>s?s.pipelines[(h>>>0)-1]||null:null,SH=(s,h)=>s?s.shaders[(h>>>0)-1]||null:null,
BG=(s,h)=>s?s.bindGroups[(h>>>0)-1]||null:null,V=(p,l)=>new Uint8Array(mem.buffer,p>>>0,l>>>0);
host.setMemory=m=>{mem=m};
if(!navigator.gpu)host.error='no navigator.gpu';
else try{
const adapter=await navigator.gpu.requestAdapter();
if(!adapter)host.error = 'requestAdapter() returned null';
else{
const wantTs=options.timestamp!==false&&adapter.features.has('timestamp-query');
let requiredFeatures = wantTs?['timestamp-query']:[];
const device=await adapter.requestDevice({ requiredFeatures });
device.lost.then(i=>{host.error='device lost: '+((i&&i.message)||String(i.reason));host.ready=false});
device.addEventListener('uncapturederror',ev=>{let m=ev&&ev.error?ev.error.message:'uncaptured GPU error';host.error='validation: '+m;for(let s of host.sessions)s.lastError=host.error});
host.adapter=adapter;host.device=device;host.format=navigator.gpu.getPreferredCanvasFormat();host.hasTimestamp=wantTs;host.ready=true;
}
}catch(e){host.error=String(e)}
if(!host.ready)return host;
const device=host.device,format=host.format;
const mkTex=(w,h,f,l)=>device.createTexture({size:[w,h,l],format:f,usage:l>1||f===HDR?GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC|GPUTextureUsage.TEXTURE_BINDING:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC});
const layouts=s=>{
if(s.pbrLayouts)return s.pbrLayouts;
let v=GPUShaderStage.VERTEX,f=GPUShaderStage.FRAGMENT,u=b=>({binding:b,visibility:v|f,buffer:{type:'uniform'}}),
t=b=>({binding:b,visibility:f,texture:{sampleType:'float'}}),sp=b=>({binding:b,visibility:f,sampler:{type:'filtering'}});
let g=[device.createBindGroupLayout({entries:[u(0),u(1),u(2),u(3)]}),
device.createBindGroupLayout({entries:[t(0),t(1),t(2),t(3),t(4),t(5),sp(6)]}),
device.createBindGroupLayout({entries:[{binding:0,visibility:f,texture:{sampleType:'float',viewDimension:'cube'}},t(1),
{binding:2,visibility:f,texture:{sampleType:'depth',viewDimension:'2d-array'}},
{binding:3,visibility:f,sampler:{type:'comparison'}},sp(4)]}),
device.createBindGroupLayout({entries:[{binding:0,visibility:v,buffer:{type:'uniform'}},
{binding:1,visibility:v,buffer:{type:'uniform'}},{binding:2,visibility:v,buffer:{type:'read-only-storage'}}]})];
return s.pbrLayouts={g,p:device.createPipelineLayout({bindGroupLayouts:g})};
};
function newSession(w,h){
let width=w>>>0,height=h>>>0,bytesPerRow=Math.ceil(width*8/256)*256;
let hdr=mkTex(width,height,HDR,1),hdrOut=mkTex(width,height,HDR,1),postA=mkTex(width,height,HDR,1),
postB=mkTex(width,height,HDR,1),color=mkTex(width,height,format,1),
depth=device.createTexture({size:[width,height],format:DEP,usage:GPUTextureUsage.RENDER_ATTACHMENT}),
shadow=device.createTexture({size:[1024,1024,4],format:DEP,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING}),
readbackBuf=device.createBuffer({size:bytesPerRow*height,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
let s={width,height,bytesPerRow,hdr,hdrOut,postA,postB,color,depth,shadow,readbackBuf,
shaders:[],buffers:[],pipelines:[],bindGroups:[],shaderByKey:new Map(),bufferByKey:new Map(),
pipelineByKey:new Map(),bindByKey:new Map(),postPipes:null,postBGs:null,pbrGroups:null,
shadowPipe:null,shadowBG:null,drawList:[],querySet:null,queryResolve:null,queryRead:null,
enc:null,pass:null,state:null,drawCalls:0,frameTimeNs:0,timerSource:0,lastError:'',litPixels:0,
readbackBytes:0,cpuStart:0,wantReadback:false,readbackCopied:false,readbackPending:false,
readbackReady:false,readbackPromise:null,timestampBusy:false};
if(host.hasTimestamp){s.querySet=device.createQuerySet({type:'timestamp',count:2});
s.queryResolve=device.createBuffer({size:16,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC});
s.queryRead=device.createBuffer({size:16,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})}
return s;
}
function postChain(s){
if(s.postPipes)return s.postPipes;
let mk=(vs,fs,f)=>device.createRenderPipeline({layout:'auto',
vertex:{module:device.createShaderModule({ code: vs }),entryPoint:'vs'},
fragment:{module:device.createShaderModule({ code: fs }),entryPoint:'fs',targets:[{format:f}]},
primitive:{topology:'triangle-list',cullMode:'none'}});
let u=(v)=>{let b=device.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});device.queue.writeBuffer(b,0,new Float32Array(v));return b};
let samp=device.createSampler({magFilter:'linear',minFilter:'linear',addressModeU:'clamp-to-edge',addressModeV:'clamp-to-edge'});
let bg=(p,es)=>device.createBindGroup({layout:p.getBindGroupLayout(0),entries:es});
let pu=u([1,0.9,0.35,0]),extract=mk(VS,EX,HDR),blur=mk(VS,BL,HDR),tonemap=mk(VS,TM,HDR),blit=mk(VS,BLI,format);
s.postBGs={
extract:bg(extract,[{binding:0,resource:s.hdr.createView()},{binding:1,resource:samp},{binding:2,resource:{buffer:pu}}]),
blurH:bg(blur,[{binding:0,resource:s.postA.createView()},{binding:1,resource:samp},{binding:2,resource:{buffer:u([1,1,0,0])}}]),
blurV:bg(blur,[{binding:0,resource:s.postB.createView()},{binding:1,resource:samp},{binding:2,resource:{buffer:u([1,0,1,0])}}]),
tonemap:bg(tonemap,[{binding:0,resource:s.hdr.createView()},{binding:1,resource:s.postA.createView()},{binding:2,resource:samp},{binding:3,resource:{buffer:pu}}]),
blit:bg(blit,[{binding:0,resource:s.hdrOut.createView()},{binding:1,resource:samp}]),postU:pu};
return s.postPipes={extract,blur,tonemap,blit};
}
function runPost(s,enc){let p=postChain(s),b=s.postBGs;
for(let [pipe,bg,view] of [[p.extract,b.extract,s.postA],[p.blur,b.blurH,s.postB],[p.blur,b.blurV,s.postA],
[p.tonemap,b.tonemap,s.hdrOut],[p.blit,b.blit,s.color]]){
let pass=enc.beginRenderPass({colorAttachments:[{view:view.createView(),clearValue:{r:0,g:0,b:0,a:1},loadOp:'clear',storeOp:'store'}]});
pass.setPipeline(pipe);pass.setBindGroup(0,bg);pass.draw(3);pass.end();}}
host.wgpu_create_session = function(w,h){try{canvas.width=w>>>0;canvas.height=h>>>0;host.sessions.push(newSession(w,h));return host.sessions.length}catch(e){return fail(null,'create_session: '+e)}};
host.wgpu_destroy_session = function(x){let s=S(x);if(!s)return;
for(let t of[s.hdr,s.hdrOut,s.postA,s.postB,s.color,s.depth,s.shadow,s.readbackBuf,s.queryResolve,s.queryRead])if(t)t.destroy();
for(let b of s.buffers)if(b)b.destroy();
for(let m of[s.shaderByKey,s.bufferByKey,s.pipelineByKey,s.bindByKey])m.clear();
s.shaders.length=0;s.buffers.length=0;s.pipelines.length=0;s.bindGroups.length=0;s.enc=null;s.pass=null;s.state=null};
host.wgpu_device_info = function(op,ol){let len=ol>>>0;if(len<24)return 0;
let st=adapterStrings(host.adapter),v=ENC.encode(st.vendor),a=ENC.encode(st.architecture),d=ENC.encode(st.description),tot=24+v.length+a.length+d.length;
if(len<tot)return 0;try{let out=V(op,len),dv=new DataView(out.buffer,out.byteOffset,tot);
dv.setUint32(0,1,true);dv.setUint32(4,host.hasTimestamp?1:0,true);dv.setUint32(8,host.adapter.isFallbackAdapter?1:0,true);
dv.setUint32(12,v.length,true);dv.setUint32(16,a.length,true);dv.setUint32(20,d.length,true);
out.set(v,24);out.set(a,24+v.length);out.set(d,24+v.length+a.length);return tot}catch(e){return 0}};
host.wgpu_create_shader = function(x,id,ptr,len){let s=S(x);if(!s)return 0;try{
let code=DEC.decode(V(ptr,len)),ck=(id>>>0)+'\0'+hashBytes(ENC.encode(code)),hit=s.shaderByKey.get(ck);if(hit)return hit;
let module=device.createShaderModule({ code });
module.getCompilationInfo().then(info=>{for(let m of info.messages)if(m.type==='error')fail(s,'WGSL '+m.lineNum+':'+m.linePos+' '+m.message)}).catch(()=>{});
s.shaders.push(module);let h=s.shaders.length;s.shaderByKey.set(ck,h);return h}catch(e){return fail(s,'create_shader: '+e)}};
host.wgpu_create_pipeline = function(x,id,shader,stride,instanced){let s=S(x);if(!s)return 0;try{
let module=SH(s,shader),buffers=vertexLayout(stride>>>0,(instanced>>>0)!==0);
if(!module||!buffers)return fail(s,'create_pipeline: bad layout');
let ck=[id>>>0,shader>>>0,stride>>>0,instanced>>>0].join(':'),hit=s.pipelineByKey.get(ck);if(hit)return hit;
let pipeline=device.createRenderPipeline({layout:'auto',vertex:{module,entryPoint:'vs',buffers},
fragment:{module,entryPoint:'fs',targets:[{format:HDR}]},primitive:{topology:'triangle-list',cullMode:'none'},
depthStencil:{format:DEP,depthWriteEnabled:true,depthCompare:'less'}});
s.pipelines.push(pipeline);let h=s.pipelines.length;s.pipelineByKey.set(ck,h);return h}catch(e){return fail(s,'create_pipeline: '+e)}};
host.wgpu_pbr_pipeline=async function(x,id,vs,fs,stride,instanced){let s=S(x);if(!s)return 0;try{
let ck=['pbr',id>>>0,hashBytes(ENC.encode(vs)),hashBytes(ENC.encode(fs)),stride>>>0,instanced>>>0].join(':'),hit=s.pipelineByKey.get(ck);if(hit)return hit;
let buffers=pbrVertexLayout(stride>>>0);if(!buffers)return fail(s,'pbr: bad stride');
let mvs=device.createShaderModule({code:vs}),mfs=device.createShaderModule({code:fs});
let pipeline=await device.createRenderPipelineAsync({layout:layouts(s).p,vertex:{module:mvs,entryPoint:'vs',buffers},
fragment:{module:mfs,entryPoint:'fs',targets:[{format:HDR}]},primitive:{topology:'triangle-list',cullMode:'none'},
depthStencil:{format:DEP,depthWriteEnabled:true,depthCompare:'less'}});
s.shaders.push(mvs,mfs);s.pipelines.push(pipeline);let h=s.pipelines.length;s.pipelineByKey.set(ck,h);return h}catch(e){return fail(s,'wgpu_pbr_pipeline: '+e)}};
host.wgpu_pbr_bind_groups = function(x,spec={}){let s=S(x);if(!s)return 0;try{
let g=layouts(s).g,ident=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
let u=(n,d)=>{let b=device.createBuffer({size:n,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});if(d)device.queue.writeBuffer(b,0,d);s.buffers.push(b);return b};
let frame=u(224,new Float32Array([...ident,...ident,...ident,0,0,3,1])),lights=u(1040,spec.lights||new Float32Array(260)),
envB=u(176,spec.env||new Float32Array(44)),shadowB=u(304,spec.shadow||new Float32Array([...ident,...ident,...ident,...ident,12,35,80,120,0.0005,0.02,1,1,1,4,1/1024,1/1024])),
skin=u(4096,spec.skin||new Float32Array(1024)),morph=u(80,spec.morph||new Float32Array(20)),
md=device.createBuffer({size:48,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});s.buffers.push(md);
let tex1=(r,l=1,f='rgba8unorm')=>{let t=device.createTexture({size:[1,1,l],format:f,usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});if(r)device.queue.writeTexture({texture:t},new Uint8Array(r),{bytesPerRow:4},[1,1]);return t};
let maps=spec.maps||[[255,255,255,255],[128,128,255,255],[255,128,0,255],[0,0,0,255],[255,255,255,255],[255,255,255,255]].map(c=>tex1(c).createView());
let ibl=spec.ibl||tex1(null,6,HDR),brdf=spec.brdf||tex1(null,1,HDR),
samp=device.createSampler({magFilter:'linear',minFilter:'linear',addressModeU:'repeat',addressModeV:'repeat'}),
csamp=device.createSampler({compare:'less',magFilter:'linear',minFilter:'linear'}),
esamp=device.createSampler({magFilter:'linear',minFilter:'linear'});
let mk=(l,es)=>{let bg=device.createBindGroup({layout:l,entries:es});s.bindGroups.push(bg);return bg};
s.pbrGroups={frame,lights,env:envB,shadow:shadowB,
g0:mk(g[0],[frame,lights,envB,shadowB].map((b,i)=>({binding:i,resource:{buffer:b}}))),
g1:mk(g[1],[...maps,samp].map((r,i)=>({binding:i,resource:r}))),
g2:mk(g[2],[{binding:0,resource:ibl.createView({dimension:'cube'})},{binding:1,resource:brdf.createView()},
{binding:2,resource:s.shadow.createView({dimension:'2d-array'})},{binding:3,resource:csamp},{binding:4,resource:esamp}]),
g3:mk(g[3],[{binding:0,resource:{buffer:skin}},{binding:1,resource:{buffer:morph}},{binding:2,resource:{buffer:md}}])};
return s.bindGroups.length}catch(e){return fail(s,'pbr bg: '+e)}};
host.wgpu_pbr_shadow_pipeline=async function(x,id,vs){let s=S(x);if(!s)return 0;try{
let ck='sh:'+(id>>>0)+':'+hashBytes(ENC.encode(vs)),hit=s.pipelineByKey.get(ck);
if(hit){s.shadowPipe=P(s,hit);return hit}
let module=device.createShaderModule({ code: vs });
let pipeline=await device.createRenderPipelineAsync({layout:'auto',vertex:{module,entryPoint:'vs',buffers:pbrVertexLayout(104)},
primitive:{topology:'triangle-list',cullMode:'none'},depthStencil:{format:DEP,depthWriteEnabled:true,depthCompare:'less'}});
s.shaders.push(module);s.pipelines.push(pipeline);let h=s.pipelines.length;s.pipelineByKey.set(ck,h);s.shadowPipe=pipeline;
let idx=device.createBuffer({size:16,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});s.buffers.push(idx);
s.shadowBG=[0,1,2,3].map(c=>{device.queue.writeBuffer(idx,0,new Float32Array([c,0,0,0]));
let lo=pipeline.getBindGroupLayout(0);return device.createBindGroup({layout:lo,entries:[{binding:0,resource:{buffer:s.pbrGroups.shadow}},{binding:1,resource:{buffer:idx}}]})});
return h}catch(e){return fail(s,'pbr shadow: '+e)}};
host.wgpu_create_buffer = function(x,id,usage,ptr,len){let s=S(x);if(!s)return 0;try{
let data=V(ptr,len).slice(),u=usage>>>0,ck=(id>>>0)+':'+u+':'+hashBytes(data),hit=s.bufferByKey.get(ck);if(hit)return hit;
let flags=GPUBufferUsage.COPY_DST|((u&1)?GPUBufferUsage.VERTEX:0)|((u&2)?GPUBufferUsage.INDEX:0)
|((u&4)?GPUBufferUsage.UNIFORM:0)|((u&8)?GPUBufferUsage.VERTEX:0);
if(!flags)return fail(s,'empty usage');
let b=device.createBuffer({size:Math.max(Math.ceil(data.length/4)*4,4),usage:flags});if(data.length)device.queue.writeBuffer(b,0,data);
s.buffers.push(b);let h=s.buffers.length;s.bufferByKey.set(ck,h);return h}catch(e){return fail(s,'create_buffer: '+e)}};
host.wgpu_write_buffer = function(x,buffer,offset,ptr,len){let s=S(x);if(!s)return 0;try{let b=A(s,buffer);
if(!b)return fail(s,'write: unknown');device.queue.writeBuffer(b,offset>>>0,V(ptr,len));return 1}catch(e){return fail(s,'write_buffer: '+e)}};
host.wgpu_bind_uniform = function(x,pipeline,buffer){let s=S(x);if(!s)return 0;try{
let p=P(s,pipeline),b=A(s,buffer);if(!p||!b)return fail(s,'bind: unknown');
let ck=(pipeline>>>0)+':'+(buffer>>>0),hit=s.bindByKey.get(ck);if(hit)return hit;
let layout=p.getBindGroupLayout(0);let bg=device.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: b } }] });
s.bindGroups.push(bg);let h=s.bindGroups.length;s.bindByKey.set(ck,h);return h}catch(e){return fail(s,'bind_uniform: '+e)}};
host.wgpu_begin_frame = function(x,r,g,b,a){let s=S(x);if(!s)return 0;try{
device.pushErrorScope('validation');s.cpuStart=performance.now();s.drawCalls=0;s.lastError='';s.drawList=[];
let enc=device.createCommandEncoder();if(s.querySet)enc.writeTimestamp(s.querySet, 0);
let pass=enc.beginRenderPass({colorAttachments:[{view:s.hdr.createView(),clearValue:{r,g,b,a},loadOp:'clear',storeOp:'store'}],
depthStencilAttachment:{view:s.depth.createView(),depthClearValue:1.0,depthLoadOp:'clear',depthStoreOp:'store'}});
s.enc=enc;s.pass=pass;s.state=null;return 1}catch(e){return fail(s,'begin_frame: '+e)}};
host.wgpu_bind = function(x,pipeline,vertex,index,instances,bindGroup){let s=S(x);if(!s||!s.pass)return;
s.state={pipeline:P(s,pipeline),vertex:A(s,vertex),index:A(s,index),instance:instances?A(s,instances):null,
bindGroup:bindGroup?BG(s,bindGroup):null,groups:s.pbrGroups?[s.pbrGroups.g0,s.pbrGroups.g1,s.pbrGroups.g2,s.pbrGroups.g3]:null}};
host.wgpu_draw = function(x,indexCount,indexStart,instanceCount){let s=S(x);if(!s||!s.pass||!s.state)return;let st=s.state;
if(!st.pipeline||!st.vertex||!st.index){fail(s,'draw: no state');return}try{
s.pass.setPipeline(st.pipeline);
if(st.groups)for(let g=0;g<4;g++)s.pass.setBindGroup(g,st.groups[g]);else if(st.bindGroup)s.pass.setBindGroup(0,st.bindGroup);
s.pass.setVertexBuffer(0,st.vertex);if(st.instance)s.pass.setVertexBuffer(1,st.instance);
s.pass.setIndexBuffer(st.index,'uint32');
s.pass.drawIndexed(indexCount>>>0,(instanceCount>>>0)||1,indexStart>>>0,0,0);s.drawCalls++;
s.drawList.push({...st,count:indexCount>>>0,start:indexStart>>>0,inst:(instanceCount>>>0)||1})}catch(e){fail(s,'draw: '+e)}};
host.wgpu_end_frame = function(x){let s=S(x);if(!s||!s.enc||!s.pass)return 0;try{let enc=s.enc;
s.pass.end();s.pass=null;
if(s.shadowPipe&&s.shadowBG&&s.drawList.length)for(let c=0;c<4;c++){
let sp=enc.beginRenderPass({colorAttachments:[],depthStencilAttachment:{view:s.shadow.createView({baseArrayLayer:c,arrayLayerCount:1,dimension:'2d'}),depthClearValue:1.0,depthLoadOp:'clear',depthStoreOp:'store'}});
sp.setPipeline(s.shadowPipe);sp.setBindGroup(0,s.shadowBG[c]);
for(let d of s.drawList){sp.setVertexBuffer(0,d.vertex);if(d.instance)sp.setVertexBuffer(1,d.instance);
sp.setIndexBuffer(d.index,'uint32');sp.drawIndexed(d.count,d.inst,d.start,0,0)}sp.end()}
runPost(s,enc);
if(s.querySet){enc.writeTimestamp(s.querySet, 1);enc.resolveQuerySet(s.querySet, 0, 2, s.queryResolve, 0);enc.copyBufferToBuffer(s.queryResolve,0,s.queryRead,0,16)}
if(s.wantReadback){enc.copyTextureToBuffer({texture:s.hdrOut},{buffer:s.readbackBuf,bytesPerRow:s.bytesPerRow},[s.width,s.height]);
s.wantReadback=false;s.readbackCopied=true}
device.queue.submit([enc.finish()]);s.enc=null;return 1}catch(e){return fail(s,'end_frame: '+e)}};
host.wgpu_post_params=function(x,e,t,b,k){let s=S(x);if(!s)return 0;postChain(s);device.queue.writeBuffer(s.postBGs.postU,0,new Float32Array([e,t,b,k]));return 1};
host.wgpu_push_error_scope = function(scope='validation'){device.pushErrorScope(scope);return 1};
host.wgpu_pop_error_scope=async function(scope='validation'){let err=await device.popErrorScope();
if(err){host.error='validation: '+err.message;for(let s of host.sessions)s.lastError=host.error;return 0}return 1};
host.wgpu_sync=async function(x){let s=S(x);if(!s)return false;try{
await device.queue.onSubmittedWorkDone();let e=await device.popErrorScope();if(e)s.lastError='validation: '+e.message;
let wall=Math.round((performance.now()-s.cpuStart)*1e6);
if(s.querySet&&!s.timestampBusy){s.timestampBusy=true;await s.queryRead.mapAsync(GPUMapMode.READ);
let ts=new BigUint64Array(s.queryRead.getMappedRange()),diff=ts[1]>ts[0]?Number(ts[1]-ts[0]):0;
s.queryRead.unmap();s.frameTimeNs=diff;s.timerSource=1;s.timestampBusy=false}else{s.frameTimeNs=wall;s.timerSource=2}
if(s.readbackCopied&&s.readbackPending){s.readbackCopied=false;
s.readbackPromise=s.readbackBuf.mapAsync(GPUMapMode.READ).then(()=>{s.readbackReady=true}).catch(e=>fail(s,'readback: '+e))}
return !s.lastError}catch(e){fail(s,'sync: '+e);return false}};
host.wgpu_readback_ready=async function(x){let s=S(x);if(!s)return false;if(s.readbackPromise)await s.readbackPromise;return s.readbackReady};
host.wgpu_gpu_ms=x=>{let s=S(x);return s?s.frameTimeNs/1e6:null};
host.wgpu_report = function(x){let s=S(x)||host.sessions[host.sessions.length-1]||null;return{
lit_pixels:s?s.litPixels:0,gpu_ms:s?s.frameTimeNs/1e6:null,
adapter:host.adapter?adapterStrings(host.adapter):null,
gpu_error:(s&&s.lastError)||host.error||null,readback_bytes:s?s.readbackBytes:0,
timer_source:s?s.timerSource:0,draw_calls:s?s.drawCalls:0}};
host.wgpu_begin_readback = function(x){let s=S(x);if(!s||s.readbackPending)return 0;s.wantReadback=true;s.readbackPending=true;return 1};
host.wgpu_read_pixels = function(x,ptr,len){let s=S(x);if(!s||!s.readbackReady||!mem)return 0;try{
let src=new Uint8Array(s.readbackBuf.getMappedRange()),n=Math.min(len>>>0,Math.floor(src.length/8)*4);
s.litPixels=halfToRgba8(src,V(ptr,n),n/4);s.readbackBytes=n;s.readbackBuf.unmap();
s.readbackReady=false;s.readbackPending=false;return n}catch(e){return fail(s,'read_pixels: '+e)}};
host.wgpu_frame_time_ns = function(x){let s=S(x);return BigInt(s?s.frameTimeNs:0)};
host.wgpu_timer_source = function(x){let s=S(x);return s?s.timerSource:0};
host.wgpu_last_error = function(ptr,len){let s=host.sessions[host.sessions.length-1]||null,t=(s&&s.lastError)||host.error||'';
if(!t)return 0;let b=ENC.encode(t),n=Math.min(len>>>0,b.length);if(!n||!mem)return 0;V(ptr,n).set(b.subarray(0,n));return n};
host.wgpu_draw_calls = function(x){let s=S(x);return s?s.drawCalls:0};
return host;
}
export async function wgpuAudit(canvas){let h=await createWgpuHost(canvas);
if(!h.ready)return{ok:false,adapter:null,gpu_error:h.error};
let i=h.wgpu_create_session(64,64),s=h.sessions[i-1],m=new ArrayBuffer(4096);h.setMemory({buffer:m});
let v=`@vertex fn vs(@location(0) p:vec3f)->@builtin(position) vec4f{return vec4f(p,1.0);}`,f=`@fragment fn fs()->@location(0) vec4f{return vec4f(1.0);}`;
let p=await h.wgpu_pbr_pipeline(i,1,v,f,104,1),q=await h.wgpu_pbr_pipeline(i,1,v,f,104,1);
let ok=s.hdr.format===HDR&&s.shadow.depthOrArrayLayers===4&&p>0&&p===q&&h.wgpu_pbr_bind_groups(i)>0&&h.wgpu_push_error_scope()&&await h.wgpu_pop_error_scope();
h.wgpu_destroy_session(i);return{ok,adapter:adapterStrings(h.adapter),gpu_error:h.error}}
