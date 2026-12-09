// 입자별로 고정되는 투명도 후보
const OPACITIES = [0.5, 0.6, 0.7, 0.8, 0.9]

// 눈송이 데이터 초기화
export const initSnowFlakes = (count, width, height) => {
  return Array.from({ length: count }, () => ({
    x: Math.random() * width,
    y: Math.random() * -height,
    r: Math.random() * 2 + 1,
    speed: (Math.random() * 2 + 1) * 30, // 픽셀/초
    opacity: OPACITIES[Math.floor(Math.random() * OPACITIES.length)],
    swing: Math.random() * 0.5 + 0.2,
    step: Math.random() * Math.PI * 2,
    p: 2 + Math.floor(Math.random() * 3), // 픽셀 한 칸 크기 (2~4px)
    cross: Math.random() < 0.15 // 큰 입자는 십자(+) 모양
  }))
}

// 눈송이 그리기 & 이동 (fillRect만 사용, 픽셀 격자에 맞춤)
export const snowEffect = (ctx, f, deltaTime, canvas) => {
  const P = f.p
  const gx = Math.round(f.x / P) * P
  const gy = Math.round(f.y / P) * P

  ctx.globalAlpha = f.opacity
  ctx.fillStyle = '#ffffff'
  if (f.cross) {
    ctx.fillRect(gx, gy - P, P, P)
    ctx.fillRect(gx - P, gy, P * 3, P)
    ctx.fillRect(gx, gy + P, P, P)
  } else {
    ctx.fillRect(gx, gy, P, P)
  }
  ctx.globalAlpha = 1

  f.y += f.speed * deltaTime
  f.step += 2 * deltaTime
  f.x += Math.sin(f.step) * (f.swing * deltaTime * 10)

  if (f.y > canvas.height) {
    f.y = -10
    f.x = Math.random() * canvas.width
  }
}
