const COLORS = ['#f4a6b8', '#ffc9d4']

// 90도 단위 회전별 꽃잎 모양. [col, row, w, h] (칸 단위). 모서리 한 칸을 비움.
const SHAPES = [
  [[0, 0, 1, 1], [0, 1, 2, 2]], // 2x3, 오른쪽 위 비움
  [[0, 0, 3, 1], [0, 1, 2, 1]], // 3x2, 오른쪽 아래 비움
  [[0, 0, 2, 2], [1, 2, 1, 1]], // 2x3, 왼쪽 아래 비움
  [[1, 0, 2, 1], [0, 1, 3, 1]]  // 3x2, 왼쪽 위 비움
]

const newRotInterval = () => 0.5 + Math.random() * 0.5

// 벚꽃잎 데이터 초기화
export const initCherryPetals = (count, width, height) => {
  return Array.from({ length: count }, () => ({
    x: Math.random() * width,
    y: Math.random() * -height,
    r: Math.random() * 3 + 2,
    speed: (Math.random() * 2 + 1) * 20,
    opacity: Math.random() * 0.3 + 0.65, // 입자별 고정값
    swing: Math.random() * 0.8 + 0.2,
    step: Math.random() * Math.PI * 2,
    rotation: Math.floor(Math.random() * 4), // 0~3 (90도 단위)
    rotationSpeed: Math.random() < 0.5 ? 1 : -1, // 회전 방향
    rotTimer: Math.random(),
    rotInterval: newRotInterval(),
    p: 2 + Math.floor(Math.random() * 3), // 픽셀 한 칸 크기 (2~4px)
    color: COLORS[Math.random() < 0.5 ? 0 : 1]
  }))
}

// 벚꽃잎 그리기 & 이동 (fillRect만 사용, 픽셀 격자에 맞춤)
export const cherryEffect = (ctx, f, deltaTime, canvas) => {
  const P = f.p
  const gx = Math.round(f.x / P) * P
  const gy = Math.round(f.y / P) * P
  const rects = SHAPES[f.rotation]

  ctx.globalAlpha = f.opacity
  ctx.fillStyle = f.color
  for (let i = 0; i < rects.length; i++) {
    const s = rects[i]
    ctx.fillRect(gx + s[0] * P, gy + s[1] * P, s[2] * P, s[3] * P)
  }
  ctx.globalAlpha = 1

  f.y += f.speed * deltaTime
  f.step += 1 * deltaTime
  f.x += Math.sin(f.step) * (f.swing * deltaTime * 25)

  f.rotTimer += deltaTime
  if (f.rotTimer >= f.rotInterval) {
    f.rotTimer = 0
    f.rotInterval = newRotInterval()
    f.rotation = (f.rotation + f.rotationSpeed + 4) % 4
  }

  if (f.y > canvas.height) {
    f.y = -20
    f.x = Math.random() * canvas.width
    f.rotation = Math.floor(Math.random() * 4)
  }
}
