/**
 * The microphone, taken on the browser's audio thread (app.js startCapture).
 *
 * It was taken on the page's own thread. That API keeps two buffers: while the page was busy - a computer rendering
 * something, a long answer being drawn - new sound was written over old before it was read, and the same piece was then
 * read several times. A 0.6 s stall repeated 13% of what was said over the rest of it; here nothing the page does can.
 */
class Capture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.block = new Float32Array(2048)
    this.at = 0
    this.over = false
    this.port.onmessage = () => {
      if (this.at) this.port.postMessage(this.block.slice(0, this.at))
      this.port.postMessage("end")
      this.over = true
    }
  }
  process(inputs) {
    const input = inputs[0][0]
    if (input && !this.over) {
      for (let i = 0; i < input.length; i++) {
        this.block[this.at++] = input[i]
        if (this.at === this.block.length) { this.port.postMessage(this.block.slice()); this.at = 0 }
      }
    }
    return !this.over
  }
}
registerProcessor("cg-capture", Capture)
