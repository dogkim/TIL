<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useData } from 'vitepress'

// 💡 쪼갠 파일에서 초기화와 그리기 함수를 모두 가져옵니다.
import { initSnowFlakes, snowEffect } from '../utils/snow.js'
import { initCherryPetals, cherryEffect } from '../utils/cherryBlossom.js'
import { atmosphereOn, loadAtmosphere } from '../utils/atmosphereState.js'

const { frontmatter, isDark } = useData()
const canvasRef = ref(null)

// 홈에서, 토글이 켜져 있을 때만 그림
const active = computed(() => frontmatter.value.layout === 'home' && atmosphereOn.value)

let animationId = null
let lastTime = 0
let flakes = [] // 입자 데이터를 담을 배열

const initParticles = (width, height) => {
  // 💡 테마에 맞춰 다른 초기화 함수를 호출합니다.
  if (isDark.value) {
    flakes = initSnowFlakes(120, width, height)
  } else {
    flakes = initCherryPetals(80, width, height)
  }
}

const draw = (currentTime) => {
  if (!active.value) {
    animationId = null
    return
  }

  const canvas = canvasRef.value
  if (!canvas) {
    animationId = null
    return
  }
  const ctx = canvas.getContext('2d')

  if (!lastTime) lastTime = currentTime
  let deltaTime = (currentTime - lastTime) / 1000
  if (deltaTime > 0.1) deltaTime = 0.1
  lastTime = currentTime

  ctx.clearRect(0, 0, canvas.width, canvas.height)

  flakes.forEach(f => {
    if (isDark.value) {
      snowEffect(ctx, f, deltaTime, canvas)
    } else {
      cherryEffect(ctx, f, deltaTime, canvas)
    }
  })

  animationId = requestAnimationFrame(draw)
}

const stop = () => {
  if (animationId) cancelAnimationFrame(animationId)
  animationId = null
  flakes = []
}

const start = () => {
  const canvas = canvasRef.value
  if (!canvas) return

  canvas.width = window.innerWidth
  canvas.height = window.innerHeight

  initParticles(canvas.width, canvas.height)
  lastTime = 0

  if (animationId) cancelAnimationFrame(animationId)
  animationId = requestAnimationFrame(draw)
}

// 브라우저에서만 호출됨 (onMounted 이후 / post-flush 워처)
const sync = () => {
  if (active.value) start()
  else stop()
}

const onResize = () => {
  if (active.value) start()
}

// flush: 'post' → v-if로 캔버스가 DOM에 붙은 뒤에 실행되므로 setTimeout으로 기다릴 필요가 없음.
// immediate를 쓰지 않아 SSR 중에는 실행되지 않음.
watch([active, isDark], sync, { flush: 'post' })

onMounted(() => {
  loadAtmosphere()
  window.addEventListener('resize', onResize)
  // ClientOnly가 마운트 직후 다시 그려서 캔버스를 붙이므로 한 틱 기다림
  nextTick(sync)
})

onUnmounted(() => {
  window.removeEventListener('resize', onResize)
  stop()
})
</script>

<template>
  <ClientOnly>
    <canvas
      v-if="active"
      ref="canvasRef"
      class="atmosphere-canvas"
      aria-hidden="true"
    />
  </ClientOnly>
</template>

<style scoped>
.atmosphere-canvas {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  pointer-events: none;
  /* 헤더(20)·모바일 사이드바(30) 위, 검색 팔레트(100) 아래 */
  z-index: 90;
  display: block;
  transform: translateZ(0);
}
</style>
