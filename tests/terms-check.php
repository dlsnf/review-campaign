<?php
if (PHP_SAPI !== "cli") exit;
require_once dirname(__DIR__) . "/lib/sheets.php";

function verify_terms($ok, $label) {
    if (!$ok) throw new Exception($label);
    echo "OK $label\n";
}
$values = array(
    review_campaign_headers(),
    array("레뷰_99_강도윤", "레뷰", "강도윤", "샘플", "방문형", "", "", "① 체험", str_repeat("사진 10장 ", 45), "", "", "", ""),
    array("레뷰_99_나누리", "레뷰", "나누리", "샘플", "방문형", "", "", "② 배송", "⑨ 초상권 동의 필수", "", "", "", "")
);
$keys = array($values[1][0], $values[2][0]);
$targets = review_pair_targets($values, $keys, "수락");
$rows = review_present_campaigns(review_objects_from_values($values, $values[0])["rows"], "2027-01-01");
review_terms_attach($rows, array());
$versions = array_column($rows, "termsVersion", "key");
$single = review_terms_prepare($values, array($targets[1]), "수락", $versions);
$pair = review_terms_prepare($values, $targets, "수락", $versions);
verify_terms(count($single) === 1 && $single[0] === $pair[1] && $pair[0]["offer"] === "① 체험" && $pair[1]["condition"] === "⑨ 초상권 동의 필수", "single and pair snapshots");
$path = tempnam(__DIR__, "terms-");
try {
    $rows[0]["결정"] = $rows[1]["결정"] = "수락";
    review_terms_attach($rows, review_terms_latest($path));
    verify_terms($rows[0]["acceptedTerms"] === null && $rows[1]["acceptedTerms"] === null, "legacy unknown");
    $noop = function () {};
    review_terms_commit($path, $single, $noop);
    review_terms_attach($rows, review_terms_latest($path));
    verify_terms(!$rows[0]["acceptedTerms"] && $rows[1]["acceptedTerms"]["offer"] === "② 배송", "single isolated");
    $saved = review_terms_commit($path, $pair, $noop);
    $rows[1]["신청조건"] = $values[2][8] = "⑨ 배송비 3000원 필수";
    review_terms_attach($rows, review_terms_latest($path));
    verify_terms(array_column($rows, "acceptedTerms") === $saved && $rows[1]["acceptedTerms"]["condition"] !== $rows[1]["신청조건"], "history unchanged");
    verify_terms($rows[0]["termsVersion"] === $versions[$keys[0]] && $rows[1]["termsVersion"] !== $versions[$keys[1]], "only changed key");
    foreach (array($versions, array()) as $stale) {
        try {
            review_terms_prepare($values, $targets, "수락", $stale);
            throw new Exception("accepted stale request");
        } catch (ReviewUserException $e) { verify_terms($e->status === 409, "reject missing or stale version"); }
    }
    $values[1][12] = "수락";
    try {
        review_terms_prepare($values, array($targets[0]), "수락", $versions);
        throw new Exception("accepted duplicate request");
    } catch (ReviewUserException $e) { verify_terms($e->status === 409, "no retroactive overwrite"); }
    $cancel = review_terms_prepare($values, array($targets[0]), "", array());
    review_terms_commit($path, $cancel, $noop);
    verify_terms(array_keys(review_terms_latest($path)) === array($keys[1]), "cancel isolates key");
    try {
        review_terms_commit($path, $single, function () { throw new Exception("mock write failed"); });
    } catch (Exception $e) { verify_terms($e->getMessage() === "mock write failed", "mock failure propagated"); }
    verify_terms(!review_terms_latest($path), "uncertain write unknown");
} finally {
    unlink($path);
}
