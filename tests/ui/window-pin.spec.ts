import { test, expect } from '@playwright/test';

for (const runtime of ['tauri', 'electron']) {
  test(`${runtime} retains Stay on top while resizing into the mini-player`, async ({page}) => {
    await page.addInitScript(runtime => {
      let pinned = false;
      if (runtime === 'tauri') {
        Object.assign(window, {isTauri:true, __TAURI_INTERNALS__:{
          metadata:{currentWindow:{label:'main'}},
          transformCallback:()=>1,
          invoke:async (command:string, args:{value:boolean})=>{
            if (command==='plugin:window|set_always_on_top') pinned=args.value;
            if (command==='plugin:window|is_always_on_top') return pinned;
            if (command==='plugin:window|is_maximized') return false;
          },
        }});
      } else {
        Object.assign(window,{kubeDesktop:{
          isAlwaysOnTop:async()=>pinned,
          setAlwaysOnTop:async(value:boolean)=>pinned=value,
          updateStatus:async()=>({status:'unavailable'}),
          onUpdate:()=>()=>{},
        }});
      }
    },runtime);
    await page.goto('/');
    const pin=page.getByRole('button',{name:'Stay on top'});
    await expect(pin).toHaveAttribute('aria-pressed','false');
    await pin.click();
    await expect(pin).toHaveAttribute('aria-pressed','true');
    for (const colorScheme of ['light','dark'] as const) {
      await page.emulateMedia({colorScheme});
      await page.mouse.move(10,100);
      await expect(pin).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
      await expect(pin.locator('svg')).toHaveCSS('fill',colorScheme==='dark'?'rgb(96, 165, 255)':'rgb(21, 101, 216)');
      await pin.hover();
      await expect(pin).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
      expect(await pin.evaluate(el=>{
        const hover=getComputedStyle(el,'::before');
        return [hover.width,hover.height,hover.borderRadius];
      })).toEqual(['32px','32px','50%']);
    }
    for (const [width,height] of [[561,600],[320,600],[350,600],[390,600],[320,112]]) {
      await page.setViewportSize({width,height});
      if (width<=560 && height===600) {
        const logo=page.locator('.topbar .mobile-brand');
        if (runtime==='tauri' && width<=365) await expect(logo).toBeHidden();
        else await expect(logo).toBeVisible();
      }
      await expect(pin).toBeInViewport({ratio:1});
      await pin.hover();
      await expect(pin).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
      await expect(pin.locator('svg')).toHaveCSS('fill','rgb(96, 165, 255)');
      expect(await page.locator('.topbar').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    }
    await pin.click();
    await expect(pin).toHaveAttribute('aria-pressed','false');
  });
}
