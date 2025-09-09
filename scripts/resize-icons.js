#!/usr/bin/env node
import { execSync } from 'child_process'
import fs from 'fs'
import path from 'path'
import sharp from 'sharp'
import { fileURLToPath } from 'url'
import yargs from 'yargs'
import { hideBin } from 'yargs/helpers'

const argv = yargs(hideBin(process.argv))
  .option('icns', { type: 'boolean', default: false, describe: 'Also generate .icns after building iconset' })
  .option('to-icns', { type: 'boolean', default: false, describe: 'Alias of --icns' })
  .option('ico', { type: 'boolean', default: false, describe: 'Also generate Windows .ico (optional)' })
  .argv

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const ASSETS_DIR = path.resolve(__dirname, '..', 'assets', 'icons')
const OUT_DIR = path.resolve(__dirname, '..', 'dist', 'icons')
const ICONSET_DIR = path.resolve(process.cwd(), 'Icon.iconset')

function ensureDir(d) {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true })
}

ensureDir(OUT_DIR)

// pick a source image: prefer app.png or icon.png else first png/jpg/svg
function pickSource() {
  const candidates = ['app.png', 'icon.png', 'icon.svg', 'logo.png']
  for (const c of candidates) {
    const p = path.join(ASSETS_DIR, c)
    if (fs.existsSync(p)) return p
  }
  const files = fs.readdirSync(ASSETS_DIR).filter(f => /\.(png|jpg|jpeg|svg)$/i.test(f))
  if (files.length) return path.join(ASSETS_DIR, files[0])
  throw new Error('no source icon found in ' + ASSETS_DIR)
}

async function main() {
  const src = pickSource()
  console.log('Using source icon:', src)

  const out512 = path.join(OUT_DIR, 'icon-512.png')
  await sharp(src).resize(512, 512, { fit: 'cover' }).png().toFile(out512)
  console.log('Wrote', out512)

  // Generate five standard PNGs into ./Icon.iconset
  if (fs.existsSync(ICONSET_DIR)) fs.rmSync(ICONSET_DIR, { recursive: true, force: true })
  fs.mkdirSync(ICONSET_DIR, { recursive: true })
  const fiveSizes = [16, 32, 128, 256, 512]
  for (const s of fiveSizes) {
    const out = path.join(ICONSET_DIR, `icon_${s}x${s}.png`)
    await sharp(src).resize(s, s, { fit: 'cover' }).png().toFile(out)
  }
  console.log('Iconset generated at', ICONSET_DIR)

  if (argv.icns || argv['to-icns']) {
    const icnsOut = path.resolve(process.cwd(), 'app.icns')
    const isMac = process.platform === 'darwin'
    const has = cmd => { try { execSync(`command -v ${cmd}`, { stdio: 'ignore' }); return true } catch { return false } }
    if (isMac && has('iconutil')) {
      try {
        execSync(`iconutil -c icns "${ICONSET_DIR}" -o "${icnsOut}"`, { stdio: 'inherit' })
        console.log('Generated', icnsOut)
      } catch (e) {
        console.warn('iconutil failed:', e && e.message ? e.message : e)
      }
    } else if (has('png2icns')) {
      try {
        const inputs = fiveSizes.map(s => path.join(ICONSET_DIR, `icon_${s}x${s}.png`)).join(' ')
        execSync(`png2icns "${icnsOut}" ${inputs}`, { stdio: 'inherit' })
        console.log('Generated', icnsOut)
      } catch (e) {
        console.warn('png2icns failed:', e && e.message ? e.message : e)
      }
    } else {
      console.warn('No iconutil (macOS) or png2icns found. Install png2icns or run on macOS to build app.icns.')
    }
  }

  // generate windows .ico optionally using png-to-ico (only if --ico)
  if (argv.ico) {
    try {
      const pngToIco = (await import('png-to-ico')).default
      const icoOut = path.join(DIST_ICONS_DIR, 'app.ico')
      const sizesForIco = [16, 32, 48, 64, 128, 256]
      const pngs = []
      // ensure pngs exist, generate if necessary
      for (const s of sizesForIco) {
        const p = path.join(DIST_ICONS_DIR, `icon_${s}x${s}.png`)
        if (!fs.existsSync(p)) {
          await sharp(src).resize(s, s, { fit: 'cover' }).png().toFile(p)
        }
        if (fs.existsSync(p)) pngs.push(p)
      }
      if (pngs.length) {
        console.log('Generating ICO from PNGs:', pngs)
        try {
          const buf = await pngToIco(pngs)
          fs.writeFileSync(icoOut, buf)
          console.log('Generated', icoOut)
        } catch (err) {
          console.error('png-to-ico failed:', err && err.stack ? err.stack : err)
        }
      } else {
        console.warn('No PNGs available to generate .ico')
      }
    } catch (e) {
      console.warn('png-to-ico import or generation not available:', e && e.stack ? e.stack : e)
    }
  }
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
