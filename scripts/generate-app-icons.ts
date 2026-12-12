import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Generates every app-icon variant from the untouched originals in
 * `src/assets/icons/` (2048x2048). Originals are read-only inputs: this
 * script only writes to `src/assets/icons/optimized/`, the Android
 * `mipmap-*` resources and the iOS `AppIcon.appiconset`.
 *
 * Requires ImageMagick (`magick`) on PATH. Run: `bun run icons:app`
 * (`bun run icons:app:check` only validates the generated files).
 *
 * Loss policy: every variant is downscaled in ONE step from the 2048px
 * source (Lanczos) and encoded as lossless PNG (compression level 9,
 * metadata stripped). No JPEG re-encoding, no palette quantization.
 * iOS icons are opaque RGB PNGs (Apple rejects alpha); Android adaptive
 * layers keep alpha.
 */

const root = join(import.meta.dir, '..')
const SRC = join(root, 'src/assets/icons')
const OPT = join(SRC, 'optimized')
const ANDROID_RES = join(root, 'android/app/src/main/res')
const IOS_XCASSETS = join(root, 'ios/NitroUI/Assets.xcassets')
const ICONSET = join(IOS_XCASSETS, 'AppIcon.appiconset')
const checkOnly = process.argv.includes('--check')

const CANVAS = 2048 // source artwork size in px
const ADAPTIVE_DP = 108 // Android adaptive-icon canvas
const SAFE_DIAMETER_DP = 72 // target diameter for the core artwork (safe zone is 66dp)
const LEGACY_DP = 48 // pre-adaptive launcher icon size
const DENSITIES = [
  ['mdpi', 1],
  ['hdpi', 1.5],
  ['xhdpi', 2],
  ['xxhdpi', 3],
  ['xxxhdpi', 4],
] as const

const backgroundJpeg = join(SRC, 'background.jpeg')
const foregroundPng = join(SRC, 'foreground.png')
const monochromePng = join(SRC, 'monochrome.png')

function magick(args: string[]): void {
  execFileSync('magick', args, { stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 })
}

function magickOut(args: string[]): string {
  return execFileSync('magick', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }).trim()
}

function identify(file: string): { size: number; alpha: string; type: string } {
  const out = magickOut([file, '-format', '%w %h %A %[type]', 'info:'])
  const [w, h, alpha, ...type] = out.split(' ')
  if (w !== h) throw new Error(`${file}: expected square, got ${w}x${h}`)
  return { size: Number(w), alpha, type: type.join(' ') }
}

/** Bounding box (at source scale) of pixels with alpha above `threshold`%. */
function alphaBBox(
  file: string,
  threshold: string,
): { w: number; h: number; x: number; y: number } {
  const out = magickOut([
    file,
    '-alpha',
    'extract',
    '-threshold',
    threshold,
    '-trim',
    '-format',
    '%wx%h+%X+%Y',
    'info:',
  ])
  const match = out.match(/^(\d+)x(\d+)\+([+-]?\d+)\+([+-]?\d+)$/)
  if (!match) throw new Error(`${file}: cannot parse alpha bbox "${out}"`)
  const [, w, h, x, y] = match
  return { w: Number(w), h: Number(h), x: Number(x), y: Number(y) }
}

/**
 * Farthest alpha>25% pixel from (cx, cy), measured on a 512px downscale
 * and reported back at full 2048px scale.
 */
function maxAlphaRadius(file: string, cx: number, cy: number): number {
  const small = 512
  const scale = CANVAS / small
  const txt = magickOut([file, '-alpha', 'extract', '-resize', `${small}x${small}`, 'txt:-'])
  let max = 0
  for (const line of txt.split('\n')) {
    const match = line.match(/^(\d+),(\d+): \((\d+),/)
    if (!match) continue
    const [, xs, ys, gray] = match
    if (Number(gray) < 64) continue
    const dx = (Number(xs) + 0.5) * scale - cx
    const dy = (Number(ys) + 0.5) * scale - cy
    max = Math.max(max, Math.hypot(dx, dy))
  }
  return max
}

type PngOptions = { opaque?: boolean; grayscale?: boolean }

function writePng(input: string, output: string, size: number, options: PngOptions = {}): void {
  mkdirSync(join(output, '..'), { recursive: true })
  magick([
    input,
    '-resize',
    `${size}x${size}`,
    ...(options.grayscale ? ['-colorspace', 'Gray'] : []),
    ...(options.opaque ? ['-alpha', 'off'] : []),
    '-strip',
    '-define',
    'png:compression-level=9',
    output,
  ])
}

/**
 * Builds an Android adaptive layer on a 2048px (108dp) transparent canvas.
 * The core artwork is scaled so its farthest solid pixel fits the safe
 * diameter, centered on its alpha bbox center. The praying-hands forearms
 * bleed off the bottom edge in the artwork; to avoid a sliced wrist
 * mid-canvas after scaling, the final row is edge-replicated downward
 * before scaling so they still bleed off the adaptive edge.
 */
function buildAdaptiveLayer(
  source: string,
  output: string,
  tmp: string,
  scale: number,
  centerX: number,
  centerY: number,
): void {
  const stripHeight = 1 // replicate only the last row: replaying a strip
  const extHeight = 768 // would snap the diagonal forearms back inward
  const strip = join(tmp, 'strip.png')
  const stripExt = join(tmp, 'strip-ext.png')
  const extended = join(tmp, 'extended.png')
  const scaled = join(tmp, 'scaled.png')
  magick([source, '-crop', `${CANVAS}x${stripHeight}+0+${CANVAS - stripHeight}`, '+repage', strip])
  magick([strip, '-resize', `${CANVAS}x${extHeight}!`, stripExt])
  magick([source, stripExt, '-append', extended])
  const scaledW = Math.round(CANVAS * scale)
  const scaledH = Math.round((CANVAS + extHeight) * scale)
  magick([extended, '-resize', `${scaledW}x${scaledH}!`, scaled])
  const offsetX = Math.round(CANVAS / 2 - centerX * scale)
  const offsetY = Math.round(CANVAS / 2 - centerY * scale)
  magick([
    '-size',
    `${CANVAS}x${CANVAS}`,
    'xc:none',
    scaled,
    '-geometry',
    `+${offsetX}+${offsetY}`,
    '-composite',
    output,
  ])
}

const ADAPTIVE_XML = `<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@mipmap/ic_launcher_background" />
  <foreground android:drawable="@mipmap/ic_launcher_foreground" />
  <monochrome android:drawable="@mipmap/ic_launcher_monochrome" />
</adaptive-icon>
`

const APPICONSET_CONTENTS = {
  images: [
    { filename: 'AppIcon-1024.png', idiom: 'iphone', scale: '1x', size: '1024x1024' },
    {
      appearances: [{ appearance: 'luminosity', value: 'dark' }],
      filename: 'AppIcon-1024.png',
      idiom: 'iphone',
      scale: '1x',
      size: '1024x1024',
    },
    {
      appearances: [{ appearance: 'luminosity', value: 'tinted' }],
      filename: 'AppIcon-tinted-1024.png',
      idiom: 'iphone',
      scale: '1x',
      size: '1024x1024',
    },
    { filename: 'AppIcon-1024.png', idiom: 'ios-marketing', scale: '1x', size: '1024x1024' },
  ],
  info: { author: 'xcode', version: 1 },
}

type Spec = { path: string; px: number; opaque?: boolean }

function expectedFiles(): Spec[] {
  const files: Spec[] = [
    { path: join(OPT, 'icon-1024.png'), px: 1024, opaque: true },
    { path: join(OPT, 'play-store-512.png'), px: 512, opaque: true },
    { path: join(OPT, 'foreground-1024.png'), px: 1024 },
    { path: join(OPT, 'background-1024.png'), px: 1024, opaque: true },
    { path: join(OPT, 'monochrome-1024.png'), px: 1024 },
    { path: join(OPT, 'foreground-adaptive-1024.png'), px: 1024 },
    { path: join(OPT, 'monochrome-adaptive-1024.png'), px: 1024 },
    { path: join(OPT, 'coin-1024.png'), px: 1024 },
    { path: join(OPT, 'halo-1024.png'), px: 1024 },
    { path: join(OPT, 'hands-1024.png'), px: 1024 },
    { path: join(ICONSET, 'AppIcon-1024.png'), px: 1024, opaque: true },
    { path: join(ICONSET, 'AppIcon-tinted-1024.png'), px: 1024, opaque: true },
  ]
  for (const [density, multiplier] of DENSITIES) {
    const dir = join(ANDROID_RES, `mipmap-${density}`)
    const legacy = Math.round(LEGACY_DP * multiplier)
    const adaptive = Math.round(ADAPTIVE_DP * multiplier)
    files.push(
      { path: join(dir, 'ic_launcher.png'), px: legacy, opaque: true },
      { path: join(dir, 'ic_launcher_round.png'), px: legacy, opaque: true },
      { path: join(dir, 'ic_launcher_background.png'), px: adaptive, opaque: true },
      { path: join(dir, 'ic_launcher_foreground.png'), px: adaptive },
      { path: join(dir, 'ic_launcher_monochrome.png'), px: adaptive },
    )
  }
  return files
}

function validate(): void {
  let totalBytes = 0
  for (const spec of expectedFiles()) {
    if (!existsSync(spec.path)) throw new Error(`Missing generated file: ${spec.path}`)
    const info = identify(spec.path)
    if (info.size !== spec.px) {
      throw new Error(`${spec.path}: expected ${spec.px}px, got ${info.size}px`)
    }
    const hasAlpha = info.alpha === 'Blend' || info.type.includes('Alpha')
    if (spec.opaque && hasAlpha) throw new Error(`${spec.path}: must be opaque (no alpha)`)
    if (!spec.opaque && !hasAlpha) throw new Error(`${spec.path}: must keep an alpha channel`)
    const bytes = statSync(spec.path).size
    totalBytes += bytes
    console.log(
      `${spec.path.slice(root.length + 1).padEnd(62)} ${String(info.size).padStart(4)}px  ${(bytes / 1024).toFixed(1).padStart(8)} KB`,
    )
  }
  const xml = join(ANDROID_RES, 'mipmap-anydpi-v26/ic_launcher.xml')
  if (!existsSync(xml) || readFileSync(xml, 'utf8') !== ADAPTIVE_XML) {
    throw new Error(`Stale or missing adaptive icon XML: ${xml}`)
  }
  if (!existsSync(join(ANDROID_RES, 'mipmap-anydpi-v26/ic_launcher_round.xml'))) {
    throw new Error('Missing ic_launcher_round.xml')
  }
  const contents = JSON.parse(readFileSync(join(ICONSET, 'Contents.json'), 'utf8'))
  if (contents.images?.length !== APPICONSET_CONTENTS.images.length) {
    throw new Error('AppIcon.appiconset/Contents.json has unexpected entries')
  }
  console.log(
    `\n${expectedFiles().length} files, ${(totalBytes / 1024 / 1024).toFixed(2)} MB total`,
  )
}

function generate(): void {
  const tmp = mkdtempSync(join(tmpdir(), 'sanquincena-app-icons-'))
  try {
    // Flat master: dark background + foreground artwork, at source size.
    const flat2048 = join(tmp, 'flat-2048.png')
    magick([backgroundJpeg, foregroundPng, '-composite', flat2048])

    // Adaptive transform: fit the core artwork (alpha>50% bbox center,
    // farthest alpha>25% pixel) inside the safe diameter.
    const bbox = alphaBBox(foregroundPng, '50%')
    const centerX = bbox.x + bbox.w / 2
    const centerY = bbox.y + bbox.h / 2
    const maxRadius = maxAlphaRadius(foregroundPng, centerX, centerY)
    const targetRadius = (CANVAS * SAFE_DIAMETER_DP) / ADAPTIVE_DP / 2
    const scale = targetRadius / maxRadius
    console.log(
      `adaptive: bbox ${bbox.w}x${bbox.h}+${bbox.x}+${bbox.y}, center (${centerX}, ${centerY}), ` +
        `max radius ${Math.round(maxRadius)}px, scale ${scale.toFixed(3)} -> safe diameter ${SAFE_DIAMETER_DP}dp`,
    )
    const foregroundAdaptive = join(tmp, 'foreground-adaptive-2048.png')
    const monochromeAdaptive = join(tmp, 'monochrome-adaptive-2048.png')
    buildAdaptiveLayer(foregroundPng, foregroundAdaptive, tmp, scale, centerX, centerY)
    buildAdaptiveLayer(monochromePng, monochromeAdaptive, tmp, scale, centerX, centerY)

    // Optimized masters next to the (untouched) originals.
    mkdirSync(OPT, { recursive: true })
    writePng(flat2048, join(OPT, 'icon-1024.png'), 1024, { opaque: true })
    writePng(flat2048, join(OPT, 'play-store-512.png'), 512, { opaque: true })
    writePng(foregroundPng, join(OPT, 'foreground-1024.png'), 1024)
    writePng(backgroundJpeg, join(OPT, 'background-1024.png'), 1024, { opaque: true })
    writePng(monochromePng, join(OPT, 'monochrome-1024.png'), 1024)
    writePng(foregroundAdaptive, join(OPT, 'foreground-adaptive-1024.png'), 1024)
    writePng(monochromeAdaptive, join(OPT, 'monochrome-adaptive-1024.png'), 1024)
    for (const layer of ['coin', 'halo', 'hands']) {
      writePng(join(SRC, `${layer}.png`), join(OPT, `${layer}-1024.png`), 1024)
    }

    // Android: legacy launcher icons + adaptive layers per density.
    for (const [density, multiplier] of DENSITIES) {
      const dir = join(ANDROID_RES, `mipmap-${density}`)
      const legacy = Math.round(LEGACY_DP * multiplier)
      const adaptive = Math.round(ADAPTIVE_DP * multiplier)
      writePng(flat2048, join(dir, 'ic_launcher.png'), legacy, { opaque: true })
      copyFileSync(join(dir, 'ic_launcher.png'), join(dir, 'ic_launcher_round.png'))
      writePng(backgroundJpeg, join(dir, 'ic_launcher_background.png'), adaptive, {
        opaque: true,
      })
      writePng(foregroundAdaptive, join(dir, 'ic_launcher_foreground.png'), adaptive)
      writePng(monochromeAdaptive, join(dir, 'ic_launcher_monochrome.png'), adaptive)
    }
    const anydpi = join(ANDROID_RES, 'mipmap-anydpi-v26')
    mkdirSync(anydpi, { recursive: true })
    writeFileSync(join(anydpi, 'ic_launcher.xml'), ADAPTIVE_XML)
    writeFileSync(join(anydpi, 'ic_launcher_round.xml'), ADAPTIVE_XML)

    // iOS: single-size iconset (1024) with dark + tinted appearances.
    // The artwork background is already dark, so the dark appearance
    // reuses the default image; tinted is its grayscale version.
    mkdirSync(ICONSET, { recursive: true })
    copyFileSync(join(OPT, 'icon-1024.png'), join(ICONSET, 'AppIcon-1024.png'))
    writePng(flat2048, join(ICONSET, 'AppIcon-tinted-1024.png'), 1024, {
      opaque: true,
      grayscale: true,
    })
    writeFileSync(
      join(ICONSET, 'Contents.json'),
      `${JSON.stringify(APPICONSET_CONTENTS, null, 2)}\n`,
    )
    writeFileSync(
      join(IOS_XCASSETS, 'Contents.json'),
      `${JSON.stringify({ info: { author: 'xcode', version: 1 } }, null, 2)}\n`,
    )
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

if (!checkOnly) generate()
validate()
console.log(checkOnly ? 'icons:app --check OK' : 'icons:app OK')
