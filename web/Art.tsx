import { memo } from 'react'

function random(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
}
function ridge(heights: number[], seed: number) {
  const rand = random(seed)
  function segment(a: number, b: number, steps: number): number[] {
    if (!steps) return [a]
    const m = (a + b) / 2 + (rand() - 0.5) * Math.pow(2, steps * 0.83) * 1.4
    return [...segment(a, m, steps - 1), ...segment(m, b, steps - 1)]
  }
  const points = heights.flatMap((h, i) => (i ? segment(heights[i - 1], h, 6) : []))
  return (
    'M0 940 ' +
    points.map((y, x) => ((1440 * x) / points.length).toFixed(1) + ',' + y.toFixed(1)).join(' ') +
    ' 1440,' +
    heights.at(-1) +
    ' V940Z'
  )
}
function pine(seed: number) {
  const rand = random(seed)
  let path = 'M-2 0L0 -110L2 0Z'
  for (let i = 0; i < 90; i++) {
    const y = -107 + rand() * 82,
      w = (rand() - 0.5) * (112 + y) * 0.65
    path +=
      'M0 ' +
      (y - 6) +
      'l' +
      w +
      ' ' +
      Math.abs(w) * 0.72 +
      ' -' +
      Math.abs(w) * 0.1 +
      ' -4 0 6 L0 ' +
      y +
      'Z'
  }
  return path
}
const layers = [
  [335, 435, 350, 472, 499, 480, 558, 495, 442, 347, 398, 216, 310],
  [370, 426, 507, 473, 550, 648, 556, 575, 516, 408, 358, 415, 315],
  [420, 540, 492, 590, 624, 686, 600, 637, 530, 473, 526, 379, 411],
  [495, 590, 650, 744, 825, 853, 836, 769, 656, 585, 491, 554, 433],
  [605, 694, 752, 870, 949, 956, 950, 870, 824, 759, 714, 628, 584],
  [693, 769, 893, 940, 960, 960, 960, 940, 920, 877, 805, 734, 655],
]
const inks = ['#c8dcd5', '#aacbc2', '#80b4ad', '#579a96', '#306f70', '#154f54']
export const Scenery = memo(function Scenery() {
  const rand = random(1758)
  return (
    <svg className="scene" viewBox="0 0 1440 940" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        {inks.map((c, i) => (
          <linearGradient id={'mount' + i} key={c} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor={c} />
            <stop offset={i < 4 ? '.68' : '1'} stopColor={i < 4 ? '#ebf3ed' : '#21595a'} />
          </linearGradient>
        ))}
        <filter id="paper">
          <feTurbulence type="fractalNoise" baseFrequency=".44" numOctaves="3" stitchTiles="stitch" />
        </filter>
        {[1, 2, 3].map((i) => (
          <path key={i} id={'pine' + i} d={pine(i * 177)} />
        ))}
      </defs>
      <svg x="120" y="206" width="156" height="156" viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="49" fill="#efd1a3" opacity=".69" />
      </svg>
      {layers.map((a, i) => (
        <g key={i}>
          <path d={ridge(a, i + 41)} fill={'url(#mount' + i + ')'} />
          {i > 2 &&
            [0, 1].map((side) =>
              Array.from({ length: 125 }, (_, j) => {
                const x = rand() * 395,
                  t = x / 120,
                  k = Math.floor(t),
                  v = side ? [...a].reverse() : a
                const y = v[k] + (v[k + 1] - v[k]) * (t - k) + rand() * 65 + 18
                return (
                  <use
                    key={j}
                    href={'#pine' + ((j % 3) + 1)}
                    fill={inks[i]}
                    transform={
                      'translate(' +
                      (side ? 1440 - x : x) +
                      ' ' +
                      y +
                      ')scale(' +
                      (rand() + 0.2) * (i - 2) * 0.37 +
                      ')'
                    }
                  />
                )
              }),
            )}
        </g>
      ))}
      <g transform="translate(42 -15)" fill="#204c4d" opacity=".82">
        {[
          [576, 214, 1],
          [614, 199, 0.6],
          [630, 229, 0.74],
          [684, 200, 0.46],
          [646, 184, 0.47],
          [668, 237, 0.35],
        ].map(([x, y, s]) => (
          <path
            key={x}
            transform={'translate(' + x + ' ' + y + ')scale(' + s + ')'}
            d="M-17 -7Q-7 -7 0 1Q9 -6 19 -4Q9 -3 0 5Q-8 -4 -17 -7"
          />
        ))}
      </g>
      <path filter="url(#paper)" opacity=".17" d="M0 0H1440V940H0Z" />
    </svg>
  )
})

export function StoneDefs() {
  return (
    <defs>
      <radialGradient id="B" cx=".33" cy=".21" r=".81">
        <stop stopColor="#686d6f" />
        <stop offset=".38" stopColor="#303638" />
        <stop offset=".87" stopColor="#0c1012" />
        <stop offset="1" stopColor="#242a2c" />
      </radialGradient>
      <radialGradient id="W" cx=".37" cy=".23" r=".8">
        <stop stopColor="#fff" />
        <stop offset=".6" stopColor="#fffcf5" />
        <stop offset=".93" stopColor="#c7c6bd" />
        <stop offset="1" stopColor="#e2ded2" />
      </radialGradient>
      <linearGradient id="wood" x2=".86" y2="1">
        <stop stopColor="#f2ce90" />
        <stop offset=".5" stopColor="#efbc76" />
        <stop offset="1" stopColor="#e3a85b" />
      </linearGradient>
      <filter id="grain">
        <feTurbulence
          type="fractalNoise"
          baseFrequency=".036 .54"
          numOctaves="3"
          stitchTiles="stitch"
        />
        <feColorMatrix type="saturate" values="0" />
      </filter>
    </defs>
  )
}
const stones = [
  [4, 1],
  [3, 2],
  [2, 3],
  [6, 2],
  [2, 6],
  [2, 5],
  [3, 4],
  [4, 4],
  [5, 3],
  [4, 3],
  [5, 4],
  [4, 5],
  [5, 5],
  [6, 5],
  [3, 6],
  [6, 6],
  [5, 7],
  [3, 5],
  [6, 4],
]
const gomokuStones = [
  [7, 7],
  [7, 6],
  [6, 7],
  [8, 7],
  [8, 8],
  [9, 8],
  [6, 6],
  [8, 6],
  [7, 8],
  [7, 9],
  [5, 7],
  [9, 6],
  [6, 8],
  [10, 6],
  [11, 6],
  [5, 5],
  [9, 9],
  [9, 7],
  [8, 9],
  [6, 9],
  [5, 6],
  [10, 8],
  [10, 10],
]
export const Illustration = memo(function Illustration({ gomoku }: { gomoku: boolean }) {
  const intervals = gomoku ? 14 : 8
  const scale = 8 / intervals
  const near = gomoku ? 3 : 2,
    far = intervals - near,
    center = intervals / 2
  const point = (x: number, y: number) => [
    285 + ((x - 4) * 47 + (y - 4) * -20) / (1 - (y - 4) * 0.016),
    181 + ((y - 4) * 31 + (x - 4) * 11) / (1 - (y - 4) * 0.016),
  ]
  const grid = (x: number, y: number) => point(x * scale, y * scale)
  const edge = [
    [-0.55, -0.55],
    [8.55, -0.55],
    [8.55, 8.55],
    [-0.55, 8.55],
  ]
    .map(([x, y]) => point(x, y).join(','))
    .join(' ')
  return (
    <svg viewBox="-85 -35 740 495" className="art" aria-hidden="true">
      <StoneDefs />
      <defs>
        <linearGradient id="side">
          <stop stopColor="#b66e34" />
          <stop offset=".695" stopColor="#dfa258" />
          <stop offset=".7" stopColor="#a05c2c" />
          <stop offset="1" stopColor="#8e5025" />
        </linearGradient>
        <filter id="soft" x="-50%" y="-80%" width="200%" height="300%">
          <feGaussianBlur stdDeviation="12" />
        </filter>
        <filter id="shade" x="-50%" y="-80%" width="200%" height="300%">
          <feGaussianBlur stdDeviation="2.5" />
        </filter>
      </defs>
      <polygon
        points={edge}
        transform="translate(0 58)"
        fill="#143634"
        opacity=".46"
        filter="url(#soft)"
      />
      {Array.from({ length: 18 }, (_, i) => (
        <polygon
          key={i}
          points={edge}
          fill="url(#side)"
          stroke="url(#side)"
          strokeLinejoin="round"
          strokeWidth="5"
          transform={'translate(0 ' + (36 - 2 * i) + ')'}
        />
      ))}
      <polygon
        points={edge}
        fill="url(#wood)"
        stroke="#ffd599"
        strokeWidth="5"
        strokeLinejoin="round"
      />
      <clipPath id="cut">
        <polygon points={edge} />
      </clipPath>
      <g clipPath="url(#cut)">
        <rect
          width="800"
          height="590"
          x="-100"
          y="-100"
          opacity=".32"
          filter="url(#grain)"
          transform="rotate(13)"
        />
      </g>
      {Array.from({ length: intervals + 1 }, (_, i) => (
        <path
          key={i}
          d={'M' + grid(i, 0) + 'L' + grid(i, intervals) + 'M' + grid(0, i) + 'L' + grid(intervals, i)}
          fill="none"
          stroke="#68401d"
          strokeWidth={i % intervals ? 1.55 * scale : 2.5}
        />
      ))}
      {[
        [near, near],
        [far, near],
        [center, center],
        [near, far],
        [far, far],
      ].map(([x, y]) => (
        <ellipse
          key={x + ',' + y}
          cx={grid(x, y)[0]}
          cy={grid(x, y)[1]}
          rx={5 * scale}
          ry={3.6 * scale}
          fill="#543415"
        />
      ))}
      {(gomoku ? gomokuStones : stones)
        .map(([x, y], i) => ({ x, y, i, p: grid(x, y) }))
        .sort((a, b) => a.p[1] - b.p[1])
        .map(({ i, y, p }) => (
          <g
            key={i}
            transform={'translate(' + p + ')scale(' + scale * (1 + 0.022 * (y * scale - 4)) + ')'}
          >
            <ellipse cx="3" cy="4" rx="24" ry="16" opacity=".55" filter="url(#shade)" fill="#402208" />
            <ellipse rx="23" ry="16.8" cy="-1" fill={i % 2 ? '#b2a38a' : '#171612'} />
            <ellipse rx="23" ry="16.8" cy="-5" fill={i % 2 ? 'url(#W)' : 'url(#B)'} />
          </g>
        ))}
    </svg>
  )
})
