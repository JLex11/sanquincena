import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

// bun run icons:app [--check] requires ImageMagick 7.
const src = join(import.meta.dir, '../src/assets/icons')
const opt = join(src, 'optimized')
const res = join(import.meta.dir, '../android/app/src/main/res')
const ios = join(import.meta.dir, '../ios/NitroUI/Assets.xcassets/AppIcon.appiconset')
const checkOnly = process.argv.includes('--check')
const densities = [
  ['mdpi', 1],
  ['hdpi', 1.5],
  ['xhdpi', 2],
  ['xxhdpi', 3],
  ['xxxhdpi', 4],
] as const
const adaptiveXml = `<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@mipmap/ic_launcher_background" />
  <foreground android:drawable="@mipmap/ic_launcher_foreground" />
  <monochrome android:drawable="@mipmap/ic_launcher_monochrome" />
</adaptive-icon>
`
const adaptiveRoundXml = `<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@mipmap/ic_launcher_background" />
  <foreground android:drawable="@mipmap/ic_launcher_foreground_round" />
  <monochrome android:drawable="@mipmap/ic_launcher_monochrome" />
</adaptive-icon>
`
const navyGradient = 'radial-gradient:#205B8E-#08162B'
const darkNavyGradient = 'radial-gradient:#184770-#050E1D'
const gradientPow = '0.85'
const shadowColor = '#040A14'
const contents = {
  images: ['', 'dark', 'tinted'].map((value) => ({
    ...(value ? { appearances: [{ appearance: 'luminosity', value }] } : {}),
    filename: value ? `AppIcon-${value}-1024.png` : 'AppIcon-1024.png',
    idiom: 'universal',
    platform: 'ios',
    size: '1024x1024',
  })),
  info: { author: 'xcode', version: 1 },
}

function magick(...args: string[]) {
  return execFileSync('magick', args, { encoding: 'utf8' }).trim()
}

function manifest(path: string, data: string) {
  if (!checkOnly) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, data)
  }
  if (readFileSync(path, 'utf8') !== data) throw new Error(`Stale icon configuration: ${path}`)
}

const tmp = mkdtempSync(join(tmpdir(), 'sanquincena-app-icons-'))
const coin = join(tmp, 'coin.miff')
const mask = join(tmp, 'mask.miff')
const square = (size: number) => `${size}x${size}`
let count = 0
let bytes = 0

type Variant =
  | 'flat'
  | 'round'
  | 'dark'
  | 'tinted'
  | 'background'
  | 'foreground'
  | 'foregroundRound'
  | 'mono'
function icon(path: string, size: number, variant: Variant, adaptive = false) {
  const transparent = ['foreground', 'foregroundRound', 'mono', 'round'].includes(variant)
  const isRoundAdaptive = variant === 'foregroundRound'
  // Adaptive layers are 108dp with a 72dp visible viewport (66dp safe circle).
  // Use 64dp for squircle/rounded launchers to show the navy radial frame, and
  // 72dp for circular adaptive launchers so the round coin fills edge-to-edge.
  // Legacy round icons also fill the full circle (no wasted ring).
  const ratio = variant === 'round' ? 1 : isRoundAdaptive ? 72 / 108 : adaptive ? 64 / 108 : 0.86
  const diameter = Math.round(size * ratio)
  const usesShadow = variant === 'flat' || variant === 'dark' || variant === 'foreground'
  const sigma = Math.max(0.5, size * 0.022).toFixed(2)
  const offsetY = Math.round(size * 0.009)
  if (!checkOnly) {
    mkdirSync(dirname(path), { recursive: true })
    const artwork = variant === 'mono' || variant === 'tinted' ? mask : coin
    const args = ['-size', square(size)]
    if (variant === 'foreground' || isRoundAdaptive || variant === 'mono') {
      args.push('xc:none')
    } else if (variant === 'tinted') {
      args.push('xc:black')
    } else if (variant === 'dark') {
      args.push(darkNavyGradient, '-evaluate', 'Pow', gradientPow)
    } else {
      args.push(navyGradient, '-evaluate', 'Pow', gradientPow)
    }
    if (variant !== 'background') {
      if (usesShadow) {
        args.push(
          '(',
          artwork,
          '-filter',
          'Lanczos',
          '-resize',
          square(diameter),
          '-background',
          shadowColor,
          '-shadow',
          `45x${sigma}+0+${offsetY}`,
          ')',
          '-gravity',
          'center',
          '-compose',
          'over',
          '-composite',
        )
      }
      args.push(
        '(',
        artwork,
        '-filter',
        'Lanczos',
        '-resize',
        square(diameter),
        ')',
        '-gravity',
        'center',
        '-compose',
        'over',
        '-composite',
      )
    }
    if (variant === 'round') {
      const center = (size - 1) / 2
      args.push(
        '(',
        '-size',
        square(size),
        'xc:black',
        '-fill',
        'white',
        '-draw',
        `circle ${center},${center} ${center},0`,
        ')',
        '-alpha',
        'off',
        '-compose',
        'CopyOpacity',
        '-composite',
        '-compose',
        'over',
      )
    }
    if (!transparent) args.push('-alpha', 'off')
    if (variant === 'tinted') args.push('-colorspace', 'Gray')
    magick(...args, '-depth', '8', '-strip', '-define', 'png:compression-level=9', path)
  }
  const [dimensions, alpha, space] = magick(
    path,
    '-format',
    '%wx%h %A %[colorspace]',
    'info:',
  ).split(' ')
  if (
    dimensions !== square(size) ||
    (alpha === 'Blend') !== transparent ||
    (variant === 'tinted' && space !== 'Gray')
  ) {
    throw new Error(`Unexpected icon format: ${path} (${dimensions}, ${alpha}, ${space})`)
  }
  if (transparent) {
    const bounds = magick(
      path,
      '-alpha',
      'extract',
      '-threshold',
      '50%',
      '-trim',
      '-format',
      '%w %h %X %Y',
      'info:',
    )
    const [width, height, x, y] = bounds.split(' ').map(Number)
    const target = variant === 'round' ? size : diameter
    if (
      Math.abs(width - target) > 2 ||
      Math.abs(height - target) > 2 ||
      Math.abs(2 * x + width - size) > 2 ||
      Math.abs(2 * y + height - size) > 2
    )
      throw new Error(`Unexpected icon placement: ${path} (${bounds})`)
  }
  const weight = statSync(path).size
  if (path.endsWith('play-store-512.png') && weight > 1024 * 1024)
    throw new Error('Play Store icon exceeds 1 MiB')
  bytes += weight
  count++
}

try {
  if (!checkOnly) {
    // The original coin occupies the center 1372 px. Clip the ragged outermost
    // pixels and transparent noise before resizing directly to each target.
    magick(
      join(src, 'SanQuincenaIcon.png'),
      '-gravity',
      'center',
      '-crop',
      '1360x1360+0+0',
      '+repage',
      '(',
      '-size',
      '1360x1360',
      'xc:black',
      '-fill',
      'white',
      '-draw',
      'circle 679.5,679.5 679.5,0',
      ')',
      '-alpha',
      'off',
      '-compose',
      'CopyOpacity',
      '-composite',
      coin,
    )
    magick(
      '-size',
      '2400x2400',
      join(src, 'SanQuincenaMask.svg'),
      '-alpha',
      'off',
      '-negate',
      '-alpha',
      'copy',
      '-fill',
      'white',
      '-colorize',
      '100%',
      mask,
    )
  }
  icon(join(opt, 'icon-1024.png'), 1024, 'flat')
  icon(join(opt, 'play-store-512.png'), 512, 'flat')
  icon(join(opt, 'background-1024.png'), 1024, 'background')
  for (const adaptive of [false, true]) {
    const suffix = adaptive ? '-adaptive-1024.png' : '-1024.png'
    icon(join(opt, `foreground${suffix}`), 1024, 'foreground', adaptive)
    icon(join(opt, `monochrome${suffix}`), 1024, 'mono', adaptive)
  }
  icon(join(opt, 'foreground-round-adaptive-1024.png'), 1024, 'foregroundRound', true)
  for (const [density, factor] of densities) {
    const dir = join(res, `mipmap-${density}`)
    icon(join(dir, 'ic_launcher.png'), 48 * factor, 'flat')
    icon(join(dir, 'ic_launcher_round.png'), 48 * factor, 'round')
    icon(join(dir, 'ic_launcher_background.png'), 108 * factor, 'background', true)
    icon(join(dir, 'ic_launcher_foreground.png'), 108 * factor, 'foreground', true)
    icon(join(dir, 'ic_launcher_foreground_round.png'), 108 * factor, 'foregroundRound', true)
    icon(join(dir, 'ic_launcher_monochrome.png'), 108 * factor, 'mono', true)
  }
  manifest(join(res, 'mipmap-anydpi-v26', 'ic_launcher.xml'), adaptiveXml)
  manifest(join(res, 'mipmap-anydpi-v26', 'ic_launcher_round.xml'), adaptiveRoundXml)
  icon(join(ios, 'AppIcon-1024.png'), 1024, 'flat')
  icon(join(ios, 'AppIcon-dark-1024.png'), 1024, 'dark')
  icon(join(ios, 'AppIcon-tinted-1024.png'), 1024, 'tinted')
  manifest(join(ios, 'Contents.json'), `${JSON.stringify(contents, null, 2)}\n`)
  console.log(`${count} icons OK, ${(bytes / 1024 / 1024).toFixed(2)} MiB`)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
