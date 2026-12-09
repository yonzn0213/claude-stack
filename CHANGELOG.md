# CHANGELOG

최신순. `날짜 | 도구 | 변경 | 사유`

| 날짜 | 도구 | 변경 | 사유 |
|---|---|---|---|
| 2026-12-09 | cleanup-on-stop | Trial (자체 제작 Stop hook 등록) | AI 생성 코드의 과잉 주석 · 미사용 코드 · 과설계 자동 정리 수단 부재. 편집 시점 린터안은 ESLint 1회 22~70초로 폐기 |
| 2026-12-01 | Herdr | nap 자동 휴면 기준 4시간 → 16시간, 자동화 세션 제외(경로 목록 · 반복 · 예약 도구 사용 기록) | 첫날 밤 자동 휴면 9건 중 블로그 자동화 세션 4건 포함 |
| 2026-11-30 | Herdr | nap 개선: 초안 감지 · 실행 옵션 유지 · 빈 세션 거부 · y 재개 · 자동 휴면 | 커뮤니티 플러그인 3종 설계 비교, `/exit` 입력 방식의 초안 전송 위험 |
| 2026-11-30 | Herdr | 운용 보조 스크립트 nap 추가 (`/nap`, `nap.ps1 -Pick`) | 회신 대기 idle 세션의 메모리 점유(16개 4.3GB), 종료 시 대기 사실 망각 |
| 2026-11-10 | apps-in-toss-community (agent-plugin · console-cli · devtools) | Hold (미설치) | 비공식 커뮤니티 프로젝트, README에 유지보수 종료 명시, console-cli는 콘솔 자격증명 저장 방식. 공식 ait CLI · @apps-in-toss/devtools로 대체 |
| 2026-11-10 | writing-korean-product-ux | Trial (자체 제작) | 기본 모델의 한국어 UI 문구가 국내 가이드와 어긋남(다이얼로그 취소, 뜻 없는 결과), 구독·동의 화면의 국내 법 기준 부재 |
| 2026-11-05 | mattpocock/skills | git-guardrails 레포별 push 확인 생략 목록 | 단독 관리 레포에서 push 확인이 작업 흐름만 중단 |
| 2026-11-05 | Herdr | Trial (0.9.5 설치) | 설치 스크립트 검토 완료, 평가 기준 대비 운용 시작 |
| 2026-11-05 | mattpocock/skills | git-guardrails 개작판 Trial (hook 등록) | 원본의 PowerShell 우회 · 일반 push 전면 차단 문제 보완 |
| 2026-11-05 | Herdr | 설치 스크립트 검토 완료 | SHA-256 검증 · 사용자 PATH만 변경 · 관리자 권한 불요 확인 |
| 2026-11-05 | design-taste-frontend · ui-ux-pro-max · impeccable | 라이선스 확인 (MIT · MIT · Apache-2.0) | 공개 문서 기재 |
| 2026-11-05 | Herdr | Assess 등록 | 동시 세션 5개 이상 운용 시 입력 대기 세션 식별 비용 증가 |
| 2026-11-05 | mattpocock/skills | Assess 등록 | superpowers 미보유 영역(git 안전장치, 계획 검증) 보완 후보 |
| 2026-10-30 | superpowers | 7.0.0 업데이트 | 자동 업데이트(`latest` 채널) |
| 2026-09-11 | impeccable | Adopt (4.3.1) | 구현 UI 점검 수단 부재 |
| 2026-09-11 | design-taste-frontend | Adopt | 신규 UI의 템플릿성 디자인 반복 |
| 2026-09-11 | ui-ux-pro-max | Adopt | 프로젝트 초기 디자인 방향 선정 기준 부재 |
| 2026-04-02 | superpowers | Adopt | 기능 개발 시 설계 · 테스트 단계 누락 방지 |
