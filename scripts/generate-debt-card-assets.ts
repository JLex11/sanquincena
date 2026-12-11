/**
 * Generates the wallet debt-card backdrop images (one per color preset):
 * diagonal gradient + topographic contour lines, baked to WebP at 4x
 * (1440x1008 for the 360x252 dp design size). Geometry source of truth is
 * `debtCardContourLines`; preset colors come from `DEBT_CARD_PRESETS`.
 *
 * Run: bun run scripts/generate-debt-card-assets.ts
 * Requires: rsvg-convert and ImageMagick (`magick`) on PATH.
 * Assets are committed; bundled images become native resources, so a
 * JS-only reload will NOT pick up regenerated files — rebuild native.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEBT_CARD_PRESETS } from '../src/domain/debtCardPresets'
import { debtCardContourLines } from '../src/screens/debts/debtCardContour'

const DESIGN_WIDTH = 360
const DESIGN_HEIGHT = 252
const PIXEL_WIDTH = 1440
const PIXEL_HEIGHT = 1008
const WEBP_QUALITY = 88

const outputDir = join(import.meta.dir, '../src/assets/debt-cards')
const tempDir = '/tmp/opencode/debt-card-assets'
mkdirSync(outputDir, { recursive: true })
mkdirSync(tempDir, { recursive: true })

const contours = debtCardContourLines(DESIGN_WIDTH, DESIGN_HEIGHT)

for (const preset of DEBT_CARD_PRESETS) {
  const paths = contours
    .map(
      (line) =>
        `<path d="${line.path}" fill="none" stroke="#FFFFFF" stroke-width="1" stroke-opacity="${line.opacity.toFixed(3)}" stroke-linejoin="round" stroke-linecap="round"/>`,
    )
    .join('')
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${DESIGN_WIDTH}" height="${DESIGN_HEIGHT}" viewBox="0 0 ${DESIGN_WIDTH} ${DESIGN_HEIGHT}">` +
    `<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${DESIGN_WIDTH}" y2="${DESIGN_HEIGHT}">` +
    `<stop offset="0" stop-color="${preset.base}"/><stop offset="1" stop-color="${preset.deep}"/>` +
    `</linearGradient></defs>` +
    `<rect width="${DESIGN_WIDTH}" height="${DESIGN_HEIGHT}" fill="url(#g)"/>${paths}</svg>`

  const svgPath = join(tempDir, `${preset.id}.svg`)
  const pngPath = join(tempDir, `${preset.id}.png`)
  const webpPath = join(outputDir, `${preset.id}.webp`)
  writeFileSync(svgPath, svg)
  execFileSync('rsvg-convert', [
    '-w',
    String(PIXEL_WIDTH),
    '-h',
    String(PIXEL_HEIGHT),
    '-o',
    pngPath,
    svgPath,
  ])
  // Subtle gaussian noise before lossy encoding dithers the dark gradient
  // and prevents visible banding on OLED screens.
  execFileSync('magick', [
    pngPath,
    '-attenuate',
    '0.12',
    '+noise',
    'Gaussian',
    '-quality',
    String(WEBP_QUALITY),
    webpPath,
  ])
  const kb = Math.round(statSync(webpPath).size / 1024)
  console.log(`${preset.id}: ${kb} KiB -> ${webpPath}`)
}
