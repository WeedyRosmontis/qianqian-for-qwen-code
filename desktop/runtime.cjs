// Bootstrap the pinned Electron runtime via the system HTTPS client.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const base=path.join(__dirname,'node_modules/electron');
const version=require('./node_modules/electron/package.json').version;
const zip='electron-v'+version+'-'+process.platform+'-'+process.arch+'.zip';
const checksum=require('./node_modules/electron/checksums.json')[zip];
const exe=process.platform==='win32'?'electron.exe':'electron';
async function install(){
 if(fs.existsSync(path.join(base,'path.txt'))&&fs.existsSync(path.join(base,'dist',exe)))return;
 if(!checksum)throw Error('Unsupported desktop platform');
 const out=path.join(base,zip);
 if(!fs.existsSync(out)){
  console.log('正在下载 Electron '+version);
  execFileSync(process.platform==='win32'?'curl.exe':'curl',['-q','-fL','--proto','=https','--proto-redir','=https','--retry','2','-o',out+'.part','https://github.com/electron/electron/releases/download/v'+version+'/'+zip],{stdio:'inherit'});
  fs.renameSync(out+'.part',out);
 }
 if(crypto.createHash('sha256').update(fs.readFileSync(out)).digest('hex')!==checksum){fs.unlinkSync(out);throw Error('Electron SHA-256 mismatch')}
 const {default:extract}=await import('@electron-internal/extract-zip');
 await extract(out,{dir:path.join(base,'dist')});
 fs.writeFileSync(path.join(base,'path.txt'),exe);
 fs.unlinkSync(out);
}
install().catch(e=>{console.error(e);process.exitCode=1});
