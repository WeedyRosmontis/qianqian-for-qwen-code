
(function(){
  try {
    const key='qianqian.kernel.fold',mark=JSON.parse(sessionStorage.getItem(key)||'null');
    if(!mark)return;
    sessionStorage.removeItem(key);
    if(Math.abs(Date.now()-mark.time)>6500 || matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const cover=document.createElement('div');
    cover.id='qq-kernel-cover';cover.setAttribute('aria-hidden','true');
    cover.style.cssText='position:fixed;inset:0;z-index:2147483647;pointer-events:none;overflow:hidden;background:#494580';
    if(mark.image && /^data:image\/jpeg;base64,[a-zA-Z0-9+\/=]+$/.test(mark.image)){
      cover.style.backgroundImage='url("'+mark.image+'")';cover.style.backgroundSize='100% 100%';
    }else{
      const leaf=document.createElement('div');
      leaf.className='qq-leaf';leaf.style.transform='rotate(15deg)';
      leaf.style.setProperty('--qq-d',Math.hypot(innerWidth,innerHeight)+'px');cover.append(leaf);
    }
    document.body.append(cover);
    setTimeout(()=>cover.remove(),4600);
    window.addEventListener('keydown',e=>{if(e.key==='Escape')cover.remove()},{once:true});
  }catch{}
})();
