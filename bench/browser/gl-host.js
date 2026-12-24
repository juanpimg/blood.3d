const IV=`#version 300 es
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
const VP=`#version 300 es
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
const VM=`#version 300 es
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
const FA=`#version 300 es
precision highp float;
in vec3 v_normal;
in vec2 v_uv;
uniform vec3 base_color;
out vec4 out_color;
void main(){out_color=vec4(base_color,1.0);}`;
const IF=`#version 300 es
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
const MK=['vaos','locs','programByKey','pkl','bufferByKey','bkl','textureByKey','tkl','depthByKey','dkl','textureByHandle'];
const dec=new TextDecoder();let mem=null;
const V=(p,l)=>new Uint8Array(mem.buffer,p>>>0,l>>>0);
const F=(p,l)=>new Float32Array(mem.buffer,p>>>0,(l>>>0)/4);
function hashBytes(bytes){let a=0x811c9dc5,b=0x9e3779b9;for(let i=0;i<bytes.length;i++){const c=bytes[i];a=Math.imul(a^c,0x01000193);b=Math.imul(b^(c+(i&255)),0x85ebca6b)^(b>>>13)}return bytes.length+":"+(a>>>0)+":"+(b>>>0)}
const comp=(t,s)=>{const o=gl.createShader(t);if(!o)throw Error('shader');gl.shaderSource(o,s);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS)){const e=gl.getShaderInfoLog(o);gl.deleteShader(o);throw Error('shader: '+e)}return o};
const tp=(t,w)=>{gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,w);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,w)};
const AT=['position','normal','m_col0','m_col1','m_col2','m_col3'];
const cp=(v,f)=>{const a=comp(gl.VERTEX_SHADER,v);let b=null,p=null;try{b=comp(gl.FRAGMENT_SHADER,f);p=gl.createProgram();if(!p)throw Error('program');gl.attachShader(p,a);gl.attachShader(p,b);for(let i=0;i<6;i++)gl.bindAttribLocation(p,i,AT[i]);gl.bindAttribLocation(p,7,'uv');gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p}catch(e){if(p)gl.deleteProgram(p);throw e}finally{gl.deleteShader(a);if(b)gl.deleteShader(b)}};
function newS(){const r={progs:[],arrays:[],indices:[],textures:[],depthTargets:[],sts:[],iprog:null,vprogs:[null,null,null],dstate:null,err:'',drawCalls: 0,width:canvas.width,height:canvas.height,bids:new WeakMap(),nbid:1,resourceMaps:{}};for(const k of MK)r[k]=new Map();for(const k of['program','array','index','instance','texture','depth'])r.resourceMaps[k]=new Map();return r}
const sessions=[];
const S=x=>sessions[(x>>>0)-1]||null;
const fail=(s,msg)=>{s.err=msg;console.error('[blood3d.gl] ' + msg);return 0};
const at=(a,h)=>a[(h>>>0)-1]||null;
const P=(s,h)=>s?at(s.progs,h):null,A=(s,h)=>s?at(s.arrays,h):null,I=(s,h)=>s?at(s.indices,h):null;
const T=(s,h)=>s.textureByHandle.get(h>>>0)||at(s.textures,h);
const depthAt = (s, h) => s.depthTargets[(h >>> 0) - 1] || null;
const bk=(s,b)=>{if(!b)return 0;if(!s.bids.has(b))s.bids.set(b,s.nbid++);return s.bids.get(b)};
const bindL=(s,v,i,n,stride)=>{const k=bk(s,v)+':'+bk(s,i)+':'+bk(s,n)+':'+(stride>>>0);let o=s.vaos.get(k);if(!o){o=gl.createVertexArray();gl.bindVertexArray(o);gl.bindBuffer(gl.ARRAY_BUFFER,v);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,stride,0);gl.vertexAttribDivisor(0,0);gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,3,gl.FLOAT,false,stride,12);gl.vertexAttribDivisor(1,0);if (stride >= 32){gl.enableVertexAttribArray(7);gl.vertexAttribPointer(7, 2, gl.FLOAT, false, stride, 24);gl.vertexAttribDivisor(7,0)}else gl.disableVertexAttribArray(7);if(n)gl.bindBuffer(gl.ARRAY_BUFFER,n);for(let j=2;j<=5;j++){if(n){gl.enableVertexAttribArray(j);gl.vertexAttribPointer(j,4,gl.FLOAT,false,64,(j-2)*16);gl.vertexAttribDivisor(j,1)}else{gl.disableVertexAttribArray(j);gl.vertexAttribDivisor(j,0)}}gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,i);gl.bindVertexArray(null);s.vaos.set(k,o)}gl.bindVertexArray(o)};
function cb(s,kind,id,p,l){const lg=id>>>0,data=V(p,l),d=data,ck=kind+':'+lg+':'+hashBytes(data),hit=s.bufferByKey.get(ck);if(hit){s.resourceMaps[kind].set(lg,hit);return hit}const tgt=kind==='index'?gl.ELEMENT_ARRAY_BUFFER:gl.ARRAY_BUFFER;gl.bindVertexArray(null);const b=gl.createBuffer();if(!b)return fail(s,'buf: createBuffer failed');gl.bindBuffer(tgt,b);gl.bufferData(tgt,d,gl.STATIC_DRAW);const list=kind==='index'?s.indices:s.arrays,lk=kind+':'+lg,pk=s.bkl.get(lk);if(pk)s.bufferByKey.delete(pk);const prevHandle=s.resourceMaps[kind].get(lg);const handle = prevHandle || (list.length + 1);const old=list[handle-1];if(old)gl.deleteBuffer(old);list[handle-1]=b;s.bufferByKey.set(ck,handle);s.bkl.set(lk,ck);s.resourceMaps[kind].set(lg,handle);return handle}
function rel(s){gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.bindVertexArray(null);gl.useProgram(null);for(const o of s.vaos.values())gl.deleteVertexArray(o);for(const o of s.progs)if(o)gl.deleteProgram(o);for(const o of s.arrays)if(o)gl.deleteBuffer(o);for(const o of s.indices)if(o)gl.deleteBuffer(o);for(const o of s.textures)if(o)gl.deleteTexture(o);for(const d of s.depthTargets)if(d){if(d.rb)gl.deleteRenderbuffer(d.rb);if(d.fbo)gl.deleteFramebuffer(d.fbo);if(d.tex)gl.deleteTexture(d.tex)}for(const x of s.sts)if(x&&x.texture)gl.deleteTexture(x.texture);if(s.iprog)gl.deleteProgram(s.iprog);for(const p of s.vprogs)if(p)gl.deleteProgram(p);for(const k of MK)s[k].clear();for(const k of['progs','arrays','indices','textures','depthTargets','sts','vprogs'])s[k].length=0;for(const m of Object.values(s.resourceMaps))m.clear();s.dstate=null;s.iprog=null;s.err=''}
const su=(p,x)=>{gl.uniformMatrix4fv(gl.getUniformLocation(p,'view_proj'),false,x.vp);gl.uniform3fv(gl.getUniformLocation(p,'base_color'),x.color)};
const en=(f,v)=>v?gl.enable(f):gl.disable(f);
const bd=(s,p,a,i,n,st)=>{const x=S(s);if(!x)return;const q=P(x,p);if(!q)return;gl.useProgram(q);bindL(x,A(x,a),I(x,i),n||null,st>>>0)};
const u=(s,p,n,nl,d,f)=>{const st=S(s);if(!st)return;const pr=P(st,p);if(!pr)return;gl.useProgram(pr);f(gl.getUniformLocation(pr,dec.decode(V(n,nl))),d)};
const au=()=>gl.getParameter(gl.ACTIVE_TEXTURE);
return{
setMemory(m){mem=m},
gl_create_session(w,h){canvas.width=w>>>0;canvas.height=h>>>0;gl.viewport(0,0,canvas.width,canvas.height);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.enable(gl.CULL_FACE);gl.cullFace(gl.BACK);gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);const s=newS();s.width=canvas.width;s.height=canvas.height;sessions.push(s);return sessions.length},
gl_resize(x,w,h){canvas.width=w>>>0;canvas.height=h>>>0;const s=S(x);if(s){s.width=canvas.width;s.height=canvas.height}gl.viewport(0,0,canvas.width,canvas.height)},
gl_create_program(x,id,vsPtr,vsLen,fsPtr,fsLen){const s=S(x);if(!s)return 0;const lg=id>>>0,v=dec.decode(V(vsPtr,vsLen)).trimStart(),f=dec.decode(V(fsPtr,fsLen)).trimStart(),ck=lg+'\0'+v+'\0'+f,hit=s.programByKey.get(ck);if(hit){s.resourceMaps.program.set(lg,hit);return hit}let sv=null,sf=null,prog=null;try{sv=comp(gl.VERTEX_SHADER,v);sf=comp(gl.FRAGMENT_SHADER,f);prog=gl.createProgram();if(!prog)throw Error('program');gl.attachShader(prog,sv);gl.attachShader(prog,sf);for(let i=0;i<6;i++)gl.bindAttribLocation(prog,i,AT[i]);gl.bindAttribLocation(prog, 7, 'uv');gl.linkProgram(prog);if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error('link: '+gl.getProgramInfoLog(prog))}catch(err){const msg='prog: '+(err&&err.message||err);if(sv)gl.deleteShader(sv);if(sf)gl.deleteShader(sf);if(prog)gl.deleteProgram(prog);return fail(s, msg)}gl.deleteShader(sv);gl.deleteShader(sf);const pk=s.pkl.get(lg);if(pk)s.programByKey.delete(pk);const prevHandle=s.resourceMaps.program.get(lg);const handle=prevHandle||(s.progs.length+1);const old=s.progs[handle-1];if(old){gl.deleteProgram(old);s.locs.delete(handle)}s.progs[handle-1]=prog;s.programByKey.set(ck,handle);s.pkl.set(lg,ck);s.resourceMaps.program.set(lg,handle);return handle},
gl_create_array_buffer(x,id,p,l){const s=S(x);return s?cb(s,'array',id,p,l):0},
gl_create_index_buffer(x,id,p,l){const s=S(x);return s?cb(s,'index',id,p,l):0},
gl_create_instance_buffer(x,id,p,l){const s=S(x);return s?cb(s,'instance',id,p,l):0},
gl_set_mat4(s,p,n,nl,d){u(s,p,n,nl,d,(l,a)=>gl.uniformMatrix4fv(l,false,F(a,64)))},
gl_set_vec3(s,p,n,nl,d){u(s,p,n,nl,d,(l,a)=>gl.uniform3fv(l,F(a,12)))},
gl_set_vec4(s,p,n,nl,d){u(s,p,n,nl,d,(l,a)=>gl.uniform4fv(l,F(a,16)))},
gl_set_vec2(s,p,n,nl,d){u(s,p,n,nl,d,(l,a)=>gl.uniform2fv(l,F(a,8)))},
gl_set_float(s,p,n,nl,v){u(s,p,n,nl,v,(l,x)=>gl.uniform1f(l,x))},
gl_begin_frame(x,r,g,b,a){const s=S(x);if(!s)return;gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(r,g,b,a);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);s.drawCalls = 0},
gl_end_frame(){gl.finish();gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4))},
gl_bind_draw(s,p,a,i,it,stride){bd(s,p,a,i,0,stride)},
gl_draw_elements(x,count,off){const s=S(x);if(!s)return;gl.drawElements(gl.TRIANGLES,count>>>0,gl.UNSIGNED_INT,off>>>0);s.drawCalls++},
gl_bind_instanced(s,p,a,i,inst,it,stride){bd(s,p,a,i,A(S(s),inst),stride)},
gl_draw_elements_instanced(x,count,off,inst){const s=S(x);if(!s)return;gl.drawElementsInstanced(gl.TRIANGLES,count>>>0,gl.UNSIGNED_INT,off>>>0,inst>>>0);s.drawCalls++},
gl_create_texture(x,id,w,h,p,l){const s=S(x);if(!s)return 0;const lg=id>>>0,w0=w>>>0,h0=h>>>0,d=V(p,l),ck=lg+':'+w0+':'+h0+':'+hashBytes(d),hit=s.textureByKey.get(ck);if(hit){s.resourceMaps.texture.set(lg,hit);return hit}const t=gl.createTexture();if(!t)return fail(s,'tex: createTexture failed');gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w0,h0,0,gl.RGBA,gl.UNSIGNED_BYTE,d);tp(t,gl.REPEAT);const pk=s.tkl.get(lg);if(pk)s.textureByKey.delete(pk);const prevHandle=s.resourceMaps.texture.get(lg);const handle=prevHandle||(s.textures.length+1);const old=s.textures[handle-1];if(old)gl.deleteTexture(old);s.textures[handle-1]=t;s.textureByHandle.set(handle,t);s.textureByKey.set(ck,handle);s.tkl.set(lg,ck);s.resourceMaps.texture.set(lg,handle);return handle},
gl_bind_texture(x,prog,n,nl,texture,unit){const s=S(x);if(!s)return;const p=P(s,prog),t=T(s,texture);if(!p||!t)return;gl.useProgram(p);const l=gl.getUniformLocation(p,dec.decode(V(n,nl))),prev=au();gl.activeTexture(gl.TEXTURE0+(unit>>>0));gl.bindTexture(gl.TEXTURE_2D,t);gl.uniform1i(l,unit>>>0);gl.activeTexture(prev)},
gl_create_depth_target(x,id,size){const s=S(x);if(!s)return 0;const logical=id>>>0,sz=size>>>0,cacheKey=logical+':'+sz,hit=s.depthByKey.get(cacheKey);if(hit)return hit;let tex=null,fbo=null,rb=null,ok=true;try{tex=gl.createTexture();if(!tex)throw Error('createTexture failed');gl.bindTexture(gl.TEXTURE_2D,tex);gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,sz,sz,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);tp(tex,gl.CLAMP_TO_EDGE);fbo=gl.createFramebuffer();if(!fbo)throw Error('fbo');gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,tex,0);gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);ok=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE}catch(err){ok=false;fail(s,'depth: '+err)}gl.bindFramebuffer(gl.FRAMEBUFFER,null);if(!ok){if (rb) gl.deleteRenderbuffer(rb);
if (fbo) gl.deleteFramebuffer(fbo);
if (tex) gl.deleteTexture(tex);return 0}const pk=s.dkl.get(logical);if(pk)s.depthByKey.delete(pk);const prevHandle=s.resourceMaps.depth.get(logical);const handle = prevHandle || (s.depthTargets.length + 1);const old=s.depthTargets[handle-1];if(old){if(old.rb)gl.deleteRenderbuffer(old.rb);if(old.fbo)gl.deleteFramebuffer(old.fbo);if(old.tex)gl.deleteTexture(old.tex)}s.depthTargets[handle-1]={fbo,tex,rb,size:sz};s.depthByKey.set(cacheKey, handle);s.dkl.set(logical,cacheKey);s.resourceMaps.depth.set(logical, handle);return handle},
gl_begin_depth_pass(x,target){const s=S(x);if(!s)return;const t=depthAt(s,target);if(!t)return;s.dstate={dm:gl.getParameter(gl.DEPTH_WRITEMASK),dt:gl.isEnabled(gl.DEPTH_TEST),df:gl.getParameter(gl.DEPTH_FUNC),ce:gl.isEnabled(gl.CULL_FACE),cm:gl.getParameter(gl.CULL_FACE_MODE),be:gl.isEnabled(gl.BLEND),blendSrcRGB:gl.getParameter(gl.BLEND_SRC_RGB),blendDstRGB:gl.getParameter(gl.BLEND_DST_RGB),blendSrcAlpha: gl.getParameter(gl.BLEND_SRC_ALPHA),bdA:gl.getParameter(gl.BLEND_DST_ALPHA),blendEquationRGB:gl.getParameter(gl.BLEND_EQUATION_RGB),blendEquationAlpha:gl.getParameter(gl.BLEND_EQUATION_ALPHA),activeTexture:au(),vp:gl.getParameter(gl.VIEWPORT),clearDepth: gl.getParameter(gl.DEPTH_CLEAR_VALUE)};gl.bindFramebuffer(gl.FRAMEBUFFER,t.fbo);gl.viewport(0,0,t.size,t.size);gl.clearDepth(1.0);gl.clear(gl.DEPTH_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);gl.depthMask(true);gl.disable(gl.BLEND);gl.enable(gl.CULL_FACE);gl.activeTexture(gl.TEXTURE0)},
gl_end_depth_pass(x){const s=S(x);if(!s)return;gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,s.width,s.height);const st=s.dstate;if(st){s.dstate=null;gl.clearDepth(st.clearDepth);gl.depthMask(st.dm);en(gl.DEPTH_TEST,st.dt);gl.depthFunc(st.df);en(gl.CULL_FACE,st.ce);gl.cullFace(st.cm);en(gl.BLEND,st.be);gl.blendFuncSeparate(st.blendSrcRGB, st.blendDstRGB,st.blendSrcAlpha,st.bdA);gl.blendEquationSeparate(st.blendEquationRGB, st.blendEquationAlpha);gl.activeTexture(st.activeTexture)}},
gl_bind_depth_texture(x,prog,n,nl,target){const s=S(x);if(!s)return;const p=P(s,prog),t=depthAt(s,target);if(!p||!t)return;gl.useProgram(p);const l=gl.getUniformLocation(p,dec.decode(V(n,nl))),prev=au();gl.activeTexture(gl.TEXTURE0+1);gl.bindTexture(gl.TEXTURE_2D,t.tex);gl.uniform1i(l,1);gl.activeTexture(prev)},
gl_stash_instanced(x,c,vp,vl,co,cl,vb,ib,nb,inst,il,ic){const s=S(x);if(!s)return 0;s.sts.push({vp:new Float32Array(F(vp,vl*4)),color:new Float32Array(F(co,cl*4)),vbuf:A(s,vb),texture:null,ibuf:I(s,ib),instbuf:A(s,nb),mats:new Float32Array(F(inst,il*4)),count:c>>>0,indexCount:ic>>>0});return s.sts.length},
gl_draw_stashed(x,stash){const s=S(x);if(!s)return 0;const st=s.sts[(stash>>>0)-1];if(!st)return 0;if(!s.iprog){try{s.iprog=cp(IV,IF)}catch(e){return fail(s,'stashed: '+e.message)}}const p=s.iprog;gl.useProgram(p);su(p,st);bindL(s,st.vbuf,st.ibuf,st.instbuf,32);gl.uniform1i(gl.getUniformLocation(p,'use_map'),st.texture?1:0);if(st.texture){const prev=au();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,st.texture);gl.uniform1i(gl.getUniformLocation(p,'base_map'),0);gl.activeTexture(prev)}gl.drawElementsInstanced(gl.TRIANGLES,st.indexCount,gl.UNSIGNED_INT,0,st.count);s.drawCalls++;return s.drawCalls|0},
gl_variant_bench(x,id,vr,nf){const s=S(x);if(!s)return 0;const st=s.sts[(id>>>0)-1];if(!st)return 0;const v=vr>>>0;if(!s.vprogs[v]){try{s.vprogs[v]=v===1?cp(IV,FA):v===2?cp(VM,IF):v===4?cp(VP,IF):cp(IV,IF)}catch(e){return fail(s,'variant: '+e.message)}}const p=s.vprogs[v],ts=[];for(let f=0;f<(nf>>>0);f++){const t0=performance.now();gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(0.05,0.06,0.09,1.0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(p);su(p,st);bindL(s,st.vbuf,st.ibuf,v===4?null:st.instbuf,24);if(v===4){const loc=gl.getUniformLocation(p,'model');for(let k=0;k<st.count;k++){gl.uniformMatrix4fv(loc,false,st.mats.subarray(k*16,k*16+16));gl.drawElements(gl.TRIANGLES,st.indexCount,gl.UNSIGNED_INT,0)}}else if(v!==3)gl.drawElementsInstanced(gl.TRIANGLES,st.indexCount,gl.UNSIGNED_INT,0,st.count);gl.finish();gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));ts.push(performance.now()-t0)}ts.sort((a,b)=>a-b);return ts[Math.floor(ts.length/2)]},
gl_count_lit_pixels(){const px=new Uint8Array(canvas.width*canvas.height*4);gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,px);let n=0;for(let i=0;i<px.length;i+=4)if(Math.abs(px[i]-13)>6||Math.abs(px[i+1]-15)>6||Math.abs(px[i+2]-23)>6)n++;return n},
gl_stash_texture(x,stash,w,h,rgba){const s=S(x);if(!s)return 0;const st=s.sts[(stash>>>0)-1];if(!st)return 0;const t=gl.createTexture();if(!t)return fail(s,'stash tex: createTexture failed');gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w>>>0,h>>>0,0,gl.RGBA,gl.UNSIGNED_BYTE,rgba);tp(t,gl.REPEAT);st.texture=t;return 1},
gl_draw_calls(session){const s=S(session);return s?s.drawCalls|0:0},
gl_read_pixels(){const n=canvas.width*canvas.height*4,p=getExports().blood_alloc(n,4)>>>0;if(!p)return 0;gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(mem.buffer,p,n));return p},
gl_map_resource(x,kind,id){const s=S(x);if(!s)return 0;const k=['program','array','index','instance','texture','depth'][kind>>>0];return k?(s.resourceMaps[k].get(id>>>0)||0)>>>0:0},
gl_last_error(x){const s=S(x);return s?s.err:''},
gl_destroy_session(){for(const s of sessions)rel(s);sessions.length = 0}
};
}
export function glHostAudit(){
const c=document.createElement('canvas'),m=new ArrayBuffer(0x20000),enc=new TextEncoder();
c.width=c.height=64;const h=createGlHost(c,()=>({blood_alloc:()=>0}));if(!h)return{ok:false,reason:'no webgl2'};
const gl=c.getContext('webgl2');h.setMemory({buffer:m});let z=0x1000;
const put=b=>{const p=z;z+=b.length+16;new Uint8Array(m,p,b.length).set(b);return[p,b.length]},S=s=>put(enc.encode(s)),k={};
const s=h.gl_create_session(64,64),[vp,vl]=put(enc.encode(IV)),[fp,fl]=put(enc.encode(IF)),pg=(a,b,d,e)=>h.gl_create_program(s,a,b,d,e);
let p=pg(0,vp,vl,fp,fl);k.prog=p>0;k.cache=pg(0,vp,vl,fp,fl)===p;
const[bp,bl]=S('#version 999 es\nthis is not glsl');k.bad=pg(7,bp,bl,fp,fl)===0&&h.gl_last_error(s).length>0;
const a=h.gl_create_depth_target(s,1,64),b=h.gl_create_depth_target(s,2,64);k.depth=a>0&&b>0&&a!==b;k.map=h.gl_map_resource(s,5,1)===a&&h.gl_map_resource(s,5,2)===b;
gl.clearDepth(.4);gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE,gl.ONE,gl.ZERO);gl.blendEquationSeparate(gl.FUNC_ADD,gl.FUNC_SUBTRACT);gl.activeTexture(gl.TEXTURE2);h.gl_begin_depth_pass(s,a);h.gl_end_depth_pass(s,a);
k.state=gl.getParameter(gl.DEPTH_CLEAR_VALUE)===.4&&gl.getParameter(gl.BLEND_SRC_ALPHA)===gl.ONE&&gl.getParameter(gl.BLEND_DST_ALPHA)===gl.ZERO&&gl.getParameter(gl.BLEND_EQUATION_ALPHA)===gl.FUNC_SUBTRACT&&gl.getParameter(gl.ACTIVE_TEXTURE)===gl.TEXTURE2;gl.disable(gl.BLEND);gl.clearDepth(1);
h.gl_begin_frame(s,0,0,0,1);h.gl_draw_elements(s,6,0);h.gl_draw_elements(s,6,0);k.draws=h.gl_draw_calls(s)===2;
const f32=a=>new Uint8Array(new Float32Array(a).buffer),[ap,al]=put(f32([0,0,0,1,0,0,0,1,0])),[ip,il]=put(new Uint8Array(new Uint32Array([0,1,2]).buffer));let A=0,I=0,P=0,ok=true;
for(let i=0;i<12;i++){const x=h.gl_create_array_buffer(s,0,ap,al),y=h.gl_create_index_buffer(s,0,ip,il),q=pg(0,vp,vl,fp,fl);if(!i)[A,I,P]=[x,y,q];else if(x!==A||y!==I||q!==P)ok=false}
const[ap2,al2]=put(f32([1,0,0,1,0,0,0,1,0]));k.content=h.gl_create_array_buffer(s,0,ap2,al2)===A;k.growth=ok;
h.gl_destroy_session(s);const t=h.gl_create_session(64,64);h.gl_begin_frame(t,0,0,0,1);h.gl_draw_elements(t,6,0);k.recreate=t===1&&h.gl_draw_calls(t)===1;h.gl_destroy_session(t);
return{ok:Object.values(k).every(Boolean),checks:k}}
