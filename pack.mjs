import {build} from 'esbuild'
import {mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {askOldAddress} from './moved.js'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const read = path => readFileSync(path, 'utf8')
// A copy for tools/look-zombie-zenith.py, which can put any scene in front of the camera.
const staged = process.argv.includes('--stage')
const source = staged ? { stdin: { contents: read('game.js') + read('tools/look-stage.js'), resolveDir: '.' } } : { entryPoints: ['game.js'] }
const {outputFiles, metafile} = await build({
  ...source, bundle: true, minify: true, target: 'chrome106',
  write: false, metafile: true, legalComments: 'inline', format: 'iife',
  loader: {'.mp3': 'base64'}
})

function face(name, slug, weight) {
  const file = 'node_modules/@fontsource/' + slug + '/files/' + slug + '-latin-' + weight + '-normal.woff2'
  const data = readFileSync(file).toString('base64')
  return `@font-face{font-family:"${name}";font-weight:${weight};src:url(data:font/woff2;base64,${data}) format("woff2")}`
}
const fonts = face('Barlow Condensed','barlow-condensed',800) + face('IBM Plex Mono','ibm-plex-mono',500)
const deps = new Set(['@fontsource/barlow-condensed','@fontsource/ibm-plex-mono'])
for (const path of Object.keys(metafile.inputs)) {
  const dep = path.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/)
  if (dep) deps.add(dep[1])
}
const notices = Array.from(deps, dep => {
  const license = 'node_modules/' + dep + '/LICENSE'
  return dep + '\n' + read(existsSync(license) ? license : license + '.md')
}).join('\n\n')
const looks = readdirSync('screen').filter(f => f.endsWith('.css')).sort().map(f => read('screen/' + f)).join('')
const template = process.argv.includes('--invert-y')
  ? read('index.html').replace('<html lang="en">', '<html lang="en" data-invert-y>')
  : read('index.html')
if (!template.includes('<!-- GAME -->') || !template.includes('<!-- LAB -->')) throw Error('Missing template slot')
const html = template.replace('</head>', () => '<style>' + fonts + read('lab/controls.css') + looks + '</style></head>')
  .replace('<!-- LAB -->', () => read('lab/controls.html'))
  .replace('<!-- GAME -->', () => '<script>' + outputFiles[0].text + '</script>\n<!--\n' + notices.replaceAll('-->', '-- >') + '\n-->')
// tools/journey.py builds its own copy with --out, so it never replaces the one you play.
const named = process.argv.indexOf('--out') + 1
const out = named ? process.argv[named] : staged ? 'output/look.html' : 'Zombie Zenith.html'
if (!out) throw Error('--out needs a path')
if (staged) mkdirSync('output', { recursive: true })
writeFileSync(out, html)
if (process.argv.includes('--site')) {
  const site = 'https://zombie-zenith.pages.dev/'
  const card = [
    ['og:title', 'Zombie Zenith'], ['og:description', 'Survive the night at a mountain radio station. One to four players. Opens in your browser on a computer.'],
    ['og:type', 'website'], ['og:url', site], ['og:image', site + 'preview.jpg'], ['og:image:width', '1200'], ['og:image:height', '630'],
  ].map(([property, content]) => `<meta property="${property}" content="${content}">`)
  writeFileSync('site/index.html', html.replace('<title>', () => [`<script>(${askOldAddress})()</script>`, '<meta name="robots" content="noindex">', '<meta name="twitter:card" content="summary_large_image">', ...card, '<title>'].join('\n')))
}
console.log(out, Buffer.byteLength(html), 'bytes')
