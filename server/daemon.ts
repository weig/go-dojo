import { createServer } from 'node:net'
import { start } from './index.ts'

// Bind first so concurrent launches share one instance even during CLI discovery.
let ready: ReturnType<typeof start>
let closing: Promise<void> | undefined
const control = createServer((socket) => {
  socket.on('error', () => socket.destroy())
  socket.setTimeout(15000, () => socket.destroy())
  socket.once('data', async (data) => {
    if (data.toString() === 'stop\n') {
      await shutdown()
      socket.end('stopped')
    } else if (data.toString() === 'doctor\n' && !closing) {
      socket.end(JSON.stringify((await ready).diagnostics()))
    } else if (data.toString() === 'start\n' && !closing) {
      socket.end((await ready).url)
    } else socket.end('unavailable')
  })
})
function shutdown() {
  closing ??= (async () => {
    control.close()
    const app = await ready
    await app.close()
  })()
  return closing
}
control.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code !== 'EADDRINUSE') throw e
})
control.listen(process.argv[2], () => {
  ready = start()
  for (const signal of ['SIGTERM', 'SIGINT'] as const)
    process.once(signal, () => {
      void shutdown()
    })
})
