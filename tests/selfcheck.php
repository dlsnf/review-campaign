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
check("dday today", review_dday_label("2026-12-07", $today) === "D-Day");
check("dday future", review_dday_label("2026-12-10", $today) === "D-3");
check("dday past", review_dday_label("2026-12-06", $today) === "D+1");
check("parse datetime", review_parse_kst_date("2026-12-07 14:30") === "2026-12-07");
check("parse slash", review_parse_kst_date("2026/12/07") === null);
check("parse empty", review_parse_kst_date("") === null);
check("parse invalid", review_parse_kst_date("2026-02-31") === null);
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

if ($failed > 0) {
    echo $failed . " failed" . PHP_EOL;
    exit(1);
}
echo "all passed" . PHP_EOL;
