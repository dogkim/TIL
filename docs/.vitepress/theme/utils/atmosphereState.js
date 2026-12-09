import { ref } from 'vue'

const KEY = 'til-atmosphere'

// 눈/벚꽃 효과 켜짐 여부 (기본값 켜짐). 헤더 토글과 Atmosphere.vue가 같이 씀
export const atmosphereOn = ref(true)

let loaded = false

// 브라우저에서만 호출할 것 (onMounted 안). SSR에서는 localStorage를 건드리지 않음
export function loadAtmosphere() {
  if (loaded || typeof window === 'undefined') return
  loaded = true
  try {
    if (window.localStorage.getItem(KEY) === 'off') atmosphereOn.value = false
  } catch {
    // localStorage 접근이 막힌 환경: 기본값 유지
  }
}

export function toggleAtmosphere() {
  atmosphereOn.value = !atmosphereOn.value
  try {
    window.localStorage.setItem(KEY, atmosphereOn.value ? 'on' : 'off')
  } catch {
    // 저장 실패는 무시
  }
}
