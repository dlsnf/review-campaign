"use strict";

var facts = require("../js/facts.js");
var failed = 0;

function check(name, condition) {
  if (condition) {
    console.log("OK  " + name);
    return;
  }
  failed += 1;
  console.log("FAIL " + name);
}

var sample = "사진 15장 이상 · 1,000자 이상 · 동영상 1개";
check("sample chips", JSON.stringify(facts.guideChips(sample)) === JSON.stringify([
  "📷 사진 15장 이상",
  "✍ 1,000자 이상",
  "🎬 동영상 1개"
]));
check("photo plus", facts.photoFact("사진15+") === "사진 15+");
check("photo plus spaced", facts.photoFact("사진 15 +") === "사진 15+");
check("photo jang plus", facts.photoFact("사진15장+") === "사진 15장 이상");
check("jang without photo word", facts.photoFact("모집 15장 이상") === "사진 15장 이상");
check("photo none word", facts.photoFact("사진 없음") === "사진 수 없음");
check("photo without", facts.photoFact("[사진없이 텍스트 10자이상]") === "사진 수 없음");
check("stylec letters", facts.letterFact("[사진없이 텍스트 10자이상]") === "10자 이상");
check("stylec buy", facts.letterFact("[구매평10자]") === "10자");
check("comma letters", facts.letterFact("1,000자 이상") === "1,000자 이상");
check("won is not letters", facts.letterFact("1000원") === "");
check("jadong is not letters", facts.letterFact("10자동") === "");
check("jawon is not letters", facts.letterFact("10자원") === "");
check("letters before video", facts.letterFact("1,000자 이상 · 동영상 1개") === "1,000자 이상");
check("later letters win", facts.letterFact("10자동 20자 이상") === "20자 이상");
check("title chips", JSON.stringify(facts.guideChips("스타일씨 [구매평10자] [사진없이 텍스트 10자이상]")) === JSON.stringify([
  "📷 사진 수 없음",
  "✍ 10자 이상"
]));

check("memo caution", facts.isBotMemo("주의: 예전 행") === true);
check("memo record", facts.isBotMemo("기록: 원문 유지") === true);
check("memo state", facts.isBotMemo("원본 상태: 마감") === true);
check("memo padded", facts.isBotMemo("  주의: 앞 공백") === true);
check("memo not caution-word", facts.isBotMemo("주의사항: 가이드 아님") === false);
check("explicit no guide", facts.isBotMemo("가이드 없음(사이트 미기재)") === false);
check("empty is not memo", facts.isBotMemo("") === false);

check("group pair", facts.groupId("레뷰_10_나누리", "나누리") === "레뷰_10");
check("group mate", facts.groupId("레뷰_10_강도윤", "강도윤") === "레뷰_10");
check("group underscore platform", facts.groupId("포블로그_99_스텔라", "스텔라") === "포블로그_99");
check("group mismatch", facts.groupId("레뷰_10_나누리", "강도윤") === "레뷰_10_나누리");
check("group plain key", facts.groupId("EX-1", "스텔라") === "EX-1");
check("group empty character", facts.groupId("레뷰_10_나누리", "") === "레뷰_10_나누리");

var upcoming = facts.deadlineSortKey("2026-12-10", false);
var later = facts.deadlineSortKey("2026-12-12", false);
var past = facts.deadlineSortKey("2026-12-01", true);
var missing = facts.deadlineSortKey("", false);
check("deadline order", upcoming < later && later < past && past < missing);
var endedWord = facts.deadlineSortKey("", true);
check("ended word sorts with past", past < endedWord && endedWord < missing);
check("always word sorts after dates", facts.deadlineSortKey("", false) === missing && past < missing);

check("letters within", facts.letterFact("30자이내") === "30자 이내");
check("letters within spaced", facts.letterFact("50자 이내") === "50자 이내");
check("letters under", facts.letterFact("50자 이하") === "50자 이하");
check("photo words between", facts.photoFact("사진 최소 3장") === "사진 3장");
check("product video", facts.videoFact("행사영상 제작") === "");
check("product video cost", facts.videoFact("영상제작비") === "");
check("product growth video", facts.videoFact("성장동영상") === "");
check("product prelude", facts.videoFact("식전영상") === "");
check("product photobook", facts.videoFact("여행포토북") === "");
check("video required", facts.videoFact("동영상 필수") === "동영상 필수");
check("explicit none class", facts.classifyCondition("가이드 없음(사이트 미기재)") === "none");
check("empty class", facts.classifyCondition("") === "empty");
check("old type is memo", facts.classifyCondition("배송형, 블로그") === "memo");
check("old buy is memo", facts.classifyCondition("구매평, 페이백") === "memo");
check("mid status is memo", facts.classifyCondition("방문형(숙박) / 원본 상태: 제외") === "memo");
check("real guide class", facts.classifyCondition("사진 15장 이상 · 1,000자 이상 · 동영상 1개 · 키워드 #링티") === "guide");
check("pick real over none", facts.pickGuide(["가이드 없음(사이트 미기재)", "사진 15장 이상"]) === "사진 15장 이상");
check("pick none over old", facts.pickGuide(["배송형, 블로그", "가이드 없음(사이트 미기재)"]) === "가이드 없음(사이트 미기재)");
check("pick old is empty", facts.pickGuide(["배송형, 블로그", "구매평, 페이백"]) === "");
check("server kind blog", facts.writingKind("blog") === "블로그");
check("server kind buy", facts.writingKind("purchase") === "구매평");
check("server kind both", facts.writingKind("mixed") === "블로그 · 구매평");
check("unknown type visible", facts.writingKind("unknown") === "작성 유형 미확인");
check("conflicting type visible", facts.writingKind("conflict") === "작성 유형 상충");
check("raw words not trusted", facts.writingKind("블로그 구매평 필수 표시 없음") === "작성 유형 미확인");
check("group accepts explicit server type", facts.groupMission([{reviewMission:"blog"},{reviewMission:"blog"}]) === "blog");
check("missing server type blocks", facts.groupMission([{reviewMission:"blog"},{}]) === "unknown");
check("conflicting server type blocks", facts.groupMission([{reviewMission:"blog"},{reviewMission:"purchase"}]) === "conflict");
check("mandatory Doyun eligible", facts.missionAllowsCharacter("mixed","강도윤","남"));
check("mandatory Jinny blocked", !facts.missionAllowsCharacter("mixed","지니박","남"));
check("mandatory female blocked", !facts.missionAllowsCharacter("purchase","나누리","여"));
check("ordinary female eligible", facts.missionAllowsCharacter("blog","나누리","여"));
check("unknown blocked", !facts.missionAllowsCharacter("unknown","강도윤","남"));
check("plus letters", facts.letterFact("1000자+") === "1000자 이상");
check("plus photo tight", facts.photoFact("사진15+") === "사진 15+");
check("bot caution is memo", facts.classifyCondition("주의: 사진15+,1000자+") === "memo");
check("bot record mission is memo", facts.classifyCondition("기록: 누리 선택·보류: 미션") === "memo");
check("bot state photo is memo", facts.classifyCondition("원본 상태: 사진 3장") === "memo");
check("memo chips", JSON.stringify(facts.memoFactChips("주의: 사진15+,1000자+")) === JSON.stringify(["📷 사진 15+", "✍ 1000자 이상"]));
check("memo chips skip video", JSON.stringify(facts.memoFactChips("주의: 동영상 1개")) === "[]");
check("plain guide is not memo chips", JSON.stringify(facts.memoFactChips("사진 3장")) === "[]");
check("pick bot memo empty", facts.pickGuide(["주의: 사진15+,1000자+"]) === "");
check("mid video note is memo", facts.classifyCondition("초상권 활용 동의+동영상 필수로 미제출 / 원본 상태: 보류") === "memo");
check("mid note skips video chip", JSON.stringify(facts.memoFactChips("초상권 활용 동의+동영상 필수로 미제출 / 원본 상태: 보류")) === "[]");
check("mid buy note is memo", facts.classifyCondition("구매평, 페이백 / 원본 상태: 보류 / 비고: 메모") === "memo");
check("input done is memo", facts.classifyCondition("배송형 / 먹는 사진·영상 안내 답변 입력 완료") === "memo");
check("site error is memo", facts.classifyCondition("사이트 오류") === "memo");
check("pick record is empty", facts.pickGuide(["초상권 활용 동의+동영상 필수로 미제출 / 원본 상태: 보류"]) === "");
check("penalty guide stays", facts.classifyCondition("리뷰 미제출 시 패널티 · 사진 5장 이상") === "guide");
check("draft done guide stays", facts.classifyCondition("원고 입력 완료 후 캡처 · 사진 3장") === "guide");
check("site error in guide stays", facts.classifyCondition("사이트 오류 시 사진 5장") === "guide");

var stylecMemo = "선정 목록: 구매평 등록(12/5) · 인증 제출·검수중(12/24 승인 예정)";
check("memo does not finish review", facts.isReviewDone({ "상태": "승인", "메모": stylecMemo }) === false);
check("purchase memo stays open", facts.isReviewDone({ "상태": "승인", "메모": "구매평 등록" }) === false);
check("cert memo stays open", facts.isReviewDone({ "상태": "승인", "메모": "인증 제출" }) === false);
check("submit memo stays open", facts.isReviewDone({ "상태": "승인", "메모": "제출 완료" }) === false);
check("review word in memo stays open", facts.isReviewDone({ "상태": "승인", "메모": "검수중" }) === false);
check("before register stays open", facts.isReviewDone({ "상태": "승인", "메모": "리뷰 등록 전" }) === false);
check("payout memo stays open", facts.isReviewDone({ "상태": "승인", "메모": "지급 대기" }) === false);
check("spaced memo stays open", facts.isReviewDone({ "상태": "승인", "메모": "리뷰 완료" }) === false);
check("status review done", facts.isReviewDone({ "상태": "리뷰완료", "메모": "" }) === true);
check("status under review stays open", facts.isReviewDone({ "상태": "검수중", "메모": "등록 전" }) === false);
check("spaced status review done", facts.isReviewDone({ "상태": "리뷰 완료", "메모": "" }) === true);
check("waiting stays open", facts.isReviewDone({ "상태": "대기", "메모": "" }) === false);
check("plain approval stays open", facts.isReviewDone({ "상태": "승인", "메모": "선정 목록" }) === false);
check("draft input stays open", facts.isReviewDone({ "상태": "승인", "메모": "원고 입력 완료" }) === false);
check("bucket selected ignores memo", facts.listBucket({ "상태": "승인", "메모": stylecMemo }) === "선정");
check("bucket selected ignores review word", facts.listBucket({ "상태": "승인", "메모": "검수중" }) === "선정");
check("bucket reviewing ignores done memo", facts.listBucket({ "상태": "검수중", "메모": "리뷰완료" }) === "검수중");
check("bucket reviewing ignores before register", facts.listBucket({ "상태": "검수중", "메모": "등록 전" }) === "검수중");
check("bucket done ignores before register", facts.listBucket({ "상태": "리뷰완료", "메모": "등록 전" }) === "리뷰완료");
check("bucket spaced done", facts.listBucket({ "상태": "리뷰 완료" }) === "리뷰완료");
check("bucket spaced reviewing", facts.listBucket({ "상태": "검수 중" }) === "검수중");
check("bucket waiting empty", facts.listBucket({ "상태": "대기" }) === "");
check("bucket rejected empty", facts.listBucket({ "상태": "반려" }) === "");
check("bucket paid status joins review done", facts.listBucket({ "상태": "완료", "메모": "지급 대기" }) === "리뷰완료");
check("bucket spaced paid status", facts.listBucket({ "상태": "완 료" }) === "리뷰완료");
check("bucket approval complete stays out", facts.listBucket({ "상태": "승인완료" }) === "");
check("paid memo does not leave review", facts.listBucket({ "상태": "검수중", "메모": "완료" }) === "검수중");
check("payout waiting is review status", facts.payoutKind({ "상태": "리뷰완료", "메모": "지급 완료" }) === "대기");
check("payout paid is complete status", facts.payoutKind({ "상태": "완료" }) === "완료");
check("payout ignores reviewing", facts.payoutKind({ "상태": "검수중" }) === "");
check("payout label waiting", facts.payoutLabel({ "상태": "리뷰 완료" }) === "리뷰완료 · 지급 대기");
check("payout label paid", facts.payoutLabel({ "상태": "완료" }) === "완료 · 지급 완료");
check("waiting point stays pending", facts.doneView({ "상태": "리뷰완료" }, "페이백 5,000P") === "대기");
check("paid point is payout done", facts.doneView({ "상태": "완료" }, "페이백 5,000P") === "완료");
check("paid product stays payout done", facts.doneView({ "상태": "완료" }, "샴푸 1개") === "완료");
check("paid blank offer stays payout done", facts.doneView({ "상태": "완료" }, "") === "완료");
check("reviewing is not a done view", facts.doneView({ "상태": "검수중" }, "페이백 5,000P") === "");
check("product text stays pending", facts.doneView({ "상태": "리뷰완료" }, "하이뮨 프로틴 밸런스 면역케어 1통") === "대기");
check("zero point history stays pending", facts.doneView({ "상태": "리뷰완료" }, "하이뮨 1통", "공식 포인트 이력 0 POINTS 및 내역 없음") === "대기");
check("provision word alone stays pending", facts.doneView({ "상태": "리뷰완료" }, "제품 1통", "캠페인 제공형") === "대기");
check("realreview no cashback is experience", facts.doneView({ "상태": "리뷰완료", "key": "realreview_62492_강도윤" }, "하이뮨 프로틴 밸런스 면역케어 1통", "캠페인 제공형. 금전 캐시백 지급 대상 없음") === "체험");
check("ledger phrase is experience", facts.doneView({ "상태": "리뷰완료" }, "제품 1통", "캐시백 지급 대상 없음(제품 제공형)") === "체험");
check("service no cashback is experience", facts.doneView({ "상태": "리뷰완료" }, "방문 서비스", "서비스 제공형, 지급 비대상") === "체험");
check("tble point stays pending", facts.doneView({ "상태": "리뷰완료", "key": "tble_100001020_강도윤" }, "대왕칫솔 12개입 2세트, 정가 상당 11,900원 / 11,900P", "포인트 지급은 아직 미확인") === "대기");
check("noted payback stays pending", facts.doneView({ "상태": "리뷰완료" }, "페이백 11,900P", "캐시백 지급 대상 없음(제품 제공형)") === "대기");
check("reviewing no cashback stays out", facts.doneView({ "상태": "검수중" }, "제품 1통", "캐시백 지급 대상 없음(제품 제공형)") === "");
check("paid record stays paid", facts.doneView({ "상태": "완료" }, "페이백 5,000P", "캐시백 지급 대상 없음(제품 제공형)") === "완료");
check("experience label", facts.doneViewLabel({ "상태": "리뷰완료" }, "제품 1통", "캐시백 지급 대상 없음(제품 제공형)") === "리뷰완료 · 체험완료");
check("pending label ignores points", facts.doneViewLabel({ "상태": "리뷰완료" }, "포인트 3,000원") === "리뷰완료 · 지급 대기");
check("point payback P", facts.pointAmount("페이백 23,310P") === 23310);
check("point unit C", facts.pointAmount("4,500C") === 4500);
check("point cash word", facts.pointAmount("현금포인트 12,000원") === 12000);
check("point prefers payback over price", facts.pointAmount("구매가 14,700원 → 페이백 14,700C") === 14700);
check("point later payback wins the pair", facts.pointAmount("구매가 23,900원 페이백 20,000P") === 20000);
check("point repeated payback once", facts.pointAmount("페이백 23,310원 포인트 23,310원") === 23310);
check("point two rewards add", facts.pointAmount("페이백 10,000P 포인트 2,000원") === 12000);
check("point ignores shipping", facts.pointAmount("포인트 5,000원 + 배송비 3,000원") === 5000);
check("point after guide count", facts.pointAmount("1,000자 포인트 3,000원") === 3000);
check("point product only", facts.pointAmount("아쿠아뷰 유리세정제 1개") === null);
check("point photo count", facts.pointAmount("사진 15장 이상") === null);
check("point ban is not money", facts.pointAmount("포인트 사용 금지") === null);
check("point percent is not money", facts.pointAmount("페이백 100%") === null);
check("point fee percent", facts.pointAmount("출금 시 3.3% 공제") === null);
check("point man", facts.pointAmount("포인트 1.5만") === 15000);
check("point man cheon", facts.pointAmount("페이백 2만 3천원") === 23000);
check("point paren payback", facts.pointAmount("페이백 비용(23,310원)") === 23310);
check("point unit before word", facts.pointAmount("11,900P 페이백") === 11900);
check("point empty", facts.pointAmount("") === null);
check("review done stays approval status", facts.isReviewDone({ "상태": "완료" }) === false);
var sameAccount = facts.uniqueDoneRows([
  { key: "revu_10_강도윤", "캐릭터": "강도윤", "상태": "리뷰완료", "상태확인일": "2026-12-20", "신청일시": "2026-12-01" },
  { key: "revu_10_강도윤", "캐릭터": "강도윤", "상태": "완료", "상태확인일": "2026-12-01", "신청일시": "2026-12-01" }
]);
check("same account and post keeps paid row", sameAccount.length === 1 && sameAccount[0]["상태"] === "완료");
var laterCheck = facts.uniqueDoneRows([
  { key: "revu_11_강도윤", "캐릭터": "강도윤", "상태": "리뷰완료", "상태확인일": "2026-12-02" },
  { key: "revu_11", "캐릭터": "강도윤", "상태": "리뷰완료", "상태확인일": "2026-12-20" }
]);
check("same post keeps later check", laterCheck.length === 1 && laterCheck[0]["상태확인일"] === "2026-12-20");
var splitAccounts = facts.uniqueDoneRows([
  { key: "revu_12_강도윤", "캐릭터": "강도윤", "상태": "완료" },
  { key: "revu_12_나누리", "캐릭터": "나누리", "상태": "리뷰완료" }
]);
check("different accounts stay apart", splitAccounts.length === 2);
var splitPosts = facts.uniqueDoneRows([
  { key: "revu_13_강도윤", "캐릭터": "강도윤", "상태": "완료" },
  { key: "revu_14_강도윤", "캐릭터": "강도윤", "상태": "완료" }
]);
check("same account different posts stay", splitPosts.length === 2);
var blankAccount = facts.uniqueDoneRows([
  { key: "revu_16_강도윤", "캐릭터": "강도윤", "상태": "리뷰완료" },
  { key: "revu_16_강도윤", "캐릭터": "", "상태": "완료" }
]);
check("same key collapses when account cell is blank", blankAccount.length === 1 && blankAccount[0]["상태"] === "완료");
check("reviewing excluded from done rows", facts.uniqueDoneRows([
  { key: "revu_15_강도윤", "캐릭터": "강도윤", "상태": "검수중" }
]).length === 0);
var snapshot = [];
var snapshotIndex;
for (snapshotIndex = 0; snapshotIndex < 5; snapshotIndex += 1) {
  snapshot.push({ key: "review_" + snapshotIndex + "_강도윤", "캐릭터": "강도윤", "상태": "검수중" });
}
for (snapshotIndex = 0; snapshotIndex < 2; snapshotIndex += 1) {
  snapshot.push({ key: "wait_" + snapshotIndex + "_나누리", "캐릭터": "나누리", "상태": "리뷰완료" });
}
for (snapshotIndex = 0; snapshotIndex < 12; snapshotIndex += 1) {
  snapshot.push({ key: "paid_" + snapshotIndex + "_박진영", "캐릭터": "박진영", "상태": "완료" });
}
snapshot.push({ key: "sel_강도윤", "캐릭터": "강도윤", "상태": "승인" });
snapshot.push({ key: "no_강도윤", "캐릭터": "강도윤", "상태": "반려" });
var snapshotReviewing = snapshot.filter(function (item) { return facts.listBucket(item) === "검수중"; });
var snapshotDone = facts.uniqueDoneRows(snapshot);
var snapshotWaiting = snapshotDone.filter(function (item) { return facts.payoutKind(item) === "대기"; });
var snapshotPaid = snapshotDone.filter(function (item) { return facts.payoutKind(item) === "완료"; });
check("snapshot reviewing stays 5", snapshotReviewing.length === 5);
check("snapshot done is waiting plus paid", snapshotDone.length === 14);
check("snapshot payout waiting 2", snapshotWaiting.length === 2);
check("snapshot payout paid 12", snapshotPaid.length === 12);
check("snapshot selected stays selected", facts.listBucket(snapshot[snapshot.length - 2]) === "선정");
var plannedBefore = facts.reviewCheckDate({ "메모": stylecMemo, "상태확인일": "2026-12-07" }, "2026-12-08");
check("planned date before phrase", plannedBefore.kind === "예정" && plannedBefore.iso === "2026-12-24");
var plannedAfter = facts.reviewCheckDate({ "메모": "승인 예정 12/24", "상태확인일": "2026-12-07" }, "2026-12-08");
check("planned date after phrase", plannedAfter.kind === "예정" && plannedAfter.iso === "2026-12-24");
var plannedParen = facts.reviewCheckDate({ "메모": "승인 예정(12/24)", "상태확인일": "2026-12-07" }, "2026-12-08");
check("planned date in parens", plannedParen.kind === "예정" && plannedParen.iso === "2026-12-24");
var checkedOnly = facts.reviewCheckDate({ "메모": "검수 메모", "상태확인일": "2026-12-07" }, "2026-12-08");
check("check date without phrase", checkedOnly.kind === "확인" && checkedOnly.iso === "2026-12-07");
var phraseWithoutDate = facts.reviewCheckDate({ "메모": "승인 예정 곧", "상태확인일": "2026-12-07" }, "2026-12-08");
check("phrase without date falls back", phraseWithoutDate.kind === "확인" && phraseWithoutDate.iso === "2026-12-07");
var donePlanned = facts.reviewCheckDate({ "메모": "2027-01-05 내 승인완료 예정", "상태확인일": "2026-12-09" }, "2026-12-10");
check("approval complete planned date", donePlanned.kind === "예정" && donePlanned.iso === "2027-01-05");
var spacedPlanned = facts.reviewCheckDate({ "메모": "2027-01-05 내 승인 완료 예정", "상태확인일": "2026-12-09" }, "2026-12-10");
check("spaced approval complete planned date", spacedPlanned.kind === "예정" && spacedPlanned.iso === "2027-01-05");
check("stylec register date skips later check", facts.registeredStamp({ "상태": "승인", "메모": stylecMemo, "상태확인일": "2026-12-07" }, "2026-12-08") === "2026-12-05");
check("register falls back to status date", facts.registeredStamp({ "메모": "구매평 등록", "상태확인일": "2026-12-03" }, "2026-12-08") === "2026-12-03");
check("register keeps iso beside phrase", facts.registeredStamp({ "메모": "등록완료 2026-11-02", "상태확인일": "2026-12-01" }, "2026-12-08") === "2026-11-02");
check("december register before january check", facts.registeredStamp({ "메모": "리뷰 등록(12/20)", "상태확인일": "2026-01-04" }, "2026-01-10") === "2025-12-20");
check("selected prefers status date", facts.selectedStamp({ "상태확인일": "2026-12-07", "신청일시": "2026-12-01 09:00" }) === "2026-12-07");
check("selected falls back to applied time", facts.selectedStamp({ "신청일시": "2026-12-01 09:30" }) === "2026-12-01T09:30");
check("selected empty stays empty", facts.selectedStamp({}) === "");
check("jinyoung aliases to jinibak", facts.characterAlias("박진영") === "지니박");
check("jinibak stays", facts.characterAlias(" 지니박 ") === "지니박");
check("other character stays", facts.characterAlias("강도윤") === "강도윤");
var summaryOrder = ["나누리", "이다영", "강도윤", "박진영", "지니박", "스텔라"];
var summaryRows = [
  { key: "revu_1_박진영", "캐릭터": "박진영", "결정": "", "마감지남": false },
  { key: "revu_2_지니박", "캐릭터": "지니박", "결정": "", "마감지남": false },
  { key: "revu_3_지니박", "캐릭터": "지니박", "결정": "수락", "마감지남": false },
  { key: "revu_4_박진영", "캐릭터": "박진영", "결정": "", "마감지남": true },
  { key: "revu_5_나누리", "캐릭터": "나누리", "결정": "", "마감지남": false }
];
var summary = facts.undecidedSummary(summaryOrder, summaryRows);
check("summary merges jinyoung into jinibak", summary === "미결정 · 나누리 1 · 이다영 0 · 강도윤 0 · 지니박 2 · 스텔라 0");
check("summary hides jinyoung label", summary.indexOf("박진영") === -1);
var decidedMate = facts.undecidedSummary(summaryOrder, [
  { key: "post_1_강도윤", "캐릭터": "강도윤", "결정": "", "마감지남": false },
  { key: "post_1_나누리", "캐릭터": "나누리", "결정": "수락", "마감지남": false },
  { key: "post_2_지니박", "캐릭터": "지니박", "결정": "", "마감지남": false },
  { key: "post_2_이다영", "캐릭터": "이다영", "결정": "거절", "마감지남": false }
]);
check("summary drops a side when the card is decided", decidedMate === "미결정 · 나누리 0 · 이다영 0 · 강도윤 0 · 지니박 0 · 스텔라 0");
var bothOpen = facts.undecidedSummary(summaryOrder, [
  { key: "post_3_강도윤", "캐릭터": "강도윤", "결정": "", "마감지남": false },
  { key: "post_3_나누리", "캐릭터": "나누리", "결정": "", "마감지남": false }
]);
check("summary keeps both open sides", bothOpen === "미결정 · 나누리 1 · 이다영 0 · 강도윤 1 · 지니박 0 · 스텔라 0");
var pastOnly = [
  { key: "post_4_강도윤", "캐릭터": "강도윤", "결정": "", "마감지남": true }
];
check("summary hides past unless asked", facts.undecidedSummary(summaryOrder, pastOnly) === "미결정 · 나누리 0 · 이다영 0 · 강도윤 0 · 지니박 0 · 스텔라 0");
check("summary keeps past when included", facts.undecidedSummary(summaryOrder, pastOnly, true) === "미결정 · 나누리 0 · 이다영 0 · 강도윤 1 · 지니박 0 · 스텔라 0");

var openPair = [
  { key: "레뷰_10_강도윤", gender: "남", decision: "" },
  { key: "레뷰_10_나누리", gender: "여", decision: "" }
];
check("pair accept keys", JSON.stringify(facts.pairKeys(openPair, false)) === JSON.stringify(["레뷰_10_강도윤", "레뷰_10_나누리"]));
check("pair reject uses same rows", JSON.stringify(facts.pairKeys(openPair, false)) === JSON.stringify(["레뷰_10_강도윤", "레뷰_10_나누리"]));
check("pair hides one side", facts.pairKeys([{ key: "레뷰_10_강도윤", gender: "남", decision: "" }], false).length === 0);
check("pair hides decided side", facts.pairKeys([
  { key: "레뷰_10_강도윤", gender: "남", decision: "수락" },
  { key: "레뷰_10_나누리", gender: "여", decision: "" }
], false).length === 0);
check("pair hides buy", facts.pairKeys(openPair, facts.purchaseMission("purchase")).length === 0);
check("pair hides blog and buy", facts.pairKeys(openPair, facts.purchaseMission("mixed")).length === 0);
check("pair keeps blog", facts.purchaseMission("blog") === false && facts.pairKeys(openPair, false).length === 2);
check("pair skips duplicate", facts.pairKeys([
  { key: "레뷰_10_강도윤", gender: "남", decision: "", duplicate: true },
  { key: "레뷰_10_나누리", gender: "여", decision: "" }
], false).length === 0);
check("pair blocks second click", facts.claimPair(["레뷰_10_강도윤", "레뷰_10_나누리"], { "레뷰_10_강도윤": true, "레뷰_10_나누리": true }) === false);
check("pair blocks busy row", facts.claimPair(["레뷰_10_강도윤", "레뷰_10_나누리"], { "레뷰_10_나누리": true }) === false);
check("pair claim open", facts.claimPair(["레뷰_10_강도윤", "레뷰_10_나누리"], {}) === true);
check("pair allows another card", facts.claimPair(["다른_1_남", "다른_1_여"], { "레뷰_10_강도윤": true, "레뷰_10_나누리": true }) === true);
var decisionRows = [
  { key: "레뷰_10_강도윤", "결정": "" },
  { key: "다른_1_남", "결정": "수락" }
];
facts.assignDecision(decisionRows, ["레뷰_10_강도윤"], "거절");
check("assign touches only named key", decisionRows[0]["결정"] === "거절" && decisionRows[1]["결정"] === "수락");
facts.assignDecision(decisionRows, ["레뷰_10_강도윤"], "");
check("assign can clear named key", decisionRows[0]["결정"] === "" && decisionRows[1]["결정"] === "수락");
var decidedPair = [
  { key: "레뷰_10_강도윤", gender: "남", decision: "거절" },
  { key: "레뷰_10_나누리", gender: "여", decision: "거절" }
];
check("pair same keeps reject", JSON.stringify(facts.pairSameKeys(decidedPair, false)) === JSON.stringify(["레뷰_10_강도윤", "레뷰_10_나누리"]));
check("pair same keeps accept", facts.pairSameKeys([
  { key: "레뷰_10_강도윤", gender: "남", decision: "수락" },
  { key: "레뷰_10_나누리", gender: "여", decision: "수락" }
], false).length === 2);
check("pair same hides empty", facts.pairSameKeys(openPair, false).length === 0);
check("pair same hides mixed", facts.pairSameKeys([
  { key: "레뷰_10_강도윤", gender: "남", decision: "거절" },
  { key: "레뷰_10_나누리", gender: "여", decision: "수락" }
], false).length === 0);
check("pair same hides buy", facts.pairSameKeys(decidedPair, true).length === 0);
check("pair open hides decided", facts.pairKeys(decidedPair, false).length === 0);

function planRow(key, name, decision) {
  return { key: key, "캐릭터": name, "결정": decision };
}
function planGroup(id, members) {
  return { id: id, members: members };
}

check("site does not plan accounts", typeof facts.accountPlan !== "function" && typeof facts.accountTotals !== "function");
var acceptedRows = [
  planGroup("note_juak", [planRow("note_juak_나누리", "나누리", "수락")]),
  planGroup("note_galchi", [
    planRow("note_galchi_강도윤", "강도윤", "수락"),
    planRow("note_galchi_나누리", "나누리", "수락")
  ]),
  planGroup("revu_one", [
    planRow("revu_one_나누리", "나누리", "수락"),
    planRow("revu_one_지니박", "지니박", "수락"),
    planRow("revu_one_스텔라", "스텔라", "수락")
  ]),
  planGroup("revu_two", [
    planRow("revu_two_나누리", "나누리", "수락"),
    planRow("revu_two_지니박", "지니박", "수락")
  ])
];
check("accept rows are not an expected count", facts.quotedExpectedTotal(acceptedRows) === null);
check("missing quote stays blank", facts.quotedExpectedLine(acceptedRows[0]) === "");
var quotedSample = [
  { id: "note_juak", members: acceptedRows[0].members, expectedAccounts: 3 },
  { id: "note_galchi", members: acceptedRows[1].members, expectedAccounts: 5 },
  { id: "revu_one", members: acceptedRows[2].members, expectedAccounts: 2 },
  { id: "revu_two", members: acceptedRows[3].members, expectedAccounts: "2" }
];
var quotedAll = facts.quotedExpectedTotal(quotedSample);
check("quoted total is the supplied 12", quotedAll && quotedAll.total === 12 && quotedAll.partial === false);
check("complete total has no partial label", facts.quotedExpectedTotalLine(quotedAll) === "예상 신청 계정 12");
check("quote line does not use row count", facts.quotedExpectedLine(quotedSample[2]) === "예상 신청 계정 2");
check("quote leaves the accept decision", quotedSample[2].members[2]["결정"] === "수락");
check("blank quote is not zero", facts.quotedExpected({ expectedAccounts: "" }) === null);
var partialQuote = facts.quotedExpectedTotal([
  { expectedAccounts: 3 },
  { members: [planRow("x", "나누리", "수락")] }
]);
check("partial quote keeps the supplied number", partialQuote && partialQuote.total === 3 && partialQuote.partial === true);
check("partial total names confirmed posts", facts.quotedExpectedTotalLine(partialQuote) === "예상 신청 계정 3 · 확인된 공고 기준");
check("quote key joins platform and posting", facts.quoteKey("레뷰", "10") === "레뷰_10" && facts.quoteKey("체험인", "10") === "체험인_10");
check("quote key rejects a bare posting id", facts.quoteKey("", "10") === "" && facts.quoteKey("레뷰", "") === "");
check("posting id comes from the platform key", facts.postingId("레뷰_10_나누리", "레뷰", "나누리") === "10");
check("posting id stays empty for another platform", facts.postingId("레뷰_10_나누리", "체험인", "나누리") === "");
var sameNumber = { "10": 9, "레뷰_10": 2, "체험인_10": 4 };
check("same posting number stays on its platform", facts.quotedFromMap(sameNumber, "레뷰", "10") === 2 && facts.quotedFromMap(sameNumber, "체험인", "10") === 4);
check("bare posting id is not a quote", facts.quotedFromMap({ "10": 9 }, "레뷰", "10") === null);

if (failed > 0) {
  console.log(failed + " failed");
  process.exit(1);
}
console.log("all passed");
