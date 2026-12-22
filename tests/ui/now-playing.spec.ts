import {test,expect} from '@playwright/test';

test('expanded player preserves playback, manages queue, exposes tabs and updates the title',async({page})=>{
  const tracks=['abcdefghijk','lmnopqrstuv','wxyzabcdefg','hijklmnopqr'].map((videoId,index)=>({videoId,title:`Test song ${index+1}`,author:'Test artist',authorId:'artist',lengthSeconds:20,videoThumbnails:[],musicVerified:true,musicSource:'youtube-music'}));
  await page.addInitScript(liked=>localStorage.setItem('CapacitorStorage.kube.library.v1',JSON.stringify({version:1,liked,hidden:[],artists:[],history:[],playlists:[],settings:{instance:'https://music.test',region:'GB',catalogProxy:'',sidebarExpanded:false,audioQuality:'high',rememberHistory:false,autoplay:false,discovery:.35,volume:.8}})),tracks);
  const wav = silentTrack();
  const metadata=new Map<string,number>();let resolutions=0;
  await page.route('**/catalog/**',route=>route.fulfill({status:503,body:'Unavailable'}));
  await page.route('https://music.test/**',async route=>{
    const url=new URL(route.request().url());
    if(url.pathname.startsWith('/api/v1/videos/')){
      const id=url.pathname.split('/').pop()!;metadata.set(id,(metadata.get(id)||0)+1);
      expect(url.searchParams.get('local')).toBe('true');
      return route.fulfill({json:{...tracks.find(t=>t.videoId===id),adaptiveFormats:[{itag:'140',type:'audio/wav',bitrate:128000,url:`https://music.test/videoplayback?id=${id}`}],recommendedVideos:[]}});
    }
    if(url.pathname==='/latest_version')resolutions++;
    if(url.pathname==='/videoplayback')return route.fulfill({contentType:'audio/wav',body:wav});
    return route.fulfill({status:404});
  });
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await page.getByRole('navigation',{name:'Library shortcuts'}).getByRole('button',{name:/Liked songs/}).click();
  await page.getByRole('button',{name:'Play liked songs',exact:true}).click();
  await expect(page).toHaveTitle('Kube - [playing Test song 1]');
  await expect.poll(()=>metadata.get('lmnopqrstuv')).toBe(1);
  await page.getByRole('button',{name:'Show queue',exact:true}).click();
  await page.getByRole('button',{name:'Options for queued Test song 2',exact:true}).click();
  await page.getByRole('menuitem',{name:'Add to playlist',exact:true}).click();
  let picker=page.getByRole('dialog').filter({has:page.getByRole('heading',{name:'Add to playlist',exact:true})});
  await picker.getByLabel('Or create a new playlist').fill('Queued songs');
  await picker.getByRole('button',{name:'Create playlist',exact:true}).click();
  const drag=async(from:string,to:string,scope='main')=>{const a=(await page.locator(scope).getByRole('button',{name:`Reorder ${from}`,exact:true}).boundingBox())!;const b=(await page.locator(scope).getByRole('button',{name:`Reorder ${to}`,exact:true}).boundingBox())!;await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:12});await page.waitForTimeout(100);await page.mouse.up();};
  await drag('Test song 4','Test song 2');
  await expect(page.locator('.queue-song strong')).toHaveText(['Test song 1','Test song 4','Test song 2','Test song 3']);
  await page.getByRole('button',{name:'Reorder Test song 4',exact:true}).press('End');
  await expect(page.locator('.queue-song strong')).toHaveText(tracks.map(t=>t.title));
  const viewport=page.viewportSize()!;await page.setViewportSize({width:390,height:844});
  const touch=await page.context().newCDPSession(page);await touch.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  const source=(await page.getByRole('button',{name:'Reorder Test song 4',exact:true}).boundingBox())!;
  const target=(await page.getByRole('button',{name:'Reorder Test song 2',exact:true}).boundingBox())!;
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:source.x+source.width/2,y:source.y+source.height/2}]});
  for(let step=1;step<=10;step++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:target.x+target.width/2,y:source.y+source.height/2+(target.y+target.height/2-source.y-source.height/2)*step/10}]});
  await page.waitForTimeout(100);await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect(page.locator('.queue-song strong')).toHaveText(['Test song 1','Test song 4','Test song 2','Test song 3']);
  await page.getByRole('button',{name:'Reorder Test song 4',exact:true}).press('End');
  await touch.send('Emulation.setTouchEmulationEnabled',{enabled:false});await touch.detach();await page.setViewportSize(viewport);
  await page.getByRole('button',{name:'Expand now playing'}).click();
  const dialog=page.getByRole('dialog',{name:'Now playing'});
  await expect(dialog).toBeVisible();
  await dialog.evaluate(async node=>{await Promise.all(node.getAnimations().map(animation=>animation.finished));});
  await expect(dialog.getByRole('heading',{name:'Test song 1'})).toBeVisible();
  await dialog.getByRole('button',{name:'Now playing options',exact:true}).click();
  const options=page.getByRole('dialog',{name:'Song options',exact:true});
  await options.getByRole('menuitem',{name:'Add to playlist',exact:true}).click();
  picker=page.getByRole('dialog').filter({has:page.getByRole('heading',{name:'Add to playlist',exact:true})});
  await picker.getByRole('button',{name:'Queued songs',exact:true}).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button',{name:'Options for queued Test song 3',exact:true}).click();
  await dialog.getByRole('menuitem',{name:'Add to playlist',exact:true}).click();
  picker=page.getByRole('dialog').filter({has:page.getByRole('heading',{name:'Add to playlist',exact:true})});
  await picker.getByRole('button',{name:'Queued songs',exact:true}).click();
  await drag('Test song 4','Test song 3','dialog.now-playing-screen');
  await expect(dialog.locator('.queue-song strong')).toHaveText(['Test song 1','Test song 2','Test song 4','Test song 3']);
  await dialog.getByRole('button',{name:'Reorder Test song 4',exact:true}).press('End');
  await dialog.getByRole('tab',{name:'Lyrics',exact:true}).click();
  await expect(dialog.getByText('Lyrics are unavailable for this track right now.')).toBeVisible();
  await dialog.getByRole('tab',{name:'Related',exact:true}).click();
  await expect(dialog.getByText('Related music could not be loaded.')).toBeVisible();
  await dialog.getByRole('tab',{name:'Queue',exact:true}).click();
  await dialog.getByRole('button',{name:'Next song',exact:true}).click();
  await expect(page).toHaveTitle('Kube - [playing Test song 2]');
  expect(metadata.get('lmnopqrstuv')).toBe(1);expect(resolutions).toBe(0);
  await dialog.getByRole('button',{name:'Pause song',exact:true}).click();
  await expect(page).toHaveTitle('Kube - [paused Test song 2]');
  await page.setViewportSize({width:390,height:844});
  await expect(dialog.getByRole('heading',{name:'Test song 2'})).toBeVisible();
  expect(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
  await page.screenshot({path:'test-results/kube-now-playing-mobile.png'});
  const layout=dialog.locator('.np-layout');
  const header=dialog.locator('.np-header');
  await expect(header).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  expect((await layout.boundingBox())!.y).toBe((await header.boundingBox())!.y);
  const tabs=dialog.getByRole('tablist');
  const lyrics=dialog.getByRole('tab',{name:'Lyrics'});
  const divider=dialog.locator('.np-divider');
  await expect(divider).toBeInViewport({ratio:1});
  await expect(tabs).not.toBeInViewport({ratio:0.01});
  await page.setViewportSize({width:320,height:600});
  await expect(divider).toBeHidden();
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark'});
  await layout.evaluate(node=>{
    node.style.scrollSnapType='none';
    node.scrollTop=135;
  });
  await page.screenshot({path:'test-results/floating-player.png',animations:'disabled'});
  await layout.evaluate(node=>{
    node.scrollTop=0;
    node.style.removeProperty('scroll-snap-type');
  });
  await page.mouse.move(200,400);
  await page.mouse.wheel(0,550);
  const tabOffset=async()=>Math.abs((await tabs.boundingBox())!.y-(await header.boundingBox())!.y-52);
  await expect.poll(tabOffset).toBeLessThan(2);
  await page.screenshot({path:'test-results/docked-queue.png'});
  await lyrics.hover();
  await expect(lyrics).toHaveCSS('border-radius','28px');
  await tabs.screenshot({path:'test-results/tab-hover.png'});
  await page.mouse.move(200,400);
  await page.mouse.wheel(0,-550);
  await expect.poll(()=>layout.evaluate(node=>node.scrollTop)).toBe(0);
  const swipe=await page.context().newCDPSession(page);
  await swipe.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  await swipe.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:160,y:650}]});
  for(let y=600;y>=100;y-=50) {
    await swipe.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:160,y}]});
  }
  await swipe.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect.poll(tabOffset).toBeLessThan(2);
  await swipe.send('Emulation.setTouchEmulationEnabled',{enabled:false});
  await swipe.detach();
  await layout.evaluate(node=>node.scrollTo(0,0));
  await expect.poll(()=>layout.evaluate(node=>node.scrollTop)).toBe(0);
  await divider.click();
  await expect.poll(tabOffset).toBeLessThan(2);
  await lyrics.click();
  await expect.poll(tabOffset).toBeLessThan(2);
  await page.setViewportSize({width:320,height:112});
  await expect(dialog.getByRole('button',{name:'Next song'})).toBeInViewport({ratio:1});
  await expect(dialog.locator('.np-seek')).toBeHidden();
  await page.screenshot({path:'test-results/mini.png'});
  await page.setViewportSize({width:360,height:180});
  await expect(dialog.locator('.np-seek')).toBeInViewport({ratio:1});
  await page.screenshot({path:'test-results/seek.png'});
  await page.emulateMedia({colorScheme:'light'});
  await page.setViewportSize({width:390,height:844});
  await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
  await page.setViewportSize({width:320,height:112});
  await expect(page.locator('.transport-buttons button:visible')).toHaveCount(5);
  await page.screenshot({path:'test-results/mini-bar.png'});
  await page.setViewportSize({width:390,height:844});
  await expect(page).toHaveTitle('Kube - [paused Test song 2]');
  await page.getByRole('button',{name:'Player options',exact:true}).click();
  await page.getByRole('menuitem',{name:'Add to playlist',exact:true}).click();
  picker=page.getByRole('dialog').filter({has:page.getByRole('heading',{name:'Add to playlist',exact:true})});
  await picker.getByRole('button',{name:'Queued songs',exact:true}).click();
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('CapacitorStorage.kube.library.v1')!).playlists[0].tracks.map((t:{videoId:string})=>t.videoId));
  expect(saved).toEqual(['lmnopqrstuv','abcdefghijk','wxyzabcdefg']);
  await page.getByRole('button',{name:'Player options',exact:true}).click();
  await page.getByRole('menuitem',{name:"Don't use this song for my taste",exact:true}).click();
  await page.getByRole('button',{name:'Player options',exact:true}).click();
  await page.getByRole('menuitem',{name:"Don't use this artist for my taste",exact:true}).click();
  let taste=await page.evaluate(()=>JSON.parse(localStorage.getItem('CapacitorStorage.kube.library.v1')!));
  expect(taste.tasteExcludedTracks[0].id).toBe('lmnopqrstuv');expect(taste.tasteExcludedArtists[0].key).toBe('artist');
  await page.locator('.account-button').click();await expect(page.getByRole('heading',{name:'Account settings',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Allow song again',exact:true}).click();
  taste=await page.evaluate(()=>JSON.parse(localStorage.getItem('CapacitorStorage.kube.library.v1')!));expect(taste.tasteExcludedTracks).toHaveLength(0);
});

function silentTrack() {
  const wav=Buffer.alloc(44+22050*2*20);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(22050,24);wav.writeUInt32LE(44100,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
  return wav;
}

test('expired proxy URL and broken codec recover on the same instance', async ({ page }) => {
  const track = { videoId: 'abcdefghijk', title: 'Recovered', author: 'Artist', lengthSeconds: 20,
    musicSource: 'youtube-music', musicVerified: true };
  await page.addInitScript(song => localStorage.setItem('CapacitorStorage.kube.library.v1', JSON.stringify({
    version: 1, liked: [song], hidden: [], artists: [], history: [], playlists: [],
    settings: { instance: 'https://music.test', region: 'GB', catalogProxy: '', audioQuality: 'high',
      sidebarExpanded: false, rememberHistory: false, autoplay: false, discovery: .35, volume: .8 },
  })), track);
  const requests: string[] = [];
  await page.route('**/catalog/**', route => route.fulfill({ status: 503 }));
  await page.route('https://music.test/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/v1/videos/')) return route.fulfill({ json: {
      ...track, adaptiveFormats: [
        { itag: '251', type: 'audio/wav', bitrate: 160000, url: '/videoplayback?expired=1' },
        { itag: '140', type: 'audio/wav', bitrate: 128000 },
      ],
    } });
    if (url.pathname === '/videoplayback') {
      requests.push('expired');
      return route.fulfill({ status: 403 });
    }
    if (url.pathname === '/latest_version') {
      expect(url.searchParams.get('local')).toBe('true');
      expect(url.searchParams.get('id')).toBe(track.videoId);
      const itag = url.searchParams.get('itag')!;
      requests.push(itag);
      if (itag === '140') return route.fulfill({ contentType: 'audio/wav', body: silentTrack() });
    }
    return route.fulfill({ status: 404 });
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('navigation', { name: 'Library shortcuts' }).getByRole('button', { name: /Liked songs/ }).click();
  await page.getByRole('button', { name: 'Play liked songs', exact: true }).click();
  await expect(page).toHaveTitle('Kube - [playing Recovered]');
  expect([...new Set(requests)]).toEqual(['expired', '251', '140']);
  await expect(page.locator('.playback-error')).toHaveCount(0);
});
