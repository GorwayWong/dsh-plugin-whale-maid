import type { ActionSpec } from '../core/model'
import { blank, colors } from './pixels'
/** Integral scan-line artwork. Each element is composed at final resolution. */
export function placeholder(a: ActionSpec) {
  const img = blank(a.frames * 64, 64)
  for (let f = 0; f < a.frames; f++) {
    const id = a.id,
      motion = [0, 1, 0, -1, 0, 1][f],
      beat = id === 'search_web' ? 0 : motion,
      side = a.view === 'side',
      sleep = id === 'sleep'
    let dy =
      id === 'success'
        ? -[0, 2, 4, 3, 1, 0][f]
        : id === 'interact_drag'
          ? -2
          : beat === 1
            ? -1
            : 0
    const dot = (x: number, y: number, c: number) => {
      x = Math.round(x)
      y = Math.round(y + dy)
      if (x >= 0 && x < 64 && y >= 0 && y < 64)
        img.data.set([...colors[c], 255], (y * img.width + f * 64 + x) * 4)
    }
    const box = (x: number, y: number, w: number, h: number, c: number) => {
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) dot(x + i, y + j, c)
    }
    const oval = (x: number, y: number, rx: number, ry: number, c: number) => {
      for (let j = -ry; j <= ry; j++)
        for (let i = -rx; i <= rx; i++)
          if ((i / rx) ** 2 + (j / ry) ** 2 <= 1) dot(x + i, y + j, c)
    }
    const poly = (pts: number[][], c: number) => {
      for (let y = 0; y < 64; y++) {
        const cuts: number[] = []
        pts.forEach(([x1, y1], k) => {
          const [x2, y2] = pts[(k + 1) % pts.length]
          if ((y1 <= y && y < y2) || (y2 <= y && y < y1))
            cuts.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1))
        })
        cuts.sort((a, b) => a - b)
        for (let j = 0; j + 1 < cuts.length; j += 2)
          for (let x = Math.ceil(cuts[j]); x <= cuts[j + 1]; x++) dot(x, y, c)
      }
    }
    const pulse = Math.abs(beat)
    // Whale tail and its pale underside behind the skirt.
    poly(
      [
        [33, 42],
        [42, 48],
        [49, 44],
        [51, 38],
        [49, 32 + beat],
        [54, 34 + beat],
        [59, 30 + beat],
        [58, 37],
        [54, 41],
        [52, 49],
        [45, 54],
        [35, 53],
      ],
      2,
    )
    poly(
      [
        [35, 49],
        [43, 51],
        [51, 46],
        [48, 51],
        [44, 53],
        [37, 53],
      ],
      10,
    )
    box(22, 50, 5, 6, 14)
    box(33, 50, 5, 6, 14)
    box(21, 53, 7, 2, 12)
    box(32, 53, 7, 2, 12)
    oval(24, 57, 4, 2, 0)
    oval(36 + Number(id === 'interact_drag') * beat, 57, 4, 2, 0)
    dot(24, 56, 20)
    dot(36, 56, 20)
    oval(30, 31, 19, 19, 3)
    oval(29, 33, 17, 15, 4)
    for (const x of [13, 16, 42, 45]) {
      oval(x, 38, 4, 7, 5)
      box(x - 2, 42, 3, 3, 6)
    }
    poly(
      [
        [22, 31],
        [37, 31],
        [40, 39],
        [46, 49],
        [39, 52],
        [19, 52],
        [14, 49],
        [20, 38],
      ],
      0,
    )
    poly(
      [
        [23, 32],
        [36, 32],
        [38, 40],
        [43, 48],
        [37, 50],
        [20, 50],
        [17, 48],
        [22, 38],
      ],
      2,
    )
    box(23, 32, 13, 7, 12)
    oval(30, 44, 9, 6, 13)
    box(28, 43, 4, 2, 4)
    dot(32, 42, 4)
    dot(28, 41, 8)
    for (const x of [18, 39]) {
      box(x, 47, 4, 2, 19)
      dot(x + 1, 48, 20)
    }
    for (const x of [20, 37]) {
      oval(x, 36, 4, 4, 1)
      oval(x, 39 + pulse, 3, 2, 14)
    }
    oval(30, 21, 16, 14, 0)
    oval(30, 21, 15, 13, 3)
    oval(side ? 27 : 30, 24, 12, 9, 14)
    for (const x of [15, 20, 25, 30, 35, 40]) {
      oval(
        x + 2,
        12 - Math.round(3 * Math.sin(((x - 15) / 25) * Math.PI)),
        3,
        3,
        12,
      )
    }
    poly(
      [
        [15, 20],
        [19, 14],
        [27, 11],
        [36, 13],
        [43, 19],
        [42, 26],
        [38, 23],
        [35, 18],
        [31, 23],
        [27, 19],
        [22, 24],
        [22, 20],
        [16, 26],
      ],
      4,
    )
    box(22, 14, 4, 1, 5)
    box(35, 16, 3, 1, 5)
    poly(
      [
        [29, 10],
        [30, 6],
        [27, 4],
        [24, 5],
        [22 + beat, 8],
        [24, 3],
        [28, 2],
        [32, 4],
        [33, 8],
      ],
      3,
    )
    for (const x of [11, 46]) {
      const s = x < 30 ? -1 : 1
      poly(
        [
          [x - s * 4, 18],
          [x + s * 5, 23 + beat],
          [x + s * 1, 26 + beat],
          [x - s * 4, 24],
        ],
        1,
      )
      box(x - 1, 24 + beat, 4, 1, 11)
      box(x - 1, 18, 3, 3, 8)
    }
    const eyes = side ? [22, 30] : [23, 35]
    for (const x of eyes) {
      if (sleep || id === 'interact_pet' || (id === 'idle' && f === 2))
        box(x - 1, 25, 4, 1, 1)
      else {
        box(x - 1, 23, 4, 5, 1)
        box(x, 25, 2, 3, 4)
        dot(x, 23, 13)
      }
      box(x - 2, 28, 3, 1, 17)
    }
    dot(29, 29, 16)
    box(27, 33, 6, 2, 1)
    dot(30, 33, 8)
    dy = 0
    if (sleep) {
      // Curl the body onto a whale pillow, compressing the skirt beneath her hair.
      const pose = Buffer.alloc(64 * 64 * 4)
      for (let y = 0; y < 64; y++) {
        const start = (y * img.width + f * 64) * 4
        img.data.copy(pose, y * 256, start, start + 256)
        img.data.fill(0, start, start + 256)
      }
      oval(29, 49, 23, 7, 8)
      oval(29, 51, 22, 4, 9)
      dot(10, 48, 1)
      poly(
        [
          [46, 49],
          [54, 43],
          [54, 48],
          [59, 45],
          [54, 52],
          [48, 53],
        ],
        8,
      )
      for (let y = 0; y < 40; y++)
        for (let x = 0; x < 55; x++) {
          const sy = Math.floor(y * 1.5),
            sx = x + 3,
            p = (sy * 64 + sx) * 4
          if (!pose[p + 3]) continue
          const dx = Math.round(2 + x * 0.8 + y * 0.18),
            dy = 12 + y
          img.data.set(
            pose.subarray(p, p + 4),
            (dy * img.width + f * 64 + dx) * 4,
          )
        }
      box(48, 11 - pulse, 5, 1, 7)
      dot(51, 12 - pulse, 7)
      box(48, 14 - pulse, 5, 1, 7)
    }
    if (id === 'thinking') {
      oval(49, 9, 7, 4, 11)
      for (let i = 0; i <= f % 3; i++) dot(45 + i * 3, 9, 2)
    }
    if (id === 'search_files' || id === 'write_docs') {
      poly(
        [
          [8, 36],
          [17, 34],
          [22, 36],
          [27, 34],
          [31, 34],
          [30, 46],
          [22, 48],
          [8, 45],
        ],
        2,
      )
      box(10, 37, 10, 7, 11)
      box(22, 37, 7, 8, 12)
      box(12, 39 + pulse, 6, 1, 4)
      poly(
        [
          [26, 40],
          [30 + beat, 32],
          [34 + beat, 30],
          [32, 36],
        ],
        8,
      )
    }
    if (['write_code', 'run_command', 'search_web', 'error'].includes(id)) {
      box(3, 34, 16, 12, 0)
      box(5, 36, 12, 7, 2)
      box(6, 38, 6 + beat, 1, 22)
      box(6, 41, 4 + pulse, 1, 9)
      box(9, 46, 4, 3, 1)
      box(3, 49, 17, 2, 10)
    }
    if (id === 'write_code' || id === 'search_web') {
      const x = id === 'write_code' ? 23 : 14 + 2 * motion
      oval(x, 25, 4, 4, 19)
      oval(x, 25, 3, 3, 7)
      dot(x, 25, 2)
      box(x + 3, 28, 2, 4, 18)
    }
    if (id === 'search_web') {
      box(49, 3, 12, 6, 1)
      box(50, 4, 10, 4, 12)
      box(51, 9, 2, 1, 1)
      for (let i = 0; i < Math.min(f + 1, 3); i++) dot(52 + i * 3, 6, 4)
    }
    if (id === 'git_ops') {
      box(8, 36 - pulse, 16, 13, 18)
      box(9, 37 - pulse, 14, 10, 19)
      box(15, 36 - pulse, 3, 13, 8)
      oval(53, 28 + beat, 6, 3, 5)
      dot(51, 27 + beat, 0)
    }
    if (id === 'error') {
      box(48, 5, 3, 7, 21)
      box(48, 14, 3, 2, 21)
    }
    if (id === 'success') {
      for (let j = 0; j < 6; j++)
        box(5 + j * 9, 4 + ((f * 2 + j * 3) % 13), 2, 2, j % 2 ? 20 : 9)
    }
    if (id === 'interact_pet') {
      poly(
        [
          [45, 9],
          [47, 7],
          [49, 9],
          [51, 7],
          [54, 9],
          [49, 15 - pulse],
        ],
        17,
      )
    }
    if (
      ![
        'idle',
        'sleep',
        'thinking',
        'search_files',
        'write_docs',
        'write_code',
        'run_command',
        'search_web',
        'error',
        'git_ops',
        'success',
        'interact_pet',
        'interact_drag',
      ].includes(id)
    ) {
      if (/审阅|红框|review/i.test(a.story)) {
        for (const x of eyes) {
          box(x - 3, 22, 7, 1, 21)
          box(x - 3, 27, 7, 1, 21)
          box(x - 3, 23, 1, 4, 21)
          box(x + 3, 23, 1, 4, 21)
        }
        box(23, 23, 6, 1, 21)
        poly(
          [
            [21, 43],
            [26 + beat, 35],
            [28 + beat, 35],
            [23, 43],
          ],
          21,
        )
      }
      box(8, 33, 15, 15, 11)
      box(10, 36, 10, 2, 2)
      box(11, 42, 3, 2, 21)
      box(14, 40 - pulse, 4, 2, 21)
    }
  }
  return img
}
