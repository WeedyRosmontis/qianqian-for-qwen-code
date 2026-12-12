const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const base=path.join(os.homedir(),'.qianqian','kernels');
const config=path.join(base,'channels.json');
const patterns={'029':/^0\.29\.\d{1,6}$/,'10':/^1\.0\.\d{1,6}(?:-preview\.\d{1,6})?$/};
function entry(id,version){
 if(version===undefined) {
  try{version=JSON.parse(fs.readFileSync(config))[id].version}catch{}
 }
 if(!Object.hasOwn(patterns,id))throw Error('Invalid channel');
 if(!version&&id==='029')return path.resolve(__dirname,'../node_modules/@qwen-code/qwen-code/cli-entry.js');
 if(!patterns[id].test(version))throw Error('Invalid version');
 return path.join(base,version,id==='10'?(process.platform==='win32'?'qwen.exe':'qwen'):'node_modules/@qwen-code/qwen-code/cli-entry.js');
}
module.exports={base,config,patterns,entry};
