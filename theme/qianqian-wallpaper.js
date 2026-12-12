(() => {
  'use strict';

  // Keep the native editor's focus and typing animation independent of the landscape.
  const motion = matchMedia('(prefers-reduced-motion: no-preference) and (any-pointer: fine)');
  const stageSelector = '._contextShell_1a5rz_90';
  let stage;
  let frame;
  let clientX;
  let clientY;

  function reset() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    stage?.style.removeProperty('--lake-x');
    stage?.style.removeProperty('--lake-y');
    stage = null;
  }

  function paint() {
    frame = 0;
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return reset();
    const x = (clientX - rect.left) / rect.width;
    const y = (clientY - rect.top) / rect.height;
    stage.style.setProperty('--lake-x', ((.5 - x) * 10).toFixed(1) + 'px');
    stage.style.setProperty('--lake-y', ((.5 - y) * 6).toFixed(1) + 'px');
  }

  document.addEventListener('pointermove', event => {
    if (!document.documentElement.hasAttribute('data-flow-on') || !motion.matches || event.pointerType !== 'mouse') return;
    const next = event.target.closest(stageSelector);
    if (next !== stage) {
      reset();
      if (!next?.querySelector('[data-welcome-header]')) return;
      stage = next;
    }
    if (!stage || !stage.closest('._appChatEmpty_1a5rz_76')) return;
    clientX = event.clientX;
    clientY = event.clientY;
    if (!frame) frame = requestAnimationFrame(paint);
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', reset);
  document.addEventListener('visibilitychange', reset);
  window.addEventListener('blur', reset);
  motion.addEventListener('change', reset);
})();

// Each WebP is a single pass extracted from the phone, with its original frame timing.
(() => {
  'use strict';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const lengths = { fan: 740, lady: 4056, chibi: 5385 };
  let playing;
  const key = 'qianqian-interface-motion';
  let automatic = true;
  try { automatic = localStorage.getItem(key) !== 'off'; } catch {}
  function ambient(){
    document.documentElement.toggleAttribute('data-flow-on', automatic && !reduced.matches && !document.hidden);
  }
  document.addEventListener('visibilitychange',ambient);
  reduced.addEventListener('change',ambient);
  ambient();


  function stop() {
    if (!playing) return;
    const { controller, url, node, timer } = playing;
    cancelAnimationFrame(playing.raf);
    playing.model?.dispose();
    playing = null;
    controller.abort();
    clearTimeout(timer);
    node.remove();
    if (url) URL.revokeObjectURL(url);
  }
  const assetCache=new Map();
  async function performanceFor(name,signal) {
    if(assetCache.has(name))return assetCache.get(name);
    const res=await fetch('/assets/qq-'+name+'.bin?v=real37',{signal});
    if(!res.ok)throw Error('Performance file unavailable');
    const data=await QQRelief.unpack(await res.arrayBuffer());
    if(!signal.aborted){
      assetCache.set(name,data);
      // Keep one recently played performance, not two permanent mesh caches.
      for(const other of assetCache.keys())if(other!==name)assetCache.delete(other);
    }
    return data;
  }
  function sidebarSpace(){
    const column=document.querySelector('._homeColumn_1nrzl_3031');
    if(!column)return null;
    const rect=column.getBoundingClientRect();
    if(rect.width<152||rect.left<0||rect.right>innerWidth*.61)return null;
    let bottom=Math.min(rect.bottom,innerHeight,column.querySelector(".qq-collection")?.getBoundingClientRect().top??Infinity);
    let top=rect.top+208;
    for(const control of column.querySelectorAll('button:not(.qq-stars,.qq-star-toggle,.qq-collection *),a,[role=button],[role=treeitem],input,h2,h3')){
      const box=control.getBoundingClientRect();
      if(!box.height||box.bottom<=rect.top||box.top>=rect.bottom)continue;
      if(box.bottom>bottom-10&&box.height<68)bottom=Math.min(bottom,box.top-6);
      else top=Math.max(top,box.bottom+8);
    }
    const height=Math.min(bottom-top,rect.width*1.70,innerHeight*.50,490);
    if(height<226)return null;
    return {height:height+'px',left:rect.left+'px',bottom:(innerHeight-bottom)+'px'};
  }
  async function animate(name,current,explicit,slot,place){
    const {signal}=current.controller;
    const data=await performanceFor(current.asset,signal);
    if(signal.aborted)return;
    const target=place?parseFloat(place.height):slot?Math.max(192,slot.clientHeight):Math.min(innerHeight*.72,625);
    const scale=Math.min(2.5,Math.max(.5,target*devicePixelRatio*1.65/data.h));
    const model=await QQRelief.actor(data,{scale});
    if(signal.aborted){model.dispose();return}
    const node=model.node;
    current.model=model;
    current.node=node;
    node.className='qq-effect qq-effect-'+name;
    node.dataset.surface=model.vector?'vector':model.depth?'relief':'frames';
    if(place){node.classList.add('qq-at-side');Object.assign(node.style,place)}
    if(slot&&!slot.isConnected)return stop();
    (slot||document.body).append(node);
    // The original phone clip starts by peeking out of the screen edge.
    // In the Live column only, play the self-contained greeting in the middle.
    const liveGreeting=name==='chibi'&&slot?.matches('[data-slot="empty-icon"],.qcc-hero')&&model.duration>4600;
    const first=liveGreeting?1810:0;
    const length=liveGreeting?3260-first:model.duration;
    if(liveGreeting)node.classList.add('qq-live-greeting');
    let start=0,prev=0,aim=0,yaw=0;
    window.addEventListener('pointermove',e=>{
      aim=(e.clientX/Math.max(1,innerWidth)-.5)*.061;
    },{passive:true,signal});
    const tick=async time=>{
      if(signal.aborted)return;
      if(!node.isConnected||slot?.closest('[hidden]'))return stop();
      if(!start)start=time;
      const elapsed=(time-start)*(liveGreeting ? .9:1);
      if(elapsed>=length)return stop();
      yaw+=(aim-yaw)*(1-Math.exp(-Math.min(time-prev,70)/150));prev=time;
      const fade=Math.max(0,Math.min(1,elapsed/118,(length-elapsed)/226));
      node.style.opacity=String(fade);
      try {
        await model.draw(first+elapsed,yaw+.008*Math.sin(elapsed*.0023),.003*Math.sin(elapsed*.003));
      }catch{if(!signal.aborted)stop();return}
      if(!signal.aborted)current.raf=requestAnimationFrame(tick);
    };
    node.style.opacity='0';
    current.raf=requestAnimationFrame(tick);
  }
  document.addEventListener('beforeinput',stop,true);
  document.addEventListener('click',e=>{
    if(playing?.side && e.target.closest?.('.qq-book'))stop();
  },true);
  window.addEventListener('resize',()=>{if(playing?.node.classList.contains('qq-at-side'))stop()});

  async function play(name, explicit = false, slot = null) {
    stop();
    if (!window.QQ_CAST) return;
    if (document.hidden || (!explicit && (reduced.matches || !automatic))) return;
    const place=!explicit&&name==='lady'?sidebarSpace():null;
    if(!explicit&&name==='lady'&&!place)return;
    const node = new Image();
    node.alt = '';
    node.draggable = false;
    node.className = 'qq-effect qq-effect-' + name;
    const controller = new AbortController();
    const asset = name === 'lady' && document.documentElement.classList.contains('theme-dark') ? 'lady-dark' : name;
    const current = playing = { node, controller, side: !!place, asset };
    try {
      if(window.QQRelief&&typeof DecompressionStream==='function'&&name!=='fan'){
        try{await animate(name,current,explicit,slot,place);return}
        catch{if(controller.signal.aborted)return}
      }
      if(place){node.classList.add('qq-at-side');Object.assign(node.style,place)}
      // If vector playback is unavailable, keep the full static Live portrait.
      if(name==='chibi'&&slot?.matches('[data-slot="empty-icon"],.qcc-hero'))return stop();
      // A fresh blob URL restarts single-loop WebPs even when WebKit cached the last frame.
      const response = await fetch('/assets/qianqian-fx-' + (name === 'fan' ? 'fold' : current.asset) + '.webp?v=real37', { signal: controller.signal });
      if (!response.ok) throw Error('Animation unavailable');
      const blob = await response.blob();
      if (current !== playing) return;
      node.onload = () => {
        if (current !== playing) return;
        if (slot && !slot.isConnected) return stop();
        (slot || document.body).append(node);
        current.timer = setTimeout(() => {
          node.classList.add('qq-effect-out');
          current.timer = setTimeout(stop, 180);
        }, lengths[name] - 130);
      };
      node.onerror = () => { if (current === playing) stop(); };
      node.src = current.url = URL.createObjectURL(blob);
    } catch {
      if (current === playing) stop();
    }
  }

  const panel = document.querySelector('.qcc-panel');
  if (panel) {
    const row = document.createElement('div');
    row.className = 'qcc-theme qq-effects';
    row.innerHTML = '<span>界面动效</span><div class="qcc-group" role="group" aria-label="界面动效">' +
      '<button type="button" data-motion title="控制插画动态、人物出场和主题切换动画">自动</button>' +
      '<button type="button" data-effect="fan">折扇</button>' +
      '<button type="button" data-effect="lady">掩扇</button>' +
      '<button type="button" data-effect="chibi">Q 版</button></div>';
    panel.querySelector('.qcc-theme')?.before(row);
    const filters = document.createElement('div');
    filters.className = 'qcc-theme qq-filters';
    filters.innerHTML = '<span>插画质感</span><div class="qcc-group" role="group" aria-label="插画质感">' +
      '<button type="button" data-softness="original">原画</button>' +
      '<button type="button" data-softness="soft">柔和</button>' +
      '<button type="button" data-softness="mist">轻雾</button></div>';
    row.after(filters);
    const filterKey = 'qianqian-art-softness';
    function updateFilter(value) {
      const setting = ['original','mist'].includes(value) ? value : 'soft';
      document.documentElement.dataset.qqSoftness = setting;
      for (const option of filters.querySelectorAll('[data-softness]')) {
        option.setAttribute('aria-pressed', String(option.dataset.softness === setting));
      }
    }
    let stored;
    try { stored = localStorage.getItem(filterKey); } catch {}
    updateFilter(stored);
    filters.addEventListener('click', event => {
      const option = event.target.closest('[data-softness]');
      if (!option) return;
      updateFilter(option.dataset.softness);
      try { localStorage.setItem(filterKey, option.dataset.softness); } catch {}
    });
    if (!window.QQ_CAST) row.querySelectorAll('[data-effect]:not([data-effect=fan])').forEach(b=>b.remove());
    const toggle = row.querySelector('[data-motion]');
    toggle.setAttribute('aria-pressed', String(automatic));
    toggle.addEventListener('click', () => {
      automatic = !automatic;
      ambient();
      toggle.setAttribute('aria-pressed', String(automatic));
      try { localStorage.setItem(key, automatic ? 'on' : 'off'); } catch {}
      stop();
    });
    row.addEventListener('click', event => {
      const button = event.target.closest('[data-effect]');
      if (!button) return;
      panel.querySelector('.qcc-close').click();
      if (button.dataset.effect === 'fan') sweep(true);
      else play(button.dataset.effect, true);
    });
  }

  // Keep the phone's chibi clip inside Live's empty session list, once per visit.
  const root = document.getElementById('root');
  if (root) {
    const slot = '[data-web-shell-sidebar-section="live"] [data-slot="empty-icon"]';
    const marker = '[data-testid="live-settings-page"], [data-web-shell-sidebar-section="live"], [data-slot="empty-icon"]';
    let introTimer;
    const seen = new WeakSet();
    function liveIntro() {
      clearTimeout(introTimer);
      introTimer = setTimeout(() => {
        const el = root.querySelector(slot);
        if (!el || seen.has(el) || playing || innerWidth < 940 || el.offsetWidth === 0) return;
        seen.add(el);
        play('chibi', false, el);
      }, 260);
    }
    new MutationObserver(changes => {
      if (changes.some(change => [...change.addedNodes].some(el =>
        el.nodeType === 1 && (el.matches(marker) || el.querySelector(marker))))) liveIntro();
    }).observe(root,{childList:true,subtree:true});
    liveIntro();
  }

  // Load only on intent. A failed GL context must never block startup or palette changes.
  let fanModel;
  function requestFan(){
    if(fanModel)return fanModel;
    const module=new Promise((resolve,reject)=>{
      if(window.QQFan)return resolve();
      const script=document.createElement('script');
      script.src='/assets/qq-fan33.js?v=1';
      script.onload=resolve;
      script.onerror=reject;
      document.head.append(script);
    });
    const image=new Image();
    image.src='/assets/qq-brocade.png';
    return fanModel=Promise.all([module,image.decode()]).then(()=>{
      const canvas=document.createElement('canvas');
      canvas.className='qq-sweep-3d';
      const renderer=window.QQFan.make(canvas,image);
      // Compile at a tiny size so the first visible frame is ready.
      renderer.studio(72,48,1);
      return renderer;
    }).catch(()=>null);
  }
  document.addEventListener('pointerover',e=>{
    if(automatic&&!reduced.matches&&e.target.closest('.qianqian-fan,.qcc-theme button[data-theme],[data-effect="fan"]'))requestFan();
  },{passive:true});
  let turn;
  const themeNow = () => document.documentElement.classList.contains('theme-light') ? 'light' : 'dark';
  const paint = () => new Promise(resolve=>requestAnimationFrame(resolve));
  function finishTurn(){
    if(!turn)return;
    const state=turn;
    turn=null;
    clearTimeout(state.timer);
    state.layer.remove();
    // Do not keep a full-window multisample buffer alive between transitions.
    state.player?.park?.();
    delete document.documentElement.dataset.qqTurn;
  }
  // Pre-decode the destination art before it becomes visible. No React snapshots
  // or duplicate editor DOMs, and no loading during application startup.
  function prepare(next) {
    const names=new Set(['silk']);
    const art=document.documentElement.dataset;
    if(document.querySelector('[data-welcome-header]') && art.artHome) names.add(art.artHome+'-'+(next==='light'?'day':'night'));
    if(document.querySelector('[data-testid=live-settings-page]') && art.artVoice) names.add(art.artVoice+'-'+(next==='light'?'day':'night'));
    const suffix=next==='light'?'day':'night';
    for (const el of document.querySelectorAll('._appShell_1a5rz_81,._contextShell_1a5rz_90,._fullPage_1a5rz_236,[data-testid=inline-panel],._empty_9bh8x_173,._artifactPanelClip_1a5rz_174')) {
      const image=getComputedStyle(el,'::before').backgroundImage.match(/qq-([a-z]+)-(day|night)\.png/);
      if (image) {
        const pair=['bamboo','terrace'].includes(image[1])?(suffix==='day'?'bamboo':'terrace'):image[1];
        names.add(['flight','egret'].includes(pair) ? (suffix==='day'?'flight-day':'egret-night') : pair+'-'+suffix);
      }
    }
    return [...names].map(name=>{
      const im=new Image();
      im.src='/assets/qq-'+name+'.png'+(name==='silk'||name==='egret-night'?'':'?v=plush-23');
      return im;
    });
  }
  async function sweep(preview=false, target=null,route=null) {
    if (document.hidden || (!preview && (reduced.matches || !automatic))) return;
    const next=target || ((turn?.next||themeNow())==='light'?'dark':'light');
    if(turn){
      // Allow a second tap to cancel before the commit without flashing the other palette.
      finishTurn();
      if(!preview && next===themeNow())return;
    }
    stop();
    const html=document.documentElement;
    const layer=document.createElement('div');
    layer.className='qq-sweep';
    layer.setAttribute('aria-hidden','true');
    const leaf=document.createElement('div');
    leaf.className='qq-leaf';
    layer.append(leaf);
    const state=turn={layer,next,preview};
    const current=()=>turn===state;
    const done=()=>{if(current())finishTurn()};
    const commit=()=>{
      if (!preview && themeNow()!==next) document.dispatchEvent(new CustomEvent('qwen-chan-theme-select',{detail:next}));
    };
    let player,progress=0;
    function pose(angle,scale=1) {
      leaf.style.transform='rotate('+angle+'deg) scale('+scale+')';
      progress=(122-angle)/214;
      // On systems without WebGL, keep the lower guard fixed as well.
      if(!player&&angle<15){
        const q=Math.min(1,(15-angle)/107);
        const points=['100% 66.6667%'];
        for(let k=0;k<=12;k++){
          const a=(-120+120*(1-q)*k/12)*Math.PI/180;
          points.push((100+195*Math.sin(a))+'% '+(66.6667-130*Math.cos(a))+'%');
        }
        leaf.style.transform='rotate(15deg) scale(1)';
        leaf.style.clipPath='polygon('+points.join(',')+')';
      }
      if(player){
        try { player.draw(innerWidth,innerHeight,progress); }
        catch {
          player.canvas.remove();
          leaf.style.display='';
          state.player=player=null;
          fanModel=null;
        }
      }
    }
    const fit=()=>{
      leaf.style.setProperty('--qq-d', Math.hypot(innerWidth,innerHeight)+'px');
      if(player)pose(122-214*progress);
    };
    state.fit=fit;
    state.timer=setTimeout(()=>{if(current()){commit();done()}},5400);
    let hold=false;
    try {
      const images=state.art=prepare(route?themeNow():next);
      const ready=Promise.allSettled(images.map(img=>img.decode()));
      player=await Promise.race([requestFan(),new Promise(resolve=>setTimeout(()=>resolve(null),850))]);
      if(!current())return;
      if(player){
        leaf.style.display='none';
        state.player=player;
        layer.append(player.canvas);
      }
      html.dataset.qqTurn=next;
      if(route==='arrive')progress=.5;
      fit();
      if(!player)pose(route==='arrive'?15:122);
      document.body.append(layer);
      // Keep a single opaque surface moving. Do not hand off between two
      // animations: fill-mode replacement may reveal the old frame in WebKit.
      async function arc(a,b,duration) {
        const start=await paint();
        let last=start, elapsed=0;
        while (current() && elapsed<duration) {
          const time=await paint();
          if(!current())return;
          elapsed+=Math.min(time-last,45);
          last=time;
          const t=Math.min(1,elapsed/duration);
          const k=player?t:t*t*(3-2*t);
          pose(a+(b-a)*k);
        }
      }
      if(route==='arrive'){
        const deadline=performance.now()+2950;
        while(current() && handoff.isConnected && performance.now()<deadline &&
          !(document.querySelector('[data-web-shell-navigation-rail], [data-welcome-header], [data-testid="chat-surface"], [role="alert"]') &&
            html.hasAttribute('data-qwen-chan-theme-ready')))await paint();
        if(!current()||!handoff.isConnected)return;
        await paint();await paint();handoff.remove();
      } else await arc(122,15,player?690:505);
      if(!current())return;
      await Promise.race([ready,new Promise(resolve=>setTimeout(resolve,350))]);
      await paint(); await paint();
      if(!current())return;
      // At 15 degrees both edges are outside all four corners.
      if(route==='depart'){
        try {
          const image=player?player.canvas.toDataURL('image/jpeg',.90):null;
          sessionStorage.setItem('qianqian.kernel.fold',JSON.stringify({image,time:Date.now()}));
        } catch {}
        hold=true;
        setTimeout(done,2600);
        return;
      }
      commit();
      const until=performance.now()+450;
      do {await paint()} while(current() && !preview && themeNow()!==next && performance.now()<until);
      await paint();await paint();
      if(current())await arc(15,-92,player?475:520);
    } finally {
      if(route==='arrive')handoff.remove();
      if(!hold)done();
    }
  }
  document.addEventListener('qq-theme-turn',event=>{
    if(!automatic||reduced.matches||document.hidden)return;
    event.preventDefault();
    sweep().catch(finishTurn);
  });
  document.addEventListener('click',e=>{
    const choice=e.target.closest('.qcc-theme button[data-theme]');
    if(!choice || choice.disabled || !automatic || reduced.matches || document.hidden)return;
    e.stopImmediatePropagation();
    if(choice.dataset.theme!==themeNow() || turn)sweep(false,choice.dataset.theme).catch(finishTurn);
  },true);
  window.addEventListener('resize',()=>turn?.fit());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)finishTurn()});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')finishTurn()},true);
  reduced.addEventListener('change',finishTurn);
  document.addEventListener('qq-kernel-warm',()=>{
    if(automatic&&!reduced.matches&&!document.hidden)requestFan();
  });
  document.addEventListener('qq-kernel-complete',e=>{
    if(!automatic||reduced.matches||document.hidden)return;
    e.preventDefault();
    // Only the fan's transparent overlay is serialized. No work area pixels.
    let sent=false;
    const reload=()=>{if(!sent){sent=true;location.reload()}};
    setTimeout(reload,2450);
    sweep(true,null,'depart').then(reload,reload);
  });
  const handoff=document.getElementById('qq-kernel-cover');
  if(handoff){
    if(!automatic||reduced.matches||document.hidden)handoff.remove();
    else sweep(true,null,'arrive').catch(()=>handoff.remove());
  }
  // Decorations are tied to desktop controls only. Never inspect the editor or transcript.
  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.matches('._newChatButton_1nrzl_175')) play('lady');
    else if (button.matches('.qcc-launch[aria-expanded="false"]') && innerWidth >= 350) play('chibi',false,document.querySelector('.qcc-hero'));
  }, true);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') stop();
  }, true);
  document.addEventListener('pointerdown', stop, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  reduced.addEventListener('change', stop);
})();

// Measure only the visible welcome area. All three columns share one painted shoreline.
(() => {
  const host = document.getElementById('root');
  if (!host) return;
  let shell, pane, footer, tools, dock, frame;
  const resize = new ResizeObserver(schedule);
  function schedule() {
    if (!frame) frame = requestAnimationFrame(layout);
  }
  function layout() {
    frame = 0;
    const nextShell = host.querySelector('._appChatEmpty_1a5rz_76 ._appShell_1a5rz_81');
    const nextPane = nextShell?.querySelector('[data-welcome-header]')?.closest('._contextShell_1a5rz_90');
    const nextFooter = nextPane?.querySelector('._footer_1a5rz_837:has([data-web-shell-composer])');
    const nextDock = nextShell?.querySelector('._artifactPanelDock_1a5rz_162');
    const nextTools = nextDock?.querySelector('[data-testid="right-panel-empty-actions"]');
    if (nextShell !== shell || nextPane !== pane || nextFooter !== footer || nextTools !== tools || nextDock !== dock) {
      if (shell) {
        delete shell.dataset.qqScene;
        shell.style.removeProperty('--qq-room');
        shell.style.removeProperty('--qq-dock-edge');
      }
      resize.disconnect();
      shell = nextShell; pane = nextPane; footer = nextFooter; dock = nextDock; tools = nextTools;
      if (pane && footer) for (const el of [shell,pane,footer,tools,dock]) if (el) resize.observe(el);
    }
    if (!pane || !footer) return;
    const {width,height} = pane.getBoundingClientRect();
    const bottom = shell.getBoundingClientRect().bottom;
    const room = Math.floor(bottom - Math.max(footer.getBoundingClientRect().bottom, tools?.getBoundingClientRect().bottom || 0));
    // A real editor, file or terminal has an opaque tab. Fit the landscape to the space left of it.
    const edge = (dock && !tools ? dock.offsetWidth : 0) + 'px';
    if (shell.style.getPropertyValue('--qq-dock-edge') !== edge) shell.style.setProperty('--qq-dock-edge',edge);
    const wide = width >= 760 && width > height * 1.29 && !dock;
    const mode = wide || height < 475 || room < 80 ? 'single' : 'lake';
    if (shell.dataset.qqScene !== mode) shell.dataset.qqScene = mode;
    const px = Math.max(0,room) + 'px';
    if (shell.style.getPropertyValue('--qq-room') !== px) shell.style.setProperty('--qq-room',px);
  }
  const marker = '[data-welcome-header], [data-web-shell-composer], ._artifactPanelDock_1a5rz_162, [data-testid="right-panel-empty-actions"]';
  new MutationObserver(changes => {
    if (changes.some(change => !change.target.closest('[data-web-shell-composer], [data-web-shell-message-row]') &&
        [...change.addedNodes, ...change.removedNodes].some(el =>
      el.nodeType === 1 && (el.matches(marker) || el.querySelector(marker))))) schedule();
  }).observe(host,{childList:true,subtree:true});
  schedule();
})();

// Star portrait and official reply avatar. Never insert nodes into the chat transcript.
(() => {
  'use strict';
  const html = document.documentElement;
  const root = document.getElementById('root');
  if (!root) return;
  const works=[
    ['stars','星月画笺'],['gloves-night','月下执扇'],['gloves-day','晴窗执扇'],['season-night','初雪'],['season-day','茉莉浅香'],
    ['voyage-night','夜车读书'],['voyage-day','海风'],['atelier-night','星仪夜话'],['atelier-day','星仪晨光'],
    ['dial-night','漏尽星河'],['dial-day','午后流沙'],['egret-night','远山归鹭'],['postnight','月夜来信'],
    ['terrace-night','临水听风'],['bamboo-day','竹下小憩'],['musicday','花间听曲'],['painting-day','晴日写生'],
    ['painting-night','夜色入画'],['review-day','展卷'],['review-night','灯下细读'],['shore-night','江南灯火'],['shore-day','水乡春晓']
  ];
  const src=i=>'/assets/qq-'+works[i][0]+'.png';
  const dialog=document.createElement('dialog');
  dialog.className='qq-album';
  dialog.setAttribute('aria-labelledby','qq-album-title');
  dialog.innerHTML=`<header><h2 id="qq-album-title">星月画笺</h2><span aria-live="polite"></span><button aria-label="关闭画笺" autofocus>×</button></header>
  <div class="qq-stage"><button aria-label="上一张">‹</button><div class="qq-paper"><div role="status"></div></div><button aria-label="下一张">›</button></div>
  <nav aria-label="选择插画"></nav>`;
  const paper=dialog.querySelector('.qq-paper'),tip=paper.firstElementChild,strip=dialog.querySelector('nav');
  const [exit,prev,next]=dialog.querySelectorAll('button');
  let index=0,serial=0,focus;
  function go(i){
    const id=++serial;
    index=(i+works.length)%works.length;
    const title=works[index][1];
    dialog.querySelector('header span').textContent=title+'　'+(index+1)+' / '+works.length;
    tip.textContent='正在展开画笺…';
    const img=new Image();
    img.alt=title;img.draggable=false;
    img.onload=()=>{
      if(id!==serial)return;
      tip.textContent='';
      paper.replaceChildren(tip,img);
      const name=works[index][0];
      if(name!=="stars"&&!name.startsWith("shore-")){const badge=new Image();badge.alt="";badge.className="qq-emblem";badge.src="/assets/crest32-"+name+".svg";paper.append(badge)}
    };
    img.onerror=()=>{
      if(id!==serial)return;
      paper.replaceChildren(tip);
      tip.textContent='这幅画暂时无法加载，点击缩略图重试或翻看下一张。';
    };
    img.src=src(index);
    for(let j=0;j<works.length;j++){
      const b=strip.children[j];
      b.setAttribute('aria-pressed',String(j===index));
    }
    const chosen=strip.children[index];
    strip.scrollLeft=chosen.offsetLeft-(strip.clientWidth-chosen.offsetWidth)/2;
  }
  const close=()=>dialog.close();
  exit.onclick=close;prev.onclick=()=>go(index-1);next.onclick=()=>go(index+1);
  dialog.addEventListener('click',e=>{
    if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientY<r.top||e.clientX>r.right||e.clientY>r.bottom)close()}
  });
  dialog.addEventListener('keydown',e=>{
    e.stopPropagation();
    if(['ArrowLeft','ArrowRight','Escape'].includes(e.key)){
      e.preventDefault();if(e.key==='Escape')close();else go(index+(e.key==='ArrowLeft'?-1:1));
    }
  });
  dialog.addEventListener('close',()=>{
    serial++;dialog.remove();paper.replaceChildren(tip);strip.replaceChildren();
    focus?.focus({preventScroll:true});
  });
  function show(){
    if(dialog.open)return;
    focus=document.activeElement;
    works.forEach(([,title],i)=>{
      const b=document.createElement('button'),img=new Image();
      b.type='button';b.title=title;b.setAttribute('aria-label',title);
      img.alt='';img.loading='lazy';img.src='/assets/thumb32-'+works[i][0]+'.webp';
      b.append(img);b.onclick=()=>go(i);strip.append(b);
    });
    document.body.append(dialog);
    dialog.showModal();go(0);
  }
  function starButton(place) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'qq-stars qq-stars-' + place;
    button.setAttribute('aria-label','查看星月画笺');
    button.setAttribute('aria-haspopup','dialog');
    button.title = '星月画笺';
    button.addEventListener('click',show);
    return button;
  }
  const panel = document.querySelector('.qcc-panel');
  const key = 'qianqian-reply-portrait';
  if (panel) {
    const pet = document.querySelector('.qcc-launch img');
    if (pet) pet.src = '/assets/qq-pet.png';
    const link = starButton('link');
    link.textContent = '星月画笺';
    panel.querySelector('.qcc-hero-bubble')?.append(link);
  }
  document.addEventListener('qq-show-art',show);
  const settings = starButton('settings');
  const navSelector = '[data-testid="inline-panel"] [data-keyboard-scope] [role="tabpanel"] > nav.border-e';
  function attachSettings() {
    const nav = root.querySelector(navSelector);
    if (nav && settings.parentElement !== nav) nav.append(settings);
  }
  new MutationObserver(records => {
    if (records.some(c => [...c.addedNodes].some(el => el.nodeType===1 &&
        (el.matches('nav.border-e,[role=tabpanel]')||el.querySelector('nav.border-e'))))) attachSettings();
  }).observe(root,{childList:true,subtree:true});
  attachSettings();
})();

// Change illustrations only on page entry. The day/night pair follows CSS.
;(() => {
  const root = document.documentElement;
  const pages = [
    ['channel','._page_qznap_1',['flight','terrace']],
    ['voice','[data-testid="live-settings-page"]',['balcony','voyage']],
    ['home','._appChatEmpty_1a5rz_76 ._contextShell_1a5rz_90:has([data-welcome-header]):not(:has([data-testid="inline-panel"],._fullPage_1a5rz_236))',['gloves','season','voyage','dial']]
  ];
  const memory = {};
  function choose(page,pool) {
    const key = 'qq-art-28-'+page;
    let state = memory[page];
    try { state ||= JSON.parse(localStorage.getItem(key)); } catch {}
    const last = state?.last;
    let rest = Array.isArray(state?.rest) ? pool.filter(x=>state.rest.includes(x) && x!==last) : [];
    if (!rest.length) rest = pool.slice();
    const options = rest.filter(x=>x!==last && (last || page!=='home' || ['season','voyage'].includes(x)));
    const next = options[Math.floor(Math.random()*options.length)];
    memory[page] = {last:next,rest:rest.filter(x=>x!==next)};
    try { localStorage.setItem(key,JSON.stringify(memory[page])); } catch {}
    return next;
  }
  let current, frame;
  function update(){
    frame=0;
    const found=pages.find(([,selector])=>document.querySelector(selector));
    if (found===current) return;
    current=found;
    if (!found) return;
    const [page,,pool]=found;
    root.setAttribute('data-art-'+page,choose(page,pool));
  }
  new MutationObserver(()=>{frame ||= requestAnimationFrame(update)}).observe(document.body,{childList:true,subtree:true});
  update();
})();

// Only transparent particles are drawn on the hot path. Never rasterize the illustration.
;(()=>{
 const html=document.documentElement, layers=new Map();
 const selector='._appChatEmpty_1a5rz_76 ._contextShell_1a5rz_90:has([data-welcome-header]):not(:has(._fullPage_1a5rz_236,[data-testid=inline-panel]))';
 let handle=0,refresh=0;
 function create(name,shore){
   const el=document.createElement('canvas');
   el.className='qq-atmosphere';el.setAttribute('aria-hidden','true');
   const day=name.endsWith('day'), scene=name.split('-')[0];
   const W=shore?1800:['terrace','bamboo'].includes(scene)?900:1066,H=600;
   const density=shore?1:1.5; el.width=Math.round(W*density);el.height=H*density;
   const ctx=el.getContext('2d'),paint=[];
   ctx.scale(density,density);let seed=219;
   const rnd=(a,b)=>a+(b-a)*((seed=seed*16807%2147483647)/2147483647);
   const tau=Math.PI*2;
   const colors=['#ffdeb0','#eef7ff','#ffd7ed'];
   const halo=colors.map(color=>{
     const c=document.createElement('canvas');c.width=c.height=64;
     const g=c.getContext('2d'),grad=g.createRadialGradient(32,32,0,32,32,32);
     grad.addColorStop(0,color);grad.addColorStop(.24,color+'88');grad.addColorStop(1,color+'00');
     g.fillStyle=grad;g.fillRect(0,0,64,64);return c;
   });
   function light(x,y,r,c=0){ctx.drawImage(halo[c],x-r,y-r,2*r,2*r)}
   function glow(x,y,r,c,period){
     paint.push(t=>{ctx.globalAlpha=.19+.14*Math.sin(t*tau/period);light(x*W,y*H,r,c)});
   }
   function waves(count,l,r,top,bottom){
     // A common phase field breaks the reflected light into coherent bands.
     const beams=shore?[.09,.174,.319,.596,.765,.92]:scene==='voyage'?[.092,.222]:scene==='gloves'?[.55]:[.26];
     for(let i=0;i<count;i++){
       const column=beams[i%beams.length],depth=rnd(0,1),len=rnd(3,10)*(1+depth);
       const x=(i%5===0?rnd(l,r):column+rnd(-1,1)*(.012+.041*depth))*W;
       const y=(top+(bottom-top)*depth)*H;
       const f=rnd(0,tau),tone=day||!shore||column===.596?1:0;
       paint.push(t=>{
         const wave=2*t+x*.015+y*.45, shimmer=.5+.5*Math.sin(wave+.76*Math.sin(3.1*t+f));
         const a=shimmer**3*(.53+.44*Math.sin(t*2.3+f)),cx=x+4*Math.sin(t*1.05+f),cy=y+1.12*Math.cos(wave);
         if(a<.025)return;
         const w=len*(.45+shimmer);
         ctx.globalAlpha=.79*a;ctx.fillStyle=colors[tone];
         ctx.beginPath();ctx.moveTo(cx-w,cy);
         ctx.bezierCurveTo(cx-w*.35,cy-1.6,cx+w*.23,cy+.24,cx+w,cy-.24);
         ctx.quadraticCurveTo(cx,cy+1.6,cx-w,cy);ctx.fill();
         if(i%4===0){ctx.globalAlpha=.52*a;light(cx,cy,7,tone)}
       });
     }
   }
   function rain(){
     // Beads pause on the glass before sliding down the perspective of the pane.
     for(let i=0;i<49;i++){
       const x=rnd(.035,.49),y=rnd(.035,.51-.48*x),a=rnd(0,1),d=rnd(2.6,7.6),len=rnd(37,150),z=rnd(.55,1.42);
       paint.push(t=>{
         const f=(a+t/d)%1,dy=len*(.12*f+.88*f*f*f),u=x*W-dy*.128,v=y*H+dy;
         const fade=Math.min(1,f*7,(1-f)*5);
         ctx.globalAlpha=fade*.73;
         ctx.save();ctx.translate(u,v);ctx.rotate(.127);ctx.scale(z,z);
         const h=Math.min(dy,4+f*f*43);
         if(h>1){
           const trail=ctx.createLinearGradient(0,-h,0,0);
           trail.addColorStop(0,'#bbdefb00');trail.addColorStop(1,'#c0d9ffac');
           ctx.fillStyle=trail;ctx.fillRect(-.36,-h,.72,h);
         }
         ctx.fillStyle='#162f65bb';ctx.beginPath();ctx.ellipse(0,0,1.6,2.65,.04,0,tau);ctx.fill();
         ctx.fillStyle='#dceaff';ctx.beginPath();ctx.arc(-.35,-.9,.71,0,tau);ctx.fill();
         ctx.strokeStyle='#91b7ec';ctx.lineWidth=.8;ctx.beginPath();ctx.arc(0,.95,1.06,.13,2.7);ctx.stroke();ctx.restore();
       });
     }
   }
   function sand(){
     const x=day?574:597,y=day?353:370,end=day?407:430;
     paint.push(t=>{
       ctx.fillStyle='#ffdfa1';ctx.globalAlpha=.56+.15*Math.sin(t*4);ctx.fillRect(x-.5,y,1,end-y);
       for(let i=0;i<34;i++){
         const f=(t*1.28+i*.618)%1;
         ctx.globalAlpha=.9*Math.sin(Math.PI*f);
         if(i<22)ctx.fillRect(x-.5+.6*Math.sin(i*8),y+f*f*(end-y),1,1.75);
         else ctx.fillRect(x+(i%2?-1:1)*23*f,end+12*f*f,1.1,1.1);
       }
       ctx.globalAlpha=.65+.15*Math.cos(5*t);light(x,end,13);
     });
     if(!day)glow(475/W,469/H,57,0,4);
   }
   function arc(){
     // Sweep only the exposed portion of the crescent-side brass ring.
     paint.push(t=>{
       const u=(t/12)%1;
       for(let j=0;j<18;j++){
         const a=-1.97+1.89*u-.009*j,x=680+226*Math.sin(a),y=220-226*Math.cos(a);
         ctx.globalAlpha=Math.sin(u*Math.PI)**2*(1-j/18)**2;
         ctx.fillStyle='#fff1bf';ctx.beginPath();ctx.arc(x,y,j?1.05:1.95,0,tau);ctx.fill();
         if(!j)light(x,y,17);
       }
     });
   }
   function steam(){
     paint.push(t=>{
       for(let i=0;i<3;i++){
         const u=(t/5+i/3)%1;
         ctx.globalAlpha=.26*Math.sin(u*Math.PI)**2;
         ctx.strokeStyle='#fff9ee';ctx.lineWidth=1.3+u;ctx.beginPath();
         for(let j=0;j<24;j++){
           const k=j/24+u;
           ctx.lineTo(921+Math.sin(6*k-2*t)*(3+4*k),508-k*45);
         }
         ctx.stroke();
       }
     });
   }
   function drift(kind,count,l,r){
     for(let i=0;i<count;i++){
       const x=rnd(l,r)*W,z=rnd(.46,1.25),a=rnd(0,1),period=rnd(8,15)/z;
       paint.push(t=>{
         const f=(t/period+a)%1,theta=t*z+9*a;
         const u=x+Math.sin(theta)*16*z-(kind==='petal'?f*55:0),v=(kind==='dust'?1-f:f)*H;
         ctx.globalAlpha=Math.min(1,f*6,(1-f)*6)*z*.72;
         if(kind==='petal'){
           ctx.save();ctx.translate(u,v);ctx.rotate(theta*.85);
           ctx.scale(z,z*(.24+.76*Math.abs(Math.cos(theta*1.7))));
           const petal=ctx.createLinearGradient(-7,-4,5,3);
           petal.addColorStop(0,'#fff9fb');petal.addColorStop(.53,i%3?'#ffd6de':'#fff5ee');petal.addColorStop(1,'#d68dab');
           ctx.fillStyle=petal;ctx.beginPath();ctx.moveTo(-8,0);ctx.bezierCurveTo(-5,-4,1,-6,6,-3);
           ctx.lineTo(5,0);ctx.lineTo(7,1);ctx.quadraticCurveTo(0,6,-8,0);ctx.fill();ctx.strokeStyle="#d083a673";ctx.lineWidth=.55;ctx.stroke();ctx.restore();
         }else{
           const snow=kind==='snow';light(u,v,z*6,snow?1:0);
           if(snow&&z>1.08){ctx.globalAlpha*=.48;light(u,v,z*9,1);return}ctx.beginPath();ctx.arc(u,v,z*(snow?1.42:.76),0,tau);ctx.fillStyle=snow?'#fff':colors[0];ctx.fill();
         }
       });
     }
   }
   switch(scene){
     case 'shore':waves(178,.03,.97,.732,.98);break;
     case 'season':
       if(day){steam();drift('petal',18,.08,.7);glow(.38,.2,155,0,7)}
       else{drift('snow',64,.025,.637);drift('snow',14,.92,1);glow(.93,.28,70,0,4);glow(.365,.146,30,1,3)}
       break;
     case 'voyage':
       if(day){waves(122,.07,.55,.615,.82);drift('dust',9,.47,.6)}
       else{rain();glow(.943,.058,116,0,5)}break;
     case 'gloves':drift('petal',12,.92,1);waves(68,.25,.56,.57,.75);arc();glow(.56,.23,73,day?0:1,7);break;
     case 'dial':drift('dust',24,.27,.64);sand();break;
     default:drift('petal',13,.06,.33);drift('dust',12,.82,.95);if(!day)waves(17,.12,.3,.45,.56);
   }
   return {el,name,draw(t){ctx.clearRect(0,0,W,H);for(const effect of paint)effect(t)}};
 }
 function tick(){
   handle=0;
   if(!layers.size || document.hidden)return;
   const now=performance.now()/1000;
   for(const layer of layers.values())layer.draw(now);
   handle=setTimeout(()=>requestAnimationFrame(tick),24);
 }
 function update(){
   refresh=0;
   const home=html.hasAttribute('data-flow-on')&&document.querySelector(selector);
   const shore=home&&home.closest('[data-qq-scene=lake]');
   for(const [node,layer] of layers)if(node!==home&&node!==shore){layer.el.remove();layers.delete(node);sizes.unobserve(node)}
   if(!home)return;
   for(const node of [home,shore]){
     if(!node)continue;
     const style=getComputedStyle(node,'::before'),name=style.backgroundImage.match(/qq-([a-z]+-(?:day|night))\.png/)?.[1];
     if(!name)continue;
     let layer=layers.get(node);
     if(layer?.name!==name||!layer.el.isConnected){
       layer?.el.remove();layer=create(name,node===shore);layers.set(node,layer);
       node.appendChild(layer.el);sizes.observe(node);
     }
     const el=layer.el, portrait=node===home && style.backgroundSize.includes('px');
     Object.assign(el.style,{position:'absolute',pointerEvents:'none',zIndex:node===shore?'-1':'-2',
       width:style.width,height:style.height,right:style.right,top:style.top,translate:style.translate,
       maskImage:style.maskImage,maskComposite:style.maskComposite,opacity:style.opacity,
       objectFit:'cover',objectPosition:style.backgroundPosition,transform:node===home&&!portrait?'translate3d(var(--lake-x,0px),var(--lake-y,0px),0)':'translateZ(0)',
       transition:'transform .65s cubic-bezier(.2,.65,.3,1)'});
     if(portrait){
       el.style.right='50%';el.style.translate='50% 0';el.style.height=(parseFloat(style.height)-16)+'px';
       el.style.top='9px';el.style.objectPosition=['terrace-night','bamboo-day'].includes(name)?'calc(50% + '+(parseFloat(style.height)-16)*.041+'px) center':'calc(100% + 5px) center';
     }
   }
   if(!handle)tick();
 }
 function queue(){refresh ||= requestAnimationFrame(update)}
 const sizes=new ResizeObserver(queue);
 new MutationObserver(queue).observe(html,{subtree:true,childList:true,attributes:true,attributeFilter:['data-art-home','data-flow-on','data-qq-scene']});
 new MutationObserver(queue).observe(html,{attributes:true,attributeFilter:['class']});
 window.addEventListener('resize',queue);queue();
})();
