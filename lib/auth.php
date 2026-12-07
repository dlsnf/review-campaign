<?php

if (isset($_SERVER["SCRIPT_FILENAME"]) && realpath((string) $_SERVER["SCRIPT_FILENAME"]) === realpath(__FILE__)) {
    http_response_code(404);
    exit;
}

require_once __DIR__ . "/bootstrap.php";

function review_login_allowed_redirect() {
    $host = review_request_host();
    if ($host === "nuricarrot.com") return true;
    return false;
}

function review_begin_login() {
    if (!review_rate_allow("login|" . review_client_ip(), 10, 900)) {
        review_text_page(429, "잠시 후", "시도가 너무 많습니다. 잠시 후 다시 하세요.");
    }
    try {
        $config = review_config();
    } catch (ReviewConfigException $error) {
        review_show_config_error($error);
    }
    if (review_logged_in()) {
        header("Location: " . review_base_path() . "index.php", true, 302);
        exit;
    }
    if (!review_login_allowed_redirect()) {
        review_text_page(400, "로그인 불가", "로그인은 운영 주소에서만 시작합니다.");
    }
    $state = bin2hex(random_bytes(32));
    $verifier = review_b64url(random_bytes(32));
    $_SESSION["oauth_state"] = $state;
    $_SESSION["oauth_verifier"] = $verifier;
    $_SESSION["oauth_at"] = time();
    $query = http_build_query(array(
        "client_id" => $config["oauth"]["id"],
        "redirect_uri" => review_oauth_redirect(),
        "response_type" => "code",
        "scope" => "openid email profile",
        "state" => $state,
        "code_challenge" => review_b64url(hash("sha256", $verifier, true)),
        "code_challenge_method" => "S256",
        "login_hint" => $config["email"],
        "prompt" => "select_account",
    ), "", "&", PHP_QUERY_RFC3986);
    header("Location: https://accounts.google.com/o/oauth2/v2/auth?" . $query, true, 302);
    exit;
}

function review_finish_login() {
    if (!review_rate_allow("callback|" . review_client_ip(), 20, 900)) {
        review_text_page(429, "잠시 후", "시도가 너무 많습니다. 잠시 후 다시 하세요.");
    }
    $fail = review_base_path() . "login.php?e=failed";
    $stateFail = review_base_path() . "login.php?e=state";
    $denied = review_base_path() . "login.php?e=denied";
    if (isset($_GET["error"])) {
        header("Location: " . $fail, true, 302);
        exit;
    }
    $state = isset($_GET["state"]) ? (string) $_GET["state"] : "";
    $code = isset($_GET["code"]) ? (string) $_GET["code"] : "";
    $saved = isset($_SESSION["oauth_state"]) ? (string) $_SESSION["oauth_state"] : "";
    $verifier = isset($_SESSION["oauth_verifier"]) ? (string) $_SESSION["oauth_verifier"] : "";
    $created = isset($_SESSION["oauth_at"]) ? (int) $_SESSION["oauth_at"] : 0;
    unset($_SESSION["oauth_state"], $_SESSION["oauth_verifier"], $_SESSION["oauth_at"]);
    if ($saved === "" || $verifier === "" || !hash_equals($saved, $state) || $created < time() - 600) {
        header("Location: " . $stateFail, true, 302);
        exit;
    }
    if (strlen($code) < 8 || strlen($code) > 512 || preg_match('/[\s<>\"\'&]/', $code)) {
        header("Location: " . $fail, true, 302);
        exit;
    }
    try {
        $config = review_config();
    } catch (ReviewConfigException $error) {
        review_show_config_error($error);
    }
    review_release_session();
    $token = review_oauth_token($config, $code, $verifier);
    $profile = review_oauth_profile($token);
    $email = isset($profile["email"]) ? review_normalize_email($profile["email"]) : "";
    $verified = isset($profile["email_verified"]) ? $profile["email_verified"] : false;
    $verifiedOk = $verified === true || $verified === "true" || $verified === 1;
    if (!$verifiedOk || $email === "" || !hash_equals($config["email"], $email)) {
        header("Location: " . $denied, true, 302);
        exit;
    }
    review_session_start();
    session_regenerate_id(true);
    $_SESSION = array();
    $_SESSION["ok"] = 1;
    $_SESSION["email"] = $email;
    $_SESSION["login_at"] = time();
    $_SESSION["seen"] = time();
    $_SESSION["csrf"] = bin2hex(random_bytes(32));
    header("Location: " . review_base_path() . "index.php", true, 302);
    exit;
}

function review_oauth_token($config, $code, $verifier) {
    $body = http_build_query(array(
        "code" => $code,
        "client_id" => $config["oauth"]["id"],
        "client_secret" => $config["oauth"]["secret"],
        "redirect_uri" => review_oauth_redirect(),
        "grant_type" => "authorization_code",
        "code_verifier" => $verifier,
    ), "", "&", PHP_QUERY_RFC3986);
    $result = review_http("POST", "https://oauth2.googleapis.com/token", array(
        "Content-Type: application/x-www-form-urlencoded",
    ), $body);
    if ($result["code"] !== 200) {
        error_log("review oauth token http " . $result["code"]);
        header("Location: " . review_base_path() . "login.php?e=failed", true, 302);
        exit;
    }
    $json = json_decode($result["body"], true);
    if (!is_array($json) || empty($json["access_token"]) || !is_string($json["access_token"])) {
        header("Location: " . review_base_path() . "login.php?e=failed", true, 302);
        exit;
    }
    return $json["access_token"];
}

function review_oauth_profile($accessToken) {
    $result = review_http("GET", "https://openidconnect.googleapis.com/v1/userinfo", array(
        "Authorization: Bearer " . $accessToken,
    ), "");
    if ($result["code"] !== 200) {
        error_log("review userinfo http " . $result["code"]);
        header("Location: " . review_base_path() . "login.php?e=failed", true, 302);
        exit;
    }
    $json = json_decode($result["body"], true);
    if (!is_array($json)) {
        header("Location: " . review_base_path() . "login.php?e=failed", true, 302);
        exit;
    }
    return $json;
}

function review_http($method, $url, $headers, $body) {
    if (!function_exists("curl_init")) {
        throw new ReviewConfigException("서버에 curl이 필요합니다.");
    }
    if (stripos($url, "https://") !== 0) {
        throw new ReviewConfigException("설정 오류가 있습니다.");
    }
    $ch = curl_init($url);
    $options = array(
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HEADER => true,
        CURLOPT_TIMEOUT => 20,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_HTTPHEADER => $headers,
    );
    if ($method === "POST" || $method === "PUT") $options[CURLOPT_POSTFIELDS] = $body;
    if (defined("CURLPROTO_HTTPS")) $options[CURLOPT_PROTOCOLS] = CURLPROTO_HTTPS;
    curl_setopt_array($ch, $options);
    $raw = curl_exec($ch);
    if ($raw === false) {
        $err = curl_errno($ch);
        curl_close($ch);
        error_log("review http curl " . $err);
        return array("code" => 0, "body" => "");
    }
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $headerSize = (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    curl_close($ch);
    return array("code" => $status, "body" => substr($raw, $headerSize));
}
