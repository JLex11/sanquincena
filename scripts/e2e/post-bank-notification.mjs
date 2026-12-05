import { execFileSync } from 'node:child_process'

const device = process.env.ARGENT_DEVICE_ID
if (!device) {
  throw new Error('ARGENT_DEVICE_ID is required; run this script from an Argent e2e flow')
}

const listenerComponent =
  'com.sanquincena/com.margelo.nitro.app.messageinbox.SanQuincenaNotificationListener'

/**
 * launch force-stops the app, and Android rebinds the listener a moment later.
 * Posting before it is live loses the notification silently, so wait for the
 * component to appear under "Live notification listeners".
 */
async function waitForListener(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const dump = execFileSync('adb', ['-s', device, 'shell', 'dumpsys', 'notification'], {
      encoding: 'utf8',
    })
    const start = dump.indexOf('Live notification listeners')
    if (start >= 0 && dump.slice(start, start + 2500).includes(listenerComponent)) return
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  throw new Error('SanQuincenaNotificationListener did not become live in time')
}

const amount = String(12000 + Math.floor(Math.random() * 9000)).replace(
  /\B(?=(\d{3})+(?!\d))/g,
  '.',
)
const title = 'Bancolombia'
const tag = `qa-inbox-${Date.now()}`
const body = `Bancolombia: Compraste COP${amount},00 en CARULLA.`
const quoted = (value) => `'${String(value).replace(/'/g, "'\\''")}'`

if (typeof output !== 'undefined') output.amount = amount

await waitForListener()
execFileSync(
  'adb',
  [
    '-s',
    device,
    'shell',
    'cmd notification post -S bigtext -t ' + quoted(title) + ' ' + quoted(tag) + ' ' + quoted(body),
  ],
  { stdio: 'inherit' },
)
