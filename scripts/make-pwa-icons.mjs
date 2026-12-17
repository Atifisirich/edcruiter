// Generates PWA/TWA icons into public/icons. Run: node scripts/make-pwa-icons.mjs
import sharp from "sharp";
const mark = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
<rect width="512" height="512" fill="#4f46e5"/>
<g transform="translate(256 256) scale(${pad}) translate(-256 -256)">
<text x="256" y="330" text-anchor="middle" font-family="Segoe UI, Arial, Helvetica, sans-serif" font-size="260" font-weight="800" fill="#ffffff">Ed</text>
<circle cx="392" cy="318" r="22" fill="#a5b4fc"/></g></svg>`;
const out = "public/icons";
for (const s of [192, 512]) await sharp(Buffer.from(mark(1))).resize(s, s).png().toFile(`${out}/icon-${s}.png`);
await sharp(Buffer.from(mark(0.72))).resize(512, 512).png().toFile(`${out}/maskable-512.png`);
await sharp(Buffer.from(mark(0.72))).resize(192, 192).png().toFile(`${out}/maskable-192.png`);
await sharp(Buffer.from(mark(1))).resize(180, 180).png().toFile(`${out}/apple-touch-icon.png`);
console.log("done");
