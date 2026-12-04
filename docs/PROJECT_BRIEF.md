# Project Brief & Owner Instructions (원문 보존)

> 이 문서는 프로젝트 소유자가 처음에 준 지시와 기획서를 **그대로** 보관한 것입니다.
> 기획 방향이 헷갈릴 때는 이 문서가 기준입니다. 내용을 고치지 말고, 변경이 생기면 맨 아래 "변경 기록"에 덧붙이세요.

---

## Part A — Owner instructions (원문)

### Autonomous Development Authority

내가 자리를 비우는 동안 이 프로젝트의 기획, 설계, 구현, 테스트, 개선 작업을 자율적으로 진행하라.

* 프로젝트 내부의 기술적 의사결정, 파일 수정, 리팩터링, 라이브러리 도입 및 디자인 변경을 승인한다.
* 세부적인 기획과 기술 선택은 스스로 조사하고 판단하라. 사소한 사항에 대해 내 승인을 기다리지 마라.
* 외부 유료 API, 유료 서비스, 신규 결제, 외부 DB 및 운영 서버는 사용하지 마라.
* 지정된 GitHub 저장소 외의 다른 프로젝트나 시스템은 수정하지 마라.
* 가능하면 모든 기능이 브라우저 또는 로컬 환경에서 독립적으로 실행되도록 구현하라.

### Quality & Design

기능 구현만 완료하는 것을 목표로 삼지 마라. 실제로 사용하기 즐거운 완성도 높은 결과물을 목표로 하라.
특히 시각적 디자인, 부드러운 화면 전환, 모션, 파티클 효과, 사용자 피드백, 인터랙션의 세부적인 완성도에 충분히 투자하라.
게임이라면 기본 플레이 루프를 우선 완성한 뒤 시뮬레이션 밸런싱, 그래픽, VFX, 진행감, 장기적인 플레이 가치를 개선하라.

### Autonomous Workflow

1. 핵심 기능을 먼저 완성해 실행 가능한 상태를 확보한다.
2. 직접 실행하고 테스트하며 문제를 발견하고 수정한다.
3. 필요시 서브에이전트를 활용하여 구현 및 독립 검토를 수행한다.
4. 여력이 있다면 디자인과 콘텐츠를 반복적으로 개선한다.
5. 주요 작업이 완료될 때마다 GitHub에 커밋하여 진행 상황을 보존한다.
6. README, AGENTS.md, CLAUDE.md 및 진행 기록을 실제 구현 상태에 맞게 유지한다.

사용량 한도 등으로 작업이 중단되더라도 나중에 쉽게 재개할 수 있도록 하라.
최종적으로 실행 가능한 결과물, 실행 방법, 구현 내역, 테스트 결과, 남아 있는 문제를 제공하라. 새로운 유료 결제나 공개 배포, main 병합은 하지 마라.

### 추가 지시 (원문)

- 저장소: https://github.com/theguardianofthebed/little-trade-wind — "This is the repo you'll work in, if you can't, don't start the project yet and request me to give access before you start to work."
- "그리고 5시간 사용량 다 쓰면 혹시 5시간 뒤 계속 재개 가능한 스케줄 만들어서 그 시간 되면 그 때 재개하는게 가능하다면 그렇게 해주고 안그럼 말아."
- "답변 보낼시에 어디까지 작업했고(완성했고) 완성했을 시에는 내가 실행 가능하도록 절차 진행해줘. 로컬 프로그램 깔아서 할 수 있는 게임 시뮬레이터로 만들자 사이트보다는."
- "Issue 써서 TODO 정리도 관리해줘 대신 이상한 AI들끼리 알아듣는 메타데이터는 최소화(필수적인것만 냅두기) 하고 사람이 이해할수 있는 쉬운 맥락으로 작성해줘. (아주 기본적인 개발 경험 있는 사람 기준)"
- "I am going to sleep. Work autonomously and make the best result you can within the session. Do not wait for my approval on normal design or implementation decisions. Keep commits meaningful and preserve progress. If some ambitious features cannot be completed, prioritize a strong, playable, beautiful core rather than incomplete breadth."
- "Make the event/history/overview system genuinely useful and satisfying, because I want to be able to understand the world at a glance, not just watch it."
- "1. Persist the complete project specification and owner instructions in the repository at the beginning of development."
- "Regularly commit and push your work, and maintain STATUS.md with completed tasks, remaining tasks, current branch, known issues, and recommended next steps, so another Claude Code session can seamlessly resume development after a usage-limit interruption."

---

## Part B — Project Brief — Little Trade Winds (원문)

Build an autonomous simulation game called **Little Trade Winds**.

This is a **small-scale fantasy maritime trade and society simulation** with light player interaction. The experience should feel like a living world that mostly runs on its own, while the player observes, inspects, and occasionally intervenes.

The goal is not to create a generic management sim, but a **beautiful, atmospheric, simulation-driven world** where merchant crews, pirate crews, and settlements make their own decisions and create emergent stories.

### 1. Core Vision

Create a game where:

- the world keeps moving mostly on its own,
- multiple factions and crews act autonomously,
- trade routes emerge dynamically,
- conflicts and events happen naturally,
- the player can inspect and optionally influence the world,
- the UI helps the player understand "what is happening" and "why it is happening,"
- the visual result is memorable and polished rather than looking like a generic AI-generated prototype.

This is a **fictional world**, not Earth, and should include its own place names, faction names, ports, and atmosphere.

### 2. Design Philosophy

Prioritize the following:

1. **Autonomous agents over scripted sequences**
2. **Readable simulation over raw complexity**
3. **Beauty, atmosphere, and surprise over generic output**
4. **Player as observer / light influencer rather than constant micromanager**
5. **Strong information design** so the player can understand the simulation
6. **Iterative implementation**: first get the world alive, then make it beautiful, then deepen it

### 3. Agent Model (Important)

Use the **algorithmic autonomous agent approach**, not LLM agents.

Each merchant crew, pirate crew, and relevant NPC/faction should act as a lightweight autonomous agent driven by:

- internal state
- resources / wealth
- preferences / tendencies
- risk tolerance
- memory / recent history
- goals
- relationships
- perception of nearby opportunities and threats

Include **a small amount of randomness** so behavior does not become deterministic, and include a **lightweight learning/adaptation mechanism** so agents can change preferences based on experience.

Examples:
- A merchant who profits consistently from a route should prefer it more.
- A crew that suffers pirate attacks or storms may reduce preference for that route.
- A pirate group may learn which trade lanes are richer or poorly defended.
- A settlement may adjust production and demand over time.

This should create emergent behavior without requiring heavy ML or paid APIs.

### 4. World Scope

Create a compact but meaningful world:

- around **12 total settlements / hubs**
- mixed categories such as:
  - capital port
  - major ports
  - minor ports
  - small coastal villages / outposts
- around **20–30 total moving groups**, such as:
  - merchant crews
  - pirate crews
  - possibly a few neutral/special groups if useful

The world should feel explorable and alive, but remain scoped enough to finish well.

### 5. Player Experience

The player should be able to:

- move the camera around the world
- watch ships move in real time
- inspect ports / settlements / crews / pirate groups
- view important simulation events and summaries
- occasionally intervene or influence outcomes
- let the world run on its own without constant micromanagement

Possible interventions may include:
- supporting or suppressing a route
- investing in a port
- changing trade incentives or protection level
- interacting with a crew or settlement
- responding to an event
- optionally taking limited control in special situations

Do not overload the game with too many controls early on. Keep interventions meaningful and readable.

### 6. Required Systems

Implement the following core systems.

#### A. World Simulation
- sea, islands, ports, routes, travel time
- day/night cycle
- weather states (clear, cloudy, rain, storm, etc.)
- visually meaningful time flow

#### B. Trade / Economy
- each settlement should have production / demand traits
- ships buy and sell goods
- prices and opportunities should shift dynamically
- routes should emerge from incentives, not fully hardcoded logic

#### C. Autonomous Factions / Crews
- merchant crews
- pirate crews
- faction tendencies / behaviors
- conflicts, opportunistic attacks, risk decisions

#### D. Events / Conflicts
Examples:
- pirate ambush
- supply shortage
- local dispute
- crew tension
- rivalry between factions
- weather disaster
- profitable rumor / discovery
- unrest at a settlement
- special trade opportunity

#### E. Inspection / Explainability
This is very important.

The player should be able to click a crew, pirate group, or settlement and see:
- who they are
- current state
- assets / wealth / relevant stats
- tendencies / personality-like traits
- current goal or priority
- recent history / event log
- why they are currently doing what they are doing
- possible alternatives they considered, if feasible

This should feel like an "agent inspector."

#### F. Record / History / Overview
Provide useful high-level information so the player can understand the world at a glance.

Include some combination of:
- event feed / timeline
- trade summaries
- route activity summaries
- faction relationship summary
- notable incidents
- top profitable crews
- most dangerous waters
- settlement status summaries

The record/overview system should be genuinely useful, not decorative.

### 7. Visual & Art Direction

Use a **3D visual presentation** for the world if feasible within the scope.

Target feeling:
- atmospheric
- beautiful
- elegant
- a little magical
- lightly painterly / stylized rather than realistic
- readable at a glance

#### Style Inspiration (reference only)
Use the following as **inspiration only**, not for copying:
- **A'therys Ascended**: rich fantasy texture, world atmosphere, layered environmental beauty
- **Sky: Children of the Light**: simplified forms, soft dreamlike atmosphere, elegant lighting, emotional airiness

Important:
- **Do not copy any copyrighted characters, assets, compositions, logos, UI, map layouts, or distinctive protected designs.**
- These are only **mood / texture / simplification references**.
- Create an original visual identity for Little Trade Winds.

#### Specific visual guidance
- The sea, sky, and lighting should be beautiful and expressive.
- Settlements / ports should receive more visual attention than empty areas.
- Non-critical environmental detail can remain simplified.
- Ships should be readable and charming, even if stylized.
- Weather and time-of-day changes should be visible and aesthetically pleasing.
- Add tasteful visual effects where appropriate:
  - sparkles
  - glints
  - subtle particles
  - magical or atmospheric accents
  - water shimmer
  - weather effects
- Avoid clutter and visual noise.

### 8. Character / NPC Presentation

When clicking an NPC / crew leader / faction representative, show a **2D portrait-style representation** or simplified character panel.

This does not need to be ultra-detailed, but it should have personality and style.

For each relevant inspected entity, show:
- portrait / icon / character representation
- role
- disposition / tendencies
- current status
- resources / assets / crew strength if relevant
- relations / notable tensions
- recent actions
- behavioral notes

### 9. UI / UX Direction

The UI should feel elegant, clear, and immersive.

It should help the player do three things well:
1. observe the world,
2. understand what is happening,
3. choose when to intervene.

Prioritize:
- clean panels
- good hierarchy
- satisfying transitions
- readable stats
- well-structured inspector panels
- non-intrusive overlays
- a polished event/history interface

Avoid a generic admin dashboard look.

Surprise me with:
- beautiful transitions
- satisfying feedback
- elegant overlays
- subtle motion
- clever information layouts
- memorable world presentation

### 10. Technical Direction

You may choose the stack freely, but optimize for:
- strong browser-based presentation
- smooth interaction
- maintainability
- reasonable performance

A browser-playable implementation is preferred.

Possible technologies are up to you, but if useful:
- Three.js or another practical web 3D approach for the world
- lightweight UI framework if needed
- simple data-driven simulation architecture
- modular code structure

Avoid relying on paid APIs or new paid services.

### 11. Implementation Strategy (Very Important)

Do not try to build everything at maximum depth all at once.

Use the following order:

#### Phase 1 — Minimum Living World
- world map / sea / islands / settlements
- moving ships
- basic economy
- basic autonomous merchant / pirate behavior
- simple inspector
- simple event log

#### Phase 2 — Make It Understandable
- better agent inspector
- better event/history system
- better summaries and records
- better economy explanation
- clearer faction / relationship visibility

#### Phase 3 — Make It Beautiful
- visual polish
- weather
- time-of-day
- better lighting
- VFX / particles
- better port presentation
- smoother UI transitions

#### Phase 4 — Enrich the Simulation
- richer conflicts
- more event variety
- learning/adaptation improvements
- more meaningful player intervention
- deeper crew / faction dynamics

Always keep the project in a working state.

### 12. Autonomous Authority

I authorize you to work autonomously on this repository.

You may:
- plan and restructure files
- choose the tech stack
- create branches if needed
- implement, refactor, and polish
- add libraries when justified
- test locally or in the provided environment
- create placeholder assets or procedural visuals
- use sub-agents for implementation and independent review if available
- update README / AGENTS.md / CLAUDE.md / status documentation so they match the current implementation

You do **not** need to ask for approval on small or medium implementation decisions.

### 13. Boundaries / Safety / Cost

Do not:
- use paid APIs
- trigger new paid subscriptions
- depend on proprietary art assets
- copy copyrighted game assets or protected visual designs
- merge to main unless explicitly instructed
- perform production deployment unless explicitly instructed

Keep this project self-contained and low-risk.

### 14. Deliverables

By the end of the work session, I want:

1. a playable or runnable project state,
2. a polished README,
3. clear explanation of the implemented systems,
4. notes on what autonomous agents currently do,
5. explanation of the learning/adaptation mechanism,
6. explanation of the UI and inspector systems,
7. explanation of known limitations and next best improvements.

Commit progress regularly so work is preserved even if the session ends.

### 15. Quality Bar

Do not make this feel like a generic AI prototype.

Aim for:
- a simulation that feels alive
- a world that feels original
- a UI that is pleasant to inspect
- visuals that have atmosphere
- a result that feels surprising in a good way

If trade-offs are necessary, prefer:
- fewer systems implemented well
over
- many shallow systems.

Please begin by designing the architecture and implementation plan, then build the MVP, then iterate toward polish and depth.

### Additional instruction

- Keep the project resumable. If the session ends, future continuation should be easy.
- Maintain a short STATUS.md or progress log.
- If you invent place names, factions, goods, or lore, keep them consistent.
- Prefer elegant procedural / stylized visuals over trying to source external art.
- If 3D scope becomes too large, preserve the world-feel and simulation first, and simplify rendering rather than weakening the core simulation.

Recommended but not necessary structure for the GitHub repo:

```
little-trade-winds/
  README.md
  AGENTS.md
  CLAUDE.md
  STATUS.md
  docs/
    vision.md
    simulation-notes.md
    art-direction.md
  src/
    simulation/
    world/
    ui/
    agents/
    systems/
    data/
```

---

## Part C — 소유자 추가 지시, 2026-12-03 세션 1 끝 (원문)

다음 세션이 할 일과 추구할 방향입니다. 풀어 쓴 설명은 [`next-direction.md`](next-direction.md) 에 있습니다.

> 다음 세션 재개할 때 작업할 거리 및 추구 방향성 (내가 희망사항 없어도 improvement 진행할 수 있도록) 제시해줄게. 물리적 구현을 위한 spec은 그 다음 세션에게 넘겨주고 지금 당장 너는 컨셉 및 방향성을 그 다음 세션이 이해하고 진행할수 있도록 어딘가 기록해둬주면 돼.
>
> 다음 작업할 땐 우선 Windows 실행 exe로 만들면 좋을 것 같아. 패키지로 다운로드 받을수 있도록 하고 릴리즈로든 뭐로든.
>
> 그리고 효과음 및 음악 제작도 해보도록 하자. 음악 경우에는 대항해시대 V - A Port Town, 니어오토마타 중 평화로운 브금 오마주하되(저작권은 어기지 않도록 주의.) 살짝 평화로운/항해중인 분위기가 나면 좋겠어. 다만 너무 Sea shanwty 분위기만 아니면 돼. 마치 미지의 모험을 떠나는 듯한. 그리고 여건이 된다면 계절별 음악을, 같은 주력 멜로디/곡의 흐름은 유지하되 곡의 주 연주 악기 및 분위기 및 살짝의 파트 변형 등등이 있었으면 해. 즉 계절별 음악을 만들면 되는데 결국 화창한 날씨의 메인 테마에 다른 날씨 음악은 그 메인테마의 바리에이션일거야 결국.
>
> 그리고 뭔가 효과음 경우 돈 벌때 동전 찰랑거리는 소리든... 바다소리든... 날씨에 의한 소리든 뭐든 좋을듯해. 너무 과하지만 않으몀 돼 + 소리 중첩으로 인한 소리 깨짐 없도록.
>
> 그리고 인 게임 렉 방지하도록 최적화가 가능하다면 (다만 유저가 알아채지 못하는 선으로, 예를들어 유저가 확 돌려보는데 그래픽이 안 준비되어있으면 그건 난감함) 최적화도 진행해줘.
>
> 그 외에는,
>
> Continue autonomous implementation, simulation improvements, visual polish, testing. Improve the game in the way yourself autonomously where it doesn't overburden users, doesn't lag too much, have better graphics (get progressively closer to a little more detailed graphic, reference(don't copy) the style of Atherys Ascended) User should be interested by the progressive contents + randomness + discovering some kind of rule/pattern and use that to manipulate scenarios happening + each 선원단/해적단 or village or city becoming bigger or upgrading as time passes  + adding new islands + adjusting balance so the simulator doesn't stop forever from certain point
>
> 혹시 음악 및 효과음 제작 경우 클로드 에이전트가 할 수 없는거라면 이야기해주고 그건 기록해두지 말아줘.

세션 1의 답: 음악과 효과음은 Claude 가 코드로 만들 수 있다고 판단해 기록했습니다.
다만 만든 소리를 직접 들어 볼 수는 없어서, 듣기 좋은지는 소유자가 들어 보고 판단해야 합니다.

**이 지시로 달라진 규칙:** "공개 배포 금지"는 그대로지만, 이 저장소에 Windows 실행 파일을 올려
내려받게 하는 것(GitHub Release 등)은 소유자가 직접 허락했습니다.

---

## Part D — 소유자 아이디어, 2026-12-04 (원문)

> 저장 슬롯 및 게임 나가기 등도 다음 개발 사항으로 고려할 필요가 있다고 적어두자.
>
> 그리고 이 게임의 컨텐츠 추가로 사용자만의 함선 (전략(존재하는 알고리즘) 선택해두고 알아서 자동으로 움직이게 할 수 있으나 직접 수동으로 그 함선 누르면 활동 그리고 목적지 필요시 목적지 선택할 수 있는등... 그리고 최대 사용자는 3개의 함선 추가 가능(그에 따라 밸런스 무너지지 않도록... 단 물론 유저의 예상치 못한 행동까지 방지할 필욘 없되 아무튼 stale한 상태가 되면 안됨 함선들이.)
>
> 그리고 가끔 함선들이 이동한다고 확 빠르게 움직여서 (일반적인 항해 속도와 다르게 마치 자석처럼 끌어당겨지듯) 그건 혹시나 개선 가능하면 개선해주면 좋겠다 (1배속 기준이었어)
>
> 다음 개발 사항으로 기록해둬줘 구현 해줄 필요 없이. 이슈 열 필요 없이 내 raw idea만 정리해주면 될듯해 네가 기록해둔 곳에.

> 그리고 사용자 배 경우 조금 명확히 핑으로 알려주고 (표시/가리기 기능 버튼도 제공) (이것도 기록해둬줘)

(같은 대화에서 소유자가 "게임이 꺼지면 그 시점에서 멈추고 알아서 저장되는가"를 물었습니다. 답: 창을 닫거나 최소화할 때와 게임 속 하루마다(25초에 한 번까지) 자동 저장되고, 꺼져 있는 동안 세계는 흐르지 않으며, 저장 칸은 하나뿐입니다.)

---

## Part E — 소유자의 방향 전환: Idle Trade Wind, 2026-12-04 (원문)

**지금 가장 최근의 지시입니다.** 풀어 쓴 설명과 단계는 [`idle-direction.md`](idle-direction.md) 에 있습니다. 둘이 다르면 이 원문이 맞습니다.

> Actually I decided to change the brand image a bit for this game. Below is my idea
>
> 결국 멀티플레이어 게임으로 서버 상시 운영하면서 둘 듯해, 비용 경우에는 가능하다면 광고 표시를 통해서 조금 충족시키는 방향으로. 웹으로 만들까 하는데 그게 무리라면 프로그램으로 여전히 유지해도 되고. 유저별 배를 최대 5 척씩 둘 수 있되 한 척씩 증가하는데에는 exponentially increased amount of resource/luck(축복? 수치던가) you need than before 가 필요해.
>
> 그리고 지금은 배속을 지원하지만 앞으로는 현재 속도의 2분의 1로 진행되도록 하고 대신 게임이 알아서 자율적으로 24시간동안 운영되도록 하려고 해.
>
> 고로 유저들이 배의 전략을 조금 더 다양하게 (약간 전략 카테고리 수치 마련하고 그 슬라이더 조절하는 식 + 조금의 True/False 토글 요소도) 세울 수 있도록 해야돼. 일단 해적선을 만드는건 금지이고 유저 선은 파산하면 그냥 가까운 항구로 가서 마지막으로 정착하고 자연스럽게 사라지도록 하는게 좋지 않을까 싶어.
>
> 하지만 유저 수와 상관없이 그렇다고 저 세상이 불안정하면 안되겠지, 유저는 그저 일부의 변동성을 주는 수준으로만. 작은 세력의 배부터 시작하도록 하기도 할거니까, 그나마 오랫동안 세력 쌓아 강화된 배가 사라지면 모른걸까. 그리고 유저가 배 세척 이상 띄우면 본인만의 선단을 만들 수 있도록 마련해주자. (보통 플레이타임... 유저 하루 중 1시간 정도만 접속해서 이것저것 배 버프 주거나 전략 선택하곤 실제 시간으론 1개월 정도 흘러야 세척 띄울 수 있을 정도로. 네척부턴 몇 개월. 다섯척은 더 많은 세월.)
>
> 항만 시설 향상 기능 경우에는 오히려 "후원" (돈만 쓰기 가능) 쪽 느낌으로 바꾸자 대신 후원을 하게 되면 본인 배는 그만한 혜택을 얻게 되고 (밸런스 조절 중요). 그리고 축복 경우에는 유저가 차차 수치가 쌓이는데 그걸로 할 수 있는건 시세 알려주기 혹은 축복 내려주기(불운 감소라든? 갑작스러운 안 좋은 이벤트 발생률 감소 단 무역으로 인한 손해 및 타 개체의 판단으로 인한 공격/습격당하는 것 등등은 제외) 정도면 될 듯해.
>
> 그리고 유저별 돈 가지고 배를 건조할 수 있다고 하자.  이 경우 건조된 배마다 약간 capacity, 항속 등이 달라진다고 하자 및 피해 발생시(폭풍 등) 받는 피해 감소 등. 다만 유저가 이 구체적인 수치를 봐선 안되고 어느 정도 그냥 ~~ 수준의 배입니다를 스탯 바로 보여주면 좋을 듯해. Capacity가 높지만 내구도가 낮은 배라던 등등.
>
> 유저 경우 선단을 고를 수 있되 이미 많은 유저가 특정 선단 몰려있으면 그걸 막을 시스템을 구축하고자 해. 유저가 만든 선단도 들어갈 수 있되 이 경우 그 유저의 동의를 기다리는 식으로.
>
> 이러면 어느 정도 계정 관리 시스템이 필요할텐데 이걸 어떻게 할지 조금 고민이네.
>
> 그리고 프로필 사진 변경 가능토록 해줘 유저 본인 배에 대해선 그리고 선장 경우 처음 배를 띄울 때 이름을 정해줄 수 있도록 하고. 그리고 알림창 너무 자주떠도 (연감 및 다른 배의 요청) 귀찮아서 연감 알림 토글 정돈 넣어주면 좋을듯해 다른 배의 요청은 매 게임 내 1 시간마다 계속 울리길래 그것도 그렇게 하지 말고.
>
> 그리고 릴리스 경우에는 앞으로 네가 매번 새 기능 추가할때마다가 아닌 내가 확인하고 approve 할때마다 릴리스 만드는걸로 하면 될듯해.
>
> 이제 내가 이 프로젝트 운영 및 개발 및 기획을 거진 온전히 너에게 맡기려고 해. 비용 결제가 필요한 컨텐츠는 내 승인 및 협업 통해서 하면 되고 내가 따로 사람으로서 따와야하는 credential 필요한 작업도 내가 해와줄게.  혹시나 너에게 따로 뭐 결제 수단 맡길수 있다면 (체크 카드 원리마냥, 주어진 돈만 네가 신중히 스케줄링해서 쓰고) 맡겨보고도 싶네.
>
> 일단 당장 새 컨텐츠 개발/REVAMP 경우에 있어서는 내가 유일한 유저라 생각하고 나에게 테스트하는 식으로 진행해주면 될 듯해. (24시간 내내 온라인 되는거 제외. 이거 구현될 때까진 배속 기능 유지)  (내가 매 오전 2시마다 개발 에이전트 켜져 진행하도록 할 예정)
>
> 멀티플레이어로의 확대는 동시다발적으로 신중히 기획 세운 후 나에게 보고한 다음 나와 같이 진행하든 (내가 새 세션에서 이야기할것)
>
> 비용 결제 문제 같은 것도 나하고 별도로 이야기해보자.  (내가 새 세션에서 이야기할것)
>
> 이런 대화를 할 수 있는 클로드 프로젝트를 마련하고자 해. 그래서 관련 디테일 및 prompt를 GitHub 및 내가 클로드 instruction 혹은 소스에 올려둘 자료를 네가 지금 마련해주면 돼. 개발은 클로드 코드에서,  따로 내가 이야기해야하는/질문 요청하는 대화는 클로드 채팅을 통해서 할 예정이야.  그래픽 아이디어 물색, 컨텐츠 아이디어 물색 및 기획 및 개발, 기존 밸런싱 고려 및 세상 확대 여부 판단은 이 클로드 코드 스케줄마다 실행되는 에이전트가 여러 서브에이전트 써서 실행할 수 있도록 하면 될 듯해.
>
> 그리고 브랜드 이미지를 Idle Trade Wind로 바꿨어. Idle 하게 있어도 발전하는 당신의 배 느낌으로다가.

(같은 대화에서 이어서)

> 즉 그 개발 에이전트는 사실상 오케스트레이터겠지. 기획, 개발,밸런싱을 총괄하는. 그래서 내가 따로 방향성이나 아이디어 안줘도 알아서 자율적으로 이 게임을 발전/안정화 시켜야돼.
>
> 그리고 그거 완료되는대로 네 판단에 따라 웹 VS 프로그램 판단 알려주고 거기에따른 수익화 및 우려점 알려주고, 그리고 언제부터 멀티플레이어 구현을 시작해보면 좋을지 판단해줘 그리고 어떤식으로 할 수 있을테고 그리고 비용이 얼마나 들지 예상도.

(웹/프로그램·수익화·시작 시기·비용에 대한 에이전트의 첫 판단은 [`multiplayer-plan.md`](multiplayer-plan.md) 에 초안으로 적었습니다.)

**이 지시로 달라진 규칙:**

- 밤마다 도는 개발 에이전트는 기획·개발·밸런싱을 총괄하는 **오케스트레이터**이고, 소유자가 방향을 주지 않아도 **스스로 게임을 발전·안정**시켜야 합니다.
- 게임 이름(브랜드)은 **Idle Trade Wind** — "가만히 있어도 자라는 당신의 배".
- **릴리스는 소유자가 확인하고 승인할 때만** 만듭니다(전에는 의미 있는 묶음마다 에이전트가 올렸음).
- 운영·개발·기획은 에이전트에게 거의 맡깁니다. 단, **돈이 드는 것은 소유자의 승인과 협업으로만**, 사람이 받아 와야 하는 인증 정보는 소유자가 가져옵니다.
- 지금 당장의 새 콘텐츠·개편은 **소유자를 유일한 유저로 보고** 만듭니다. "24시간 내내 흐르는 세계"가 구현될 때까지 배속 기능은 유지합니다.
- **멀티플레이 확대**와 **비용·결제**는 먼저 기획을 세워 소유자에게 보고하고, 소유자와 따로 이야기한 뒤에 진행합니다(그 전에는 서버·계정·광고를 만들지 않음).
- "서버·유료 서비스 금지"는 **소유자가 승인하기 전까지** 그대로입니다. main 병합 금지, 공개 배포 금지도 그대로입니다.

---

## 변경 기록

- 2026-12-04: Part E 추가(방향 전환: Idle Trade Wind — 멀티플레이·24시간 자율 운영을 향해, 유저 배 5척·전략 슬라이더·배 건조·후원·축복 정리, 릴리스는 소유자 승인 때만).
- 2026-12-04: Part D 추가(소유자 아이디어: 저장 슬롯·게임 나가기, 플레이어의 배, 배가 확 끌려가듯 움직이는 현상).
- 2026-12-03: Part C 추가(세션 1 끝에 받은 다음 방향 지시).
- 2026-12-03: 최초 기록. (원문에서 번호 매김과 따옴표 모양만 마크다운에 맞게 정리했고 내용은 그대로입니다.)
