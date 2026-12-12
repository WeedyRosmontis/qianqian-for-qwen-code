import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
export const root=fileURLToPath(new URL('../',import.meta.url));
export const upstream=path.join(root,'node_modules/@qwen-code/qwen-code');
const hash=b=>createHash('sha256').update(b).digest('hex');
export function build(){
 const dir=path.join(upstream,'web-shell');
 const assets=new Map();
 for(const target of ['qq-index-type26.js','qq-zh-gallery25.js']){
  const patch=JSON.parse(fs.readFileSync(path.join(root,'src',target+'.json')));
  const before=fs.readFileSync(path.join(dir,'assets',patch.source));
  if(hash(before)!==patch.sha256)throw Error('Qwen Code build mismatch. Run npm ci --ignore-scripts.');
  let cursor=0;const pieces=[];
  for(const [start,end,text] of patch.edits){
   pieces.push(before.subarray(cursor,start),Buffer.from(text));
   cursor=end;
  }
  const result=Buffer.concat([...pieces,before.subarray(cursor)]);
  if(hash(result)!==patch.result)throw Error('Patch mismatch');
  assets.set('/assets/'+target,result);
 }
 for(const name of fs.readdirSync(path.join(root,'theme')))assets.set('/assets/'+name,path.join(root,'theme',name));
 const cast=['qq-lady.bin','qq-lady-dark.bin','qq-chibi.bin'];
 const custom=path.join(root,'local-art');
 for(const name of [...cast,'qq-stars.png','thumb32-stars.webp','qianqian-fx-lady.webp','qianqian-fx-lady-dark.webp','qianqian-fx-chibi.webp']){
  const file=path.join(custom,name);
  if(fs.existsSync(file))assets.set('/assets/'+name,file);
 }
 const scripts=['kernel-switch.js','companion.js','qq-relief.js','qianqian-wallpaper.js','qq-connect39.js'];
 const html=fs.readFileSync(path.join(dir,'index.html'),'utf8')
 .replace('<script type="module" crossorigin src="/assets/index-Dg1nCRXP.js"></script>',
 '<link rel="stylesheet" href="/assets/qwen-chan.css"><script type="importmap">{"imports":{"/assets/i18n-zh-cn-CwScUGKG.js?v=side-chat":"/assets/qq-zh-gallery25.js","/assets/index-Dg1nCRXP.js":"/assets/qq-index-type26.js"}}</script><script type="module" crossorigin src="/assets/qq-index-type26.js"></script>')
 .replace('<body>','<body><script src="/assets/cover.js"></script>')
 .replace('</head>','<script>window.QQ_CAST='+cast.every(n=>assets.has('/assets/'+n))+'</script></head>')
 .replace('</body>',scripts.map(n=>'<script defer src="/assets/'+n+'"></script>').join('')+'</body>');
 const page=Buffer.from(html);assets.set('/',page);assets.set('/index.html',page);
 return assets;
}
