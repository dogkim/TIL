// 프로젝트 소개 카드 데이터. 키는 docs/computer/project/ 아래 폴더 이름.
// 여기에 있는 프로젝트는 소개 카드로, 없는 프로젝트는 노트 개수·업데이트 날짜만 보여 줌.
// 새 프로젝트를 소개하려면 이 파일에 한 항목만 추가하면 된다.
export default {
  imfoster: {
    year: '2026.08',
    role: 'Solo',
    description: '대학 공지·채용 정보를 크롤링해 개인 맞춤 알림을 보내는 자동화 봇.',
    tags: ['Python', 'FastAPI', 'PostgreSQL'],
  },
  Zing: {
    year: '2026.08',
    role: '2인 개발 (FE 제외 전반)',
    description: '일기 기반 매칭으로 교환학생과 한국 학생을 자동 번역으로 이어주는 소셜 앱.',
    tags: ['Expo', 'TypeScript', 'Supabase'],
  },
}
