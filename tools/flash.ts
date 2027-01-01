// SPDX-License-Identifier: Apache-2.0
// WCAG 2.3.1, three flashes or below threshold, for a film: `bun flash.ts film.mp4` (needs ffmpeg).
// Prints the largest share of a 10 degree field that flashes together more than three times in a
// second; over 25 % a film fails. Each step is taken from the words of the definition
// (https://www.w3.org/TR/WCAG22/#dfn-general-flash-and-red-flash-thresholds). "Flashes occurring
// concurrently" are those of places that share the moments of all their changes: when a camera moves over
// a detailed picture every place changes often too, but each at moments of its own, and nothing flashes.
//
// The size a film is seen at decides, and WCAG names it: a screen of 1024 × 768 px, where 341 × 256
// px are 10 degrees. A film is taken as large as that screen shows it. That is also an upright film
// on a phone held at 30 cm: about 12 degrees wide.
import { execFileSync, spawn } from 'node:child_process'

const SCREEN = [1024, 768] as const
/** one sample is 0.1 degree: balanced patterns finer than that, which WCAG exempts, are one grey in it */
const SAMPLE = 341 / 100
const FIELD = [100, 75] as const
/** where fields begin along a side: every half degree, and the last one that fits */
const begins = (side: number, field: number) => [...Array(Math.ceil((side - field) / 5)).keys()].map((i) => i * 5).concat(side - field)
/** three flashes are six changes; the seventh is half of a fourth flash, the eighth completes it */
const TOO_MANY = 8
/** a step back this small is the noise of a compressed video, not a peak or a valley */
const NOISE = 0.02

const LINEAR = Float64Array.from({ length: 256 }, (_, v) => {
  const x = v / 255
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
})
/** CIE 1976 u' v' of the red of sRGB */
const PURE = [0.4507, 0.5229] as const
/** what a place does in a frame: a general change up or down, a red one, and the middle of a change of either kind */
const GENERAL = 0b11
const UP = { general: 0b1, red: 0b100, middle: 0b10000 }
const MIDDLE = { up: UP.middle, down: UP.middle << 1 }
/** the same with up and down exchanged */
const turned = (mark: number) => ((mark & 0b0101) << 1) | ((mark & 0b1010) >> 1)

/** how many samples a film has across and down, shown as large as WCAG's screen allows or `shown` px wide */
export function samples(w: number, h: number, shown = 0): [number, number] {
  const scale = (shown ? shown / w : Math.min(SCREEN[0] / w, SCREEN[1] / h)) / SAMPLE
  return [Math.round(w * scale), Math.round(h * scale)]
}

/** the changes of one kind at every sample: for the last eight of each, the frame it began in and the one that made it a change */
class Changes {
  /** the way of the last change: an opposing one must follow */
  last: Int8Array
  private begun: Int32Array
  private done: Int32Array
  private count: Int32Array
  constructor(n: number) {
    this.last = new Int8Array(n)
    this.begun = new Int32Array(n * TOO_MANY)
    this.done = new Int32Array(n * TOO_MANY)
    this.count = new Int32Array(n)
  }
  /** notes a change; where eight of them lie within one second, `mark` is called for each frame in which one was under way */
  add(i: number, way: number, begun: number, done: number, second: number, mark: (frame: number, way: number, isMiddle: boolean) => void) {
    this.last[i] = way
    const at = i * TOO_MANY
    const c = this.count[i]!++
    this.begun[at + (c % TOO_MANY)] = begun
    this.done[at + (c % TOO_MANY)] = done
    if (c < TOO_MANY - 1 || done - this.done[at + ((c + 1) % TOO_MANY)]! >= second) return
    for (let back = 0; back < TOO_MANY; back++) {
      const j = at + ((c - back) % TOO_MANY)
      const first = Math.max(this.begun[j]!, done - Math.ceil(second) + 1)
      const middle = (first + this.done[j]!) >> 1
      for (let f = first; f <= this.done[j]!; f++) mark(f, back % 2 ? -way : way, f === middle)
    }
  }
}

export interface Flash {
  /** percent of the worst field */
  percent: number
  /** how much of it by general and how much by red flashes, at the last of the eight changes */
  general: number
  red: number
  /** seconds, the last of the eight changes */
  at: number
  /** the field's middle, 0 to 1 of the picture */
  x: number
  y: number
}

/** takes a film's frames one after the other, RGB of `width` × `height` samples */
export class Flashes {
  private n: number
  private frame = -1
  private before: Uint8Array
  // relative luminance: the peak or valley before, the one being reached, and the way there
  private from: Float32Array
  private to: Float32Array
  private way: Int8Array
  private begun: Int32Array
  // the state nearest to pure red and the one farthest from it since the last change: u', v', distance
  private red: Float32Array
  private other: Float32Array
  private general: Changes
  private saturated: Changes
  /** for the frames of two seconds, which samples that flash too often change then */
  private marks: Uint8Array[]
  /** for the frames of one second, how many such samples each field has, and how many are in the middle of a change up or down */
  private shares: Uint16Array[]
  private ups: Uint16Array[]
  private downs: Uint16Array[]
  private sums: Int32Array
  private worst: Flash = { percent: 0, general: 0, red: 0, at: 0, x: 0, y: 0 }

  private width: number
  private height: number
  private fps: number

  constructor(width: number, height: number, fps: number) {
    this.width = width
    this.height = height
    this.fps = fps
    const n = (this.n = width * height)
    this.before = new Uint8Array(n * 3)
    this.from = new Float32Array(n)
    this.to = new Float32Array(n)
    this.way = new Int8Array(n).fill(1)
    this.begun = new Int32Array(n)
    this.red = new Float32Array(n * 3).fill(Infinity)
    this.other = new Float32Array(n * 3).fill(-1)
    this.general = new Changes(n)
    this.saturated = new Changes(n)
    this.marks = Array.from({ length: 2 * Math.ceil(fps) }, () => new Uint8Array(n))
    const second = () => Array.from({ length: Math.ceil(fps) }, () => new Uint16Array(n))
    this.shares = second()
    this.ups = second()
    this.downs = second()
    this.sums = new Int32Array((width + 1) * (height + 1))
  }

  add(rgb: Uint8Array) {
    const k = ++this.frame
    this.marks[k % this.marks.length]!.fill(0)
    for (let i = 0, o = 0; i < this.n; i++, o += 3) {
      if (k && rgb[o] === this.before[o] && rgb[o + 1] === this.before[o + 1] && rgb[o + 2] === this.before[o + 2]) continue
      const r = LINEAR[rgb[o]!]!
      const g = LINEAR[rgb[o + 1]!]!
      const b = LINEAR[rgb[o + 2]!]!
      this.light(i, 0.2126 * r + 0.7152 * g + 0.0722 * b)
      // black has no colour; towards it only the luminance changes
      if (r + g + b > 0) this.colour(i, r, g, b)
    }
    this.before.set(rgb)
    // no later change reaches back further than a second
    this.area(k - this.shares.length + 1)
  }

  /** the worst field of the whole film */
  end(): Flash {
    for (let k = Math.max(0, this.frame - this.shares.length + 2); k <= this.frame; k++) this.area(k)
    return this.worst
  }

  /** a change goes from a peak to the next valley or back, by 0.1 or more, its darker end below 0.80 */
  private light(i: number, v: number) {
    if (!this.frame) this.from[i] = this.to[i] = v
    const way = this.way[i]!
    const back = (this.to[i]! - v) * way
    if (back >= NOISE) {
      this.from[i] = this.to[i]!
      this.way[i] = -way
      this.begun[i] = this.frame
    } else if (back > 0) return
    else if (Math.abs(this.to[i]! - this.from[i]!) < NOISE) this.begun[i] = this.frame
    this.to[i] = v
    const from = this.from[i]!
    if (this.general.last[i] !== this.way[i] && Math.abs(v - from) >= 0.1 && Math.min(v, from) < 0.8) this.change(this.general, i, this.way[i]!, this.begun[i]!, UP.general)
  }

  /** a change goes to or from a saturated red, by more than 0.2 in u' v' */
  private colour(i: number, r: number, g: number, b: number) {
    const x = 0.4124 * r + 0.3576 * g + 0.1805 * b
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    const z = 0.0193 * r + 0.1192 * g + 0.9505 * b
    const d = x + 15 * y + 3 * z
    const u = (4 * x) / d
    const v = (9 * y) / d
    const isRed = r >= 0.8 * (r + g + b)
    const q = i * 3
    const against = isRed ? this.other : this.red
    const own = isRed ? this.red : this.other
    const way = isRed ? 1 : -1
    const far = Math.hypot(u - PURE[0], v - PURE[1])
    const isExtreme = isRed ? far < own[q + 2]! : far > own[q + 2]!
    const known = isRed ? against[q + 2]! >= 0 : against[q + 2]! < Infinity
    const changes = this.saturated.last[i] !== way && known && Math.hypot(u - against[q]!, v - against[q + 1]!) > 0.2
    if (changes || isExtreme) {
      own[q] = u
      own[q + 1] = v
      own[q + 2] = far
    }
    if (!changes) return
    against[q + 2] = isRed ? -1 : Infinity
    this.change(this.saturated, i, way, this.frame, UP.red)
  }

  private change(kind: Changes, i: number, way: number, begun: number, bit: number) {
    kind.add(i, way, begun, this.frame, this.fps, (f, to, isMiddle) => {
      this.marks[f % this.marks.length]![i]! |= (to > 0 ? bit : bit << 1) | (isMiddle ? (to > 0 ? MIDDLE.up : MIDDLE.down) : 0)
    })
  }

  /** how many samples of the field at each place have one of `bits` in a frame */
  private count(mark: Uint8Array, bits: number, into: Uint16Array, fw: number, fh: number) {
    const { width: w, height: h, sums } = this
    for (let y = 0, i = 0; y < h; y++)
      for (let x = 0, line = 0; x < w; x++, i++) {
        if (mark[i]! & bits) line++
        sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1]! + line
      }
    for (const y of begins(h, fh))
      for (const x of begins(w, fw)) {
        const top = y * (w + 1) + x
        const low = top + fh * (w + 1)
        into[y * w + x] = sums[low + fw]! - sums[low]! - sums[top + fw]! + sums[top]!
      }
  }

  /**
   * The eight frames up to `k`, in turn of a change up and of one down, in which most of the field at `at` is in the
   * middle of it. As they alternate no two of them are one slow change.
   */
  private moments(k: number, at: number, least: number, lastUp: boolean): number[] {
    const seconds = this.shares.length
    const start = Math.max(0, k - seconds + 1)
    const length = k - start + 1
    /** the best sum of n moments that end with a frame, and the frame before it */
    let best = new Float64Array(length).fill(0)
    const before: Int32Array[] = []
    for (let n = 0; n < TOO_MANY; n++) {
      const middles = ((TOO_MANY - 1 - n) % 2 === 0) === lastUp ? this.ups : this.downs
      const next = new Float64Array(length).fill(-Infinity)
      const from = new Int32Array(length).fill(-1)
      for (let f = 0, top = n ? -Infinity : 0, where = -1; f < length; f++) {
        const slot = (start + f) % seconds
        if (this.shares[slot]![at]! > least) {
          next[f] = top + middles[slot]![at]!
          from[f] = where
        }
        if (n && best[f]! > top) {
          top = best[f]!
          where = f
        }
      }
      best = next
      before.push(from)
    }
    if (best[length - 1] === -Infinity) return []
    const found = [length - 1]
    for (let n = TOO_MANY - 1; n > 0; n--) found.unshift(before[n]![found[0]!]!)
    return found.map((f) => start + f)
  }

  /** whether a field has more than three flashes together in the second that ends with frame `k` */
  private area(k: number) {
    if (k < 0) return
    const mark = this.marks[k % this.marks.length]!
    const slot = k % this.shares.length
    const { width: w, height: h } = this
    const whole = FIELD[0] * FIELD[1]
    const fw = Math.min(FIELD[0], w)
    const fh = Math.min(FIELD[1], h)
    this.count(mark, 0b1111, this.shares[slot]!, fw, fh)
    this.count(mark, MIDDLE.up, this.ups[slot]!, fw, fh)
    this.count(mark, MIDDLE.down, this.downs[slot]!, fw, fh)
    for (const y of begins(h, fh))
      for (const x of begins(w, fw)) {
        const at = y * w + x
        const least = (this.worst.percent * whole) / 100
        if (this.shares[slot]![at]! <= least) continue
        for (const lastUp of [true, false]) {
          const moments = this.moments(k, at, least, lastUp)
          if (!moments.length) continue
          const [a, b, c, d, e, f, g, l] = moments.map((m) => this.marks[m % this.marks.length]!) as [Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array]
          let [all, general, red] = [0, 0, 0]
          for (let j = y; j < y + fh; j++)
            for (let i = j * w + x; i < j * w + x + fw; i++) {
              // a place may go down where the most go up, as long as it too goes there and back
              const own = a[i]! & c[i]! & e[i]! & g[i]! & turned(b[i]! & d[i]! & f[i]! & l[i]!)
              if (!own) continue
              all++
              if (own & GENERAL) general++
              if (own & ~GENERAL) red++
            }
          const percent = (100 * all) / whole
          if (percent > this.worst.percent) this.worst = { percent, general: (100 * general) / whole, red: (100 * red) / whole, at: k / this.fps, x: (x + fw / 2) / w, y: (y + fh / 2) / h }
        }
      }
  }
}

export async function measure(file: string): Promise<Flash> {
  const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,avg_frame_rate', '-of', 'csv=p=0', file], { encoding: 'utf8' })
  const [w, h, rate] = probe.trim().split(',') as [string, string, string]
  const [width, height] = samples(+w, +h)
  const [over, under = '1'] = rate.split('/') as [string, string?]
  const fps = +over / +under
  const flashes = new Flashes(width, height, fps)
  const ffmpeg = spawn('ffmpeg', ['-v', 'error', '-i', file, '-an', '-vf', `fps=${rate},scale=${width}:${height}:flags=area`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'inherit'] })
  const ended = new Promise<number | null>((done) => ffmpeg.on('close', done))
  const frame = new Uint8Array(width * height * 3)
  let filled = 0
  let frames = 0
  for await (const part of ffmpeg.stdout as AsyncIterable<Buffer>)
    for (let o = 0; o < part.length; ) {
      const take = Math.min(part.length - o, frame.length - filled)
      frame.set(part.subarray(o, o + take), filled)
      o += take
      filled += take
      if (filled < frame.length) continue
      flashes.add(frame)
      filled = 0
      frames++
    }
  if ((await ended) !== 0 || !frames) throw new Error(`ffmpeg could not read ${file}`)
  return flashes.end()
}

if (import.meta.main) {
  const file = process.argv[2]
  if (!file) throw new Error('usage: bun flash.ts film.mp4')
  const { percent, general, red, at, x, y } = await measure(file)
  console.log(
    `${percent.toFixed(1)} % of a field flashes more than 3 times in a second, at ${at.toFixed(1)} s around ${x.toFixed(2)},${y.toFixed(2)} (general ${general.toFixed(1)}, red ${red.toFixed(1)}) ${file.split(/[\\/]/).at(-1)}`,
  )
}
