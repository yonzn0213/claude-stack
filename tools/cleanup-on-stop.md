# cleanup-on-stop

| 항목 | 내용 |
|---|---|
| 유형 | Hook (자체 제작) |
| 상태 | Trial |
| 원본 | [`hooks/cleanup-on-stop.js`](../hooks/cleanup-on-stop.js) |
| 라이선스 | MIT (저장소 라이선스) |
| 버전 | — |
| 도입일 | 2026-12-09 |
| 최종 확인 | 2026-12-09 |

## 개요

Claude Code Stop hook. 응답 종료 시점에 이번 작업의 변경 코드를 2단계로 정리.

1. 린터: 변경된 코드 파일만 모아 1회 실행, 위반 시 수정 요청
2. 정리 리뷰: 변경 코드 30줄 이상이면 새 서브에이전트에 과잉 주석 · 미사용 코드 · 과설계 제거 위임

## 도입 배경

- AI 생성 코드의 반복 문제: 코드 동작을 되풀이하는 주석, 미사용 코드, 발생 불가 경우에 대한 방어 코드, 단일 사용처 추상화
- CLAUDE.md 규칙(「주석은 '왜'만」)만으로는 준수가 일정하지 않음 → 기계적 장치로 강제
- 작성 에이전트는 자기 코드를 "필요해서 넣은 것"으로 판단해 제거 누락 → 새 컨텍스트 서브에이전트로 리뷰 분리

## 설계

| 단계 | 판정 주체 | 대상 | 조건 |
|---|---|---|---|
| 린터 | 기계 (ESLint · Ruff · PMD) | 미사용 변수 · import 등 | 변경 코드 파일 존재 |
| 정리 리뷰 | LLM 서브에이전트 | 과잉 주석 · 방어 코드 · 과설계 | 변경 코드 30줄 이상 (`MIN_REVIEW_LINES`) |

린터별 적용 방식

| 언어 | 린터 | 레포 설정 있음 | 레포 설정 없음 |
|---|---|---|---|
| JS · TS · LWC | ESLint | 레포 설치본 + 레포 규칙 | 미실행 (npx 자동 다운로드 금지) |
| Python | Ruff | 레포 규칙 | `F401`, `F811`, `F841` (미사용 항목만) |
| Apex | PMD 6 | 레포 ruleset (`*pmd*.xml`) | `UnusedLocalVariable`만 |

변경 추적

- 현재 작업 트리(미추적 신규 파일 포함)를 임시 index로 git tree 객체화 — 실제 index 불변
- 검사 완료 시점의 tree를 레포별로 기록, 이후 변경분만 검사 → 동일 변경 재검사 없음
- HEAD 변경(커밋) 시 기준점을 HEAD tree로 초기화
- `stop_hook_active` 재진입 시 위임한 단계만 완료 처리 후 통과 → 무한 차단 방지

편집 시점(PostToolUse)이 아닌 종료 시점(Stop)을 택한 이유

- LWC ESLint 1회 실행 22~70초 실측 (설정 로딩 비용) → 편집마다 실행 시 작업 중단
- 종료 시점 일괄 실행으로 실행 비용 1회로 축소

## 사용 범위

| 적용 | 비적용 |
|---|---|
| 세션 작업 폴더가 속한 git 레포 | git 레포가 아닌 폴더 |
| 코드 확장자 (`.js` `.ts` `.py` `.cls` `.trigger` `.html` `.css` 등) | 문서 · 데이터 · 설정 파일, `node_modules` · `dist` · 압축본 |
| 이번 세션에서 생성한 변경 | 사용자가 직접 수정한 코드 (안내문에서 정리 제외 지시) |

## 중복 관계

| 대안 | 관계 |
|---|---|
| Claude Code 기본 `/simplify` | 같은 목적의 수동 호출 스킬. 자동 실행 수단이 없어 본 hook으로 강제 |
| 커뮤니티 `deslop` 스킬 (brianlovin/claude-config, davila7/claude-code-templates 등) | 정리 원칙(동작 보존 · '왜' 주석 유지 · 불확실 시 유지)을 서브에이전트 지시문에 반영. 별도 설치 안 함 |
| pstack(Cursor 플러그인) `no-comments` · `unslop` | Cursor 전용 라우터 구조. 기존 superpowers와 역할 중복으로 미도입 |
| pre-commit 단계 `knip` · `vulture` | 파일 단위 미사용 export · 파일 탐지. 본 hook의 범위 밖, 레포별 적용 예정 |

## 평가 기준

| 항목 | 통과 조건 |
|---|---|
| 정리 실효성 | 정리 리뷰 발동 건 중 실제 제거 · 수정 발생 비율 50% 이상 |
| 동작 보존 | 정리로 인한 테스트 실패 · 기능 회귀 0건 |
| 대기 시간 | 린터만 실행되는 턴의 추가 대기 60초 이내 |
| 루프 | 연속 차단 0건 |
| 오탐 | 사용자 직접 수정 코드 정리 0건 |

## 운영 리스크

| 리스크 | 점검 신호 | 대응 |
|---|---|---|
| 종료 대기 시간 증가 | JS 변경 턴마다 30초 이상 대기 | 린터 대상 축소 또는 `MIN_REVIEW_LINES` 상향 |
| 서브에이전트 비용 | 짧은 작업에도 정리 리뷰 반복 발동 | 기준 줄 수 상향 |
| 다른 레포 변경 누락 | 세션 폴더 밖 레포 파일 수정 | 현재 한계로 수용, 필요 시 PostToolUse에서 수정 경로 수집 |
| git 미참조 객체 누적 | `.git/objects` 크기 증가 | `git gc`로 정리 (자동 gc 대상) |
| hook 오류 | 응답 종료 지연 · 오류 표시 | 모든 오류 통과 처리(fail-open), `/hooks`에서 해제 |

## 설치 · 제거

```bash
# 설치: 스크립트 복사 후 ~/.claude/settings.json hooks.Stop 배열에 추가
cp hooks/cleanup-on-stop.js ~/.claude/hooks/
#   { "type": "command",
#     "command": "node \"~/.claude/hooks/cleanup-on-stop.js\"",
#     "timeout": 150,
#     "statusMessage": "변경 코드 린트·정리 점검" }

# 제거: settings.json 항목 삭제 후
rm ~/.claude/hooks/cleanup-on-stop.js ~/.claude/cleanup-on-stop-state.json
```

## 결정 이력

| 날짜 | 상태 | 사유 |
|---|---|---|
| 2026-12-09 | Trial | AI 생성 코드의 과잉 주석 · 미사용 코드 자동 정리 수단 부재. 편집 시점 린터안은 ESLint 실행 시간(22~70초)으로 폐기, 종료 시점 일괄 실행으로 변경. 임시 레포 6개 시나리오 · LWC 레포 ESLint 실측 통과 |
