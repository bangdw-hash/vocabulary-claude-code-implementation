# 문맥 연결 영어 단어장

현장 문장 속 단어·구문을 저장하고, 같은 뜻의 새 문장과 해석을 AI로 만들어 영한 대응 구간을 함께 학습하는 PWA입니다.
React + TypeScript + Vite / Supabase(Auth, Postgres RLS, Realtime, Edge Function) / OpenAI Responses API.


로그인하지 않으면 카드는 해당 기기에만 저장됩니다(AI 분석·동기화 제외). `한→영` 화면은 내장 사전(public/dict, kengdic MPL 2.0)과 항공정비 용어(src/lib/aviation.json)를 사용하며 API를 호출하지 않습니다. 설정에서 로그인하면 서버 동기화를 사용합니다.

## 로컬 실행

필요: Node 22, Docker

```bash
npm install
npx supabase start                 # 마이그레이션 자동 적용
cp .env.example .env.local         # `npx supabase status`의 API URL, publishable key 입력
cp supabase/functions/.env.example supabase/functions/.env   # VOCAB_OPENAI_API_KEY 입력(선택)
npx supabase functions serve --env-file supabase/functions/.env
npm run dev
```

## Supabase 프로젝트 설정(운영)

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase migration list        # 원격 이력 확인
npx supabase db push --dry-run     # 적용 대상 확인
npx supabase db push
npx supabase functions deploy analyze
npx supabase secrets set VOCAB_OPENAI_API_KEY=... VOCAB_ALLOWED_EMAILS=본인이메일
```

- **다른 서비스가 쓰는 프로젝트**에는 `db push`를 쓰지 마십시오(마이그레이션 이력이 어긋납니다). SQL Editor에서 마이그레이션 파일을 실행하십시오. 객체 이름은 모두 `vocab_`로 시작합니다. 계정(auth.users)은 그 서비스와 공유됩니다.
- Authentication > URL Configuration의 Site URL과 Redirect URLs에 배포 주소를 등록해야 가입 확인 메일 링크가 동작합니다.
- 본인 계정 생성 후 'Allow new users to sign up'을 끄는 것을 권장합니다(전용 프로젝트일 때).
- `service_role` 키는 이 앱에서 사용하지 않습니다. OpenAI 키는 Edge Function 비밀값에만 둡니다.

## 환경변수

| 위치 | 이름 | 설명 |
|---|---|---|
| 브라우저(.env.local) | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | 공개 가능한 값 |
| Edge Function 비밀값 | `VOCAB_OPENAI_API_KEY` | 필수(AI 분석) |
| 〃 | `VOCAB_OPENAI_MODEL` | 기본 `gpt-6-luna` |
| 〃 | `VOCAB_ALLOWED_EMAILS` | 필수. AI 사용 허용 계정(쉼표 구분, 비우면 전체 차단) |
| 〃 | `VOCAB_ALLOWED_ORIGIN` | CORS 허용 주소(기본 `*`) |

AI 키가 없으면 분석 버튼이 설정 안내 오류를 표시하며, 가짜 결과를 만들지 않습니다. 직접 입력 저장은 가능합니다.

## 웹 배포

`npm run build` 결과물 `dist/`를 HTTPS 정적 호스팅에 올립니다(Vercel, Netlify, GitHub Pages 등).
GitHub Pages는 `main` 푸시 시 `.github/workflows/deploy-pages.yml`이 GitHub Pages에 자동 배포합니다(Settings > Pages > Source: GitHub Actions).

배포 주소: https://bangdw-hash.github.io/vocabulary-claude-code-implementation/

## 휴대폰 설치

- Android Chrome: 배포 주소 접속 → 메뉴 → '앱 설치'. 설치 후 공유 메뉴로 선택 텍스트·URL을 받을 수 있습니다(Web Share Target).
- iOS Safari: 공유 → '홈 화면에 추가'. 공유 메뉴 수신은 지원되지 않아 복사·붙여넣기를 사용합니다.

## 데이터 모델

| 테이블 | 내용 |
|---|---|
| `vocab_cards` | 표현, 표제어, 품사, 뜻, 출처 제목·URL, 태그, 경고, 복습 상태 |
| `vocab_sentences` | 카드당 2행(`context` 원문 / `generated`), 문장·해석·작성 주체·정렬 |
| `vocab_review_events` | 복습 이력 |
| `vocab_ai_usage` | AI 호출 제한(분당 10회, 하루 100회) |

정렬: `[{ en: [{start,end}], ko: [{start,end}], is_target, note? }]` — 문장 전체 기준 문자 오프셋, 다대다 대응.
간격 복습: 10분 → 1·3·7·14·30·60일. `vocab_next_review` 함수만 바꾸면 교체됩니다.
내보내기: 설정 화면에서 JSON/CSV.

## 검증

```bash
npm test                                  # 정렬·AI 응답 검증 단위 테스트
npm run build
# 통합·종단: 로컬 Supabase + 모의 AI + functions serve
printf 'VOCAB_ALLOWED_EMAILS=*\nVOCAB_OPENAI_API_KEY=test\nVOCAB_OPENAI_BASE_URL=http://host.docker.internal:8787/v1\n' > supabase/functions/.env
node tests/mock/openai.mjs &
npx supabase functions serve --env-file supabase/functions/.env &
npm run test:integration                  # RLS, 저장·수정·삭제, 실시간, 함수, 사용량 제한
npm run build && npm run preview &        # .env.local이 로컬 Supabase를 가리켜야 함
npm run test:e2e                          # PC·휴대폰 2기기 흐름, 설치 가능성
```

## 알려진 제약

- 오프라인 조회·입력은 지원하지 않습니다(service worker는 앱 화면 파일만 캐시).
- 실제 OpenAI `gpt-6-luna` 호출과 실제 휴대폰 설치는 배포 후 확인이 필요합니다(테스트는 모의 AI, 모바일 에뮬레이션).
- 같은 표제어는 별도 카드로 추가합니다. 한 카드에 현장 문장을 여러 개 누적하지 않습니다.
- 비밀번호 재설정 화면은 없습니다(Supabase 대시보드에서 처리).
- 데스크톱 크롬/엣지 확장 프로그램은 다음 단계 작업입니다: ① 선택 텍스트를 우클릭 메뉴로 수집 ② `?text=&url=&title=`로 앱 열기(현재 저장 흐름 재사용).
