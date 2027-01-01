<?php

require_once dirname(__DIR__) . "/lib/sheets.php";

try {
    review_require_user();
    if ($_SERVER["REQUEST_METHOD"] !== "POST") {
        review_json(405, array("ok" => false, "error" => "요청 방식이 올바르지 않습니다."));
    }
    if (!review_request_allowed() || !review_check_csrf(isset($_SERVER["HTTP_X_CSRF_TOKEN"]) ? (string) $_SERVER["HTTP_X_CSRF_TOKEN"] : "")) {
        review_json(403, array("ok" => false, "error" => "요청을 확인하지 못했습니다."));
    }
    $type = isset($_SERVER["CONTENT_TYPE"]) ? strtolower((string) $_SERVER["CONTENT_TYPE"]) : "";
    if (strpos($type, "application/json") !== 0) {
        review_json(400, array("ok" => false, "error" => "요청 형식이 올바르지 않습니다."));
    }
    $who = isset($_SESSION["email"]) ? (string) $_SESSION["email"] : "";
    if (!review_rate_allow("decision|" . $who, 240, 300)) {
        review_json(429, array("ok" => false, "error" => "결정이 너무 빨라 잠시 막혀 있습니다. 1분 뒤에 다시 누르세요."));
    }
    $raw = file_get_contents("php://input");
    if ($raw === false || strlen($raw) > 8192) {
        review_json(400, array("ok" => false, "error" => "요청이 올바르지 않습니다."));
    }
    $data = json_decode($raw, true);
    $pair = is_array($data) && array_key_exists("keys", $data);
    $single = is_array($data) && array_key_exists("key", $data);
    if (!is_array($data) || !array_key_exists("decision", $data) || !is_string($data["decision"]) || $pair === $single) {
        review_json(400, array("ok" => false, "error" => "결정 값이 올바르지 않습니다."));
    }
    if ($pair && (!is_array($data["keys"]) || array_key_exists("key", $data))) {
        review_json(400, array("ok" => false, "error" => "결정 값이 올바르지 않습니다."));
    }
    if ($single && (!is_string($data["key"]) || array_key_exists("keys", $data))) {
        review_json(400, array("ok" => false, "error" => "결정 값이 올바르지 않습니다."));
    }
    $versions = isset($data["versions"]) ? $data["versions"] : array();
    review_release_session();
    if ($pair) review_json(200, review_update_pair_decision($data["keys"], $data["decision"], $versions));
    review_json(200, review_update_decision($data["key"], $data["decision"], $versions));
} catch (ReviewConfigException $error) {
    review_show_config_error($error);
} catch (ReviewUserException $error) {
    review_json($error->status, array("ok" => false, "error" => $error->getMessage()));
} catch (Exception $error) {
    error_log("review decision");
    review_json(500, array("ok" => false, "error" => "결정을 저장하지 못했습니다."));
}
