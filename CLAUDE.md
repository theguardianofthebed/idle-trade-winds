# CLAUDE.md

이 저장소의 작업 규칙은 [`AGENTS.md`](AGENTS.md) 에 있습니다. 먼저 읽으세요.

요약:

- 게임 이름은 **Idle Trade Wind**(예전 이름 Little Trade Winds). 방향 전환(2026-12-04): [`docs/idle-direction.md`](docs/idle-direction.md)
- 현재 상태와 다음 할 일: [`STATUS.md`](STATUS.md)
- 소유자가 정한 것과 승인한 지출: [`docs/owner-decisions.md`](docs/owner-decisions.md)
- 밤마다 도는 개발 세션의 순서(스스로 일을 고르는 오케스트레이터): [`docs/agent/NIGHTLY.md`](docs/agent/NIGHTLY.md)
- 소유자 지시와 기획 원문: [`docs/PROJECT_BRIEF.md`](docs/PROJECT_BRIEF.md) (Part E 가 가장 최근)
- 브랜치 `claude/idle-trade-winds` 에서만 작업, **main 병합·공개 배포 금지** (저장소 자체는 공개입니다 — 뜻은 `AGENTS.md` 의 "소유자가 정한 규칙")
- **돈이 드는 것, 릴리스(Windows 빌드), 멀티플레이 구현은 소유자의 승인이 있을 때만**
- 작업을 마칠 때마다: `npm run typecheck && npm test` → 커밋 → 푸시 → `STATUS.md` 갱신 → `docs/reports/날짜.md` 보고
- 소유자에게 보내는 글과 Issue 는 한국어로, 쉬운 말로 씁니다
