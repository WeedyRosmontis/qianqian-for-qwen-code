(() => {
'use strict';
const api=async(op,data={},signal)=>{
 let r;
 try{r=await fetch('/companion/tools/'+op,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:signal||AbortSignal.timeout(155000)})}catch{throw Error('无法连接千千本地语音与搜索服务')}
 if(!r.ok)throw Error('服务繁忙，请稍后重试');
 const a=await r.json();if(a.error)throw Error(a.error);return a;
};
const dialog=document.createElement('dialog');
dialog.className='qq39';dialog.setAttribute('aria-labelledby','qq39-title');
dialog.innerHTML=`<header><strong id="qq39-title">语音与联网</strong><button data-x aria-label="关闭">×</button></header>
<textarea rows="3" maxlength="600" placeholder="在这里说话或输入搜索词" aria-label="语音转写或搜索词"></textarea>
<div class="qq39-actions"><button data-rec>开始说话</button><button data-find>联网搜索</button><button data-put>放入对话</button></div>
<p role="status"></p><div class="qq39-results" hidden></div>
<div class="qq39-actions"><button data-speak>朗读上条回复</button><button data-copy hidden>复制结果</button></div>
<label><input type="checkbox" disabled>搜索额度耗尽时使用 Codex · Luna</label>
<small>语音与搜索使用阿里云 Token Plan。切到 Luna 时，仅发送本次搜索词，使用 Codex 额度。</small>`;
document.body.append(dialog);
const $=s=>dialog.querySelector(s),input=$('textarea'),status=$('[role=status]'),results=$('.qq39-results'),toggle=$('input'),record=$('[data-rec]'),say=$('[data-speak]');
let composer,recording,audio,busy=false,version=0,pending;
function note(s){status.textContent=s}
function stopAudio(){say.onclick=read;if(audio)audio.pause();audio=null;say.textContent=results.hidden?'朗读上条回复':'朗读搜索结果'}
function clearResults(){stopAudio();results.hidden=true;results.replaceChildren();$('[data-copy]').hidden=true;say.textContent='朗读上条回复'}
function finish(){
 const a=recording;if(!a)return;
 recording=null;clearTimeout(a.timer);a.node.disconnect();a.stream.getTracks().forEach(t=>t.stop());a.ctx.close();record.textContent='开始说话';
 return a;
}
function lock(b){busy=b;input.readOnly=b||!!recording;for(const el of dialog.querySelectorAll('.qq39-actions button'))el.disabled=b||!!recording&&el!==record}
dialog.onclose=()=>{++version;pending?.();pending=null;finish();stopAudio();lock(false)};
$('[data-x]').onclick=()=>dialog.close();
input.oninput=()=>{clearResults();note('')};
function open(el){
 composer=el;dialog.showModal();input.focus();note('');
 api('options').then(r=>{toggle.checked=r.enabled;toggle.disabled=false}).catch(e=>note(e.message));
}
toggle.onchange=async()=>{toggle.disabled=true;try{await api('options',{enabled:toggle.checked})}catch(e){toggle.checked=!toggle.checked;note(e.message)}finally{toggle.disabled=false}};
function task(fn){return async()=>{
 if(busy)return;
 const n=version;lock(true);
 try{await fn(()=>n===version)}catch(e){if(n===version)note(e.message)}finally{if(n===version)lock(false)}
}}
function wav(a){
 const len=a.parts.reduce((n,p)=>n+p.length,0);
 if(len<a.ctx.sampleRate*.25)throw Error('录音太短，请再试一次');
 const all=new Float32Array(len);let offset=0;for(const p of a.parts){all.set(p,offset);offset+=p.length}
 const ratio=a.ctx.sampleRate/16000,n=Math.floor(len/ratio),buf=new Uint8Array(44+2*n),d=new DataView(buf.buffer);
 for(const [i,s] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])buf.set(new TextEncoder().encode(s),i);
 for(const [i,v] of [[4,36+2*n],[16,16],[24,16000],[28,32000],[40,2*n]])d.setUint32(i,v,true);
 for(const [i,v] of [[20,1],[22,1],[32,2],[34,16]])d.setUint16(i,v,true);
 for(let i=0;i<n;i++){let sum=0,k=Math.floor(i*ratio),end=Math.floor((i+1)*ratio);for(let j=k;j<end;j++)sum+=all[j];d.setInt16(44+i*2,32767*Math.max(-1,Math.min(1,sum/(end-k))),true)}
 let s='';for(let i=0;i<buf.length;i+=16384)s+=String.fromCharCode(...buf.subarray(i,i+16384));return btoa(s);
}
record.onclick=task(async active=>{
 stopAudio();
 if(recording){
  const a=finish();note('正在转写…');
  const r=await api('asr',{wav:wav(a)});if(!active())return;
  clearResults();input.value=(input.value+' '+r.text).trim();note('转写完成，可以编辑后放入对话。');return;
 }
 note('正在请求麦克风权限…');
 let stream,ctx;
 try{
  ctx=new AudioContext();
  pending=()=>{stream?.getTracks().forEach(t=>t.stop());ctx.close()};
  const resume=ctx.resume();
  const mic=navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}}).then(s=>{
    if(!active()||ctx.state==='closed'){s.getTracks().forEach(t=>t.stop());throw Error('已取消录音')}
    stream=s;
  });
  let timer;
  try{await Promise.race([Promise.all([resume,mic]),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('麦克风未响应')),14000)})])}finally{clearTimeout(timer)}
  if(ctx.state!=='running')throw Error('录音不可用');
  if(!active()){stream.getTracks().forEach(t=>t.stop());ctx.close();return}
  const source=ctx.createMediaStreamSource(stream),node=ctx.createScriptProcessor(4096,1,1),parts=[];
  node.onaudioprocess=e=>parts.push(e.inputBuffer.getChannelData(0).slice());
  source.connect(node);node.connect(ctx.destination);
  pending=null;recording={ctx,stream,source,node,parts,timer:setTimeout(()=>record.click(),90000)};
  record.textContent='结束转写';note('正在录音，最长 90 秒。关闭面板可取消。');
 }catch{if(active())pending=null;stream?.getTracks().forEach(t=>t.stop());if(ctx&&ctx.state!=='closed')ctx.close();throw Error('麦克风不可用，请允许浏览器访问麦克风。')}
});
$('[data-find]').onclick=task(async active=>{
 const query=input.value.trim();if(!query||query.length>600)throw Error('请先输入 1 至 600 字的搜索词');
 clearResults();note('正在联网查询…');
 const r=await api('search',{query});if(!active())return;
 note(r.via);results.hidden=false;results.textContent=r.text;$('[data-copy]').hidden=false;say.textContent='朗读搜索结果';
});
$('[data-copy]').onclick=task(async()=>{await navigator.clipboard.writeText(results.textContent);note('已复制搜索结果')});
$('[data-put]').onclick=()=>{
 const s=input.value.trim();if(!s)return note('请先说话或输入文字');
 const root=composer?.isConnected?composer:document.querySelector('[data-web-shell-composer]');
 const editor=root?.querySelector('[data-web-shell-composer-editor] textarea,textarea[data-web-shell-composer-editor],[data-web-shell-composer-editor] [contenteditable=true]');
 if(!editor)return note('请先打开对话输入框。');
 dialog.close();editor.focus();
 if(editor.tagName==='TEXTAREA'){editor.setSelectionRange(editor.value.length,editor.value.length)}
 else{const range=document.createRange();range.selectNodeContents(editor);range.collapse(false);const sel=getSelection();sel.removeAllRanges();sel.addRange(range)}
 if(!document.execCommand('insertText',false,s)){
  const data=new DataTransfer();data.setData('text/plain',s);
  editor.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
 }
 setTimeout(()=>{if((editor.value??editor.textContent).includes(s))input.value='';else{open(root);note('文字已保留，请复制到输入框。')}},150);
};
say.onclick=task(async active=>{
 if(audio){stopAudio();return}
 const msg=results.hidden?[...document.querySelectorAll('[data-web-shell-message-row] [data-markdown-source=assistant]')].filter(e=>e.getClientRects().length).at(-1)?.innerText:results.textContent;
 if(!msg)return note('当前没有可朗读的回复');
 note('正在合成语音…');
 const r=await api('tts',{text:msg.slice(0,500)});if(!active())return;
 audio=new Audio('data:audio/mpeg;base64,'+r.audio);audio.onended=()=>{stopAudio();note('朗读结束')};
 say.textContent='停止朗读';note(msg.length>500?'正在朗读前 500 字':'正在朗读');
 try{await audio.play()}catch{say.textContent='播放语音';const saved=audio;audio=null;note('点击播放语音');say.onclick=()=>{audio=saved;saved.play();say.onclick=read;say.textContent='停止朗读'}}
});
const read=say.onclick;
function attach(){
 for(const el of document.querySelectorAll('[data-web-shell-composer] ._toolbarRight_7wirk_126,[data-testid=live-settings-page] ._fullPageTitle_1a5rz_299')){
  if(el.querySelector('.qq39-open'))continue;
  const b=document.createElement('button');b.className='qq39-open';b.type='button';b.title='语音与联网';b.setAttribute('aria-label',b.title);
  b.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4"/></svg>';
  if(el.closest('[data-testid=live-settings-page]'))b.append('按键说话');
  b.onclick=e=>{e.stopPropagation();open(el.closest('[data-web-shell-composer]'))};
  if(el.closest('[data-web-shell-composer]'))el.prepend(b);else el.append(b);
 }
}
let queued=false;new MutationObserver(()=>{if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;attach()})}}).observe(document.body,{childList:true,subtree:true});attach();
})();
