import { installPbr } from './gl-host-bench.js';
export const IV=`#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=7) in vec2 uv;
layout(location=2) in vec4 m_col0;
layout(location=3) in vec4 m_col1;
layout(location=4) in vec4 m_col2;
layout(location=5) in vec4 m_col3;
uniform mat4 view_proj;
out vec3 v_normal;
out vec2 v_uv;
void main(){
mat4 model=mat4(m_col0,m_col1,m_col2,m_col3);
v_normal=mat3(model)*normal;
v_uv=uv;
gl_Position=view_proj*model*vec4(position,1.0);
}`;
export const VP=`#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=7) in vec2 uv;
uniform mat4 view_proj;
uniform mat4 model;
out vec3 v_normal;
out vec2 v_uv;
void main(){
v_normal=mat3(model)*normal;
v_uv=uv;
gl_Position=view_proj*model*vec4(position,1.0);
}`;
export const VM=`#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=7) in vec2 uv;
layout(location=2) in vec4 m_col0;
layout(location=3) in vec4 m_col1;
layout(location=4) in vec4 m_col2;
layout(location=5) in vec4 m_col3;
uniform mat4 view_proj;
out vec3 v_normal;
out vec2 v_uv;
void main(){
mat4 model=mat4(m_col0,m_col1,m_col2,m_col3);
v_normal=normal;
v_uv=uv;
gl_Position=view_proj*model*vec4(position,1.0);
}`;
export const FA=`#version 300 es
precision highp float;
in vec3 v_normal;
in vec2 v_uv;
uniform vec3 base_color;
out vec4 out_color;
void main(){out_color=vec4(base_color,1.0);}`;
export const IF=`#version 300 es
precision highp float;
in vec3 v_normal;
in vec2 v_uv;
uniform vec3 base_color;
uniform sampler2D base_map;
uniform int use_map;
out vec4 out_color;
void main(){
vec3 n=normalize(v_normal);
float ndl=max(dot(n,normalize(vec3(0.25,0.45,0.85))),0.0);
vec3 albedo=(use_map==1)?texture(base_map,v_uv).rgb:vec3(1.0);
out_color=vec4(clamp(base_color*albedo*(0.12+ndl),0.0,1.0),1.0);
}`;
export function createGlHost(canvas,getExports){
const gl=canvas.getContext('webgl2',{antialias:false,alpha:false,depth:true});if(!gl)return null;
const MK=['locs','programByKey','pkl','bufferByKey','bkl','textureByKey','tkl','depthByKey','dkl','textureByHandle','bufShadow','texShadow','texSize','hdr'];
const dec=new TextDecoder(),px4=new Uint8Array(4);let mem=null,curProg=null;
const V=(p,l)=>new Uint8Array(mem.buffer,p>>>0,l>>>0);
const F=(p,l)=>new Float32Array(mem.buffer,p>>>0,(l>>>0)/4);
let U8=null,F32=null;const names=new Map();
// Whole-memory views, rebuilt only when wasm memory grows: uniforms allocate nothing.
const hv=()=>{if(!U8||U8.buffer!==mem.buffer){U8=new Uint8Array(mem.buffer);F32=new Float32Array(mem.buffer)}};
// Uniform name at (p,l): the bytes are compared, so a reused pointer is safe.
const nm=(p,l)=>{hv();p>>>=0;l>>>=0;const e=names.get(p);if(e&&e.b.length===l){let i=0;while(i<l&&e.b[i]===U8[p+i])i++;if(i===l)return e.s}if(names.size>255)names.clear();const b=U8.slice(p,p+l),s=dec.decode(b);names.set(p,{b,s});return s};
function hashBytes(bytes){let a=0x811c9dc5,b=0x9e3779b9;for(let i=0;i<bytes.length;i++){const c=bytes[i];a=Math.imul(a^c,0x01000193);b=Math.imul(b^(c+(i&255)),0x85ebca6b)^(b>>>13)}return bytes.length+":"+(a>>>0)+":"+(b>>>0)}
const comp=(t,s)=>{const o=gl.createShader(t);if(!o)throw Error('shader');gl.shaderSource(o,s);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS)){const e=gl.getShaderInfoLog(o);gl.deleteShader(o);throw Error('shader: '+e)}return o};
const tp=(t,w)=>{gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,w);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,w)};
const LVP='light_view_proj',VP='view_proj';const AT=['position','normal','m_col0','m_col1','m_col2','m_col3'];
const cp=(v,f)=>{const a=comp(gl.VERTEX_SHADER,v);let b=null,p=null;try{b=comp(gl.FRAGMENT_SHADER,f);p=gl.createProgram();if(!p)throw Error('program');gl.attachShader(p,a);gl.attachShader(p,b);for(let i=0;i<6;i++)gl.bindAttribLocation(p,i,AT[i]);gl.bindAttribLocation(p,7,'uv');gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p}catch(e){if(p)gl.deleteProgram(p);throw e}finally{gl.deleteShader(a);if(b)gl.deleteShader(b)}};
function newS(){const r={progs:[],arrays:[],indices:[],textures:[],depthTargets:[],sts:[],iprog:null,vprogs:[null,null,null],dstate:null,err:'',drawCalls: 0,curProg:null,vaos:new Map(),resourceMaps:{}};for(const k of MK)r[k]=new Map();for(const k of['program','array','index','instance','texture','depth'])r.resourceMaps[k]=new Map();return r}
const sessions=[];
const S=x=>sessions[(x>>>0)-1]||null;
const fail=(s,msg)=>{s.err=msg;console.error('[cherry3d.gl] ' + msg);return 0};
const en=(f,v)=>v?gl.enable(f):gl.disable(f);
const at=(a,h)=>a[(h>>>0)-1]||null;
const P=(s,h)=>s?at(s.progs,h):null,A=(s,h)=>s?at(s.arrays,h):null,I=(s,h)=>s?at(s.indices,h):null;
const T=(s,h)=>s.textureByHandle.get(h>>>0)||at(s.textures,h);
const depthAt=(s,h)=>s.depthTargets[(h>>>0)-1]||null;
const act=(s,t)=>{if(s.state.activeTexture!==t){gl.activeTexture(t);s.state.activeTexture=t}};
const rh=(m,g,k,h,sh)=>{const p=g.get(k);if(p)m.delete(p);const c=k+':'+hashBytes(sh);m.set(c,h);g.set(k,c)};
const use=(s,p)=>{if(curProg!==p){gl.useProgram(p);curProg=p}s.curProg=p};
const loc=(s,p,n)=>{let m=s.locs.get(p);if(!m){m=new Map();s.locs.set(p,m)}let l=m.get(n);if(l===undefined){l=p?gl.getUniformLocation(p,n):null;m.set(n,l)}return l};
const delVao=m=>{for(const x of m.values())x instanceof Map?delVao(x):gl.deleteVertexArray(x)};
const bindL=(s,v,i,n,stride)=>{let m1=s.vaos.get(v);if(!m1){m1=new Map();s.vaos.set(v,m1)}let m2=m1.get(i);if(!m2){m2=new Map();m1.set(i,m2)}const ni=n||0;let m3=m2.get(ni);if(!m3){m3=new Map();m2.set(ni,m3)}stride>>>=0;let o=m3.get(stride);if(!o){o=gl.createVertexArray();gl.bindVertexArray(o);gl.bindBuffer(gl.ARRAY_BUFFER,v);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,stride,0);gl.vertexAttribDivisor(0,0);gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,3,gl.FLOAT,false,stride,12);gl.vertexAttribDivisor(1,0);if (stride >= 32){gl.enableVertexAttribArray(7);gl.vertexAttribPointer(7, 2, gl.FLOAT, false, stride, 24);gl.vertexAttribDivisor(7,0)}else gl.disableVertexAttribArray(7);if(n)gl.bindBuffer(gl.ARRAY_BUFFER,n);for(let j=2;j<=5;j++){if(n){gl.enableVertexAttribArray(j);gl.vertexAttribPointer(j,4,gl.FLOAT,false,64,(j-2)*16);gl.vertexAttribDivisor(j,1)}else{gl.disableVertexAttribArray(j);gl.vertexAttribDivisor(j,0)}}gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,i);gl.bindVertexArray(null);m3.set(stride,o)}gl.bindVertexArray(o)};
function cb(s,kind,id,p,l){const lg=id>>>0,d=V(p,l),ck=kind+':'+lg+':'+hashBytes(d),hit=s.bufferByKey.get(ck);if(hit){s.resourceMaps[kind].set(lg,hit);return hit}const tgt=kind==='index'?gl.ELEMENT_ARRAY_BUFFER:gl.ARRAY_BUFFER;gl.bindVertexArray(null);const b=gl.createBuffer();if(!b)return fail(s,'buf: createBuffer failed');gl.bindBuffer(tgt,b);gl.bufferData(tgt,d,gl.STATIC_DRAW);const list=kind==='index'?s.indices:s.arrays,lk=kind+':'+lg,pk=s.bkl.get(lk);if(pk)s.bufferByKey.delete(pk);const prevHandle=s.resourceMaps[kind].get(lg);const handle = prevHandle || (list.length + 1);const old=list[handle-1];if(old)gl.deleteBuffer(old);list[handle-1]=b;s.bufShadow.set(handle,new Uint8Array(d));s.resourceMaps[kind].set(lg,handle);return handle}
function rel(s){gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.bindVertexArray(null);gl.useProgram(null);curProg=null;s.curProg=null;delVao(s.vaos);for(const o of s.progs)if(o)gl.deleteProgram(o);for(const o of s.arrays)if(o)gl.deleteBuffer(o);for(const o of s.indices)if(o)gl.deleteBuffer(o);for(const o of s.textures)if(o)gl.deleteTexture(o);for(const d of s.depthTargets)if(d){if(d.rb)gl.deleteRenderbuffer(d.rb);if(d.fbo)gl.deleteFramebuffer(d.fbo);if(d.tex)gl.deleteTexture(d.tex)}for(const x of s.sts)if(x&&x.texture)gl.deleteTexture(x.texture);if(s.iprog)gl.deleteProgram(s.iprog);for(const p of s.vprogs)if(p)gl.deleteProgram(p);for(const k of MK)s[k].clear();for(const k of['progs','arrays','indices','textures','depthTargets','sts','vprogs'])s[k].length=0;for(const m of Object.values(s.resourceMaps))m.clear();s.dstate=null;s.iprog=null;s.err=''}
const su=(s,p,x)=>{use(s,p);gl.uniformMatrix4fv(loc(s,p,'view_proj'),false,x.vp);gl.uniform3fv(loc(s,p,'base_color'),x.color)};
const bd=(s,p,a,i,n,st)=>{const x=S(s);if(!x)return;const q=P(x,p);if(!q)return;use(x,q);bindL(x,A(x,a),I(x,i),n||null,st>>>0)};
const u=(s,p,n,nl,d,f)=>{const st=S(s);if(!st)return;const pr=P(st,p);if(!pr)return;use(st,pr);f(loc(st,pr,nm(n,nl)),d)};
const HOST={
setMemory(m){mem=m},
gl_create_session(w,h){canvas.width=w>>>0;canvas.height=h>>>0;gl.viewport(0,0,canvas.width,canvas.height);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.enable(gl.CULL_FACE);gl.cullFace(gl.BACK);gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);curProg=null;const s=newS();s.width=canvas.width;s.height=canvas.height;s.state = {dm:true,dt:true,df:gl.LEQUAL,ce:true,cm:gl.BACK,be:false,blendSrcRGB:gl.ONE,blendDstRGB:gl.ZERO,blendSrcAlpha:gl.ONE,bdA:gl.ZERO,blendEquationRGB:gl.FUNC_ADD,blendEquationAlpha:gl.FUNC_ADD,activeTexture:gl.TEXTURE0,clearDepth:1.0};sessions.push(s);return sessions.length},
gl_resize(x,w,h){canvas.width=w>>>0;canvas.height=h>>>0;const s=S(x);if(s){s.width=canvas.width;s.height=canvas.height}gl.viewport(0,0,canvas.width,canvas.height)},
gl_create_program(x,id,vsPtr,vsLen,fsPtr,fsLen){const s=S(x);if(!s)return 0;const lg=id>>>0,v=dec.decode(V(vsPtr,vsLen)).trimStart(),f=dec.decode(V(fsPtr,fsLen)).trimStart(),ck=lg+'\0'+v+'\0'+f,hit=s.programByKey.get(ck);if(hit){s.resourceMaps.program.set(lg,hit);return hit}let prog=null;try{prog=cp(v,f)}catch(err){return fail(s,'prog: '+(err&&err.message||err))}const pk=s.pkl.get(lg);if(pk)s.programByKey.delete(pk);const ph=s.resourceMaps.program.get(lg);const handle=ph||(s.progs.length+1);const old=s.progs[handle-1];if(old){gl.deleteProgram(old);s.locs.delete(old)}s.progs[handle-1]=prog;s.programByKey.set(ck,handle);s.pkl.set(lg,ck);s.resourceMaps.program.set(lg,handle);return handle},
gl_create_array_buffer(x,id,p,l){const s=S(x);return s?cb(s,'array',id,p,l):0},
gl_create_index_buffer(x,id,p,l){const s=S(x);return s?cb(s,'index',id,p,l):0},
gl_create_instance_buffer(x,id,p,l){const s=S(x);return s?cb(s,'instance',id,p,l):0},
gl_set_mat4(s,p,n,nl,d){u(s,p,n,nl,d,(l,a)=>gl.uniformMatrix4fv(l,false,F32,a>>>2,16))},
gl_set_vec3(s,p,n,nl,d){u(s,p,n,nl,d,(l,a)=>gl.uniform3fv(l,F32,a>>>2,3))},
gl_set_vec4(s,p,n,nl,d){u(s,p,n,nl,d,(l,a)=>gl.uniform4fv(l,F32,a>>>2,4))},
gl_set_vec2(s,p,n,nl,d){u(s,p,n,nl,d,(l,a)=>gl.uniform2fv(l,F32,a>>>2,2))},
gl_set_float(s,p,n,nl,v){u(s,p,n,nl,v,(l,x)=>gl.uniform1f(l,x))},
gl_begin_frame(x,r,g,b,a){const s=S(x);if(!s)return;gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(r,g,b,a);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);s.drawCalls = 0},
gl_end_frame(){gl.finish();gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px4)},
gl_bind_draw(s,p,a,i,it,stride){bd(s,p,a,i,0,stride)},
gl_draw_elements(x,count,off){const s=S(x);if(!s)return;gl.drawElements(gl.TRIANGLES,count>>>0,gl.UNSIGNED_INT,off>>>0);s.drawCalls++},
gl_bind_instanced(s,p,a,i,inst,it,stride){bd(s,p,a,i,A(S(s),inst),stride)},
gl_draw_elements_instanced(x,count,off,inst){const s=S(x);if(!s)return;gl.drawElementsInstanced(gl.TRIANGLES,count>>>0,gl.UNSIGNED_INT,off>>>0,inst>>>0);s.drawCalls++},
gl_create_texture(x,id,w,h,p,l){const s=S(x);if(!s)return 0;const lg=id>>>0,w0=w>>>0,h0=h>>>0,d=V(p,l),ck=lg+':'+w0+':'+h0+':'+hashBytes(d),hit=s.textureByKey.get(ck);if(hit){s.resourceMaps.texture.set(lg,hit);return hit}const t=gl.createTexture();if(!t)return fail(s,'tex: createTexture failed');gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w0,h0,0,gl.RGBA,gl.UNSIGNED_BYTE,d);tp(t,gl.REPEAT);const pk=s.tkl.get(lg);if(pk)s.textureByKey.delete(pk);const prevHandle=s.resourceMaps.texture.get(lg);const handle=prevHandle||(s.textures.length+1);const old=s.textures[handle-1];if(old)gl.deleteTexture(old);s.textures[handle-1]=t;s.texShadow.set(handle,new Uint8Array(d));s.texSize.set(handle,[w0,h0]);s.textureByHandle.set(handle,t);s.textureByKey.set(ck,handle);s.tkl.set(lg,ck);s.resourceMaps.texture.set(lg,handle);return handle},
gl_bind_texture(x,prog,n,nl,texture,unit){const s=S(x);if(!s)return;const p=P(s,prog),t=T(s,texture);if(!p||!t)return;use(s,p);const l=loc(s,p,nm(n,nl)),prev=s.state.activeTexture,tu=gl.TEXTURE0+(unit>>>0);act(s,tu);gl.bindTexture(gl.TEXTURE_2D,t);gl.uniform1i(l,unit>>>0);act(s,prev)},
gl_create_depth_target(x,id,size){const s=S(x);if(!s)return 0;const logical=id>>>0,sz=size>>>0,cacheKey=logical+':'+sz,hit=s.depthByKey.get(cacheKey);if(hit)return hit;let tex=null,fbo=null,rb=null,ok=true;try{tex=gl.createTexture();if(!tex)throw Error('createTexture failed');gl.bindTexture(gl.TEXTURE_2D,tex);gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,sz,sz,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);for(const p of[gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,p,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);fbo=gl.createFramebuffer();if(!fbo)throw Error('fbo');gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,tex,0);gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);ok=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE}catch(err){ok=false;fail(s,'depth: '+err)}gl.bindFramebuffer(gl.FRAMEBUFFER,null);if(!ok){if (rb) gl.deleteRenderbuffer(rb);
if (fbo) gl.deleteFramebuffer(fbo);
if (tex) gl.deleteTexture(tex);return 0}const pk=s.dkl.get(logical);if(pk)s.depthByKey.delete(pk);const prevHandle=s.resourceMaps.depth.get(logical);const handle = prevHandle || (s.depthTargets.length + 1);const old=s.depthTargets[handle-1];if(old){if(old.rb)gl.deleteRenderbuffer(old.rb);if(old.fbo)gl.deleteFramebuffer(old.fbo);if(old.tex)gl.deleteTexture(old.tex)}s.depthTargets[handle-1]={fbo,tex,rb,size:sz};s.depthByKey.set(cacheKey, handle);s.dkl.set(logical,cacheKey);s.resourceMaps.depth.set(logical, handle);return handle},
gl_begin_depth_pass(x,target){const s=S(x);if(!s)return;const t=depthAt(s,target);if(!t)return;s.dstate=s.state;s.state={...s.state};gl.bindFramebuffer(gl.FRAMEBUFFER,t.fbo);gl.viewport(0,0,t.size,t.size);gl.clearDepth(1.0);gl.clear(gl.DEPTH_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);gl.depthMask(true);gl.disable(gl.BLEND);gl.enable(gl.CULL_FACE);gl.activeTexture(gl.TEXTURE0)},
gl_end_depth_pass(x){const s=S(x);if(!s)return;gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,s.width,s.height);const st=s.dstate;if(st){s.dstate=null;s.state=st;gl.clearDepth(st.clearDepth);gl.depthMask(st.dm);en(gl.DEPTH_TEST,st.dt);gl.depthFunc(st.df);en(gl.CULL_FACE,st.ce);gl.cullFace(st.cm);en(gl.BLEND,st.be);gl.blendFuncSeparate(st.blendSrcRGB, st.blendDstRGB,st.blendSrcAlpha,st.bdA);gl.blendEquationSeparate(st.blendEquationRGB, st.blendEquationAlpha);gl.activeTexture(st.activeTexture)}},
gl_bind_depth_texture(x,prog,n,nl,target){const s=S(x);if(!s)return;const p=P(s,prog),t=depthAt(s,target);if(!p||!t)return;use(s,p);const l=loc(s,p,dec.decode(V(n,nl))),prev=s.state.activeTexture;act(s,gl.TEXTURE0+1);gl.bindTexture(gl.TEXTURE_2D,t.tex);gl.uniform1i(l,1);act(s,prev)},
gl_stash_instanced(x,c,vp,vl,co,cl,vb,ib,nb,inst,il,ic){const s=S(x);if(!s)return 0;s.sts.push({vp:new Float32Array(F(vp,vl*4)),color:new Float32Array(F(co,cl*4)),vbuf:A(s,vb),texture:null,ibuf:I(s,ib),instbuf:A(s,nb),mats:new Float32Array(F(inst,il*4)),count:c>>>0,indexCount:ic>>>0});return s.sts.length},
gl_draw_stashed(x,stash){const s=S(x);if(!s)return 0;const st=s.sts[(stash>>>0)-1];if(!st)return 0;if(!s.iprog){try{s.iprog=cp(IV,IF)}catch(e){return fail(s,'stashed: '+e.message)}}const p=s.iprog;use(s,p);su(s,p,st);bindL(s,st.vbuf,st.ibuf,st.instbuf,32);gl.uniform1i(loc(s,p,'use_map'),st.texture?1:0);if(st.texture){const prev=s.state.activeTexture;gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,st.texture);gl.uniform1i(loc(s,p,'base_map'),0);gl.activeTexture(prev)}gl.drawElementsInstanced(gl.TRIANGLES,st.indexCount,gl.UNSIGNED_INT,0,st.count);s.drawCalls++;return s.drawCalls|0},
gl_stash_texture(x,stash,w,h,rgba){const s=S(x);if(!s)return 0;const st=s.sts[(stash>>>0)-1];if(!st)return 0;const t=gl.createTexture();if(!t)return fail(s,'stash tex: createTexture failed');gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w>>>0,h>>>0,0,gl.RGBA,gl.UNSIGNED_BYTE,rgba);tp(t,gl.REPEAT);st.texture=t;return 1},
gl_draw_calls(session){const s=S(session);return s?s.drawCalls|0:0},
gl_read_pixels(){const n=canvas.width*canvas.height*4,p=getExports().blood_alloc(n,4)>>>0;if(!p)return 0;gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(mem.buffer,p,n));return p},
gl_update_buffer(x,kind,id,off,p,l){const s=S(x);if(!s)return 0;const k=['','array','index','instance'][kind>>>0];const lg=id>>>0,h=k?s.resourceMaps[k].get(lg):0;if(!h)return 0;const sh=s.bufShadow.get(h),b=at(k==='index'?s.indices:s.arrays,h),d=V(p,l>>>0);off>>>=0;if(!sh||!b||!(off+d.length<=sh.length))return fail(s,'update: range');const tgt=k==='index'?gl.ELEMENT_ARRAY_BUFFER:gl.ARRAY_BUFFER;gl.bindVertexArray(null);gl.bindBuffer(tgt,b);gl.bufferSubData(tgt,off,d);sh.set(d,off);const lk=k+':'+lg;rh(s.bufferByKey,s.bkl,lk,h,sh);return 1},
gl_update_texture(x,id,x0,y0,w0,h0,p,l){const s=S(x);if(!s)return 0;const lg=id>>>0,h=s.resourceMaps.texture.get(lg);if(!h)return 0;const t=s.textureByHandle.get(h)||at(s.textures,h),sh=s.texShadow.get(h),sz=s.texSize.get(h),d=V(p,l>>>0);x0>>>=0;y0>>>=0;w0>>>=0;h0>>>=0;if(!t||!sh||!sz||!w0||!h0||!(x0+w0<=sz[0]&&y0+h0<=sz[1])||!(d.length>=w0*h0*4))return fail(s,'tex update: range');act(s,gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,t);gl.texSubImage2D(gl.TEXTURE_2D,0,x0,y0,w0,h0,gl.RGBA,gl.UNSIGNED_BYTE,d.subarray(0,w0*h0*4));const row=w0*4;for(let r=0;r<h0;r++)sh.set(d.subarray(r*row,(r+1)*row),((y0+r)*sz[0]+x0)*4);rh(s.textureByKey,s.tkl,lg+':'+sz[0]+':'+sz[1],h,sh);return 1},
gl_shadow_frame(x,sp,lp,vb,ib,nb,tx,tg,ic,nc,q,ql){const s=S(x);if(!s||ql<47)return 0;const H=(k,h)=>s.resourceMaps[k].get(h>>>0)||0,L=(p,n)=>loc(s,p,n),DI=()=>{gl.drawElementsInstanced(gl.TRIANGLES,ic>>>0,gl.UNSIGNED_INT,0,nc>>>0);s.drawCalls++},pr=s.state.activeTexture,d=F(q,188),a=P(s,H('program',sp)),b=P(s,H('program',lp)),v=A(s,H('array',vb)),i=I(s,H('index',ib)),n=A(s,H('instance',nb)),t0=T(s,H('texture',tx)),t1=depthAt(s,H('depth',tg));if(!a||!b||!v||!i||!n||!t0||!t1)return 0;HOST.gl_begin_depth_pass(x,tg);use(s,a);gl.uniformMatrix4fv(L(a,LVP),false,d.subarray(0,16));bindL(s,v,i,n,32);DI();HOST.gl_end_depth_pass(x,tg);HOST.gl_begin_frame(x,d[44],d[45],d[46],1);use(s,b);gl.uniformMatrix4fv(L(b,VP),false,d.subarray(16,32));gl.uniformMatrix4fv(L(b,LVP),false,d.subarray(0,16));for(let k=0;k<3;k++)gl.uniform3fv(L(b,['light_dir','light_color','ambient'][k]),d.subarray(32+k*3,35+k*3));gl.uniform2fv(L(b,'tex_scale'),d.subarray(41,43));gl.uniform1f(L(b,'shadow_bias'),d[43]);act(s,gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,t0);gl.uniform1i(L(b,'base_map'),0);act(s,gl.TEXTURE0+1);gl.bindTexture(gl.TEXTURE_2D,t1.tex);gl.uniform1i(L(b,'shadow_map'),1);act(s,pr);bindL(s,v,i,n,32);DI();return s.drawCalls|0},
gl_upload_once(x,k,id,p,l){const s=S(x);if(!s)return 0;const kk=['','array','index','instance'][k>>>0],d=V(p,l),t=k===2?gl.ELEMENT_ARRAY_BUFFER:gl.ARRAY_BUFFER;gl.bindVertexArray(null);const b=gl.createBuffer();if(!b)return fail(s,'upload: buffer');gl.bindBuffer(t,b);gl.bufferData(t,d,gl.STATIC_DRAW);const a=k===2?s.indices:s.arrays,h=a.length+1;a[h-1]=b;s.resourceMaps[kk].set(id>>>0,h);return h},
gl_map_resource(x,kind,id){const s=S(x);if(!s)return 0;const k=['program','array','index','instance','texture','depth'][kind>>>0];return k?(s.resourceMaps[k].get(id>>>0)||0)>>>0:0},
gl_last_error(x){const s=S(x);return s?s.err:''},
gl_destroy_session(){for(const s of sessions)rel(s);sessions.length = 0},
bench(){return{gl,canvas,S,cp,su,bindL,V,F,fail,IV,FA,VM,IF,VP,loc,use,px4,getExports,hashBytes,get mem(){return mem}}},
};
return installPbr(HOST);
}
