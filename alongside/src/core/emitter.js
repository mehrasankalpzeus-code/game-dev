export class Emitter {
  #h = new Map()
  on(name, fn) {
    if (!this.#h.has(name)) this.#h.set(name, new Set())
    this.#h.get(name).add(fn)
    return () => this.#h.get(name)?.delete(fn)
  }
  emit(name, data) {
    for (const fn of this.#h.get(name) || []) {
      try {
        fn(data)
      } catch (e) {
        console.error(e)
      }
    }
  }
}
