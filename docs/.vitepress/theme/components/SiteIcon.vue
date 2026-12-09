<script setup>
// 16x16 픽셀 고래. '#'가 채워진 칸, '.'는 빈 칸 (눈은 비워 둔 한 칸)
const ROWS = [
  '................',
  '...........#.#..',
  '............#...',
  '................',
  '.#.#....####....',
  '.###..#########.',
  '..##.###########',
  '...#############',
  '...#########.###',
  '..##############',
  '.###############',
  '..#############.',
  '....#########...',
  '................',
  '................',
  '................',
]

// 가로로 이어진 칸을 하나의 rect로 합침
const rects = []
ROWS.forEach((row, y) => {
  const re = /#+/g
  let m
  while ((m = re.exec(row))) rects.push({ x: m.index, y, w: m[0].length })
})
</script>

<template>
  <svg
    viewBox="0 0 16 16"
    xmlns="http://www.w3.org/2000/svg"
    fill="currentColor"
    shape-rendering="crispEdges"
    aria-hidden="true"
  >
    <rect v-for="(r, i) in rects" :key="i" :x="r.x" :y="r.y" :width="r.w" height="1" />
  </svg>
</template>
