import {test,expect} from '@playwright/test';
test('Quick Dial context actions, touch hold and explicit playback setting',async({page})=>{
  await page.addInitScript(()=>{
    const liked=Array.from({length:12},(_,i)=>({videoId:String(i).padStart(11,'a'),title:'Song '+i,explicit:i===0,author:'Artist',authorId:'artist',musicSource:'youtube-music',musicVerified:true,lengthSeconds:200,videoThumbnails:[]}));
    localStorage.setItem('CapacitorStorage.kube.library.v1',JSON.stringify({version:1,liked,hidden:[],artists:[],history:[],playlists:[],settings:{instance:'https://music.test',region:'GB',rememberHistory:true,autoplay:false,discovery:.35,volume:.8}}));
  });
  await page.route('https://**',r=>r.abort());
  await page.route('**/catalog/**',r=>r.abort());
  await page.goto('/');
  const cards=page.locator('.quick-dial-card');
  await expect(cards).toHaveCount(9);
  await page.screenshot({path:'test-results/dial-wide.png'});
  const title=await cards.first().getAttribute('aria-label');
  await cards.first().click({button:'right'});
  await expect(page.getByRole('menuitem',{name:'Play next'})).toBeVisible();
  await page.getByRole('menuitem',{name:'Hide for today'}).click();
  await expect(page.getByRole('button',{name:title!,exact:true})).toHaveCount(0);
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  await nav.getByRole('button',{name:'Settings',exact:true}).click();
  await page.getByRole('checkbox',{name:/Allow explicit/}).uncheck();
  await nav.getByRole('button',{name:'Liked songs',exact:true}).click();
  await expect(page.locator('.track-title .explicit-badge')).toBeVisible();
  await page.getByRole('button',{name:'Play Song 0',exact:true}).click();
  await expect(page.getByText('Explicit playback is off in Settings.')).toBeVisible();
  await nav.getByRole('button',{name:'Listen now',exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  await expect(cards).toHaveCount(9);
  await page.screenshot({path:'test-results/dial-mobile.png'});
  await cards.first().dispatchEvent('pointerdown',{pointerType:'touch',isPrimary:true});
  await expect(page.getByRole('menuitem',{name:'Hide for a week'})).toBeVisible();
  await page.screenshot({path:'test-results/dial-menu.png'});
  for(const width of [390,320]){
    await page.setViewportSize({width,height:740});
    const boxes=await page.locator('.song-shortcuts button').evaluateAll(buttons=>buttons.map(b=>b.getBoundingClientRect().toJSON()));
    expect(boxes.length).toBe(3);
    expect(new Set(boxes.map(b=>b.y)).size).toBe(1);
    expect(boxes.every(b=>b.height>=88&&b.x>=0&&b.right<=width)).toBe(true);
  }
  await page.screenshot({path:'test-results/dial-small.png'});
  await page.getByRole('menuitem',{name:'Hide for a week'}).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.getByRole('navigation',{name:'Library shortcuts'}).getByRole('button',{name:/Liked songs/}).click();
  const row=page.locator('.track-row').first();
  await row.hover();
  const inset=await row.evaluate(el=>el.querySelector('.cover')!.getBoundingClientRect().left-el.getBoundingClientRect().left);
  expect(inset).toBeGreaterThanOrEqual(8);
  await row.screenshot({path:'test-results/track-padding.png'});
});
