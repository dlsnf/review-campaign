<?php

require_once dirname(__DIR__) . "/lib/sheets.php";

try {
    review_require_user();
    if ($_SERVER["REQUEST_METHOD"] !== "GET") {
        review_json(405, array("ok" => false, "error" => "요청 방식이 올바르지 않습니다."));
    }
    if (!review_request_allowed()) {
        review_json(403, array("ok" => false, "error" => "요청을 확인하지 못했습니다."));
    }
    $refresh = isset($_GET["refresh"]) && (string) $_GET["refresh"] === "1";
    review_release_session();
    review_json(200, review_read_all($refresh));
} catch (ReviewConfigException $error) {
    review_show_config_error($error);
} catch (ReviewUserException $error) {
    review_json($error->status, array("ok" => false, "error" => $error->getMessage()));
} catch (Exception $error) {
    error_log("review campaigns");
    review_json(500, array("ok" => false, "error" => "목록을 불러오지 못했습니다."));
}
