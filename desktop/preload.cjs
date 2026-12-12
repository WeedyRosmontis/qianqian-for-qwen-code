const {ipcRenderer}=require('electron');
if(process.isMainFrame&&location.origin==='http://127.0.0.1:4190')addEventListener('DOMContentLoaded',()=>{
 const bar=document.createElement('header');
 bar.style.cssText='position:fixed;inset:0 0 auto;z-index:2000000;height:32px;-webkit-app-region:drag;display:flex;justify-content:end;align-items:center;background:var(--chan-bg,transparent)';
 const style=document.createElement('style');
 style.textContent='html body #root{margin-top:32px;height:calc(100dvh - 32px)!important}body{overflow:hidden}.qq-window{height:32px;width:40px;-webkit-app-region:no-drag;font:17px sans-serif;color:inherit;background:none;border:0}.qq-window:hover{background:#8883}.qq-window:last-child:hover{background:#bd3447;color:white}';
 document.head.append(style);
 for(const [op,icon,title] of [['theme','☾','切换日夜'],['minimize','−','最小化'],['maximize','□','最大化或还原'],['close','×','关闭']]){
  const b=document.createElement('button');b.className='qq-window';b.title=title;b.textContent=icon;
  b.onclick=()=>op==='theme'?document.dispatchEvent(new CustomEvent('qq-theme-turn',{cancelable:true})):ipcRenderer.send('window-action',op);
  bar.append(b);
 }
 document.body.append(bar);
});
