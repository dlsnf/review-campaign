"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium } = require("playwright");
const facts = require("../js/facts.js");
const read = file => fs.readFileSync(__dirname + "/../" + file, "utf8");
const html = read("index.php").split("<!DOCTYPE html>")[1].replace(/<\?php.*?\?>/gs, "");
const long = "① 사진 15장\n② " + "가이드".repeat(100) + "\n③ 글자 1000자\n④ 키워드\n⑤ 방문\n⑥ 후기\n⑦ 제출\n⑧ 날짜\n⑨ 마지막";
const short = "①\n②\n③\n④\n⑤\n⑥\n⑦\n⑧\n⑨ 초상권 동의 필수";
const rows = ["테스트남", "테스트여"].map((name, i) => ({
  key: "레뷰_99_" + name, 캐릭터: name, 플랫폼: "레뷰", 제목: "테스트", 유형: "방문형",
  결정: "", 모집마감상태: "마감 미공개", 제공내용: i ? "교통비 별도" : "체험" + "x".repeat(200),
  신청조건: i ? short : long, termsVersion: String(i).repeat(64)
}));
async function run() {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  try {
    const page = await browser.newPage({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
    page.setDefaultTimeout(4500);
    page.on("pageerror", e => console.error(e));
    let posted, writes = 0, prompts = 0;
    page.on("dialog", dialog => { prompts++; return dialog.dismiss(); });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== "https://fixture.invalid") return route.abort();
      const file = url.pathname.slice(1);
      if (!file) return route.fulfill({contentType: "text/html", body: "<!DOCTYPE html>" + html});
      if (["js/app.js","js/facts.js","js/lock-scale.js","css/style.css"].includes(file)) {
        return route.fulfill({contentType: file.endsWith(".css") ? "text/css" : "text/javascript", body: read(file)});
      }
      if (file === "api/campaigns.php") return route.fulfill({json: {ok:true, campaigns:rows, genders:{테스트남:"남", 테스트여:"여"}}});
      if (file === "api/decision.php") {
        writes++;
        posted = route.request().postDataJSON();
        const records = rows.filter(r => (posted.keys || [posted.key]).includes(r.key)).map(r =>
          ({key:r.key, decision:"수락", at:"fixture", offer:r.제공내용, condition:r.신청조건}));
        return route.fulfill({json: {...posted, ok:true, records}});
      }
      return route.abort();
    });
    const visit = () => page.goto("https://fixture.invalid/");
    await visit();
    const sections = page.locator("#candidates .row-terms");
    await sections.first().waitFor();
    assert.equal(await sections.count(), 2);
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(await sections.nth(i).locator(".detail").allTextContents(), [rows[i].제공내용, rows[i].신청조건]);
    }
    assert.ok(await page.locator(".row-terms .detail").evaluateAll(nodes => nodes.every(n =>
      n.scrollHeight <= n.clientHeight + 1 && n.scrollWidth <= n.clientWidth + 1 &&
      n.getBoundingClientRect().right <= 390 && getComputedStyle(n).webkitLineClamp === "none")));
    await page.locator('[data-choice="accept"][data-gender="여"]').click();
    await page.getByText("여 수락 취소", {exact:true}).waitFor();
    assert.equal(posted.key, rows[1].key);
    assert.deepEqual(posted.versions, {[rows[1].key]:rows[1].termsVersion});
    await visit();
    await page.locator('[data-choice="pair-accept"]').click();
    await page.getByText("둘 다 수락 취소", {exact:true}).waitFor();
    assert.deepEqual(posted.versions, Object.fromEntries(rows.map(r => [r.key,r.termsVersion])));
    for (const r of rows) r.결정 = "수락";
    rows[1].acceptedTerms = {at:"fixture", offer:rows[1].제공내용, condition:short};
    rows[1].신청조건 += "\n배송비 3000원 추가";
    await visit();
    await page.locator("#moreTabsToggle").click();
    await page.locator('[data-decision="수락"]').first().click();
    await sections.first().waitFor();
    assert.match(await sections.first().innerText(), /수락 당시 조건 미확인/);
    assert.equal(await sections.locator(".previous-terms").count(), 1);
    await sections.nth(1).locator("summary").click();
    assert.equal(await sections.nth(1).locator("details .guide .detail").innerText(), short);
    rows[0].acceptedTerms = {at:"fixture", offer:rows[0].제공내용, condition:long};
    await visit();
    await sections.first().waitFor();
    assert.equal(await sections.first().locator(".previous-terms, .note").count(), 0);
    assert.equal(await sections.nth(1).locator(".previous-terms").count(), 1);
    const changed = sections.nth(1);
    assert.match(await changed.innerText(), /중요 표현 \(현재\)/);
    async function compare(offer, condition, expected) {
      rows[1].제공내용 = offer;
      rows[1].신청조건 = condition;
      await visit();
      await changed.waitFor();
      assert.equal(await sections.first().locator(".terms-review").count(), 0);
      assert.equal(await changed.locator(".previous-terms").count(), expected ? 1 : 0);
      if (expected) {
        assert.equal(await changed.locator(".terms-review").innerText(), "조건 변경 검토 필요");
        assert.match(await changed.innerText(), expected);
      } else assert.equal(await changed.locator(".note").count(), 0);
    }
    await compare("교통비 별도", "", /중요 표현 \(수락 당시\)/);
    await compare("교통비 별도", short.replace(/\n/g, " \t") + "\n", null);
    await compare("교통비 별도", short, null);
    rows[1].acceptedTerms = {at:"fixture", offer:"차량 지원", condition:"파손 시 본인 처리"};
    await compare("차량 지원", "깨지면 직접 해결", /신청 조건 변경 · 담당자 검토/);
    await compare("", "파손 시 본인 처리", /제공 내용 변경 · 담당자 검토/);
    await compare("차량 지원", "파손 시 본인 처리\n현장 정산", /신청 조건 변경 · 담당자 검토/);
    assert.equal(writes, 2);
    assert.equal(prompts, 0);
    console.log("OK 390px H/I, single, pair, legacy, isolated addition/deletion/rewrite, whitespace, no re-consent");
  } finally { await browser.close(); }
}
const snapshot = {offer:"① 체험", condition:"② 안내"};
assert.equal(facts.termsReview(null, "", ""), null);
assert.equal(facts.termsReview({offer:""}, "", ""), null);
assert.deepEqual(facts.termsReview(snapshot, "①체험".normalize("NFD"), "② 안내"), []);
assert.equal(facts.termsReview(snapshot, "② 체험", "① 안내").length, 2);
assert.equal(facts.termsReview(snapshot, "① 체험", "② 안내\n② 안내").length, 1);
assert.deepEqual(facts.changedTerms("① 사진 5장\n공지", "② 사진 5장\n새 공지"), []);
for (const term of ["배송비 3천원", "배상 책임", "초상권", "개인정보", "촬영 필수"]) {
  assert.deepEqual(facts.changedTerms("", term), [term]);
}
run().catch(error => { console.error(error); process.exitCode = 1; });
