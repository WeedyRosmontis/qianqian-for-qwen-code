const {app,BrowserWindow,dialog,session,shell,ipcMain}=require('electron');
const {spawn}=require('node:child_process');
const path=require('node:path');
const origin='http://127.0.0.1:4190';
app.setName('千千');
let service,win,closing=false;
if(!app.requestSingleInstanceLock())app.quit();
else {
 app.on('second-instance',()=>{win?.restore();win?.focus()});
 app.whenReady().then(()=>{
  service=spawn(process.execPath,[path.resolve(__dirname,'../start.mjs'),...process.argv.slice(2)],{
   env:{...process.env,ELECTRON_RUN_AS_NODE:'1',QIANQIAN_PORT:'4190'},stdio:['ignore','inherit','inherit','ipc'],windowsHide:true
  });
  service.once('exit',()=>{
   if(!closing)dialog.showErrorBox('千千','本地服务已退出。请确认 4190 端口可用，且依赖完整。');
   app.quit();
  });
  service.once('message',async({ready})=>{
   if(ready!==origin)return app.quit();
   session.defaultSession.setPermissionRequestHandler((web,perm,cb,info)=>cb(perm==='media'&&web===win?.webContents&&info.isMainFrame&&info.mediaTypes?.every(t=>t==='audio')));
   win=new BrowserWindow({width:1480,height:920,minWidth:860,minHeight:580,frame:false,backgroundColor:'#111424',icon:path.join(__dirname,'../theme/qq-pet.png'),webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,preload:path.join(__dirname,'preload.cjs')}});
   ipcMain.on('window-action',(event,op)=>{
    if(event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||new URL(event.senderFrame.url).origin!==origin)return;
    if(op==='minimize')win.minimize();
    if(op==='maximize')win.isMaximized()?win.unmaximize():win.maximize();
    if(op==='close')win.close();
   });
   win.webContents.on('will-navigate',(e,url)=>{if(new URL(url).origin!==origin)e.preventDefault()});
   win.webContents.setWindowOpenHandler(({url})=>{
    if(/^https?:\/\//.test(url))shell.openExternal(url);
    return {action:'deny'};
   });
   await win.loadURL(origin);
  });
 });
 app.on('before-quit',()=>{closing=true;if(service?.connected)service.disconnect()});
 app.on('window-all-closed',()=>app.quit());
}
