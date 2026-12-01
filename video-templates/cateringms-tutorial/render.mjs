/** Render real product footage with a reusable CateringMS presentation frame. */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { renderLogoMotion } from './logo-motion.mjs';

const configPath = process.argv[2];
if (!configPath) throw new Error('Usage: node render.mjs config.json [--preview]');
const defaults = JSON.parse(readFileSync(new URL('./brand-defaults.json', import.meta.url), 'utf8'));
const episode = JSON.parse(readFileSync(configPath, 'utf8'));
const cfg = { ...defaults, ...episode, colors: { ...defaults.colors, ...episode.colors }, logoMotion: { ...defaults.logoMotion, ...episode.logoMotion } };
const previewOnly = process.argv.includes('--preview');
const work = path.resolve(cfg.work || 'tmp/cateringms-video-work/guided-template');
mkdirSync(work, { recursive: true });
let ff = process.env.FFMPEG_PATH;
if (!ff) {
  const found = spawnSync('python', ['-c', 'import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())'], { encoding: 'utf8' });
  if (found.status !== 0) throw new Error('Set FFMPEG_PATH or install imageio-ffmpeg.');
  ff = found.stdout.trim();
}
function encode(args) {
  const run = spawnSync(ff, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8', maxBuffer: 4e6 });
  if (run.status !== 0) throw new Error(run.stderr || 'FFmpeg failed');
}
const W = 1920, H = 1080, FPS = 25;
const screen = { x: 20, y: 126, w: 1440, h: 900 };
const c = cfg.colors;
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[ch]));
function lines(value, max) {
  const out = []; let current = '';
  for (const word of String(value).split(/\s+/)) {
    if (current && current.length + word.length + 1 > max) { out.push(current); current = ''; }
    current += (current ? ' ' : '') + word;
  }
  if (current) out.push(current);
  return out;
}
const text = (value, x, y, size, color = c.ink, weight = 400, max = 100, leading = 1.26) =>
  `<text x="${x}" y="${y}" fill="#${color}" font-family="Arial, sans-serif" font-size="${size}" font-weight="${weight}">${lines(value, max).map((line, i) => `<tspan x="${x}" dy="${i ? size * leading : 0}">${esc(line)}</tspan>`).join('')}</text>`;
const rect = (x, y, w, h, fill, rx = 0, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${extra}/>`;
const steps = cfg.scenes.filter(s => s.type !== 'card');
const logoCrop = cfg.logoCrop.split(':').map(Number);
const logoRegion = await sharp(cfg.logo).extract({ width: logoCrop[0], height: logoCrop[1], left: logoCrop[2], top: logoCrop[3] }).toBuffer();
const croppedLogo = await sharp(logoRegion).trim({ threshold: 18 }).toBuffer();
const timing = previewOnly ? null : JSON.parse(readFileSync(path.join(work, 'timing.json'), 'utf8'));
const manifest = [];
let offset = 0, stepIndex = 0;
const brandClip = previewOnly ? null : await renderLogoMotion(cfg, work, ff);
if (brandClip) {
  manifest.push({ id: 'logo-intro', start: 0, duration: brandClip.duration, heading: 'CateringMS logo reveal', file: brandClip.file });
  offset = brandClip.duration;
}

for (let i = 0; i < cfg.scenes.length; i++) {
  const scene = cfg.scenes[i];
  const prefix = `${String(i).padStart(2, '0')}-${scene.id}`;
  const overlayPath = path.join(work, `${prefix}-overlay.png`);
  let art = '', logoPosition, logoWidth;
  if (scene.type === 'card' && scene.layout === 'lesson') {
    art += rect(0, 0, W, H, `#${c.panel}`);
    art += `<circle cx="1870" cy="20" r="480" fill="#edf5de"/>`;
    art += rect(104, 48, 360, 106, '#ffffff', 20);
    logoPosition = { left: 129, top: 64 }; logoWidth = 310;
    art += text(scene.kicker || 'LEARN THE WORKFLOW', 510, 111, 23, c.panelAccent, 700, 65);
    art += text(scene.heading, 104, 250, 54, c.brandInk, 700, 57, 1.12);
    art += text(scene.detail, 104, 345, 29, c.panelMuted, 400, 108);
    (scene.lessonPoints || []).slice(0, 3).forEach((point, j) => {
      const x = 104 + j * 580;
      art += rect(x, 420, 550, 470, '#ffffff', 24, `stroke="#${c.panelBorder}" stroke-width="2"`);
      art += rect(x + 28, 448, 58, 58, `#${c.accent}`, 29);
      art += text(String(j + 1).padStart(2, '0'), x + 38, 487, 27, c.brandInk, 700);
      art += text(point.label, x + 28, 558, 32, c.brandInk, 700, 26, 1.16);
      art += text(point.body, x + 28, 650, 29, c.panelMuted, 400, 30, 1.3);
    });
    art += rect(104, 950, 1712, 3, `#${c.panelBorder}`);
    art += text(cfg.chapterLabel || cfg.title, 104, 1004, 24, c.panelAccent, 600, 85);
    art += text('Learn. Act. Check.', 1520, 1004, 24, c.panelMuted, 400);
  } else if (scene.type === 'card') {
    art += rect(0, 0, W, H, `#${c.background}`);
    art += `<circle cx="1830" cy="70" r="650" fill="#0b393a"/><circle cx="1830" cy="70" r="480" fill="none" stroke="#225050" stroke-width="2"/>`;
    art += rect(104, 306, 8, 298, `#${c.accent}`, 4);
    art += text(i === 0 ? 'CATERINGMS  /  PRODUCT GUIDE' : 'YOU HAVE THE NEXT STEPS', 152, 325, 23, c.accent, 700);
    art += text(scene.heading, 152, 427, 76, c.ink, 700, 34, 1.14);
    art += text(scene.detail, 156, 595, 32, 'c9dcda', 400, 66);
    art += rect(152, 92, 360, 106, '#ffffff', 20);
    logoPosition = { left: 177, top: 108 }; logoWidth = 310;
    const labels = i === 0 ? cfg.openingSteps || steps.slice(0, 3).map((s, j) => `${String(j + 1).padStart(2, '0')}  ${s.heading}`) : cfg.closingSteps || steps.slice(-3).map(s => s.heading);
    labels.forEach((label, j) => {
      art += rect(152 + 532 * j, 804, 490, 94, '#123c3d', 16);
      art += rect(177 + 532 * j, 843, 10, 10, `#${c.accent}`, 5);
      art += text(label, 204 + 532 * j, 861, 26, c.ink, 600);
    });
    art += text('Always in the loop.', 152, 1005, 23, '9abbb8');
  } else {
    stepIndex++;
    art += rect(40, 30, 310, 88, '#ffffff', 16);
    logoPosition = { left: 62, top: 44 }; logoWidth = 266;
    art += text(cfg.section || 'PRODUCT GUIDE', 390, 66, 19, c.accent, 700);
    art += text(cfg.subtitle, 390, 105, 31, c.ink, 600);
    art += text(`${String(stepIndex).padStart(2, '0')} / ${String(cfg.totalSteps || steps.length).padStart(2, '0')}`, 1722, 88, 28, 'bed4d1');
    art += rect(screen.x - 2, screen.y - 2, screen.w + 4, screen.h + 4, 'none', 2, 'stroke="#5c8079" stroke-width="2"');
    art += rect(1480, 126, 400, 900, `#${c.panel}`, 24);
    art += rect(1510, 148, 210, 5, `#${c.accent}`, 2);
    art += rect(1732, 148, 58, 5, `#${c.brandYellow}`, 2);
    art += rect(1802, 148, 48, 5, `#${c.brandOrange}`, 2);
    art += rect(1510, 176, 62, 62, `#${c.accent}`, 31);
    art += text(String(stepIndex).padStart(2, '0'), 1522, 218, 29, c.brandInk, 700);
    art += text('FOLLOW ALONG', 1590, 215, 20, c.panelMuted, 700);
    art += text(scene.heading, 1510, 300, 40, c.panelInk, 700, 15, 1.17);
    art += rect(1510, 470, 340, 2, `#${c.panelBorder}`);
    art += text('WHERE TO GO', 1510, 515, 18, c.panelAccent, 700);
    scene.route.split('/').map(s => s.trim()).forEach((part, j) => {
      art += text(`${j ? '\u203a  ' : ''}${part}`, 1510, 558 + j * 37, 24, c.panelInk, 600, 22);
    });
    art += rect(1510, 700, 340, 250, `#${c.callout}`, 16);
    art += text('YOUR NEXT ACTION', 1532, 740, 17, c.calloutLabel, 700);
    art += text(scene.hint, 1532, 782, 25, c.panelInk, 400, 21, 1.25);
    art += rect(40, 1068, 1840, 4, '#28504c', 2);
    art += rect(40, 1068, Math.max(5, 1840 * stepIndex / (cfg.totalSteps || steps.length)), 4, `#${c.accent}`, 2);
    art += text(cfg.workflow || cfg.title, 40, 1054, 16, 'b5cfca', 700);
    art += text(cfg.tenantLabel || '', 1550, 1054, 17, 'a4c2bd');
    if (scene.focus && cfg.highlightMode !== 'none') {
      const scale = screen.w / 1440;
      const [fx, fy, fw, fh] = scene.focus.map(n => n * scale);
      const x = screen.x + fx, y = screen.y + fy;
      art += `<path d="M${screen.x},${screen.y}h${screen.w}v${screen.h}h-${screen.w}z M${x},${y}v${fh}h${fw}v-${fh}h-${fw}z" fill="#01191d" fill-opacity="0.16" fill-rule="evenodd"/>`;
      art += rect(x - 4, y - 4, fw + 8, fh + 8, 'none', 8, `stroke="#${c.brandYellow}" stroke-opacity="0.16" stroke-width="8"`);
      art += rect(x - 1, y - 1, fw + 2, fh + 2, 'none', 6, `stroke="#${c.brandYellow}" stroke-width="3"`);
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080">${art}</svg>`;
  const logo = await sharp(croppedLogo).resize({ width: logoWidth, height: 72, fit: 'inside' }).png().toBuffer();
  await sharp(Buffer.from(svg)).composite([{ input: logo, ...logoPosition }]).png().toFile(overlayPath);
  if (previewOnly) {
    if (scene.source) {
      const sample = path.join(work, `${prefix}-source.png`);
      encode(['-i', scene.source, '-vf', `trim=start=${scene.previewAt ?? scene.start},setpts=PTS-STARTPTS`, '-frames:v', '1', sample]);
      const resized = await sharp(sample).resize(screen.w, screen.h).toBuffer();
      await sharp({ create: { width: W, height: H, channels: 4, background: `#${c.background}` } }).composite([{ input: resized, left: screen.x, top: screen.y }, { input: overlayPath }]).png().toFile(path.join(work, `${prefix}-preview.png`));
    } else copyFileSync(overlayPath, path.join(work, `${prefix}-preview.png`));
    console.log('PREVIEW', scene.id);
    continue;
  }
  const voice = timing[i];
  if (!voice || voice.id !== scene.id || (voice.narration && voice.narration !== scene.narration)) throw new Error(`Regenerate narration for ${scene.id}`);
  for (const key of ['voice', 'rate', 'pitch', 'volume']) {
    if (voice[key] !== cfg[key]) throw new Error(`Regenerate narration: ${key} changed for ${scene.id}`);
  }
  const duration = Math.ceil(Math.max(voice.duration, scene.durationSeconds || 0) * FPS) / FPS;
  const target = path.join(work, `${prefix}.mp4`);
  if (scene.reuseRenderedFile && Math.abs(scene.reuseRenderedDuration - duration) < 0.001) {
    copyFileSync(scene.reuseRenderedFile, target);
    manifest.push({ id: scene.id, start: offset, duration, heading: scene.heading, file: target });
    offset += duration;
    console.log('REUSED_VERIFIED_CLIP', scene.id, `${duration.toFixed(2)}s`);
    continue;
  }
  const input = scene.type === 'card' ? ['-loop', '1', '-framerate', String(FPS), '-i', overlayPath] : ['-i', scene.source, '-loop', '1', '-framerate', String(FPS), '-i', overlayPath];
  const audioIndex = scene.type === 'card' ? 1 : 2;
  const filters = scene.type === 'card' ? [`[0:v]fps=${FPS},format=yuv420p[base]`] : [
    `[0:v]trim=start=${scene.start}:duration=${scene.end - scene.start},setpts=(PTS-STARTPTS)/${scene.playbackRate || 1},scale=${screen.w}:${screen.h},fps=${FPS},tpad=stop_mode=clone:stop_duration=${duration}[screen]`,
    `color=c=0x${c.background}:s=${W}x${H}:r=${FPS}:d=${duration}[back]`,
    `[back][screen]overlay=x=${screen.x}:y=${screen.y}:shortest=1[footage]`,
    '[footage][1:v]overlay=shortest=1[base]'
  ];
  filters.push(`[base]fade=t=in:d=0.16,fade=t=out:st=${duration - 0.16}:d=0.16,format=yuv420p[v]`);
  filters.push(`[${audioIndex}:a]aresample=48000,apad,atrim=0:${duration},alimiter=limit=0.95[a]`);
  encode([...input, '-i', voice.audio, '-filter_complex', filters.join(';'), '-map', '[v]', '-map', '[a]', '-t', String(duration), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-threads', '4', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', target]);
  manifest.push({ id: scene.id, start: offset, duration, heading: scene.heading, file: target });
  offset += duration;
  console.log('RENDERED', scene.id, `${duration.toFixed(2)}s`);
}

if (!previewOnly) {
  if (brandClip) {
    manifest.push({ id: 'logo-outro', start: offset, duration: brandClip.duration, heading: 'CateringMS logo reveal', file: brandClip.file });
    offset += brandClip.duration;
  }
  const list = path.join(work, 'concat.txt');
  writeFileSync(list, manifest.map(s => `file '${s.file.replaceAll('\\', '/').replaceAll("'", "'\\''")}'`).join('\n'));
  const staged = path.join(work, 'finished.mp4');
  encode(['-f', 'concat', '-safe', '0', '-i', list, '-c:v', 'copy', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=7', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-movflags', '+faststart', staged]);
  mkdirSync(path.dirname(path.resolve(cfg.output)), { recursive: true });
  const delivering = `${cfg.output}.partial.mp4`;
  copyFileSync(staged, delivering);
  renameSync(delivering, cfg.output);
  if (brandClip && cfg.logoMotion.output) {
    mkdirSync(path.dirname(path.resolve(cfg.logoMotion.output)), { recursive: true });
    copyFileSync(brandClip.file, cfg.logoMotion.output);
  }
  writeFileSync(path.join(work, 'render-manifest.json'), JSON.stringify({ output: cfg.output, width: W, height: H, fps: FPS, duration: offset, voice: cfg.voice, colors: cfg.colors, finalStateVerified: cfg.finalStateVerified, scenes: manifest }, null, 2));
  console.log('VIDEO_READY', cfg.output, `${offset.toFixed(2)}s`);
}
