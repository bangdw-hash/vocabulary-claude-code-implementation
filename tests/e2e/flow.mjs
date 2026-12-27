// 브라우저 종단 테스트. 전제: 로컬 Supabase + 모의 AI + functions serve + `npm run preview`(4173)
import assert from "node:assert/strict";
import { chromium, devices } from "playwright";

const APP = process.env.APP_URL ?? "http://localhost:4173/";
const SHOTS = process.env.SHOTS ?? "test-results";
const email = `e2e-${Date.now()}@example.test`;
const browser = await chromium.launch();
const pc = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const phone = await (await browser.newContext({ ...devices["Pixel 7"] })).newPage();
const errors = [];
for (const p of [pc, phone]) p.on("pageerror", (e) => errors.push(e.message));
const step = (m) => console.log("통과:", m);

async function login(page, signup) {
  if (signup) await page.getByRole("button", { name: /처음 사용/ }).click();
  await page.getByLabel("이메일").fill(email);
  await page.getByLabel("비밀번호").fill("test-password-123");
  await page.locator("form button").click();
  await page.getByRole("link", { name: "+ 새 카드" }).waitFor();
}
await pc.goto(APP);
await login(pc, true);
// 휴대폰: 공유 메뉴(Web Share Target)로 진입한 상태에서 로그인해도 값이 유지된다.
await phone.goto(APP);
await login(phone, false);
step("같은 계정으로 PC·휴대폰 로그인");

await pc.getByRole("link", { name: "+ 새 카드" }).click();
await pc.getByLabel("대상 단어·구문 *").fill("rule out");
await pc.getByLabel("현장 문장 전체 *").fill("Investigators ruled out a mechanical failure.");
await pc.getByRole("button", { name: "AI 분석" }).click();
await pc.locator(".origin.generated").waitFor();
await pc.getByRole("button", { name: "저장", exact: true }).click();
await pc.getByRole("button", { name: "삭제" }).waitFor();
step("PC에서 AI 분석(모의) 후 저장");

await phone.locator(".cards li", { hasText: "rule out" }).waitFor({ timeout: 15000 });
step("휴대폰 목록에 자동 반영");
await phone.locator(".cards li button").first().tap();
const gen = phone.locator(".pair").nth(1);
await gen.locator(".en .seg", { hasText: "allergic reaction" }).tap();
assert.equal((await gen.locator(".ko .seg.on").allInnerTexts()).join(""), "알레르기 반응");
step("터치: 영어 → 한국어 강조");
await gen.locator(".ko .seg", { hasText: "의사" }).tap();
assert.equal((await gen.locator(".en .seg.on").allInnerTexts()).join(""), "The doctor");
step("터치: 한국어 → 영어 강조(어순 상이)");
await phone.screenshot({ path: `${SHOTS}/phone-card.png`, fullPage: true });

// 드래그 선택
await pc.getByRole("link", { name: "카드", exact: true }).click();
await pc.locator(".cards li button").first().click();
const box = await pc.locator(".pair").first().locator(".en .seg", { hasText: "mechanical failure" }).boundingBox();
await pc.mouse.move(box.x + 10, box.y + box.height / 2);
await pc.mouse.down();
await pc.mouse.move(box.x + box.width - 10, box.y + box.height / 2, { steps: 8 });
await pc.mouse.up();
await pc.locator(".pair").first().locator(".ko .seg.on").first().waitFor();
assert.equal((await pc.locator(".pair").first().locator(".ko .seg.on").allInnerTexts()).join(""), "기계적 결함");
step("PC 드래그 선택 강조");
await pc.screenshot({ path: `${SHOTS}/pc-card.png`, fullPage: true });

// 휴대폰에서 직접 입력(AI 없이) → PC 반영
await phone.goto(APP + "?title=Manual&text=" + encodeURIComponent("Check the torque value before installation. https://example.com/a"));
await phone.getByLabel("현장 문장 전체 *").waitFor();
assert.equal(await phone.getByLabel("현장 문장 전체 *").inputValue(), "Check the torque value before installation.");
await phone.getByLabel("대상 단어·구문 *").fill("torque value");
await phone.getByLabel("문맥상 뜻 *").fill("조임 토크 값");
await phone.getByLabel("현장 문장 해석 *").fill("장착 전에 토크 값을 확인한다.");
await phone.getByLabel("생성 문장 (다른 맥락) *").fill("The bike manual lists a torque value for each bolt.");
await phone.getByLabel("생성 문장 해석 *").fill("자전거 설명서에는 볼트마다 토크 값이 적혀 있다.");
await phone.getByRole("checkbox").check();
await phone.getByRole("button", { name: "저장", exact: true }).click();
await phone.getByRole("button", { name: "삭제" }).waitFor();
await pc.getByRole("link", { name: "카드", exact: true }).click();
await pc.locator(".cards li", { hasText: "torque value" }).waitFor({ timeout: 15000 });
step("공유 링크 입력 → 휴대폰 저장 → PC 반영");

await phone.getByRole("button", { name: "수정" }).tap();
await phone.getByLabel("문맥상 뜻 *").fill("규정 토크 값");
await phone.getByRole("checkbox").check();
await phone.getByRole("button", { name: "저장", exact: true }).click();
await pc.locator(".cards li", { hasText: "규정 토크 값" }).waitFor({ timeout: 15000 });
step("휴대폰 수정 → PC 반영");

await phone.getByRole("link", { name: "복습" }).tap();
await phone.getByRole("button", { name: "빈칸 테스트" }).tap();
await phone.screenshot({ path: `${SHOTS}/phone-review.png`, fullPage: true });
for (let i = 0; i < 2; i++) {
  await phone.getByRole("button", { name: "답 보기" }).tap();
  await phone.getByRole("button", { name: "기억함" }).tap();
}
await phone.getByText("지금 복습할 카드가 없습니다.").waitFor();
step("복습 결과 저장");

await pc.locator(".cards li button", { hasText: "torque value" }).click();
pc.on("dialog", (d) => d.accept());
await pc.getByRole("button", { name: "삭제" }).click();
await phone.getByRole("link", { name: "카드", exact: true }).tap();
await phone.locator(".cards li", { hasText: "torque value" }).waitFor({ state: "detached", timeout: 15000 });
step("PC 삭제 → 휴대폰 반영");

for (const page of [pc, phone]) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "가로 넘침");
}
const manifest = await (await pc.request.get(APP + "manifest.webmanifest")).json();
assert.equal(manifest.display, "standalone");
assert.ok(manifest.share_target);
await pc.evaluate(() => navigator.serviceWorker.ready.then(() => true));
const cdp = await pc.context().newCDPSession(pc);
const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
console.log("설치 가능성 오류:", JSON.stringify(installabilityErrors.map((e) => e.errorId)));
assert.deepEqual(errors, []);
step("모바일 폭, manifest, service worker");
await browser.close();
