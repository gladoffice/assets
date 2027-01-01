// SPDX-License-Identifier: Apache-2.0
// The general and the red flash of WCAG 2.3.1, measured where they happen: `bun flash.ts film.mp4`
// (needs ffmpeg). Prints the largest share of flashing blocks in any field of a third of the
// picture's width and height within one second; over 25 % a film fails.
//
// Blocks of a twelfth of the width are averaged first: a fine pattern that only moves keeps its
// average, while a surface that blinks does not. The blocks overlap by half,
// and one counts whole when only a part of it blinks, so a small light measures larger than it is:
// look at a film that comes near the limit.
import { execFileSync, spawn } from 'node:child_process'

/** the width the film is read at: a block is 16 px wide */
export const WIDTH = 192
const HALF = 8
export const FPS = 30
/**
 * changes of light allowed in a second: WCAG allows three flashes, and a flash is a pair of opposing
 * changes, so a seventh change is only half of a fourth flash and the eighth is the first failure
 */
const ALLOWED = 7

const LINEAR = Float64Array.from({ length: 256 }, (_, v) => {
  const x = v / 255
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
})

/** the height the film is read at, whole half blocks */
export const readHeight = (w: number, h: number) => Math.max(2, Math.round((WIDTH * h) / w / HALF)) * HALF

type Rgb = [number, number, number]

/** frames of opposing changes of 10 % of the relative luminance, the darker state below 0.80 */
function lightChanges(states: Rgb[]): number[] {
  const out: number[] = []
  let ref = -1
  let way = 0
  states.forEach(([r, g, b], k) => {
    const v = 0.2126 * r + 0.7152 * g + 0.0722 * b
    if (ref < 0) ref = v
    else if (way >= 0 && ref - v >= 0.1 && v < 0.8) [ref, way] = [v, -1], out.push(k)
    else if (way <= 0 && v - ref >= 0.1 && ref < 0.8) [ref, way] = [v, 1], out.push(k)
    else if ((way > 0 && v > ref) || (way < 0 && v < ref)) ref = v
  })
  return out
}

/** frames of changes into or out of a saturated red (R at 80 % of R + G + B) of more than 0.2 in CIE 1976 u'v' */
function redChanges(states: Rgb[]): number[] {
  const out: number[] = []
  let ref: { share: number; u: number; v: number } | undefined
  let red = false
  states.forEach(([r, g, b], k) => {
    const sum = r + g + b
    // black has no chromaticity; red against black counts as a change of luminance
    if (sum < 0.01) return
    const x = 0.4124 * r + 0.3576 * g + 0.1805 * b
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    const z = 0.0193 * r + 0.1192 * g + 0.9505 * b
    const d = x + 15 * y + 3 * z
    const now = { share: r / sum, u: (4 * x) / d, v: (9 * y) / d }
    const is = now.share >= 0.8
    if (!ref) [ref, red] = [now, is]
    else if (is !== red && Math.hypot(now.u - ref.u, now.v - ref.v) > 0.2) [ref, red] = [now, is], out.push(k)
    else if (is === red && (red ? now.share > ref.share : now.share < ref.share)) ref = now
  })
  return out
}

export interface Flash {
  /** percent of the worst field */
  percent: number
  /** seconds, where that second begins */
  at: number
  /** the field's middle, 0 to 1 of the picture */
  x: number
  y: number
}

/** `frames`: RGB of WIDTH × height, one after the other */
export function measure(frames: Uint8Array, height: number): { light: Flash; red: Flash } {
  const size = WIDTH * height * 3
  const n = Math.floor(frames.length / size)
  const cols = WIDTH / HALF
  const rows = height / HALF
  const bx = cols - 1
  const by = rows - 1
  const states: Rgb[][] = Array.from({ length: bx * by }, () => [])
  for (let k = 0; k < n; k++) {
    const cells = new Float64Array(cols * rows * 3)
    for (let y = 0, o = k * size; y < height; y++)
      for (let x = 0; x < WIDTH; x++) {
        const c = (Math.floor(y / HALF) * cols + Math.floor(x / HALF)) * 3
        for (let q = 0; q < 3; q++) cells[c + q]! += LINEAR[frames[o++]!]!
      }
    for (let y = 0; y < by; y++)
      for (let x = 0; x < bx; x++) {
        const c = (y * cols + x) * 3
        const mean = (q: number) =>
          (cells[c + q]! + cells[c + 3 + q]! + cells[c + cols * 3 + q]! + cells[c + cols * 3 + 3 + q]!) / (4 * HALF * HALF)
        states[y * bx + x]!.push([mean(0), mean(1), mean(2)])
      }
  }
  const fw = Math.round(bx / 3)
  const fh = Math.round(by / 3)
  const worst = (changes: number[][]): Flash => {
    const best: Flash = { percent: 0, at: 0, x: 0, y: 0 }
    for (let k = 0; k < n; k++) {
      const on = changes.map((t) => t.filter((f) => f >= k && f < k + FPS).length > ALLOWED)
      if (!on.includes(true)) continue
      for (let y = 0; y + fh <= by; y++)
        for (let x = 0; x + fw <= bx; x++) {
          let c = 0
          for (let j = 0; j < fh; j++) for (let i = 0; i < fw; i++) if (on[(y + j) * bx + x + i]) c++
          const percent = (100 * c) / (fw * fh)
          if (percent > best.percent)
            Object.assign(best, { percent, at: k / FPS, x: (x + fw / 2 + 0.5) / cols, y: (y + fh / 2 + 0.5) / rows })
        }
    }
    return best
  }
  return { light: worst(states.map(lightChanges)), red: worst(states.map(redChanges)) }
}

export async function read(file: string): Promise<{ frames: Uint8Array; height: number }> {
  const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' })
  const [w, h] = probe.trim().split(',').map(Number) as [number, number]
  const height = readHeight(w, h)
  const ffmpeg = spawn('ffmpeg', ['-v', 'error', '-i', file, '-an', '-vf', `fps=${FPS},scale=${WIDTH}:${height}:flags=area`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'inherit'] })
  const ended = new Promise<number | null>((done) => ffmpeg.on('close', done))
  const parts: Buffer[] = []
  for await (const part of ffmpeg.stdout) parts.push(part)
  if ((await ended) !== 0 || !parts.length) throw new Error(`ffmpeg could not read ${file}`)
  return { frames: Buffer.concat(parts), height }
}

if (import.meta.main) {
  const file = process.argv[2]
  if (!file) throw new Error('usage: bun flash.ts film.mp4')
  const { frames, height } = await read(file)
  const { light, red } = measure(frames, height)
  const [top, kind] = red.percent > light.percent ? [red, 'red'] : [light, 'light']
  console.log(
    `${top.percent.toFixed(1)} % of a field flashes more than 3 times in a second, at ${top.at.toFixed(1)} s around ${top.x.toFixed(2)},${top.y.toFixed(2)} (${kind}; light ${light.percent.toFixed(1)}, red ${red.percent.toFixed(1)}) ${file.split(/[\\/]/).at(-1)}`,
  )
}
