# AGENTS.md — 이 저장소에서 작업하는 에이전트를 위한 안내

**Idle Trade Wind**(예전 이름 Little Trade Winds)는 작은 판타지 해상 교역 세계에 내 배를 띄워 두는 시뮬레이션 게임입니다 —
"가만히 있어도 자라는 당신의 배". 지금은 혼자 하는 데스크톱 게임이고, 소유자의 최종 목표는 서버가 늘 돌리는 멀티플레이입니다(2026-12-04 방향 전환).
게임 안 제목과 설치 파일 이름은 바꿨고, `appId`, 코드 안의 `ltw` 접두어(저장 열쇠, `__ltw`)는 일부러 그대로 두었습니다.

새 세션은 아래 순서로 읽고 시작하세요.

1. `STATUS.md` — 지금 어디까지 됐고 다음에 무엇을 할지
2. `docs/idle-direction.md` — **새 방향과 단계, 지금 만들 것, 소유자에게 물어야 하는 열린 질문**
3. `docs/owner-decisions.md` — 소유자가 정한 것과 승인한 지출(여기에 없는 지출은 하지 않음)
4. `docs/agent/NIGHTLY.md` — **밤마다 도는 개발 세션(오케스트레이터)의 순서**: 스스로 일을 고르고, 서브에이전트를 쓰고, 보고를 남기는 법
5. `docs/PROJECT_BRIEF.md` — 소유자의 지시와 기획 원문(최우선 기준). **Part E 가 가장 최근 지시입니다.**
6. `docs/simulation-notes.md` — 시뮬레이션 규칙과 에이전트의 판단 방식
7. `docs/art-direction.md` — 화면 분위기와 지켜야 할 시각 규칙
8. `docs/next-direction.md` — 방향 전환 전의 방향(음악·효과음·그래픽·"멈추지 않는 세계"의 바라는 느낌은 여전히 유효)

소유자는 방향이나 아이디어를 매번 주지 않습니다. **기록만 보고 스스로 이 게임을 발전시키고 안정시키는 것**이 이 저장소에서 일하는 에이전트의 몫입니다.

## 소유자가 정한 규칙 (반드시 지킬 것)

- 작업 브랜치는 `claude/idle-trade-winds`. **main 에 병합하지 않는다.** 공개 배포도 하지 않는다.
  - 허락된 예외(2026-12-03): 이 저장소(비공개)의 GitHub Release 에 **Windows 실행 파일을 올려 내려받게 하는 것**. 돈이 드는 방법은 안 된다.
  - **릴리스는 소유자가 확인하고 승인할 때만 만든다**(2026-12-04). 절차는 `docs/agent/NIGHTLY.md` 의 "릴리스".
  - **테스트 빌드는 승인 없이, 일을 마친 밤마다 만든다**(2026-12-06 소유자 지시). 정식 릴리스를 내지 않아도 소유자가 Windows 에서 바로 돌려 볼 수 있게, 설치 없이 켜는 파일 하나를 Releases 의 `test-build` 자리에 올려 둔다. **만들 수 없으면(일이 중간에 끊겼다, 테스트가 깨졌다, 빌드가 실패했다) 억지로 하지 않는다.** 절차는 `docs/agent/NIGHTLY.md` 의 "테스트 빌드".
- **돈이 드는 것은 소유자의 승인이 있어야 한다.** 유료 API·유료 서비스·외부 DB·운영 서버·도메인·광고 계정은 `docs/owner-decisions.md` 에 승인으로 적힌 것만 쓴다(지금은 없음). 카드번호·비밀번호·API 키를 저장소나 Issue 에 적지 않는다.
- **멀티플레이(서버·계정·광고)는 기획서가 승인되기 전에는 구현하지 않는다.** 그때까지 모든 기능은 로컬에서 혼자 돌아가야 하고, 소유자를 유일한 유저로 보고 만든다. 배속 기능은 "꺼 두어도 흐르는 세계"가 될 때까지 유지한다.
- 유저는 해적선을 만들 수 없다. 유저의 배는 세계에 약간의 변동성만 주어야 하고, 유저가 몇 명이든 세계는 안정적이어야 한다.
- 이 저장소 밖의 프로젝트나 시스템은 건드리지 않는다.
- 저작권이 있는 게임의 그림·디자인·**음악**을 베끼지 않는다. 참고는 분위기까지만. 그림과 소리는 직접 만든다(절차적 생성).
- 에이전트(선장들)는 LLM 이 아니라 **규칙과 수식으로 움직이는 알고리즘**이다.
- 큰 단계마다 커밋하고 푸시한다. `STATUS.md` 를 실제 상태와 맞게 유지한다.
- 할 일은 GitHub Issue 로 관리한다. 사람이 읽기 쉬운 말로 쓰고, 기계용 메타데이터는 최소로.
- 소유자의 결정·요청·승인은 **소유자 우편함(Issue 19)** 으로 온다. 세션을 시작하면 가장 먼저 읽는다. 일을 마치면 `docs/reports/YYYY-MM-DD.md` 에 한국어 보고를 남긴다(소유자의 Claude 채팅 프로젝트가 이 파일을 읽는다).

## 구조

```
src/sim/      시뮬레이션. 화면과 무관한 순수 로직. 상태는 전부 평범한 JSON(World).
src/render/   Three.js 3D 화면. World 를 읽기만 한다.
src/ui/       DOM 인터페이스(인스펙터, 연감, 연대기, HUD). 글귀는 lang/ko.ts, lang/en.ts.
src/ui/audio/ 음악과 효과음(전부 코드로 합성). score.ts = 악보, music.ts = 연주, sfx.ts = 효과음, index.ts = 믹서.
src/main.ts   세계 만들기/불러오기, 게임 루프.
src/saves.ts  저장 칸 3개(본문은 IndexedDB, 목록과 '닫힐 때 쓰는 사본'은 localStorage). 저장소를 주입받아 테스트 가능.
src/version.ts 지금 켠 것이 어느 빌드인지(버전 · 정식/테스트 · 만든 날). 메뉴와 첫 화면이 보여 줌(src/ui/newer.ts 의 versionLine).
electron/     데스크톱 창(main.cjs — dist/ 를 띄우기만 함)과 옛 실행 파일 치우기(old-versions.cjs).
scripts/      화면 없이 돌리는 점검 도구(headless.ts = 밸런스 보고서, longrun.ts = 장기 실행, fleetcheck.ts = 플레이어 배가 균형을 흔드는지, dialcheck.ts = 전략 다이얼·규칙이 실제로 무엇을 바꾸는지, yardcheck.ts = 조선소의 배 설계 넷 중 하나만 유리하지 않은지, pacecheck.ts = 몇째 날에 몇 척이 되는지, cargocheck.ts = 짐이 선장의 기대만큼 버는지·외딴 항구가 먹고사는지, sponsorcheck.ts = 후원이 낸 만큼 돌아오는지·바다를 흔드는지, booncheck.ts = 축복 두 가지(시세 알려 주기·축복)가 선단에 무엇을 주는지, flagcheck.ts = 상단의 깃발이 내 배에 무엇을 주고 얼마를 가져가는지·바다를 흔드는지, latecheck.ts = 후반의 바다: 소요가 얼마나 잦은지·상단들이 서로 어떤 사이인지, grant.ts = 점검·테스트에서 배 값을 대 주고 띄우는 도우미).
tests/        vitest 테스트.
docs/         기획 원문과 설계 문서.
docs/agent/   밤샘 개발 세션 안내(NIGHTLY.md)와 예약 작업에 붙일 글(nightly-prompt.md).
docs/reports/ 밤샘 보고(날짜별). docs/claude-project/ 는 소유자의 Claude 채팅 프로젝트용 지침과 준비 방법.
```

### 꼭 지킬 설계 약속

- **sim 은 화면을 모른다.** `src/sim` 에서 DOM, Three.js, `Math.random()`, `Date` 를 쓰지 않는다.
  난수는 `rng.ts` 의 함수(`rand(w)`, `chance(w, p)` …)만 쓴다. 그래야 같은 씨앗이면 같은 세계가 나온다.
- **sim 은 문장을 만들지 않는다.** 사건·판단은 글귀 열쇠(`ev.trade`, `goal.hunt`, `why.cheapHere` …)와
  숫자·id 만 남기고, 문장은 `src/ui/i18n.ts` 가 한국어/영어로 만든다.
  새 열쇠를 쓰면 `lang/ko.ts` 와 `lang/en.ts` **양쪽에** 같은 열쇠와 같은 `{자리}` 로 추가한다(테스트가 검사한다).
- **내 선단을 세우기 전에는 내 배들을 "선단"이라 부르지 않는다**(2026-12-11). 유저는 상단의 깃발 아래서 시작해 세 척이 되어야 선단을 세우므로, 그 전에는 "내 배들"·"내 지갑"입니다. "선단"/"fleet" 이 들어가는 글에는 그 말을 쓰지 않는 **`.loose` 짝 열쇠**를 `ko.ts`·`en.ts` 에 함께 두세요(`src/ui/i18n.ts` 의 `text()` 가 세우기 전에는 짝을 고릅니다. 테스트가 검사). 조사 표시는 `[이/가]` `[을/를]` `[은/는]` `[과/와]` `[으로/로]` — 순서를 거꾸로 적어도 받침에 맞게 고릅니다.
- **내 배는 상단들의 버릇 둘을 따르지 않는다**(2026-12-11): 값 후려치기 다툼(`merchants.ts` 의 `rel.undercut`)에 끼지 않고, 남는 돈을 모항에 기증하지 않습니다(남는 돈은 지갑으로, 항구에 주는 것은 유저가 후원으로 정함). 유저가 고르지 않은 일로 내 배가 손해 보거나 상단과 틀어지는 규칙을 새로 만들지 마세요(테스트 `tests/standing-apart.test.ts`).
- **내 배의 성능 숫자는 유저에게 보여 주지 않는다**(소유자 지시). 화물칸·빠르기·튼튼함은 막대와 한 줄 글로만(`src/sim/yard.ts` 의 `buildBars`·`buildVerdict`, `src/ui/fleet.ts` 의 `buildHtml`). 새 화면을 만들 때 내 배의 `capacity`·`baseSpeed`·`sturdy` 를 숫자로 찍지 마세요(조선소와 내 배 패널은 테스트가 검사. 새 화면은 테스트를 더하세요).
- **축복이 무엇을 하는지는 `src/sim/boon.ts` 한 곳에서만 정한다.** 축복(`blessedUntil`)은 갑작스러운 불운(폭풍의 타격·탈주·반란)만 비껴가게 하고, 장사·해적·속력·수리에는 닿지 않는다(소유자 지시). 다른 sim 파일에서 `blessedUntil` 을 읽지 마세요(테스트가 검사). 새 "갑작스러운 불운"을 만들면 일어나기로 정해진 뒤에 `turnsAside` 를 부르세요(축복 없는 세계의 주사위가 달라지지 않게).
- **깃발이 무엇을 하는지는 `src/sim/flag.ts` 한 곳에서만 정한다.** 내 배는 상단의 깃발 아래서도 내 배다(`factionId` 는 그대로 `keeper`, 지갑·후원도 그대로). 깃발은 세상이 내 배를 누구의 배로 보는가(`knownAs`)와 항구세·본거지 대접·상단의 몫만 바꾼다. 다른 sim 파일에서 `player.flag` 를 읽지 마세요(테스트가 검사). 지킬 약속 둘: 상단의 깃발이 없는 세계는 주사위 하나까지 예전과 같고, 내 배가 한 일은 상단의 평판·관계를 움직이지 않는다(상단이 얻는 것은 몫뿐).
- **내 배들이 한 일은 `src/sim/daybook.ts` 가 센다**(2026-12-12). 지갑에 들어오고 나간 돈, 항해, 습격·폭풍·잃은 배를 늘기만 하는 숫자로 세고 날마다 한 쪽을 닫습니다. 새벽 장부의 "어제 내 배들", 선단 창의 "지난 며칠", 돌아온 유저에게 뜨는 "그동안 있었던 일"이 이것을 읽습니다(`src/ui/daybook.ts`). **지갑(`factions.keeper.treasury`)을 움직이는 규칙이나 내 배에 닥치는 일을 새로 만들면 `note(w, s, …)` 를 함께 부르세요**(지갑의 장부가 맞는지 테스트가 검사). 일지는 세기만 합니다: 주사위를 던지거나 세계를 바꾸지 마세요.
- **상단끼리의 사이를 움직이는 숫자는 `src/sim/relations.ts` 의 `REGARD` 한 곳에 있다**(2026-12-13). 값 후려치기의 무게, 남의 본거지를 먹여 살린 고마움, 불화·화해·동맹의 문턱, 지친 화해까지의 날 수. 새 "좋은 일/나쁜 일"을 만들면 거기에 숫자를 두고 `scripts/latecheck.ts … rel` 로 여섯 쌍이 한쪽으로 굳지 않는지 보세요(전에는 값 다툼 하나가 모든 쌍을 영영 −50 아래로 끌어내렸습니다). 내 배가 한 일은 상단끼리의 사이를 움직이지 않습니다(`fedHome` 도 내 배는 세지 않음).
- **항구의 인구는 곳간이 허락하는 만큼만 는다**(2026-12-13, `src/sim/economy.ts` 의 `GROWTH`·`thinnestStaple`·`larderRoom`). 항구를 더 크게 만드는 규칙(등급 한도, 새 공방, 성장 속도)을 손대면 `scripts/latecheck.ts` 로 800일 뒤의 소요가 다시 잦아지지 않는지 보세요.
- **세이브는 다른 나이의 게임으로부터 안전해야 한다**(2026-12-13, Issue 23 — 소유자가 옛 exe 를 잘못 켰습니다. `src/saves.ts` 맨 위의 설명). 약속 둘:
  - **옛 게임은 지금 게임의 세이브를 보지 못한다.** v0.5.1 까지의 게임은 읽지 못하는 세이브를 버리고 그 위에 새 세계를 시작했습니다. 그래서 세이브는 그 게임들이 보지 않는 이름(`ltw.world.v4` · `ltw.slots.v2` · `ltw.live.v2` · IndexedDB 의 `v2.slotN`)에 두고, 옛 이름(`OLD`)의 것은 처음 한 번 복사해 온 뒤 **읽지도 쓰지도 지우지도 않습니다**(옛 게임을 켜면 제 옛 세계가 그대로 있음). 옛 이름에 쓰는 코드를 만들지 마세요.
  - **더 새 게임이 쓴 세이브는 버리지도 덮어쓰지도 않는다.** `boot()` 가 `held: 'newer'` 로 알리고, 그 칸은 저장·지우기·새 세계가 모두 막히며, 게임 대신 안내 화면(`src/ui/newer.ts` 의 `heldScreenHtml`)이 뜹니다.
  - **"읽지 못했다"는 "없다"가 아니다.** 저장소가 실패해 칸을 읽지 못했거나 옛 게임의 세이브를 다 옮겨 오지 못했으면 `held: 'unread'` — 새 세계를 시작하지 않고, 아무것도 쓰지 않고, 다음에 켤 때 다시 해 봅니다(옮겨 오기는 "없는 것만 복사"라 몇 번을 다시 해도 같음). 저장을 읽는 길에 `catch { /* ignore */ }` 로 실패를 삼키고 새 세계로 넘어가는 코드를 만들지 마세요. 그래서 앞으로 `SAVE_VERSION` 을 올릴 때는 **열쇠 이름을 또 바꿀 필요가 없습니다** — 이 버전부터의 게임은 새 형식을 만나면 손대지 않습니다. `deserialize` 가 null 을 준다고 "없는 세이브"로 다루는 코드를 새로 만들지 마세요(`fromNewerGame` 으로 먼저 가릴 것).
- **옛 실행 파일은 묻고 나서, 휴지통으로만 치운다**(2026-12-13, Issue 23, `electron/old-versions.cjs`). 게임이 켜지면 켠 파일의 폴더 · 다운로드 · 바탕화면에서 **이 게임의 빌드가 가졌던 이름과 정확히 같은 파일**(`SHAPES`, `TEST`) 가운데 지금 것보다 확실히 옛것만 찾아 "휴지통으로 보낼까요?"라고 묻습니다. 지킬 것: 확인 없이 아무것도 옮기지 않는다 · 영구 삭제하지 않는다(`shell.trashItem`) · 지금 켠 파일과 나이를 알 수 없는 파일은 건드리지 않는다 · 폴더는 알려 주기만 한다 · 세이브는 보지 않는다 · 상자에 적히지 않은 파일은 옮기지 않는다(한 번에 `AT_ONCE` 개). "더 새로운 버전이 있습니다"는 파일마다 한 번만, 그리고 **설치판에게 더 늦은 테스트 빌드는 "더 새 버전"이 아닙니다**(밤마다 새 테스트 빌드가 나오므로 매번 잔소리가 됨 — `ageOf`). 게임은 한 번에 하나만 켜집니다(`requestSingleInstanceLock` — 두 번째는 첫 창을 앞으로 내고 물러남. 저장 폴더별이라 테스트 빌드와 설치판은 함께 켤 수 있음). **빌드 산출물의 이름을 바꾸면(`package.json` 의 `artifactName`, 테스트 빌드 파일 이름) `SHAPES`/`TEST` 와 `tests/old-versions.test.ts` 를 함께 고치세요.** Linux 에서 해 보려면 `LTW_SWEEP_DIRS=<폴더>` 를 주고 켭니다(그 폴더만 봄).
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
npx tsx scripts/fleetcheck.ts 400 5 # 내 배 3척(기질 조합, 다이얼·규칙 극단)을 넣어도 세계가 그대로인지. 앞에 FIVE=1 을 붙이면 5척
npx tsx scripts/pacecheck.ts 1500 5 7 11 # 가만히 둔 유저가 며칠째에 2·3·4·5척이 되는지(배 값의 속도). 배 값이나 지갑 수입을 손댔다면 꼭 돌리기. 앞에 SPONSOR=3 을 붙이면 자주 가는 항구 세 곳을 후원하는 유저, FAVOR=tidings(또는 bless)를 붙이면 은총을 다 쓰는 유저, FLAG=lowwater 를 붙이면 그 상단의 깃발 아래서 시작하는 유저(FOUND=1 을 더하면 세 척이 되자마자 내 선단을 세움)
npx tsx scripts/dialcheck.ts 250 5 7 11  # 전략 다이얼·규칙 하나하나가 항해 수·이익·습격을 얼마나 바꾸는지
npx tsx scripts/yardcheck.ts 250 5 7 11  # 조선소의 배 설계 넷(표준·화물선·쾌속선·참나무선)이 얼마나 벌고 잃는지 — 하나만 유리하면 안 됨
npx tsx scripts/sponsorcheck.ts 300 5 7 11 # 후원(항구 금고에 내는 선물)이 내 선단에 얼마를 돌려주는지, 후원한 세계와 안 한 세계의 비교. 후원의 숫자(src/sim/patron.ts 의 PATRON)를 손댔다면 꼭 돌리기
npx tsx scripts/booncheck.ts 300 5 7 11  # 은총을 쓰는 버릇(시세 알려 주기 / 축복 / 둘 다 / 안 씀)마다 선단의 벌이와 비껴간 불운. `butterfly` 줄(주사위만 한 번 더 던진 같은 선단)이 우연의 크기. 축복의 숫자(src/sim/boon.ts 의 BOON)를 손댔다면 꼭 돌리기
npx tsx scripts/flagcheck.ts 300 5 7 11 13 # 깃발(없음 / 상단 넷)마다 지갑에 쌓이는 돈, 상단이 가져간 몫, 깃발 덕에 아낀 돈, 바다의 비교. 앞에 SHIPS=1,4 로 선단 크기, HOUSES=compact 로 상단을 고름. 깃발의 숫자(src/sim/flag.ts 의 FLAG)를 손댔다면 꼭 돌리기
npx tsx scripts/latecheck.ts 1500 5 7 11 rel # 후반의 바다: 250일 구간마다 소요(몇 번·어디서·무엇이 모자라서), 곳간이 얇았던 날, 상단 여섯 쌍의 사이와 그것을 움직인 일(rel), 불화·화해·동맹. 인구 성장(GROWTH)·굶주림(HUNGER)·상단 관계(REGARD)를 손댔다면 꼭 돌리기
npx tsx scripts/cargocheck.ts 250 5 7 11 # 짐 크기별 (실제 이익 ÷ 기대 이익), 짐 싣고 다닌 시간, 값이 상한에 붙은 칸, 굶는 항구. 선장의 짐 계산이나 가격 곡선을 손댔다면 꼭 돌리기
npm run dist         # 설치 파일 만들기(release/ 폴더)
```

밸런스를 손댔다면 `npm run sim -- 120` 을 씨앗 두세 개로 돌려 보고,
교역 횟수·해적 수·파산 수·"가격 상한에 붙은 칸" 수가 크게 나빠지지 않았는지 확인하세요.

## 화면 확인

컨테이너에는 Playwright + Chromium 이 깔려 있습니다. WebGL 은 SwiftShader 로 돌립니다:
`--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`.
`http://127.0.0.1:5173/?nogl` 로 열면 3D 없이 인터페이스만 빠르게 확인할 수 있습니다.
콘솔에서 `__ltw.world`, `__ltw.app` 으로 상태를 들여다볼 수 있습니다.

## Windows 테스트 빌드 — 일을 마친 밤마다(승인 필요 없음)

소유자가 정식 릴리스를 기다리지 않고 바로 돌려 볼 수 있게 하는 장치입니다(2026-12-06 소유자 지시).
`.github/workflows/test-build-windows.yml` 이 작업 브랜치로 **설치 없이 켜는 파일 하나**(`Idle-Trade-Wind-test-build-<만든 날>-<시각>.exe`, 예: `…-2026-12-13-1310.exe`)를 만들어
Releases 의 **`test-build` 한 자리**(시험판 표시)에 올리고, 다음번에는 그 자리를 새것으로 바꿉니다. 버전 번호·릴리스 노트·승인이 필요 없습니다.
파일 이름의 숫자는 한국 시간으로 만든 날과 시각입니다(2026-12-13 부터. 그 전의 파일은 날짜 없이 `Idle-Trade-Wind-test-build.exe`). 같은 도장(`2026-12-13-1310_커밋`)이 게임 안에도 들어가(`LTW_BUILD` → `src/version.ts`, `extraMetadata.ltwBuild` → `electron/main.cjs`), 새 테스트 빌드는 켜질 때 더 옛것이거나 날짜가 없는 테스트 빌드 파일을 찾아 치울지 묻습니다.

- 돌리기: `gh api -X POST repos/theguardianofthebed/idle-trade-winds/actions/workflows/test-build-windows.yml/dispatches -f ref=claude/idle-trade-winds`
- 받는 곳(늘 같음): <https://github.com/theguardianofthebed/idle-trade-winds/releases/tag/test-build>
- 테스트 빌드는 저장 폴더를 따로 씁니다(`Idle Trade Wind (test build)`. 처음 켤 때 설치된 게임의 세계를 복사). 새 게임이 저장을 새 형식으로 고쳐 쓰면 설치된 옛 게임이 그 세계를 읽지 못하고 버리기 때문입니다 — `electron/main.cjs` 의 `testBuildSaves`. **이 분리를 없애지 마세요.**
- 언제 만들고 언제 건너뛰는지는 `docs/agent/NIGHTLY.md` 의 "테스트 빌드".

## Windows 릴리스 올리기 — 소유자가 승인할 때만

버전을 올려 푸시해도 빌드는 저절로 돌지 않습니다(2026-12-04 부터). 순서는 `docs/agent/NIGHTLY.md` 의 "릴리스"에 있습니다:
릴리스 노트(`docs/releases/v<버전>.md`)와 버전 올리기 → `[릴리스 승인 요청]` Issue → 소유자가 "승인" 댓글을 달거나 Actions 에서 직접 **Run workflow** →
`.github/workflows/release-windows.yml` 이 Windows 서버에서 빌드해 Release 에 올림.
Windows 러너는 무료 사용량이 2배로 계산됩니다(1회 ≈ 12분). 돈이 드는 설정은 쓰지 않습니다.

## 소리를 고칠 때

- 아무도 들어 볼 수 없으니 **숫자로 확인**합니다: `npm run audio-check`(깨짐 0, 음악 최대 0.5 이하), `tests/music.test.ts`(화성·음역).
- 선율은 `score.ts` 에 음계 단계로 적습니다. 조성(날씨)을 바꿔도 같은 곡이 되게 하기 위해서입니다.
- 남의 곡의 선율·화성 진행을 옮겨 적지 않습니다. 참고는 분위기까지만.
- 소유자가 들어 보고 준 의견은 Issue 10(음악), 12(효과음)에 있습니다. 먼저 읽으세요.
