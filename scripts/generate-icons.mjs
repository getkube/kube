// Deterministic resizing/packaging of the repository's existing brand artwork.
import sharp from 'sharp';
import { mkdir, writeFile, readFile, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const source = await readFile('brand/mark.svg', 'utf8');
const light = source.match(/fill="([^"]+)"/)[1];
const dark = '#ffffff';
// Fixed icons need contrast on both light and dark desktops.
const icon = '#7966bf';
// Rasterize at the output size to avoid color fringes from resizing a PNG.
const png = (color, size) => sharp(Buffer.from(source
  .replace(light, color)
  .replace('width="1024" height="1024"', `width="${size}" height="${size}"`))).png().toBuffer();
await mkdir('build/icons', { recursive: true });
await mkdir('public', { recursive: true });
const original = await png(light, 1024);
const reversed = await png(dark, 1024);
await writeFile('assets/favicons/dark-transparent.png', original);
await writeFile('assets/favicons/dark.png', original);
await writeFile('brand/logo.png', original);
await writeFile('brand/logo-dark.png', reversed);
await writeFile('brand/logo-rounded.png', await png(icon, 1024));
await writeFile('website/assets/logo.png', await png(light, 192));
await writeFile('website/assets/favicon-dark.png', await png(dark, 32));
await writeFile('public/logo.png', await png(light, 192));
await writeFile('public/icon-32.png', await png(light, 32));
await writeFile('public/icon-32-dark.png', await png(dark, 32));
for (const size of [180, 192, 512]) await writeFile('public/icon-' + size + '.png', await png(icon, size));
await sharp(await png(icon, 320)).extend({top:96,bottom:96,left:96,right:96,background:'#00000000'}).png().toFile('public/icon-maskable.png');
await writeFile('build/icons/icon.png', await png(icon, 512));
// ICO directory with PNG frames (supported by current Windows and Electron).
const sizes = [16, 24, 32, 48, 64, 128, 256];
const frames = await Promise.all(sizes.map(size => png(icon, size)));
const header = Buffer.alloc(6 + frames.length * 16);
header.writeUInt16LE(1, 2); header.writeUInt16LE(frames.length, 4);
let offset = header.length;
frames.forEach((frame, i) => { const pos = 6 + i * 16; header[pos] = sizes[i] % 256; header[pos + 1] = sizes[i] % 256; header.writeUInt16LE(1, pos + 4); header.writeUInt16LE(32, pos + 6); header.writeUInt32LE(frame.length, pos + 8); header.writeUInt32LE(offset, pos + 12); offset += frame.length; });
await writeFile('build/icons/icon.ico', Buffer.concat([header, ...frames]));
const icns = [];
for (const [type, size] of [['icp4',16],['icp5',32],['icp6',64],['ic07',128],['ic08',256],['ic09',512],['ic10',1024]]) {
  const data = await png(icon, size), chunk = Buffer.alloc(8); chunk.write(type); chunk.writeUInt32BE(data.length + 8, 4); icns.push(chunk, data);
}
const icnsHeader = Buffer.alloc(8); icnsHeader.write('icns'); icnsHeader.writeUInt32BE(8 + icns.reduce((sum, item) => sum + item.length, 0), 4);
await writeFile('build/icons/icon.icns', Buffer.concat([icnsHeader, ...icns]));
// Adaptive and themed launchers need only the transparent foreground.
const res = 'android/app/src/main/res';
await mkdir(`${res}/drawable-nodpi`, { recursive: true });
await writeFile(`${res}/drawable-nodpi/kube_logo.png`, await png(dark, 384));
for (const [density, scale] of [['mdpi',1],['hdpi',1.5],['xhdpi',2],['xxhdpi',3],['xxxhdpi',4]]) {
  const full = 108 * scale, safe = Math.round(full * 0.43);
  for (const [mode, mark, artwork] of [['', light, original], ['night-', dark, reversed]]) {
    const directory = res + '/mipmap-' + mode + density;
    await mkdir(directory, { recursive: true });
    const legacy = await png(mark, 48 * scale);
    await writeFile(directory + '/ic_launcher.png', legacy);
    await writeFile(directory + '/ic_launcher_round.png', legacy);
    const foreground = await sharp({ create: { width: full, height: full, channels: 4, background: '#00000000' } })
      .composite([{ input: await sharp(artwork).resize(safe).png().toBuffer(), gravity: 'centre' }]).png().toBuffer();
    await writeFile(directory + '/ic_launcher_foreground.png', foreground);
    if (mode) await writeFile(res + '/mipmap-' + density + '/ic_launcher_monochrome.png', foreground);
  }
}
await writeFile(`${res}/values/ic_launcher_background.xml`, `<?xml version="1.0" encoding="utf-8"?><resources><color name="ic_launcher_background">#00000000</color></resources>\n`);
// Keep adaptive icons available even when a night-specific legacy PNG exists.
for (const version of [26, 33]) {
  const xml = `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/ic_launcher_background"/><foreground android:drawable="@mipmap/ic_launcher_foreground"/>${version === 33 ? '<monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>' : ''}</adaptive-icon>\n`;
  for (const mode of ['', 'night-']) {
    const directory = `${res}/mipmap-${mode}anydpi-v${version}`;
    await mkdir(directory, { recursive: true });
    for (const name of ['ic_launcher', 'ic_launcher_round']) await writeFile(`${directory}/${name}.xml`, xml);
  }
}
await mkdir('src-tauri/icons', { recursive: true });
for (const [size, name] of [[32, '32x32'], [128, '128x128'], [256, '128x128@2x']]) {
  await writeFile('src-tauri/icons/' + name + '.png', await png(icon, size));
}
for (const name of ['icon.ico', 'icon.icns']) await copyFile('build/icons/' + name, 'src-tauri/icons/' + name);
console.log('Generated app icons from brand/mark.svg for all app and website branding.');
