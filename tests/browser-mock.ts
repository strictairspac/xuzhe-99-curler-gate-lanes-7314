// Node 测试用的浏览器存储桩：
// - localStorage 同源共享，写入会向其他页签派发 storage 事件；
// - sessionStorage 按页签隔离（每个 installBrowserMocks 一份）。
export class MemoryStorage {
  private store = new Map<string, string>()
  listeners = new Set<(event: StorageEvent) => void>()
  get length() { return this.store.size }

  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key) as string : null
  }
  setItem(key: string, value: string) {
    const oldValue = this.getItem(key)
    this.store.set(key, String(value))
    if (oldValue !== value) {
      const event = { key, oldValue, newValue: String(value), storageArea: this } as unknown as StorageEvent
      for (const listener of [...this.listeners]) listener(event)
    }
  }
  removeItem(key: string) {
    const oldValue = this.getItem(key)
    this.store.delete(key)
    if (oldValue !== null) {
      const event = { key, oldValue, newValue: null, storageArea: this } as unknown as StorageEvent
      for (const listener of [...this.listeners]) listener(event)
    }
  }
  clear() { this.store.clear() }
  key(index: number) { return [...this.store.keys()][index] ?? null }

  // 模拟「另一个页签」：它的写入要通知本页签，但本页签自己写入不会收到事件。
  attachWindow(): Window {
    return {
      addEventListener: (type: string, listener: EventListener) => {
        if (type === 'storage') this.listeners.add(listener as (event: StorageEvent) => void)
      },
      removeEventListener: (type: string, listener: EventListener) => {
        if (type === 'storage') this.listeners.delete(listener as (event: StorageEvent) => void)
      },
    } as unknown as Window
  }
}

export function installBrowserMocks(sharedLocal: MemoryStorage) {
  const sessions: Record<string, string> = {}
  Object.assign(globalThis, {
    localStorage: sharedLocal,
    window: sharedLocal.attachWindow(),
    sessionStorage: {
      getItem: (key: string) => sessions[key] ?? null,
      setItem: (key: string, value: string) => { sessions[key] = String(value) },
    },
  })
}
