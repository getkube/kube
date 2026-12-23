import {test,expect,type Page} from '@playwright/test';
import type {PlayerState} from '../../src/player';

const tracks=['abcdefghijk','lmnopqrstuv'].map((videoId,index)=>({videoId,title:'Song '+(index+1),author:'Artist',authorId:'artist',lengthSeconds:40,videoThumbnails:[],musicVerified:true,musicSource:'youtube-music'}));
const wav=Buffer.alloc(44+8000*2*40);
wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);
wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);

async function setup(page:Page){
  await page.addInitScript(liked=>localStorage.setItem('CapacitorStorage.kube.library.v1',JSON.stringify({
    version:1,liked,hidden:[],artists:[],history:[],playlists:[{id:'test',name:'Trip',created:0,tracks:liked}],
    settings:{instance:'https://music.test',region:'GB',catalogProxy:'',sidebarExpanded:false,audioQuality:'high',rememberHistory:false,autoplay:false,discovery:.35,volume:.8}
  })),tracks);
  await page.route('**/catalog/**',r=>r.fulfill({status:503,body:'Unavailable'}));
  await page.route('https://music.test/**',r=>{
    const url=new URL(r.request().url());
    if(url.pathname.startsWith('/api/v1/videos/')){
      const id=url.pathname.split('/').pop();
      return r.fulfill({json:{...tracks.find(t=>t.videoId===id),adaptiveFormats:[{itag:'140',type:'audio/wav',bitrate:128000,url:'https://music.test/videoplayback?id='+id}]}});
    }
    if(url.pathname==='/videoplayback'){
      const range=r.request().headers().range;
      const start=Number(range?.match(/bytes=(\d+)-/)?.[1]??0);
      return r.fulfill({contentType:'audio/wav',status:range?206:200,body:wav.subarray(start),
        headers:{'Access-Control-Allow-Origin':'*','Accept-Ranges':'bytes',
          ...(range?{'Content-Range':'bytes '+start+'-'+(wav.length-1)+'/'+wav.length}:{})}});
    }
    return r.fulfill({status:404});
  });
}

test('playlist downloads survive reload, play offline, export and remove',async({page})=>{
  await setup(page);
  await page.route('https://kube.jamesd.uk/api/**',r=>r.fulfill({status:401,json:{}}));
  await page.addInitScript(()=>{
    Object.defineProperty(window,'showSaveFilePicker',{value:async({suggestedName}:{suggestedName:string})=>({
      createWritable:async()=>({write:async(blob:Blob)=>localStorage.setItem('exported',suggestedName+':'+blob.size),close:async()=>{}})
    })});
  });
  await page.goto('/');
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  await nav.getByRole('button',{name:'Playlists',exact:true}).click();
  await page.getByRole('button',{name:/Trip/}).click();
  await page.getByRole('button',{name:'Download playlist'}).click();
  await expect(page.getByRole('button',{name:'Downloaded',exact:true})).toBeVisible();
  await page.unroute('https://music.test/**');
  await page.route('https://music.test/**',r=>r.abort());
  await page.reload();
  await page.evaluate(()=>{Object.defineProperty(navigator,'onLine',{value:false});window.dispatchEvent(new Event('offline'))});
  const search=page.getByRole('searchbox',{name:'Search music'});
  await search.fill('ARTIST song 2');
  await search.press('Enter');
  await expect(page.getByText('Searching downloads on this device')).toBeVisible();
  await page.getByRole('button',{name:'Play Song 2',exact:true}).click();
  await expect(page).toHaveTitle('Kube - [playing Song 2]');
  await page.getByRole('button',{name:'Pause',exact:true}).click();
  await nav.getByRole('button',{name:'Downloads'}).click();
  await expect(page.getByText(/2 saved/)).toBeVisible();
  await page.getByRole('button',{name:'Play downloads'}).click();
  await expect(page).toHaveTitle(/playing Song/);
  await page.getByRole('button',{name:'Next track',exact:true}).click();
  await expect(page).toHaveTitle('Kube - [playing Song 1]');
  const options=page.getByRole('button',{name:'Options for Song 1',exact:true});
  await options.click();
  await page.screenshot({path:'test-results/downloads.png',animations:'disabled'});
  await page.getByRole('menuitem',{name:'Save to files'}).click({timeout:4000});
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('exported'))).toBe('Artist - Song 1.wav:'+wav.length);
  await options.click();
  await page.getByRole('menuitem',{name:'Remove download'}).click();
  await expect(page.getByText(/1 saved/)).toBeVisible();
});

test('a second signed-in device mirrors the queue and sends controls without loading audio',async({page,context})=>{
  const other=await context.newPage();
  let live:{host:string;label:string;age:number;state:PlayerState & {volume:number};revision:string;queue:typeof tracks}|undefined;
  let seq=0;
  let commands:{seq:number;command:unknown}[]=[];
  await context.route('https://kube.jamesd.uk/api/**',r=>{
    const url=new URL(r.request().url()),req=r.request();
    const ok=(json:unknown)=>r.fulfill({json});
    if(url.pathname==='/api/me')return ok({user:{id:'test',email:'test@example.com'}});
    if(url.pathname==='/api/sync')return ok({changes:[],cursor:0,more:false});
    if(req.method()==='GET')return ok({session:live?{...live,queue:url.searchParams.get('revision')===live.revision?undefined:live.queue}:null});
    const body=req.postDataJSON();
    if(body.kind==='publish'){
      live={...body,queue:body.queue??live?.queue,age:0};
      commands=commands.filter(c=>c.seq>body.ack);
      return ok({commands});
    }
    if(body.kind==='control')commands.push({seq:++seq,command:body.command});
    return ok({ok:true});
  });
  await setup(page);await setup(other);
  let audioRequests=0;
  other.on('request',req=>{if(req.url().includes('videoplayback'))audioRequests++});
  await page.goto('/');
  await page.getByRole('navigation',{name:'Library shortcuts'}).getByRole('button',{name:/Liked songs/}).click();
  await page.getByRole('button',{name:'Play liked songs'}).click();
  await expect(page.getByText('Playing on this device')).toBeVisible();
  await other.goto('/');
  await expect(other.getByText(/^Controlling /)).toBeVisible();
  await other.getByRole('button',{name:'Show queue',exact:true}).click();
  await expect(other.locator('.queue-song strong')).toHaveText(['Song 1','Song 2']);
  await other.getByRole('button',{name:'Pause',exact:true}).click();
  await expect(page).toHaveTitle('Kube - [paused Song 1]');
  await other.getByRole('slider',{name:'Playback position'}).fill('15');
  await expect.poll(()=>live?.state.position).toBeCloseTo(15,0);
  await other.getByRole('button',{name:'Play',exact:true}).click();
  await expect(page).toHaveTitle('Kube - [playing Song 1]');
  await other.getByRole('button',{name:'Next track'}).click();
  await expect(page).toHaveTitle('Kube - [playing Song 2]');
  await expect(other).toHaveTitle('Kube - [playing Song 2]');
  await other.getByRole('slider',{name:'Remote volume'}).fill('0.42');
  await expect.poll(()=>live?.state.volume).toBe(0.42);
  await other.getByRole('button',{name:'Repeat: off',exact:true}).click();
  await expect.poll(()=>live?.state.repeat).toBe('all');
  await other.getByRole('button',{name:'Remove queue song 1'}).click();
  await expect(other.locator('.queue-song strong')).toHaveText(['Song 2']);
  await other.getByRole('button',{name:'Disconnect'}).click();
  await expect(other.getByText(/^Controlling /)).toHaveCount(0);
  expect(audioRequests).toBe(0);
});

test('mini player controls the main session without loading audio again',async({page,context})=>{
  await setup(page);
  await page.route('https://kube.jamesd.uk/api/**',r=>r.fulfill({status:401,json:{}}));
  await page.goto('/');
  await page.getByRole('navigation',{name:'Library shortcuts'}).getByRole('button',{name:/Liked songs/}).click();
  await page.getByRole('button',{name:'Play liked songs'}).click();
  await expect(page).toHaveTitle('Kube - [playing Song 1]');
  const popup=context.waitForEvent('page',{timeout:5000});
  await page.getByRole('button',{name:'Open mini player'}).click();
  const mini=await popup;
  await expect(mini.getByText('Song 1')).toBeVisible();
  await mini.getByRole('button',{name:'Pause'}).click();
  await expect(page).toHaveTitle('Kube - [paused Song 1]');
  await mini.getByRole('button',{name:'Next track'}).click();
  await expect(page).toHaveTitle('Kube - [playing Song 2]');
  await mini.setViewportSize({width:380,height:132});
  await mini.screenshot({path:'test-results/mini-window.png'});
  await mini.setViewportSize({width:164,height:64});
  await expect(mini.getByRole('button',{name:'Next track'})).toBeInViewport();
  await mini.screenshot({path:'test-results/mini-narrow.png'});
  await mini.close();
  await expect(page).toHaveTitle('Kube - [playing Song 2]');
  await page.getByRole('button',{name:'Options for Song 1'}).click();
  await page.getByRole('menuitem',{name:'Play next'}).click();
  await page.getByRole('button',{name:'Show queue',exact:true}).click();
  await expect(page.locator('.queue-song strong')).toHaveText(['Song 1','Song 2','Song 1']);
  await page.getByRole('button',{name:'Next track',exact:true}).click();
  await expect(page).toHaveTitle('Kube - [playing Song 1]');
});

test('desktop mini window mirrors controls over its channel without a second stream',async({page,context})=>{
  await setup(page);
  await page.addInitScript(()=>Object.assign(window,{kubeDesktop:{openMini:()=>Promise.resolve(),request:(url:string)=>fetch(url).then(r=>r.json()),updateStatus:()=>Promise.reject(),onUpdate:()=>()=>{}}}));
  await page.route('https://kube.jamesd.uk/api/**',r=>r.fulfill({status:401,json:{}}));
  await page.goto('/');
  await page.getByRole('navigation',{name:'Library shortcuts'}).getByRole('button',{name:/Liked songs/}).click();
  await page.getByRole('button',{name:'Play liked songs'}).click();
  await expect(page).toHaveTitle('Kube - [playing Song 1]');
  const mini=await context.newPage();
  let streams=0;
  mini.on('request',r=>{if(r.url().includes('videoplayback'))streams++});
  await mini.addInitScript(()=>Object.assign(window,{isTauri:true,__TAURI_INTERNALS__:{metadata:{currentWindow:{label:'mini'}}}}));
  await mini.route('https://**',r=>r.abort());
  await mini.setViewportSize({width:420,height:144});
  await mini.goto('/');
  await expect(mini.getByText('Song 1')).toBeVisible();
  await mini.getByRole('button',{name:'Pause'}).click();
  await expect(page).toHaveTitle('Kube - [paused Song 1]');
  await mini.getByRole('slider').click();
  await expect.poll(async()=>Number(await page.getByRole('slider',{name:'Playback position'}).inputValue())).toBeCloseTo(20,0);
  await mini.getByRole('button',{name:'Next track'}).click();
  await expect(mini.getByText('Song 2')).toBeVisible();
  await expect(page).toHaveTitle('Kube - [playing Song 2]');
  expect(streams).toBe(0);
});

test('queue buffers the next song and reuses the prepared element, and placeholder artwork falls back',async({page})=>{
  await setup(page);
  await page.route('https://kube.jamesd.uk/api/**',r=>r.fulfill({status:401,json:{}}));
  const requests:string[]=[];
  page.on('request',req=>{
    const url=new URL(req.url());
    if(url.pathname==='/videoplayback')requests.push(url.searchParams.get('id')!);
  });
  await page.route('https://music.test/vi/**',route=>{
    const small=route.request().url().includes('maxresdefault');
    return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="'+(small?120:480)+'" height="'+(small?90:360)+'"/>'});
  });
  await page.goto('/');
  await page.getByRole('navigation',{name:'Library shortcuts'}).getByRole('button',{name:/Liked songs/}).click();
  await page.getByRole('button',{name:'Play liked songs'}).click();
  await expect(page).toHaveTitle('Kube - [playing Song 1]');
  await expect.poll(()=>requests.includes('lmnopqrstuv')).toBe(true);
  await page.getByRole('button',{name:'Expand now playing'}).click();
  await expect(page.locator('.np-main > .cover img')).toHaveAttribute('src',/hqdefault/);
  await page.locator('.np-main > .cover').click({button:'right'});
  const menu=page.getByRole('dialog',{name:'Song options'});
  await expect(menu.getByRole('menuitem',{name:'Open mini player'})).toBeVisible();
  await menu.getByRole('button',{name:'Close dialog'}).click();
  await page.getByRole('button',{name:'Next song',exact:true}).click();
  await expect(page).toHaveTitle('Kube - [playing Song 2]');
  expect(requests.filter(id=>id==='lmnopqrstuv')).toHaveLength(1);
});

for(const scenario of ['complete','partial','denied'] as const){
  test('download after playback with a '+scenario+' response',async({page})=>{
    await setup(page);
    await page.route('https://kube.jamesd.uk/api/**',r=>r.fulfill({status:401,json:{}}));
    await page.goto('/');
    const nav=page.getByRole('navigation',{name:'Main navigation'});
    await nav.getByRole('button',{name:'Liked songs',exact:true}).click();
    await page.getByRole('button',{name:'Play liked songs'}).click();
    await expect(page).toHaveTitle('Kube - [playing Song 1]');
    await page.route('https://music.test/videoplayback**',route=>{
      if(route.request().resourceType()!=='fetch')return route.fallback();
      const headers={'Access-Control-Allow-Origin':'*','Access-Control-Expose-Headers':'Content-Range'};
      if(scenario==='denied')return route.fulfill({status:403,headers,body:'Denied'});
      const body=scenario==='partial'?wav.subarray(0,1024):wav;
      return route.fulfill({status:206,contentType:'audio/wav',body,headers:{
        ...headers,'Content-Range':'bytes 0-'+(body.length-1)+'/'+wav.length}});
    });
    await page.getByRole('button',{name:'Player options'}).click();
    await page.getByRole('menuitem',{name:'Download',exact:true}).click();
    const message=scenario==='denied'?/denied the download.*403/:scenario==='partial'?/Only part of the audio file/:/Downloaded for offline playback/;
    await expect(page.locator('.toast')).toHaveText(message);
    await expect(page).toHaveTitle('Kube - [playing Song 1]');
    await nav.getByRole('button',{name:'Downloads'}).click();
    await expect(page.locator('.downloads-status')).toContainText(scenario==='complete'?'1 saved':'0 saved');
  });
}
