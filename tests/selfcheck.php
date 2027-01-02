<?php

if (PHP_SAPI !== "cli") {
    http_response_code(404);
    exit;
}

require_once dirname(__DIR__) . "/lib/sheets.php";

$failed = 0;

function check($name, $condition) {
    global $failed;
    if ($condition) {
        echo "OK  " . $name . PHP_EOL;
        return;
    }
    $failed++;
    echo "FAIL " . $name . PHP_EOL;
}

$today = "2026-12-07";
check("session lasts 30 days", review_session_lifetime() === 30 * 24 * 3600);
check("dday today", review_dday_label("2026-12-07", $today) === "D-Day");
check("dday future", review_dday_label("2026-12-10", $today) === "D-3");
check("dday past", review_dday_label("2026-12-06", $today) === "D+1");
check("parse datetime", review_parse_kst_date("2026-12-07 14:30") === "2026-12-07");
check("parse slash", review_parse_kst_date("2026/12/07") === null);
check("parse empty", review_parse_kst_date("") === null);
check("parse invalid", review_parse_kst_date("2026-02-31") === null);
check("statuses include review", in_array("검수중", review_statuses(), true) && in_array("리뷰완료", review_statuses(), true));
$badDates = review_bad_date_keys(array(
    array("key" => "ok", "모집마감" => "2026-12-07"),
    array("key" => "empty", "모집마감" => ""),
    array("key" => "slash", "모집마감" => "2026/12/08"),
    array("key" => "timed", "모집마감" => "2026-12-07 14:30"),
), "모집마감");
check("bad dates", $badDates === array("empty", "slash"));
$linkWarnings = review_sheet_link_warnings(array(
    array("key" => "gone", "캠페인없음" => true),
    array("key" => "gone", "캠페인없음" => true),
    array("key" => "kept", "캠페인없음" => false),
));
check("missing campaign warning", count($linkWarnings) === 1 && strpos($linkWarnings[0], "gone") !== false && strpos($linkWarnings[0], "kept") === false);
function warning_keys($warnings, $label) {
    foreach ($warnings as $text) {
        if (strpos($text, $label) !== 0) continue;
        $pos = strrpos($text, ": ");
        if ($pos === false) return array();
        $tail = preg_replace('/ 외 \d+개$/', '', substr($text, $pos + 2));
        return array_map("trim", explode(",", $tail));
    }
    return array();
}
$dateWarnings = review_sheet_date_warnings(array(
    array("key" => "reject-bad", "결정" => "거절", "모집마감" => ""),
    array("key" => "accepted-applied", "결정" => "수락", "모집마감" => "2026/12/01"),
    array("key" => "accepted-open", "결정" => "수락", "모집마감" => ""),
    array("key" => "accepted-ok", "결정" => "수락", "모집마감" => "2026-12-07 14:30"),
    array("key" => "undecided", "결정" => "", "모집마감" => "2026/01/01"),
), array(
    array("key" => "accepted-applied", "상태" => "승인", "신청일시" => "", "리뷰마감" => ""),
    array("key" => "reviewing", "상태" => "검수중", "신청일시" => "2026/12/07", "리뷰마감" => ""),
    array("key" => "reviewing-spaced", "상태" => "검 수 중", "신청일시" => "2026-12-07 14:30", "리뷰마감" => "곧"),
    array("key" => "done", "상태" => "리뷰완료", "신청일시" => "2026-12-07 14:30", "리뷰마감" => ""),
    array("key" => "rejected-app", "상태" => "반려", "신청일시" => "", "리뷰마감" => "nope"),
    array("key" => "waiting", "상태" => "대기", "신청일시" => "12/7", "리뷰마감" => ""),
));
check("recruit date only before apply", warning_keys($dateWarnings, "캠페인 모집마감") === array("accepted-open"));
check("applied time skips blank", warning_keys($dateWarnings, "신청현황 신청일시") === array("reviewing", "waiting"));
check("review due only open statuses", warning_keys($dateWarnings, "신청현황 리뷰마감") === array("accepted-applied", "reviewing", "reviewing-spaced"));
$oldCollect = review_sheet_date_warnings(array(
    array("key" => "stylec_169141_강도윤", "결정" => "수락", "모집마감" => "", "수집일" => "2026-12-02"),
), array(), "2026-12-10");
check("blank deadline eight days quiet", warning_keys($oldCollect, "캠페인 모집마감") === array());
$newCollect = review_sheet_date_warnings(array(
    array("key" => "stylec_169141_강도윤", "결정" => "수락", "모집마감" => "", "수집일" => "2026-12-08"),
), array(), "2026-12-10");
check("blank deadline two days warns", warning_keys($newCollect, "캠페인 모집마감") === array("stylec_169141_강도윤(12/08)"));
function sample_campaign($key, $deadline) {
    return array(
        "key" => $key,
        "플랫폼" => "예시",
        "캐릭터" => "스텔라",
        "제목" => "제목",
        "유형" => "방문형",
        "모집마감" => $deadline,
        "발표일" => "",
        "제공내용" => "",
        "신청조건" => "",
        "대표사진" => "",
        "링크" => "",
        "수집일" => "",
        "결정" => "수락",
    );
}
// Synthetic copies of the two evidence formats from the 12/31 incident
// (four recruitment groups x two members plus one other group).
$undisclosed = array();
for ($i = 0; $i < 8; $i++) {
    $row = sample_campaign("confirmed-" . $i, "");
    $row["수집일"] = "2026-12-31";
    $row["발표일"] = "2027-01-06";
    $row["신청조건"] = "공식 모집 중·신청 버튼 확인(12/31). 신청마감 미표시; 블로그 1건, 리뷰기한 발표+7일.";
    $undisclosed[] = $row;
}
$row = sample_campaign("confirmed-other", "");
$row["수집일"] = "2026-12-31";
$row["신청조건"] = "공식 모집 화면 및 신청 버튼 확인(12/31); 마감 미표시, 선정 예상 1/4(확정 아님), 선정 후 10일 이내 블로그 리뷰.";
$undisclosed[] = $row;
check("nine officially undisclosed blank dates are not warnings", review_sheet_date_warnings($undisclosed, array(), "2026-12-31") === array());
$cards = review_present_campaigns($undisclosed, "2026-12-31");
$allNotice = count($cards) === 9;
foreach ($cards as $card) {
    $allNotice = $allNotice && $card["모집마감"] === "" && $card["모집마감일"] === "" && $card["모집마감상태"] === "마감 미공개" && !$card["임박"] && !$card["마감지남"] && $card["디데이"] === "";
}
check("undisclosed cards do not infer dates or closed status", $allNotice);
$realTime = sample_campaign("real-time", "");
$realTime["신청조건"] = "공식 실시간 모집·신청 버튼 확인(2026-12-31); 모집마감 미공개.";
$realTimeCard = review_present_campaigns(array($realTime), "2027-01-01")[0];
check("verified real-time recruitment label", $realTimeCard["모집마감상태"] === "실시간 모집" && $realTimeCard["모집마감일"] === "" && !$realTimeCard["마감지남"] && review_sheet_date_warnings(array($realTime), array(), "2027-01-01") === array());
$canonical = sample_campaign("future-note", "");
$canonical["신청조건"] = "기록: 공식 모집마감 미공개(2026-12-31); 신청 전 재확인.";
check("canonical official note accepted", review_recruit_deadline_notice($canonical) === "마감 미공개");
$canonical["신청조건"] = "공식 실시간 모집(2027-01-01); 신청 전 재확인.";
check("canonical real-time accepted", review_recruit_deadline_notice($canonical) === "실시간 모집");
$canonical["신청조건"] = "공식 모집마감 미공개(2026-02-31); 신청 전 재확인.";
check("invalid canonical verification date rejected", review_recruit_deadline_notice($canonical) === "");
$missing = sample_campaign("unknown", "");
$missing["신청조건"] = "모집마감 미표시 추정, 확인 필요";
$reviewOnly = sample_campaign("review-only", "");
$reviewOnly["신청조건"] = "공식 모집 중·신청 버튼 확인(12/31). 리뷰 마감 미표시;";
$invalid = $undisclosed[0];
$invalid["key"] = "bad-format";
$invalid["모집마감"] = "12/31";
$impossible = $invalid;
$impossible["key"] = "impossible";
$impossible["모집마감"] = "2026-02-31";
$future = $undisclosed[0];
$future["key"] = "future";
$future["모집마감"] = "2027-01-01";
$past = $future;
$past["key"] = "past";
$past["모집마감"] = "2026-12-30";
$cases = array($missing, $reviewOnly, $invalid, $impossible, $future, $past);
check("unverified blanks and malformed nonblank dates still warn", warning_keys(review_sheet_date_warnings($cases, array(), "2026-12-31"), "캠페인 모집마감") === array("unknown", "review-only", "bad-format(12/31)", "impossible(12/31)"));
$casesCards = review_present_campaigns($cases, "2026-12-31");
check("year transition stays a real date", $casesCards[4]["모집마감일"] === "2027-01-01" && $casesCards[4]["모집마감상태"] === "" && $casesCards[4]["디데이"] === "D-1" && !$casesCards[4]["마감지남"]);
check("past date unchanged despite old note", $casesCards[5]["모집마감일"] === "2026-12-30" && $casesCards[5]["모집마감상태"] === "" && $casesCards[5]["마감지남"]);
$alwaysWarn = review_sheet_date_warnings(array(
    array("key" => "always-open", "결정" => "수락", "모집마감" => " 상시 "),
), array(), "2026-12-10");
$alwaysCard = review_present_campaigns(array(sample_campaign("always-open", " 상시 ")), "2026-12-10");
check("always recruit stays quiet", warning_keys($alwaysWarn, "캠페인 모집마감") === array() && $alwaysCard[0]["마감지남"] === false && $alwaysCard[0]["모집마감일"] === "" && $alwaysCard[0]["모집마감"] === "상시");
$endedWarn = review_sheet_date_warnings(array(
    array("key" => "ended-word", "결정" => "수락", "모집마감" => " 종료 "),
), array(), "2026-12-10");
$endedCard = review_present_campaigns(array(sample_campaign("ended-word", " 종료 ")), "2026-12-10");
check("ended word stays quiet and past", warning_keys($endedWarn, "캠페인 모집마감") === array() && $endedCard[0]["마감지남"] === true && $endedCard[0]["모집마감일"] === "");
$soonWarn = review_sheet_date_warnings(array(
    array("key" => "soon-word", "결정" => "수락", "모집마감" => "곧"),
), array(), "2026-12-10");
check("soon word warns", warning_keys($soonWarn, "캠페인 모집마감") === array("soon-word"));
check("imminent inside", review_is_imminent("2026-12-10", $today) === true);
check("imminent outside", review_is_imminent("2026-12-11", $today) === false);
check("imminent past", review_is_imminent("2026-12-06", $today) === false);
check("decision ok", review_valid_decision("수락") && review_valid_decision("") && !review_valid_decision("수락 "));
check("headers", review_headers_match(array_merge(review_campaign_headers(), array("여분")), review_campaign_headers()));
check("headers short", review_headers_match(array("key"), review_campaign_headers()) === false);

$env = review_parse_env("SHEET_ID=abc\n# note\nGOOGLE_PRIVATE_KEY=\"-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----\\n\"\n");
check("env key", isset($env["SHEET_ID"]) && $env["SHEET_ID"] === "abc");
check("env newline", isset($env["GOOGLE_PRIVATE_KEY"]) && strpos($env["GOOGLE_PRIVATE_KEY"], "\nABC\n") !== false);

check("control url blocked", review_safe_url("https://example.com/a\x0b.jpg", true) === "");
check("https photo", review_safe_url("https://drive.google.com/thumbnail?id=abc&sz=w400", true) !== "");
check("http photo blocked", review_safe_url("http://example.com/a.jpg", true) === "");
check("javascript blocked", review_safe_url("javascript:alert(1)", false) === "");
check("private blocked", review_safe_url("https://127.0.0.1/a", true) === "");
check("http link", review_safe_url("http://example.com/campaign", false) !== "");
check("path inside", review_path_inside("C:/app/review/secret.json", "C:/app/review") === true);
check("path outside", review_path_inside("C:/etc/review-sa.json", "C:/app/review") === false);
check("sa inside web", review_path_inside("/var/www/review/review-sa.json", "/var/www/review") === true);
check("sa outside web", review_path_inside("/etc/review-sa.json", "/var/www/review") === false);
check("gzip accept", review_accepts_gzip("gzip, deflate, br") === true);
check("gzip identity", review_accepts_gzip("identity") === false);

$oauth = review_parse_oauth_client(array("web" => array(
    "client_id" => "abc.apps.googleusercontent.com",
    "client_secret" => "secret",
    "redirect_uris" => array(review_oauth_redirect()),
)));
check("oauth parse", $oauth["id"] === "abc.apps.googleusercontent.com");
$oauthRejected = false;
try {
    review_parse_oauth_client(array("web" => array(
        "client_id" => "abc.apps.googleusercontent.com",
        "client_secret" => "secret",
        "redirect_uris" => array(review_oauth_redirect(), "http://localhost/callback"),
    )));
} catch (ReviewConfigException $error) {
    $oauthRejected = true;
}
check("oauth extra redirect", $oauthRejected);

$sa = review_parse_service_account(array(
    "client_email" => "sa@project.iam.gserviceaccount.com",
    "private_key" => "-----BEGIN PRIVATE KEY-----\nABC\n-----END PRIVATE KEY-----\n",
), "sa@project.iam.gserviceaccount.com");
check("sa email", $sa["email"] === "sa@project.iam.gserviceaccount.com");

$gender = review_character_gender();
check("gender nuri", isset($gender["나누리"]) && $gender["나누리"] === "여");
check("gender dayoung", isset($gender["이다영"]) && $gender["이다영"] === "여");
check("gender doyun", isset($gender["강도윤"]) && $gender["강도윤"] === "남");
check("gender jinyoung", isset($gender["박진영"]) && $gender["박진영"] === "남");
check("gender jinibak", isset($gender["지니박"]) && $gender["지니박"] === "남");
check("gender stella", isset($gender["스텔라"]) && $gender["스텔라"] === "여");
check("characters match map", review_characters() === array_keys($gender));
check("no shared character", in_array("공용", review_characters(), true) === false);
check("unknown gender", review_unknown_gender_warning(array("나누리", "공용", " 공용 ", "박진영")) === "성별을 알 수 없는 캐릭터가 있습니다: 공용");
check("two unknown genders", review_unknown_gender_warning(array("공용", "손님")) === "성별을 알 수 없는 캐릭터가 있습니다: 공용, 손님");
check("known gender quiet", review_unknown_gender_warning(array("스텔라", "박진영", " ", "")) === "");

$sheet = review_objects_from_values(array(
    review_campaign_headers(),
    array("EX-1", "예시", "스텔라", "제목", "방문형", "2026-12-10", "2026-12-12", "제공", "조건", "https://example.com/a.jpg", "https://example.com/c", "2026-12-06 11:05", ""),
    array("", "예시", "", "", "", "", "", "", "", "", "", "", ""),
), review_campaign_headers());
check("blank key", $sheet["blank"] === 1 && count($sheet["rows"]) === 1);
$cards = review_present_campaigns($sheet["rows"], $today);
check("card dday", $cards[0]["디데이"] === "D-3" && $cards[0]["임박"] === true && $cards[0]["대표사진"] !== "");

$badHeader = false;
try {
    review_objects_from_values(array(array("제목", "key")), review_campaign_headers());
} catch (ReviewUserException $error) {
    $badHeader = $error->getMessage() === "시트 헤더가 명세와 다릅니다.";
}
check("bad header", $badHeader);

function pair_line($key, $character, $decision, $title = "제목", $type = "방문형", $offer = "", $condition = null) {
    if ($condition === null) $condition = $type === "구매평" ? "① 구매평 1건 필수" : "① 블로그 1건 필수";
    return array($key, "레뷰", $character, $title, $type, "2026-12-20", "", $offer, $condition, "", "https://example.com/c", "2026-12-01", $decision);
}

function pair_values($rows) {
    return array_merge(array(review_campaign_headers()), $rows);
}

function pair_plan($values, $keys, $decision) {
    try {
        return array("ok" => true, "targets" => review_pair_targets($values, $keys, $decision));
    } catch (ReviewUserException $error) {
        return array("ok" => false, "status" => $error->status, "error" => $error->getMessage());
    }
}

function pair_keys_of($plan) {
    if (!$plan["ok"]) return array();
    $keys = array();
    foreach ($plan["targets"] as $target) $keys[] = $target["key"];
    return $keys;
}

$pairOpen = pair_values(array(
    pair_line("레뷰_10_강도윤", "강도윤", ""),
    pair_line("레뷰_10_나누리", "나누리", ""),
));
$pairBefore = $pairOpen;
$pairAccept = pair_plan($pairOpen, array("레뷰_10_강도윤", "레뷰_10_나누리"), "수락");
check("pair accept plans both rows", $pairAccept["ok"] && pair_keys_of($pairAccept) === array("레뷰_10_강도윤", "레뷰_10_나누리"));
check("pair plan leaves sheet", $pairOpen === $pairBefore);
$pairReject = pair_plan($pairOpen, array("레뷰_10_나누리", "레뷰_10_강도윤"), "거절");
check("pair reject plans both rows", $pairReject["ok"] && pair_keys_of($pairReject) === array("레뷰_10_강도윤", "레뷰_10_나누리"));
$pairOne = pair_plan(pair_values(array(pair_line("레뷰_10_강도윤", "강도윤", ""))), array("레뷰_10_강도윤", "레뷰_10_나누리"), "수락");
check("pair one side refused", !$pairOne["ok"] && $pairOne["status"] === 409);
$pairDecided = pair_plan(pair_values(array(
    pair_line("레뷰_10_강도윤", "강도윤", "수락"),
    pair_line("레뷰_10_나누리", "나누리", ""),
)), array("레뷰_10_강도윤", "레뷰_10_나누리"), "거절");
check("pair decided side refused", !$pairDecided["ok"] && $pairDecided["status"] === 409);
$pairBuy = pair_plan(pair_values(array(
    pair_line("레뷰_10_강도윤", "강도윤", "", "크림", "구매평"),
    pair_line("레뷰_10_나누리", "나누리", "", "크림", "구매평"),
)), array("레뷰_10_강도윤", "레뷰_10_나누리"), "수락");
check("pair buy refused", !$pairBuy["ok"] && strpos($pairBuy["error"], "구매평") !== false);
$pairBothKind = pair_plan(pair_values(array(
    pair_line("레뷰_10_강도윤", "강도윤", "", "블로그 구매평 필수", "방문형", "", "① 블로그 1건 및 구매평 1건 필수"),
    pair_line("레뷰_10_나누리", "나누리", "", "블로그"),
)), array("레뷰_10_강도윤", "레뷰_10_나누리"), "수락");
check("pair blog buy refused", !$pairBothKind["ok"]);
$pairBlog = pair_plan(pair_values(array(
    pair_line("레뷰_10_강도윤", "강도윤", "", "블로그 후기"),
    pair_line("레뷰_10_나누리", "나누리", "", "블로그 후기"),
)), array("레뷰_10_강도윤", "레뷰_10_나누리"), "수락");
check("pair blog allowed", $pairBlog["ok"]);
// Official mission classification and API target guard regressions.
$missionCases = array(
    array("confirmed blog, no required buy", "① 블로그 1건 배송형(구매평 필수 표시 없음). ② 구매 조건 별도 확인. ④ 사진 10장·글 1000자. ⑨ 공식 확인", "배송형", "blog"),
    array("explicit blog recovery delivery", "① 네이버 블로그 배송 회수형, 실제 착용/사용·반환 가능자. 성별 제한 명시 없음. ④ 글 1,000자↑·사진 15장↑", "배송형", "blog"),
    array("explicit blog provided type", "① 네이버 블로그 제공형. 동일 주소지 다중 계정 중복 수령 금지, 대표 1계정만", "배송형", "blog"),
    array("explicit platform blog medium", "① 레뷰 네이버 블로그, 나누리·지니박 대상, 중복 제한 및 성별 미공개", "배송형", "blog"),
    array("explicit blog delivery product", "① 네이버 블로그 배송 제품, 실제 보유 여부 확인 필요", "배송형", "blog"),
    array("explicit blog visit stay", "① 네이버 블로그 실제 숙박 2인, 대리체험 불가", "방문형", "blog"),
    array("blog type label with purchase required", "① 네이버 블로그 배송 회수형, 구매평 필수", "배송형", "mixed"),
    array("explicit blog type with optional buy", "① 네이버 블로그 제공형, 구매평 선택", "배송형", "blog"),
    array("unconfirmed primary blog label", "① 네이버 블로그 작성 여부 미확인. ④ 사진 10장", "배송형", "unknown"),
    array("unconfirmed provided medium", "① 네이버 블로그 제공형 여부 확인 필요", "배송형", "unknown"),
    array("optional primary blog is not general blog", "① 블로그 선택사항. ② 제공 조건 확인", "배송형", "unknown"),
    array("not required primary blog is not general blog", "① 블로그 필수 표시 없음", "배송형", "unknown"),
    array("required buy confirmed by standalone store photo review mission", "① 네이버 블로그 및 스토어 포토 구매평 필수, 구매평 강도윤만. ④ 블로그 1000자 이상, 사진10장 이상. 스토어 포토 구매평.", "배송형", "mixed"),
    array("explicit store photo review only", "① 스토어 포토 구매평", "배송형", "purchase"),
    array("negated qualified store review", "① 네이버 블로그 제공형, 스마트스토어 구매평 불필요 ④ 스토어 포토 구매평 선택", "배송형", "blog"),
    array("not required blog conflicts with separate blog writing requirement", "① 블로그 필수 표시 없음 ④ 블로그 1건 필수", "배송형", "conflict"),
    array("blog with required store review", "① 네이버 블로그 1건 및 스마트스토어 구매평 1건 모두 필수, 구매평 대상 강도윤만. ② 배송, ④ 구매평 등록", "배송형", "mixed"),
    array("reviewwave mandatory mixed", "① 네이버 블로그 및 스토어 포토 구매평 필수, 구매평 강도윤만.", "배송형", "mixed"),
    array("purchase only", "① 스마트스토어 구매평 1건 필수", "배송형", "purchase"),
    array("optional buy", "① 블로그 1건, 구매평 선택사항", "배송형", "blog"),
    array("optional buy in parentheses", "① 블로그 1건, 구매평(선택)", "배송형", "blog"),
    array("prefix optional", "① 블로그 1건, 선택: 구매평", "배송형", "blog"),
    array("buy no obligation alone", "① 구매평 필수 표시 없음.", "배송형", "unknown"),
    array("blog buy obligation unknown", "① 네이버 블로그 1건, 구매평 여부 미확인", "배송형", "unknown"),
    array("unknown actual mission", "① 유형 미확인 ② 배송형 ⑨ 공식 확인 필요", "배송형", "unknown"),
    array("buy mention in payment only", "① 블로그 1건 ② 구매평 등록 시 환급?", "배송형", "blog"),
    array("negation and conflicting mandatory", "① 블로그 1건, 구매평 필수 표시 없음 ④ 구매평 작성 필수", "배송형", "conflict"),
    array("optional and mandatory conflict", "① 블로그 1건, 구매평 선택 ④ 구매평 필수", "배송형", "conflict"),
    array("legacy explicit blog type", "배송형, 블로그", "배송형", "blog"),
    array("legacy explicit purchase type", "구매평, 페이백", "구매평", "purchase"),
    array("purchase type contradicts verified blog", "① 블로그 1건, 구매평 필수 표시 없음", "구매평", "conflict"),
    array("purchase mode is not evidence", "", "구매형", "unknown"),
    array("title or offer alone must not guess", "", "배송형", "unknown")
);
foreach ($missionCases as $case) {
    $row = array("신청조건"=>$case[1], "유형"=>$case[2], "제목"=>"구매평 블로그", "제공내용"=>"구매평");
    check("mission " . $case[0], review_classify_mission($row) === $case[3]);
}
$ordinaryNote = "① 네이버 블로그 1건 배송형(구매평 필수 표시 없음).";
$buyNote = "① 네이버 블로그 1건 및 스마트스토어 구매평 필수, 구매평 강도윤만.";
$ordinaryPair = pair_values(array(
    pair_line("레뷰_10_강도윤", "강도윤", "", "구매평 언급 제목", "배송형", "", $ordinaryNote),
    pair_line("레뷰_10_나누리", "나누리", "", "일반 블로그", "배송형", "", $ordinaryNote),
));
$ordinaryPlan = pair_plan($ordinaryPair, array("레뷰_10_강도윤", "레뷰_10_나누리"), "수락");
check("negated purchase confirmed blog both targets", $ordinaryPlan["ok"] && count($ordinaryPlan["targets"]) === 2);
$ordinaryStore = array(2=>"", 3=>"");
$ordinarySaved = false;
if ($ordinaryPlan["ok"]) {
    $ordinarySaved = review_pair_commit($ordinaryPlan["targets"], "수락", function($targets, $value) use (&$ordinaryStore) {
        foreach ($targets as $target) $ordinaryStore[$target["row"]] = $value;
    }, function($targets) use (&$ordinaryStore) {
        $out = array();
        foreach ($targets as $target) $out[] = $ordinaryStore[$target["row"]];
        return $out;
    });
}
check("negated purchase confirmed blog both actually saved in fixture", $ordinarySaved && $ordinaryStore === array(2=>"수락",3=>"수락"));
function single_plan($values, $key, $decision) {
    try { return review_single_target($values, $key, $decision); }
    catch (ReviewUserException $error) { return $error->status === 409 ? 0 : -1; }
}
check("ordinary female single allowed", single_plan($ordinaryPair, "레뷰_10_나누리", "수락") === 3);
$purchaseRows = pair_values(array(
    pair_line("레뷰_10_강도윤", "강도윤", "", "테스트", "배송형", "", $buyNote),
    pair_line("레뷰_10_나누리", "나누리", "수락", "테스트", "배송형", "", $buyNote),
    pair_line("레뷰_10_지니박", "지니박", "", "테스트", "배송형", "", $buyNote),
    pair_line("레뷰_10_박진영", "박진영", "", "테스트", "배송형", "", $buyNote),
    pair_line("레뷰_10_공통", "공통", "", "테스트", "배송형", "", $buyNote),
));
check("mandatory purchase Doyun only single", single_plan($purchaseRows, "레뷰_10_강도윤", "수락") === 2);
foreach (array("나누리", "지니박", "박진영", "공통") as $name) {
    check("mandatory purchase blocks " . $name, single_plan($purchaseRows, "레뷰_10_" . $name, "수락") === 0);
}
check("legacy incorrect acceptance exact-key undo", single_plan($purchaseRows, "레뷰_10_나누리", "") === 3 && $purchaseRows[2][12] === "수락");
check("no inferred decision or legacy rewrite", single_plan($purchaseRows, "레뷰_10_지니박", "") === 0);
check("mandatory purchase pair rejected", !pair_plan($purchaseRows, array("레뷰_10_강도윤","레뷰_10_나누리"),"수락")["ok"]);
$conflictingRows = $ordinaryPair;
$conflictingRows[2][8] = $buyNote;
check("cross-account contradictory requirement holds both single", single_plan($conflictingRows, "레뷰_10_강도윤", "수락") === 0 && single_plan($conflictingRows, "레뷰_10_나누리", "수락") === 0);
check("cross-account contradictory requirement holds pair", !pair_plan($conflictingRows, array("레뷰_10_강도윤","레뷰_10_나누리"),"수락")["ok"]);
$unknownRows = $ordinaryPair;
$unknownRows[2][8] = "가이드 없음(사이트 미기재)";
check("one missing mission holds group", single_plan($unknownRows, "레뷰_10_강도윤", "수락") === 0);
check("unknown pair blocked", !pair_plan($unknownRows,array("레뷰_10_강도윤","레뷰_10_나누리"),"수락")["ok"]);
$duplicate = $ordinaryPair;
$duplicate[] = $duplicate[1];
check("single duplicate still refused", single_plan($duplicate, "레뷰_10_강도윤", "수락") === 0);
$presented = review_annotate_campaign_missions(array(
    array("key"=>"p_1_강도윤","캐릭터"=>"강도윤","유형"=>"배송형","신청조건"=>$ordinaryNote),
    array("key"=>"p_1_나누리","캐릭터"=>"나누리","유형"=>"배송형","신청조건"=>$ordinaryNote),
    array("key"=>"p_2_강도윤","캐릭터"=>"강도윤","유형"=>"배송형","신청조건"=>$buyNote)
));
check("read payload uses same group classifier", $presented[0]["reviewMission"] === "blog" && $presented[1]["reviewMission"] === "blog" && $presented[2]["reviewMission"] === "mixed");
$pairAgain = pair_values(array(
    pair_line("레뷰_10_강도윤", "강도윤", ""),
    pair_line("레뷰_10_나누리", "나누리", ""),
));
$pairFirst = pair_plan($pairAgain, array("레뷰_10_강도윤", "레뷰_10_나누리"), "수락");
$pairAgain[1][12] = "수락";
$pairAgain[2][12] = "수락";
$pairSecond = pair_plan($pairAgain, array("레뷰_10_강도윤", "레뷰_10_나누리"), "수락");
check("pair duplicate click refused", $pairFirst["ok"] && !$pairSecond["ok"] && $pairAgain[1][12] === "수락" && $pairAgain[2][12] === "수락");
$pairHeldReject = pair_values(array(
    pair_line("레뷰_10_강도윤", "강도윤", "거절"),
    pair_line("레뷰_10_나누리", "나누리", "거절"),
));
$pairBackToAccept = pair_plan($pairHeldReject, array("레뷰_10_강도윤", "레뷰_10_나누리"), "수락");
check("pair reject flips to accept", $pairBackToAccept["ok"] && pair_keys_of($pairBackToAccept) === array("레뷰_10_강도윤", "레뷰_10_나누리") && $pairBackToAccept["targets"][0]["was"] === "거절");
$pairHeldAccept = pair_values(array(
    pair_line("레뷰_10_강도윤", "강도윤", "수락"),
    pair_line("레뷰_10_나누리", "나누리", "수락"),
));
$pairBackToReject = pair_plan($pairHeldAccept, array("레뷰_10_나누리", "레뷰_10_강도윤"), "거절");
check("pair accept flips to reject", $pairBackToReject["ok"] && pair_keys_of($pairBackToReject) === array("레뷰_10_강도윤", "레뷰_10_나누리") && $pairHeldAccept[1][12] === "수락");
$pairClearReject = pair_plan($pairHeldReject, array("레뷰_10_강도윤", "레뷰_10_나누리"), "");
check("pair reject cancels both", $pairClearReject["ok"] && pair_keys_of($pairClearReject) === array("레뷰_10_강도윤", "레뷰_10_나누리") && $pairClearReject["targets"][0]["was"] === "거절");
$pairClearAccept = pair_plan($pairHeldAccept, array("레뷰_10_강도윤", "레뷰_10_나누리"), "");
check("pair accept cancels both", $pairClearAccept["ok"] && pair_keys_of($pairClearAccept) === array("레뷰_10_강도윤", "레뷰_10_나누리") && $pairHeldAccept[1][12] === "수락");
$pairClearOpen = pair_plan($pairOpen, array("레뷰_10_강도윤", "레뷰_10_나누리"), "");
check("pair empty cancel refused", !$pairClearOpen["ok"] && $pairClearOpen["status"] === 409);
$pairClearMixed = pair_plan(pair_values(array(
    pair_line("레뷰_10_강도윤", "강도윤", "수락"),
    pair_line("레뷰_10_나누리", "나누리", ""),
)), array("레뷰_10_강도윤", "레뷰_10_나누리"), "");
check("pair mixed cancel refused", !$pairClearMixed["ok"] && $pairClearMixed["status"] === 409);
$pairClearOne = pair_plan(pair_values(array(pair_line("레뷰_10_강도윤", "강도윤", "거절"))), array("레뷰_10_강도윤", "레뷰_10_나누리"), "");
check("pair one side cancel refused", !$pairClearOne["ok"] && $pairClearOne["status"] === 409);
$pairClearBuy = pair_plan(pair_values(array(
    pair_line("레뷰_10_강도윤", "강도윤", "거절", "크림", "구매평"),
    pair_line("레뷰_10_나누리", "나누리", "거절", "크림", "구매평"),
)), array("레뷰_10_강도윤", "레뷰_10_나누리"), "");
check("pair buy cancel refused", !$pairClearBuy["ok"] && strpos($pairClearBuy["error"], "구매평") !== false);
$savedLog = array();
$savedStore = array(2 => "", 3 => "");
$savedOk = false;
try {
    $savedOk = review_pair_commit($pairFirst["targets"], "거절", function ($rows, $value) use (&$savedLog, &$savedStore) {
        $savedLog[] = $value;
        foreach ($rows as $row) $savedStore[$row["row"]] = $value;
    }, function ($rows) use (&$savedStore) {
        $out = array();
        foreach ($rows as $row) $out[] = $savedStore[$row["row"]];
        return $out;
    });
} catch (ReviewUserException $error) {
    $savedOk = false;
}
check("pair save confirms both", $savedOk === true && $savedLog === array("거절") && $savedStore[2] === "거절" && $savedStore[3] === "거절");
$failLog = array();
$failStore = array(2 => "", 3 => "");
$failMessage = "";
try {
    review_pair_commit($pairFirst["targets"], "수락", function ($rows, $value) use (&$failLog, &$failStore) {
        $failLog[] = $value;
        if ($value === "수락") {
            $failStore[$rows[0]["row"]] = $value;
            throw new Exception("partial");
        }
        foreach ($rows as $row) $failStore[$row["row"]] = $value;
    }, function () {
        return array("", "");
    });
} catch (ReviewUserException $error) {
    $failMessage = $error->getMessage();
}
check("pair partial save rolls back", $failMessage !== "" && strpos($failMessage, "새로고침") !== false && $failStore[2] === "" && $failStore[3] === "" && in_array("", $failLog, true));
$mismatchStore = array(2 => "", 3 => "");
try {
    review_pair_commit($pairFirst["targets"], "수락", function ($rows, $value) use (&$mismatchStore) {
        if ($value === "") {
            foreach ($rows as $row) $mismatchStore[$row["row"]] = "";
            return;
        }
        $mismatchStore[$rows[0]["row"]] = $value;
    }, function ($rows) use (&$mismatchStore) {
        $out = array();
        foreach ($rows as $row) $out[] = $mismatchStore[$row["row"]];
        return $out;
    });
    $mismatchOk = true;
} catch (ReviewUserException $error) {
    $mismatchOk = false;
}
check("pair mismatch rolls back", $mismatchOk === false && $mismatchStore[2] === "" && $mismatchStore[3] === "");
$flipStore = array(2 => "거절", 3 => "거절");
$flipLog = array();
$flipMessage = "";
try {
    review_pair_commit($pairBackToAccept["targets"], "수락", function ($rows, $value) use (&$flipStore, &$flipLog) {
        $flipLog[] = $value;
        if ($value === "수락") {
            $flipStore[$rows[0]["row"]] = $value;
            throw new Exception("partial");
        }
        foreach ($rows as $row) $flipStore[$row["row"]] = $value;
    }, function () {
        return array("수락", "거절");
    });
} catch (ReviewUserException $error) {
    $flipMessage = $error->getMessage();
}
check("pair flip rolls back to reject", $flipMessage !== "" && $flipStore[2] === "거절" && $flipStore[3] === "거절" && in_array("거절", $flipLog, true));
$clearStore = array(2 => "수락", 3 => "수락");
$clearOk = false;
try {
    $clearOk = review_pair_commit($pairClearAccept["targets"], "", function ($rows, $value) use (&$clearStore) {
        foreach ($rows as $row) $clearStore[$row["row"]] = $value;
    }, function ($rows) use (&$clearStore) {
        $out = array();
        foreach ($rows as $row) $out[] = $clearStore[$row["row"]];
        return $out;
    });
} catch (ReviewUserException $error) {
    $clearOk = false;
}
check("pair cancel confirms both empty", $clearOk === true && $clearStore[2] === "" && $clearStore[3] === "");
$clearBack = array(2 => "거절", 3 => "거절");
$clearBackLog = array();
$clearBackMessage = "";
try {
    review_pair_commit($pairClearReject["targets"], "", function ($rows, $value) use (&$clearBack, &$clearBackLog) {
        $clearBackLog[] = $value;
        if ($value === "") {
            $clearBack[$rows[0]["row"]] = "";
            throw new Exception("partial");
        }
        foreach ($rows as $row) $clearBack[$row["row"]] = $value;
    }, function () {
        return array("", "거절");
    });
} catch (ReviewUserException $error) {
    $clearBackMessage = $error->getMessage();
}
check("pair cancel rolls back to reject", $clearBackMessage !== "" && $clearBack[2] === "거절" && $clearBack[3] === "거절" && in_array("거절", $clearBackLog, true));

if ($failed > 0) {
    echo $failed . " failed" . PHP_EOL;
    exit(1);
}
echo "all passed" . PHP_EOL;
