# Herdr

| 항목 | 내용 |
|---|---|
| 유형 | CLI (터미널 멀티플렉서) |
| 상태 | Trial |
| 원본 | https://github.com/herdrdev/herdr |
| 라이선스 | Apache-2.0 |
| 버전 | 0.9.5 (stable, x86_64-pc-windows-msvc) |
| 도입일 | 2026-11-05 |
| 최종 확인 | 2026-11-30 |

## 개요

코딩 에이전트 다중 실행용 터미널 멀티플렉서. Rust 단일 바이너리로 기존 터미널 내부에서 동작.

- 워크스페이스 · 타일형 pane, pane별 독립 PTY
- pane별 에이전트 상태 표시(working / blocked / idle) — hook 없이 포그라운드 프로세스와 출력 기반 판별
- 백그라운드 서버 기반 detach · reattach, 재시작 시 레이아웃 복원 및 지원 에이전트 세션 resume
- SSH 다중 호스트, CLI · 소켓 API, 플러그인
- 지원 에이전트: Claude Code, Codex, Cursor, OpenCode 등

## 도입 배경

Claude Code 세션 5개 이상 동시 운용 시, 권한 승인 대기 중인 세션을 찾기 위해 창을 순회해야 하는 문제.

## 설치 스크립트 검토 (`install.ps1`, 2026-11-05)

| 항목 | 결과 |
|---|---|
| 다운로드 출처 | `herdr.dev/latest.json` 매니페스트 → 바이너리는 GitHub Releases(`herdrdev/herdr`) |
| 무결성 검증 | SHA-256 필수 — 체크섬 누락 · 불일치 시 설치 중단 |
| 설치 위치 | `%USERPROFILE%\.herdr\packages\standalone\releases\<버전>`, junction `%LOCALAPPDATA%\Programs\Herdr\bin` |
| 시스템 변경 | 사용자 PATH(`HKCU\Environment`) 앞에 설치 경로 추가. 관리자 권한 · HKLM 변경 없음 |
| 기타 | 이전 버전 3개 보존(`-Retain`), 외부 프로세스 실행 · 원격 코드 평가 없음 |
| Windows 채널 | stable 매니페스트에 `windows-x86_64` 포함(0.9.5). 스크립트에 stable 미포함 시 preview로 전환하는 코드가 남아 있어 최근 stable 편입으로 판단 |

## 적용 방안

- Windows 네이티브 우선
  - 업무 도구(Outlook COM, sf CLI 인증, 작업 스케줄러)가 Windows 환경에 종속되어 WSL 내 실행 시 동작 불가
- 비긴급 세션 2~3개로 한정해 1일 운용 후 판정

## 평가 기준

| 항목 | 통과 조건 |
|---|---|
| 상태 판별 | Claude Code 권한 승인 대기 시 blocked 표시 정확 |
| 세션 유지 | 클라이언트 종료 후 reattach 시 세션 유지 |
| 한글 처리 | 한글 입력 · 출력 깨짐 없음 |
| 안정성 | 1일 운용 중 비정상 종료 없음 |

## 운영 리스크

| 리스크 | 점검 신호 | 대응 |
|---|---|---|
| Windows 빌드의 stable 편입 직후 단계 | 렌더링 오류, 비정상 종료 | 이슈 트래커 확인, 재현 시 Hold |
| 빠른 릴리스 주기(0.9.4 → 0.9.5 핫픽스)와 0.x 버전의 설정 · 단축키 변경 가능성 (prefix `ctrl+s` → `ctrl+b` 변경 이력) | 업데이트 후 단축키 미동작 | 업데이트 전 릴리스 노트 확인 |
| 출력 패턴 기반 상태 판별 | Claude Code UI 변경 후 상태 오표시 | 공식 integration 적용 여부 검토 |
| 라이선스 변경 이력 (0.1.0 AGPL-3.0 → Apache-2.0) | — | 업무 환경 도입 시 해당 시점 라이선스 재확인 |

## 설치 · 제거

```powershell
# 설치 (Windows)
powershell -ExecutionPolicy Bypass -c "irm https://herdr.dev/install.ps1 | iex"

# 제거
Remove-Item -Recurse -Force "$env:USERPROFILE\.herdr", "$env:LOCALAPPDATA\Programs\Herdr"
# 사용자 PATH에서 %USERPROFILE%\.herdr\packages\standalone\releases\<버전> 항목 삭제
```

```bash
# macOS / Linux
curl -fsSL https://herdr.dev/install.sh | sh   # 또는 brew install herdr
```

## 운용 보조 — nap (회신 대기 세션 휴면)

회신 대기 등으로 당분간 입력이 없는 세션을 종료하고, 같은 pane에 재개용 이름표만 남기는 자체 스크립트.

| 항목 | 내용 |
|---|---|
| 배경 | idle 세션도 세션당 약 270MB 점유(2026-11-30 실측: Claude 세션 16개 4.3GB, RAM 15.7GB 중 여유 1GB). 종료 시 대기 사실 망각 우려 |
| 수동 | 세션 안 `/nap`(사용자 호출 전용 스킬) 또는 `nap.ps1 -Pick`(idle 세션 다중 선택) |
| 자동 | `nap-watch.ps1` — 포커스 없이 idle · done 상태가 16시간(960분)간 불변(`state_change_seq` 기준)이면 휴면. 작업 스케줄러 `ClaudeNapWatch`(로그온 시, 숨김) |
| 자동 휴면 제외 | 탭 이름 📌, 제외 경로 목록(`exclude-paths.txt`, 작업 폴더 부분 일치), 대화 기록에 반복 · 예약 실행 도구 호출(`ScheduleWakeup` · `CronCreate` · `Monitor` · `RemoteTrigger`) 또는 `/loop` · `/schedule` 실행 흔적. 사용자 부재 중에도 돌아야 하는 자동화 세션 보호 목적. 종료 여부를 기록만으로 판정할 수 없어 한 번이라도 사용 시 제외. 일회성 `run_in_background`는 제외 근거에서 뺌(완료 시 새 턴으로 시계 재시작) |
| 재개 | 이름표 pane에서 `y` 입력(Enter 단독 · 기타 입력은 무시) → 탭 이름 복원 후 원래 실행 옵션으로 `claude --resume`. `q`는 이름표만 제거. 이름표에 직접 재개 명령 병기(Herdr 재시작 대비) |
| 거부 조건 (fail closed) | 직전 재확인 시 상태가 idle · done 아님, 세션 변경, 대화 기록(`<세션ID>.jsonl`) 없음, 입력창에 초안 존재 또는 판단 불가 |
| 위치 | `~/.claude/scripts/nap/`(nap-core · nap · nap-watch · wake), `~/.claude/skills/nap/`. 상태 · 로그는 `~/.claude/naps/`(PC별, 동기화 제외) |
| 회수량 | 첫 실사용 3개 휴면으로 Claude 프로세스 메모리 4,290MB → 3,293MB |

### 커뮤니티 플러그인 비교 후 반영 (2026-11-30)

동일 목적 플러그인 3종(herdr-park · herdr-agent-hibernate · herdr-sleeper)은 모두 macOS · Linux 전용. 설계 비교 후 반영 항목:

| 항목 | 기존 nap | 반영 | 참고 |
|---|---|---|---|
| 초안 전송 위험 | `/exit`를 입력창에 입력 → 초안이 있으면 `<초안>/exit`가 프롬프트로 전송(auto mode에서 도구 실행 가능) | 입력창(마지막 ❯ 줄 ~ 다음 구분선) 비어 있을 때만 진행. 실사용 세션 1건에서 초안 `.` 감지 | 타 플러그인은 SIGTERM 사용. Windows에 대응 신호 없음 |
| 실행 옵션 유실 | `claude --resume <id>`만 실행 | `pane process-info` argv에서 허용 목록 옵션만 재사용(`--model` `--effort` 등). 권한 우회 · 접근 확대 옵션 · 첫 프롬프트 제외, 제외 옵션 이름만 로그 | herdr-sleeper 허용 목록 방식 |
| 빈 세션 | 대화 기록 없는 세션도 종료 | 기록 파일 없으면 거부 | herdr-park |
| 오입력 재개 | Enter로 재개 | `y` 입력만 재개 | herdr-sleeper |
| 자동 휴면 | 없음 | seq 기반 idle 시계, 동일 상태 거부 pane은 상태 변경 전 재시도 안 함 | herdr-agent-hibernate · herdr-sleeper |

미반영: 사이드바 에이전트 표시 유지(`pane report-agent` 점유), 해제 메모리 알림(MCP 서버 포함).

### 검증 (2026-11-30, 테스트 탭)

- 빈 세션 거부, 초안 입력 상태 거부(초안 미전송 · 세션 유지 확인), `--effort low` 세션 휴면 후 `y` 재개 시 argv `--effort low --resume <id>` 확인
- Enter 단독 입력 시 휴면 유지 확인
- 감시 스크립트 `-OnlyPane` · `-IdleMinutes 1`로 자동 휴면 확인(시작 후 약 70초)
- `-Pick` 대화형 선택은 미검증

### 사용된 Herdr 기능

- `herdr agent list`: pane별 Claude 세션 ID(`agent_session.value`) · 제목 · 상태 · `state_change_seq` · `focused`
- `herdr agent wait --until idle --until done`: 포커스 없는 pane의 턴 종료는 `idle`이 아닌 `done`
- `herdr pane read`: 입력창 초안 판정
- `herdr pane run` · `pane process-info`: `/exit` 전송, Claude 종료 확인, 원래 argv
- `herdr tab rename` · `pane rename --clear` · `notification show`: 💤 표시 · 복원, 거부 사유 알림

### 리스크

| 리스크 | 점검 신호 | 대응 |
|---|---|---|
| Herdr 0.x API 출력 형식 변경 | 이름표 미표시, `naps/nap.log` error · refuse 행 증가 | 업데이트 후 테스트 탭 1회 재검증 |
| Claude Code 입력창 모양 변경(❯ · ─) | 모든 세션이 `입력창 unknown`으로 거부 | fail closed라 오작동 대신 휴면 중단. 판정 함수 갱신 |
| 자동 휴면 오판 | 사용 중 세션이 잠듦 | 📌 탭 제외, `-IdleMinutes` 조정, 작업 스케줄러 비활성화 |
| 자동화 세션 휴면 | 무인 실행 작업이 중단됨 | 제외 경로 목록에 추가. 4시간 기준 첫날 밤 자동 휴면 9건 중 블로그 세션 4건 포함 → 기준 16시간 · 제외 규칙 도입(2026-12-01) |

### 제거

```powershell
Unregister-ScheduledTask -TaskName ClaudeNapWatch -Confirm:$false
Remove-Item -Recurse "$HOME\.claude\scripts\nap", "$HOME\.claude\skills\nap", "$HOME\.claude\naps"
```

## 결정 이력

| 날짜 | 상태 | 사유 |
|---|---|---|
| 2026-11-05 | Assess | 다중 세션 운용 시 입력 대기 세션 식별 비용. 설치 스크립트 검토 완료 |
| 2026-11-05 | Trial | 검토한 `install.ps1` 사본으로 설치, 평가 기준 대비 1일 운용 시작 |
