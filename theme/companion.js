// Theme controls stay outside the upstream React tree.
(() => {
 const host=document.createElement('aside');
 host.id='qwen-chan-companion';
 host.innerHTML=`<button type="button" class="qcc-launch" aria-label="千千主题" aria-expanded="false"><img width="76" alt="" src="/assets/qq-pet.png"></button>
 <section class="qcc-panel" hidden>
 <header class="qcc-hero"><div class="qcc-hero-bubble"><h2>千千 · 主题</h2></div><button class="qcc-close" aria-label="关闭">×</button></header>
 <div class="qcc-body"><div class="qcc-theme"><span>界面主题</span><div class="qcc-group"><button data-theme="light">浅色</button><button data-theme="dark">深色</button></div></div></div></section>`;
 document.body.append(host);
 const launch=host.querySelector('.qcc-launch'),panel=host.querySelector('.qcc-panel');
 function open(on){launch.setAttribute('aria-expanded',String(on));panel.hidden=!on}
 launch.onclick=()=>open(panel.hidden);
 host.querySelector('.qcc-close').onclick=()=>open(false);
 document.addEventListener('pointerdown',e=>{if(!host.contains(e.target))open(false)});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')open(false)});
 function sync(){
  for(const b of panel.querySelectorAll('[data-theme]'))b.setAttribute('aria-pressed',String(document.documentElement.classList.contains('theme-'+b.dataset.theme)));
 }
 panel.addEventListener('click',e=>{
  const theme=e.target.closest('button[data-theme]')?.dataset.theme;
  if(theme)document.dispatchEvent(new CustomEvent('qwen-chan-theme-select',{detail:theme}));
 });
 new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['class']});sync();
})();
