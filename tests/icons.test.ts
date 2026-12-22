import {test,expect} from 'vitest';
import sharp from 'sharp';

test('light, dark and fixed icons have a single ink color and transparent negative space',async()=>{
  for(const [file,ink] of [
    ['public/logo.png','1c1d18'], ['brand/logo-dark.png','ffffff'],
    ['src-tauri/icons/128x128.png','7966bf'], ['public/icon-512.png','7966bf'],
    ['android/app/src/main/res/mipmap-night-xxxhdpi/ic_launcher.png','ffffff'],
    ['android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png','1c1d18'],
  ]){
    const data=await sharp(file).ensureAlpha().raw().toBuffer();
    const colors=new Set<string>();
    let transparent=0;
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]===0) transparent++;
      if(data[i+3]===255) colors.add(data.toString('hex',i,i+3));
    }
    expect(transparent/(data.length/4),file).toBeGreaterThan(.4);
    expect([...colors],file).toEqual([ink]);
  }
});

test('Android adaptive artwork preserves the complete transparent logo',async()=>{
  const foreground='android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png';
  // Keep the 108dp foreground and its centered 46.5dp artwork inside the
  // adaptive icon safe area; no color extraction or trimming may alter it.
  const expected=await sharp('assets/favicons/dark-transparent.png').resize(186,186).ensureAlpha().raw().toBuffer();
  const actual=await sharp(foreground).extract({left:123,top:123,width:186,height:186}).ensureAlpha().raw().toBuffer();
  let alphaDifference=0,colorDifference=0;
  for(let i=0;i<expected.length;i+=4){
    alphaDifference=Math.max(alphaDifference,Math.abs(actual[i+3]-expected[i+3]));
    // Compositing rounds visible RGB by up to one level. Fully transparent
    // RGB is immaterial; its alpha must still match the source exactly.
    if(expected[i+3]>0)for(let c=0;c<3;c++)colorDifference=Math.max(colorDifference,Math.abs(actual[i+c]-expected[i+c]));
  }
  expect(alphaDifference).toBe(0);
  expect(colorDifference).toBeLessThanOrEqual(1);
});
