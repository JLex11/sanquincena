type Request = {
  run: () => Promise<string | null>
  resolve: (value: string | null) => void
}

/** Keep at most one request on the native FIFO so chat can pass pending OCR and inbox work. */
export class LocalInferenceQueue {
  private readonly chat: Request[] = []
  private readonly background: Request[] = []
  private running = false

  enqueue(interactive: boolean, run: Request['run']): Promise<string | null> {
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
