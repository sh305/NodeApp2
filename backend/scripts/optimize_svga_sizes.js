const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const protobuf = require(path.join(__dirname, '..', 'node_modules', 'protobufjs'));
const ffmpeg = require(path.join(__dirname, '..', 'node_modules', '@ffmpeg-installer', 'ffmpeg')).path;

const giftsDir = path.join(__dirname, '..', 'uploads', 'gifts');
const protoPath = path.join(__dirname, '..', 'proto', 'svga.proto');
const tempRoot = 'E:\\temp_svga_opt';

async function optimizeSvgas() {
  const root = await protobuf.load(protoPath);
  const MovieEntity = root.lookupType('com.opensource.svga.MovieEntity');

  const files = fs.readdirSync(giftsDir)
    .filter((f) => f.endsWith('.svga'))
    .map((f) => ({ name: f, fullPath: path.join(giftsDir, f), size: fs.statSync(path.join(giftsDir, f)).size }))
    .filter((f) => f.size > 2.5 * 1024 * 1024) // > 2.5 MB
    .sort((a, b) => b.size - a.size);

  console.log(`Found ${files.length} SVGA files > 2.5 MB to optimize`);
  if (!fs.existsSync(tempRoot)) fs.mkdirSync(tempRoot, { recursive: true });

  let totalSaved = 0;
  for (let idx = 0; idx < files.length; idx++) {
    const file = files[idx];
    const workDir = path.join(tempRoot, `job_${idx}`);
    fs.mkdirSync(workDir, { recursive: true });
    try {
      const origBuf = fs.readFileSync(file.fullPath);
      const dec = MovieEntity.decode(zlib.inflateSync(origBuf));
      const keys = Object.keys(dec.images || {});
      if (keys.length === 0) {
        fs.rmSync(workDir, { recursive: true, force: true });
        continue;
      }

      // Write sequential frames img_0, img_1, ...
      const keyMap = {};
      keys.forEach((k, i) => {
        const padded = String(i).padStart(4, '0');
        keyMap[i] = k;
        fs.writeFileSync(path.join(workDir, `in_${padded}.png`), Buffer.from(dec.images[k]));
      });

      const fps = dec.params?.fps || 12;
      const inPattern = path.join(workDir, 'in_%04d.png');
      const palPath = path.join(workDir, 'palette.png');
      const outPattern = path.join(workDir, 'out_%04d.png');

      // Generate shared RGBA palette preserving transparency, scaled cleanly to 240px width
      execFileSync(ffmpeg, [
        '-y', '-start_number', '0', '-i', inPattern,
        '-vf', 'scale=240:-1,palettegen=max_colors=256:reserve_transparent=1:stats_mode=diff',
        palPath
      ], { stdio: 'pipe' });

      execFileSync(ffmpeg, [
        '-y', '-start_number', '0', '-i', inPattern, '-i', palPath,
        '-lavfi', 'scale=240:-1[x];[x][1:v]paletteuse=alpha_threshold=128:dither=bayer:bayer_scale=3',
        '-start_number', '0', outPattern
      ], { stdio: 'pipe' });

      // Read optimized PNGs back
      const firstOut = fs.readFileSync(path.join(workDir, 'out_0000.png'));
      const newWidth = firstOut.readUInt32BE(16);
      const newHeight = firstOut.readUInt32BE(20);

      const newImages = {};
      keys.forEach((k, i) => {
        const padded = String(i).padStart(4, '0');
        newImages[k] = fs.readFileSync(path.join(workDir, `out_${padded}.png`));
      });

      const origW = dec.params?.viewBoxWidth || newWidth;
      const scaleRatio = origW > 0 ? newWidth / origW : 1;

      const newSprites = (dec.sprites || []).map((sp) => ({
        imageKey: sp.imageKey,
        matteKey: sp.matteKey || undefined,
        frames: (sp.frames || []).map((fr) => ({
          alpha: fr.alpha,
          layout: fr.layout
            ? {
                x: (fr.layout.x || 0) * scaleRatio,
                y: (fr.layout.y || 0) * scaleRatio,
                width: (fr.layout.width || origW) * scaleRatio,
                height: (fr.layout.height || newHeight) * scaleRatio,
              }
            : { x: 0, y: 0, width: newWidth, height: newHeight },
          transform: fr.transform
            ? {
                a: fr.transform.a ?? 1,
                b: fr.transform.b ?? 0,
                c: fr.transform.c ?? 0,
                d: fr.transform.d ?? 1,
                tx: (fr.transform.tx || 0) * scaleRatio,
                ty: (fr.transform.ty || 0) * scaleRatio,
              }
            : (fr.alpha > 0 ? { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 } : undefined),
        })),
      }));

      const movie = MovieEntity.create({
        version: dec.version || '2.0.0',
        params: {
          viewBoxWidth: newWidth,
          viewBoxHeight: newHeight,
          fps,
          frames: dec.params?.frames || keys.length,
        },
        images: newImages,
        sprites: newSprites,
      });

      const encoded = MovieEntity.encode(movie).finish();
      const compressed = zlib.deflateSync(encoded, { level: 9 });

      if (compressed.length < origBuf.length) {
        fs.writeFileSync(file.fullPath, compressed);
        const saved = origBuf.length - compressed.length;
        totalSaved += saved;
        console.log(`[${idx + 1}/${files.length}] ${file.name}: ${(origBuf.length / 1048576).toFixed(2)} MB -> ${(compressed.length / 1048576).toFixed(2)} MB`);
      } else {
        console.log(`[${idx + 1}/${files.length}] ${file.name}: skipped (already smaller)`);
      }
    } catch (err) {
      console.error(`[${idx + 1}/${files.length}] Error on ${file.name}:`, err.message);
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  }

  fs.rmSync(tempRoot, { recursive: true, force: true });
  console.log(`\nDONE! Total saved: ${(totalSaved / 1048576).toFixed(2)} MB`);
}

optimizeSvgas();
