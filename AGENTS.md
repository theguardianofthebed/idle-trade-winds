# AGENTS.md — 이 저장소에서 작업하는 에이전트를 위한 안내

Little Trade Winds 는 작은 판타지 해상 교역 세계를 지켜보는 **데스크톱 시뮬레이션 게임**입니다.
새 세션은 아래 순서로 읽고 시작하세요.

1. `STATUS.md` — 지금 어디까지 됐고 다음에 무엇을 할지
2. `docs/next-direction.md` — **다음에 무엇을 어떤 느낌으로 만들지**(소유자가 준 방향: Windows 실행 파일, 음악·효과음, 최적화, 그 밖의 자율 개선)
3. `docs/PROJECT_BRIEF.md` — 소유자의 지시와 기획 원문(최우선 기준). Part C 가 가장 최근 지시입니다.
4. `docs/simulation-notes.md` — 시뮬레이션 규칙과 에이전트의 판단 방식
5. `docs/art-direction.md` — 화면 분위기와 지켜야 할 시각 규칙

## 소유자가 정한 규칙 (반드시 지킬 것)

- 작업 브랜치는 `claude/little-trade-winds`. **main 에 병합하지 않는다.** 공개 배포도 하지 않는다.
  - 허락된 예외(2026-12-03): 이 저장소(비공개)의 GitHub Release 등에 **Windows 실행 파일을 올려 내려받게 하는 것**. 돈이 드는 방법은 안 된다.
- 유료 API·유료 서비스·외부 DB·운영 서버를 쓰지 않는다. 모든 기능은 로컬에서 혼자 돌아가야 한다.
- 이 저장소 밖의 프로젝트나 시스템은 건드리지 않는다.
- 저작권이 있는 게임의 그림·디자인·**음악**을 베끼지 않는다. 참고는 분위기까지만. 그림과 소리는 직접 만든다(절차적 생성).
- 에이전트(선장들)는 LLM 이 아니라 **규칙과 수식으로 움직이는 알고리즘**이다.
- 큰 단계마다 커밋하고 푸시한다. `STATUS.md` 를 실제 상태와 맞게 유지한다.
- 할 일은 GitHub Issue 로 관리한다. 사람이 읽기 쉬운 말로 쓰고, 기계용 메타데이터는 최소로.

## 구조

```
src/sim/      시뮬레이션. 화면과 무관한 순수 로직. 상태는 전부 평범한 JSON(World).
src/render/   Three.js 3D 화면. World 를 읽기만 한다.
src/ui/       DOM 인터페이스(인스펙터, 연감, 연대기, HUD). 글귀는 lang/ko.ts, lang/en.ts.
src/ui/audio/ 음악과 효과음(전부 코드로 합성). score.ts = 악보, music.ts = 연주, sfx.ts = 효과음, index.ts = 믹서.
src/main.ts   세계 만들기/불러오기, 게임 루프.
src/saves.ts  저장 칸 3개(본문은 IndexedDB, 목록과 '닫힐 때 쓰는 사본'은 localStorage). 저장소를 주입받아 테스트 가능.
electron/     데스크톱 창(dist/ 를 띄우기만 함).
scripts/      화면 없이 돌리는 점검 도구(headless.ts = 밸런스 보고서, longrun.ts = 장기 실행, fleetcheck.ts = 플레이어 배가 균형을 흔드는지).
tests/        vitest 테스트.
docs/         기획 원문과 설계 문서.
```

### 꼭 지킬 설계 약속

- **sim 은 화면을 모른다.** `src/sim` 에서 DOM, Three.js, `Math.random()`, `Date` 를 쓰지 않는다.
  난수는 `rng.ts` 의 함수(`rand(w)`, `chance(w, p)` …)만 쓴다. 그래야 같은 씨앗이면 같은 세계가 나온다.
- **sim 은 문장을 만들지 않는다.** 사건·판단은 글귀 열쇠(`ev.trade`, `goal.hunt`, `why.cheapHere` …)와
  숫자·id 만 남기고, 문장은 `src/ui/i18n.ts` 가 한국어/영어로 만든다.
  새 열쇠를 쓰면 `lang/ko.ts` 와 `lang/en.ts` **양쪽에** 같은 열쇠와 같은 `{자리}` 로 추가한다(테스트가 검사한다).
- **모든 판단은 설명을 남긴다.** 에이전트가 계획을 바꿀 때 `Decision { key, params, reasons[], options[] }` 를
  채운다. 인스펙터의 "왜 그런가 / 함께 저울질한 선택지"가 이것을 그대로 보여 준다.
- `stepWorld(w, dt)` 는 dt 가 달라져도 결과의 성격이 같아야 한다(확률은 시간당 비율 × dt).
- 항구 목록은 셋입니다: `PORTS`(전부), `MARKET_PORTS`(처음부터 열린 시장), `openPorts(w)`(지금 열린 시장 = 처음 것 + 정착된 빈 섬). **"지금 교역하는 항구"를 돌 때는 `openPorts(w)`** 를 쓰세요. 빈 섬은 `port.vacant` 입니다.
- `World` 모양을 바꾸면 `SAVE_VERSION`(src/sim/world.ts)을 올리고, 될 수 있으면 `src/sim/save.ts` 에 옛 저장을 새 모양으로 고치는 함수를 더한다(소유자가 키우던 세계를 잃지 않게). 고칠 수 없는 저장만 버려진다.

## 자주 쓰는 명령

```bash
npm install          # 처음 한 번
npm run dev          # 브라우저에서 개발(http://127.0.0.1:5173)
npm start            # 빌드 후 데스크톱 창으로 실행
npm test             # 테스트
npm run typecheck    # 타입 검사
npm run sim -- 120   # 화면 없이 120일 돌리고 밸런스 보고서 출력 (뒤에 씨앗 숫자 추가 가능)
npm run audio-check  # 소리를 스피커 없이 측정(최대 음량, 깨짐). 소리를 손댔다면 꼭 돌리기
npx tsx scripts/longrun.ts 1500 5   # 1,500일 장기 점검(씨앗 5): 세계가 굳거나 죽는지
npm run dist         # 설치 파일 만들기(release/ 폴더)
```

밸런스를 손댔다면 `npm run sim -- 120` 을 씨앗 두세 개로 돌려 보고,
교역 횟수·해적 수·파산 수·"가격 상한에 붙은 칸" 수가 크게 나빠지지 않았는지 확인하세요.

## 화면 확인

컨테이너에는 Playwright + Chromium 이 깔려 있습니다. WebGL 은 SwiftShader 로 돌립니다:
`--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`.
`http://127.0.0.1:5173/?nogl` 로 열면 3D 없이 인터페이스만 빠르게 확인할 수 있습니다.
콘솔에서 `__ltw.world`, `__ltw.app` 으로 상태를 들여다볼 수 있습니다.

## Windows 릴리스 올리기

`package.json` 의 `version` 을 올리고 `docs/releases/v<버전>.md`(한국어 릴리스 노트)를 쓴 뒤 작업 브랜치에 푸시하면
`.github/workflows/release-windows.yml` 이 Windows 서버에서 빌드해 Release 에 올립니다.
Windows 러너는 무료 사용량이 2배로 계산되니(1회 ≈ 12분) 의미 있는 묶음일 때만 올리세요. 돈이 드는 설정은 쓰지 않습니다.

## 소리를 고칠 때

- 아무도 들어 볼 수 없으니 **숫자로 확인**합니다: `npm run audio-check`(깨짐 0, 음악 최대 0.5 이하), `tests/music.test.ts`(화성·음역).
- 선율은 `score.ts` 에 음계 단계로 적습니다. 조성(날씨)을 바꿔도 같은 곡이 되게 하기 위해서입니다.
- 남의 곡의 선율·화성 진행을 옮겨 적지 않습니다. 참고는 분위기까지만.
- 소유자가 들어 보고 준 의견은 Issue 10(음악), 12(효과음)에 있습니다. 먼저 읽으세요.
