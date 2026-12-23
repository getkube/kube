import {expect,test} from 'vitest';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,copyFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

test('release packages web, Android and both signed desktops without a Mac build',()=>{
  const cwd=mkdtempSync(join(tmpdir(),'kube-release-'));
  try{
    mkdirSync(join(cwd,'scripts'));
    copyFileSync('scripts/web-server.mjs',join(cwd,'scripts/web-server.mjs'));
    const fixture=(group:string,name:string)=>{
      const dir=join(cwd,'build-artifacts',group);
      mkdirSync(dir,{recursive:true});
      writeFileSync(join(dir,name),'fixture');
    };
    fixture('kube-android-release','app.apk');
    fixture('kube-android-release','app.aab');
    fixture('kube-web','Kube-v1.2.3.html');
    for(const [platform,ext,feed] of [['windows','exe','latest.yml'],['linux','AppImage','latest-linux.yml']]){
      const binary='Kube-v1.2.3-'+platform+'-x86_64.'+ext;
      for(const file of [binary,binary+'.sig',feed])fixture('kube-desktop-'+platform,file);
    }
    execFileSync(process.execPath,[resolve('scripts/package-release.mjs')],{cwd,env:{...process.env,RELEASE_TAG:'v1.2.3',GITHUB_REPOSITORY:'getkube/kube'}});
    const output=(name:string)=>readFileSync(join(cwd,'release-assets',name),'utf8');
    expect(Object.keys(JSON.parse(output('tauri-update.json')).platforms).sort()).toEqual(['linux-x86_64','windows-x86_64']);
    expect(JSON.parse(output('android-update.json')).url).toBe('https://github.com/getkube/kube/releases/download/v1.2.3/Kube-v1.2.3.apk');
    expect(output('SHA256SUMS.txt')).toContain('Kube-v1.2.3.html');
  }finally{rmSync(cwd,{recursive:true,force:true})}
});
