type Request<T> = {
  run: () => Promise<T | null>
  resolve: (value: T | null) => void
}

/** Keep at most one request on the native FIFO so interactive chat stays responsive. */
export class LocalInferenceQueue<T = string> {
  private readonly chat: Request<T>[] = []
  private readonly background: Request<T>[] = []
  private running = false

  enqueue(interactive: boolean, run: Request<T>['run']): Promise<T | null> {
    return new Promise((resolve) => {
      const queue = interactive ? this.chat : this.background
      queue.push({ run, resolve })
      void this.drain()
    })
  }

  clear() {
    for (const request of [...this.chat, ...this.background]) request.resolve(null)
    this.chat.length = 0
    this.background.length = 0
  }

  private async drain() {
    if (this.running) return
    this.running = true
    let request = this.chat.shift() ?? this.background.shift()
    while (request) {
      try {
        request.resolve(await request.run())
      } catch {
        request.resolve(null)
      }
      request = this.chat.shift() ?? this.background.shift()
    }
    this.running = false
  }
}
