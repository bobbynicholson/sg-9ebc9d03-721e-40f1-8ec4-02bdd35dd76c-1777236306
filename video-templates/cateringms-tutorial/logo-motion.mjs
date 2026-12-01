/** Reusable logo reveal, animated from the original CateringMS PNG artwork. */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import sharp from 'sharp';

const clamp = n => Math.min(1, Math.max(0, n));
const ease = n => 1 - (1 - clamp(n)) ** 3;
const smooth = n => { n = clamp(n); return n * n * (3 - 2 * n); };
const num = n => Number(n.toFixed(4));

function makeSound(file, duration) {
  const sampleRate = 48000, count = Math.round(duration * sampleRate);
  const pcm = Buffer.alloc(count * 4); let seed = 17, low = 0;
  for (let i = 0; i < count; i++) {
    const t = i / sampleRate;
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    const noise = (seed >>> 0) / 2147483648 - 1;
    low += .10 * (noise - low);
    const air = low * .13 * Math.sin(Math.PI * clamp((t - .12) / 1.25)) ** 2;
    const n = t - 1.12;
    const envelope = n < 0 ? 0 : Math.min(1, n / .045) * Math.exp(-2.8 * n);
    const chord = envelope * (.070 * Math.sin(2 * Math.PI * 523.25 * n) + .032 * Math.sin(2 * Math.PI * 783.99 * n) + .022 * Math.sin(2 * Math.PI * 1046.5 * n));
    const sample = Math.max(-32767, Math.min(32767, Math.round((air + chord) * 32767)));
    pcm.writeInt16LE(sample, i * 4); pcm.writeInt16LE(sample, i * 4 + 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF'); header.writeUInt32LE(pcm.length + 36, 4); header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(2, 22);
  header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * 4, 28);
  header.writeUInt16LE(4, 32); header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
  writeFileSync(file, Buffer.concat([header, pcm]));
}

export async function renderLogoMotion(cfg, work, ff) {
  const settings = cfg.logoMotion;
  if (!settings?.enabled) return null;
  const dir = path.join(work, 'logo-motion'); mkdirSync(dir, { recursive: true });
  const duration = settings.duration || 4, fps = 25;
  const file = path.join(dir, 'cateringms-logo-reveal.mp4');
  const cacheFile = path.join(dir, 'asset.json');
  const source = readFileSync(cfg.logo);
  const signature = createHash('sha256').update(source).update(JSON.stringify({ settings, colors: cfg.colors, crop: cfg.logoCrop, version: 1 })).digest('hex');
  if (existsSync(file) && existsSync(cacheFile)) {
    const saved = JSON.parse(readFileSync(cacheFile, 'utf8'));
    if (saved.signature === signature) { console.log('LOGO_REUSED', file); return { file, duration, signature }; }
  }
  const [width, height, left, top] = cfg.logoCrop.split(':').map(Number);
  const crop = await sharp(source).extract({ left, top, width, height }).png().toBuffer();
  const full = await sharp(crop).trim({ threshold: 18 }).png().toBuffer({ resolveWithObject: true });
  const split = settings.symbolWidth || 360;
  const icon = await sharp(full.data).extract({ left: 0, top: 0, width: split, height: full.info.height }).png().toBuffer();
  const word = await sharp(full.data).extract({ left: split, top: 0, width: full.info.width - split, height: full.info.height }).png().toBuffer();
  const iconURI = `data:image/png;base64,${icon.toString('base64')}`;
  const wordURI = `data:image/png;base64,${word.toString('base64')}`;
  const finalWidth = settings.width || 1120, scale = finalWidth / full.info.width;
  const finalHeight = full.info.height * scale;
  const x = (1920 - finalWidth) / 2, y = (1080 - finalHeight) / 2;
  const iw = split * scale, ww = finalWidth - iw;
  const c = cfg.colors;
  const frames = Math.round(duration * fps);

  async function frame(i) {
    const t = i / fps;
    const appear = smooth((t - .08) / .42);
    const settle = ease((t - .64) / .95);
    const centerX = 960 + (x + iw / 2 - 960) * settle;
    const zoom = .72 + .28 * ease((t - .08) / .85);
    const rotation = -110 * (1 - ease((t - .08) / 1.03));
    const reveal = ease((t - .96) / .88);
    const slide = 72 * (1 - reveal);
    const halo = .22 + .10 * Math.sin(t * 1.6);
    const orbit = .55 * (1 - smooth((t - .68) / .78));
    const stroke = 160 + 80 * ease(t / 1.2);
    const ribbon = ease((t - 1.65) / .65);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1920" height="1080">
      <defs>
        <radialGradient id="green"><stop stop-color="#${c.accent}" stop-opacity="${num(halo)}"/><stop offset="1" stop-color="#${c.accent}" stop-opacity="0"/></radialGradient>
        <radialGradient id="yellow"><stop stop-color="#${c.brandYellow}" stop-opacity=".17"/><stop offset="1" stop-color="#${c.brandYellow}" stop-opacity="0"/></radialGradient>
        <radialGradient id="orange"><stop stop-color="#${c.brandOrange}" stop-opacity=".12"/><stop offset="1" stop-color="#${c.brandOrange}" stop-opacity="0"/></radialGradient>
        <clipPath id="word"><rect x="${x + iw - 1}" y="${y - 4}" width="${ww + 90}" height="${finalHeight + 8}"/></clipPath>
      </defs>
      <rect width="1920" height="1080" fill="#${c.panel}"/>
      <ellipse cx="${610 - 55 * Math.cos(t)}" cy="535" rx="575" ry="465" fill="url(#green)"/>
      <ellipse cx="${1150 + 70 * Math.sin(t * .7)}" cy="410" rx="620" ry="480" fill="url(#yellow)"/>
      <ellipse cx="${1350 + 40 * Math.sin(t)}" cy="710" rx="550" ry="400" fill="url(#orange)"/>
      <g opacity="${num(orbit)}" fill="none" stroke-width="3" stroke-linecap="round" transform="rotate(${num(t * 80)} 960 540)">
        <circle cx="960" cy="540" r="${num(stroke)}" stroke="#${c.accent}" stroke-dasharray="180 1300"/>
        <circle cx="960" cy="540" r="${num(stroke + 14)}" stroke="#${c.brandYellow}" stroke-dasharray="110 1500" transform="rotate(135 960 540)"/>
        <circle cx="960" cy="540" r="${num(stroke + 28)}" stroke="#${c.brandOrange}" stroke-dasharray="130 1700" transform="rotate(252 960 540)"/>
      </g>
      <g opacity="${num(appear)}" transform="translate(${num(centerX)} 540) rotate(${num(rotation)}) scale(${num(zoom)}) translate(${-iw / 2} ${-finalHeight / 2})">
        <image xlink:href="${iconURI}" width="${iw}" height="${finalHeight}"/>
      </g>
      <g clip-path="url(#word)" opacity="${num(reveal)}"><image xlink:href="${wordURI}" x="${num(x + iw + slide)}" y="${y}" width="${ww}" height="${finalHeight}"/></g>
      <g opacity="${num(ribbon)}" transform="translate(960 760) scale(${num(ribbon)} 1)">
        <rect x="-98" width="100" height="5" rx="2.5" fill="#${c.accent}"/>
        <rect x="10" width="45" height="5" rx="2.5" fill="#${c.brandYellow}"/>
        <rect x="63" width="35" height="5" rx="2.5" fill="#${c.brandOrange}"/>
      </g>
    </svg>`;
    await sharp(Buffer.from(svg)).png().toFile(path.join(dir, `frame-${String(i).padStart(4, '0')}.png`));
  }
  for (let i = 0; i < frames; i += 4) {
    await Promise.all(Array.from({ length: Math.min(4, frames - i) }, (_, n) => frame(i + n)));
  }
  const sound = path.join(dir, 'brand-sound.wav'); makeSound(sound, duration);
  const result = spawnSync(ff, ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(fps), '-i', path.join(dir, 'frame-%04d.png'), '-i', sound, '-t', String(duration), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-threads', '4', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', file], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || 'Logo encoding failed');
  writeFileSync(cacheFile, JSON.stringify({ signature, duration, file, source: cfg.logo, originalArtwork: true, audio: 'Original synthesized air and soft chime' }, null, 2));
  console.log('LOGO_RENDERED', file);
  return { file, duration, signature };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const defaults = JSON.parse(readFileSync(new URL('./brand-defaults.json', import.meta.url), 'utf8'));
  const found = spawnSync('python', ['-c', 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())'], { encoding: 'utf8' });
  const result = await renderLogoMotion(defaults, path.resolve('tmp/cateringms-video-work/guided-template'), process.env.FFMPEG_PATH || found.stdout.trim());
  console.log('LOGO_READY', result.file);
}
