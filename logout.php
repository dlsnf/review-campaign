<?php

require_once __DIR__ . "/lib/bootstrap.php";

try {
    review_boot();
} catch (ReviewConfigException $error) {
    review_show_config_error($error);
}

$token = isset($_POST["csrf"]) ? (string) $_POST["csrf"] : "";
if ($_SERVER["REQUEST_METHOD"] !== "POST" || !review_request_allowed() || !review_check_csrf($token)) {
    review_text_page(403, "로그아웃 실패", "로그아웃 요청이 올바르지 않습니다.");
}

review_end_session();
header("Location: " . review_base_path() . "login.php", true, 302);
exit;
