<?php

if (isset($_SERVER["SCRIPT_FILENAME"]) && realpath((string) $_SERVER["SCRIPT_FILENAME"]) === realpath(__FILE__)) {
    http_response_code(404);
    exit;
}

require_once __DIR__ . "/rules.php";

function review_app_root() {
    $root = realpath(dirname(__DIR__));
    return $root ? $root : dirname(__DIR__);
}

function review_is_https() {
    if (!empty($_SERVER["HTTPS"]) && $_SERVER["HTTPS"] !== "off") return true;
    if (isset($_SERVER["SERVER_PORT"]) && (int) $_SERVER["SERVER_PORT"] === 443) return true;
    return false;
}

function review_request_host() {
    $host = isset($_SERVER["HTTP_HOST"]) ? strtolower(trim((string) $_SERVER["HTTP_HOST"])) : "";
    $host = preg_replace('/:\d+\z/', "", $host);
    if (!is_string($host) || !preg_match('/\A[a-z0-9.-]+\z/', $host)) return "";
    return $host;
}

function review_base_path() {
    $script = isset($_SERVER["SCRIPT_NAME"]) ? str_replace("\\", "/", (string) $_SERVER["SCRIPT_NAME"]) : "/index.php";
    $dir = dirname($script);
    $base = basename(str_replace("\\", "/", $dir));
    if ($base === "auth" || $base === "api") $dir = dirname($dir);
    $dir = str_replace("\\", "/", (string) $dir);
    if ($dir === "/" || $dir === "." || $dir === "") return "/";
    return rtrim($dir, "/") . "/";
}

function review_h($value) {
    return htmlspecialchars((string) $value, ENT_QUOTES, "UTF-8");
}

function review_security_headers() {
    header("X-Content-Type-Options: nosniff");
    header("X-Frame-Options: DENY");
    header("Referrer-Policy: same-origin");
    header("X-Robots-Tag: noindex, nofollow, noarchive");
    header("Permissions-Policy: camera=(), microphone=(), geolocation=()");
    header("Cache-Control: no-store");
    $csp = "default-src 'self'; img-src 'self' https:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self' https://accounts.google.com; frame-ancestors 'none'; object-src 'none'";
    header("Content-Security-Policy: " . $csp);
}

function review_env_path() {
    $override = getenv("REVIEW_ENV");
    if (is_string($override) && $override !== "") return $override;
    if (is_readable("/etc/review.env")) return "/etc/review.env";
    if (is_readable("C:\\etc\\review.env")) return "C:\\etc\\review.env";
    return "";
}

function review_load_env() {
    static $loaded = false;
    if ($loaded) return;
    $loaded = true;
    $path = review_env_path();
    if ($path === "") {
        throw new ReviewConfigException("설정 파일을 찾을 수 없습니다.");
    }
    $real = realpath($path);
    $root = realpath(review_app_root());
    if ($real === false || !is_file($real) || !is_readable($real)) {
        throw new ReviewConfigException("설정 파일을 찾을 수 없습니다.");
    }
    if ($root && review_path_inside($real, $root)) {
        throw new ReviewConfigException("설정 파일은 웹 폴더 밖에 두세요.");
    }
    $text = file_get_contents($real);
    if ($text === false || strlen($text) > 20000) {
        throw new ReviewConfigException("설정 파일을 찾을 수 없습니다.");
    }
    $parsed = review_parse_env($text);
    foreach ($parsed as $key => $value) {
        if (getenv($key) === false || getenv($key) === "") {
            putenv($key . "=" . $value);
            $_ENV[$key] = $value;
        }
    }
}

function review_env_value($key) {
    review_load_env();
    $value = getenv($key);
    if (!is_string($value)) return "";
    return trim($value);
}

function review_state_dir() {
    $dir = getenv("REVIEW_SESSION_DIR");
    if (!is_string($dir) || trim($dir) === "") {
        $dir = rtrim(sys_get_temp_dir(), "/\\") . DIRECTORY_SEPARATOR . "review-sessions";
    }
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
        throw new ReviewConfigException("세션 폴더를 만들 수 없습니다.");
    }
    @chmod($dir, 0700);
    $real = realpath($dir);
    $root = realpath(review_app_root());
    if ($real === false || ($root && review_path_inside($real, $root))) {
        throw new ReviewConfigException("세션 폴더는 웹 폴더 밖에 두세요.");
    }
    return $real;
}

function review_secret_file($path) {
    if (!is_string($path) || trim($path) === "") {
        throw new ReviewConfigException("비밀 파일을 읽을 수 없습니다.");
    }
    $real = realpath($path);
    $root = realpath(review_app_root());
    if ($real === false || !is_file($real) || !is_readable($real)) {
        throw new ReviewConfigException("비밀 파일을 읽을 수 없습니다.");
    }
    if ($root && review_path_inside($real, $root)) {
        throw new ReviewConfigException("비밀 파일은 웹 폴더 밖에 두세요.");
    }
    return $real;
}

function review_read_json_file($path) {
    $real = review_secret_file($path);
    $text = file_get_contents($real);
    if ($text === false || strlen($text) > 200000) {
        throw new ReviewConfigException("비밀 파일을 읽을 수 없습니다.");
    }
    $json = json_decode($text, true);
    if (!is_array($json)) {
        throw new ReviewConfigException("비밀 파일 내용이 올바르지 않습니다.");
    }
    return $json;
}

function review_file_is_loose($path) {
    if (DIRECTORY_SEPARATOR !== "/") return false;
    $perms = @fileperms($path);
    if ($perms === false) return false;
    return (($perms & 0077) !== 0);
}

function review_config() {
    static $config = null;
    if ($config !== null) return $config;
    $sheet = review_env_value("SHEET_ID");
    $email = review_normalize_email(review_env_value("ALLOWED_EMAIL"));
    $saEmail = review_normalize_email(review_env_value("GOOGLE_SERVICE_ACCOUNT_EMAIL"));
    if (!review_sheet_id_ok($sheet) || !preg_match('/\A[^@\s]+@[^@\s]+\.[^@\s]+\z/', $email) || $saEmail === "") {
        throw new ReviewConfigException("시트 연결 환경 변수가 없습니다.");
    }
    $sa = review_parse_service_account(review_read_json_file(review_env_value("GOOGLE_SERVICE_ACCOUNT_FILE")), $saEmail);
    $oauth = review_parse_oauth_client(review_read_json_file(review_env_value("GOOGLE_OAUTH_CLIENT_FILE")));
    $config = array(
        "sheet" => $sheet,
        "email" => $email,
        "sa" => $sa,
        "oauth" => $oauth,
    );
    return $config;
}

function review_loose_secret_warning() {
    $paths = array(
        review_env_value("GOOGLE_SERVICE_ACCOUNT_FILE"),
        review_env_value("GOOGLE_OAUTH_CLIENT_FILE"),
    );
    foreach ($paths as $path) {
        $real = @realpath($path);
        if ($real && review_file_is_loose($real)) {
            return "비밀 파일은 소유자만 읽게 권한을 좁혀 주세요.";
        }
    }
    $env = review_env_path();
    $realEnv = $env !== "" ? @realpath($env) : false;
    if ($realEnv && review_file_is_loose($realEnv)) {
        return "설정 파일은 소유자만 읽게 권한을 좁혀 주세요.";
    }
    return "";
}

function review_session_lifetime() {
    return 30 * 24 * 3600;
}

function review_touch_session_cookie() {
    if (headers_sent() || session_status() !== PHP_SESSION_ACTIVE) return;
    $params = session_get_cookie_params();
    $path = isset($params["path"]) && is_string($params["path"]) && $params["path"] !== "" ? $params["path"] : "/";
    $same = isset($params["samesite"]) && is_string($params["samesite"]) && $params["samesite"] !== "" ? $params["samesite"] : "Lax";
    setcookie(session_name(), session_id(), array(
        "expires" => time() + review_session_lifetime(),
        "path" => $path,
        "secure" => !empty($params["secure"]),
        "httponly" => !empty($params["httponly"]),
        "samesite" => $same,
    ));
}

function review_session_start() {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    $life = review_session_lifetime();
    $dir = review_state_dir();
    session_save_path($dir);
    ini_set("session.use_strict_mode", "1");
    ini_set("session.use_only_cookies", "1");
    ini_set("session.cookie_httponly", "1");
    ini_set("session.gc_maxlifetime", (string) $life);
    session_name("reviewcamp");
    // OAuth 콜백은 accounts.google.com 에서 돌아오므로 Lax 가 맞다. Strict 면 세션이 빠진다.
    session_set_cookie_params(array(
        "lifetime" => $life,
        "path" => review_base_path(),
        "secure" => review_is_https(),
        "httponly" => true,
        "samesite" => "Lax",
    ));
    session_start();
}

function review_boot() {
    date_default_timezone_set("Asia/Seoul");
    ini_set("display_errors", "0");
    ini_set("log_errors", "1");
    if (PHP_SAPI === "cli") return;
    review_security_headers();
    $host = review_request_host();
    if ($host === "nuricarrot.com" && !review_is_https()) {
        http_response_code(400);
        header("Content-Type: text/plain; charset=utf-8");
        echo "이 사이트는 HTTPS로만 열립니다.";
        exit;
    }
    review_session_start();
}

function review_accepts_gzip($header) {
    return preg_match('/\bgzip\b/i', (string) $header) === 1;
}

function review_zlib_output_on() {
    $zlib = ini_get("zlib.output_compression");
    return is_string($zlib) && $zlib !== "" && $zlib !== "0" && strtolower($zlib) !== "off";
}

function review_json($status, $payload) {
    if (!headers_sent()) {
        http_response_code((int) $status);
        header("Content-Type: application/json; charset=utf-8");
        header("Cache-Control: no-store");
    }
    $flags = JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT;
    if (defined("JSON_INVALID_UTF8_SUBSTITUTE")) $flags |= JSON_INVALID_UTF8_SUBSTITUTE;
    $json = json_encode($payload, $flags);
    if ($json === false) $json = "{\"ok\":false,\"error\":\"응답을 만들지 못했습니다.\"}";
    // 큰 목록 JSON만 gzip. js/css는 .htaccess의 mod_deflate가 맡는다.
    $level = ob_get_level();
    $accept = isset($_SERVER["HTTP_ACCEPT_ENCODING"]) ? (string) $_SERVER["HTTP_ACCEPT_ENCODING"] : "";
    if (!headers_sent() && !review_zlib_output_on() && function_exists("ob_gzhandler") && review_accepts_gzip($accept)) {
        ob_start("ob_gzhandler");
    }
    echo $json;
    if (ob_get_level() > $level) ob_end_flush();
    exit;
}

function review_logged_in() {
    if (empty($_SESSION["ok"]) || empty($_SESSION["email"]) || empty($_SESSION["login_at"])) return false;
    $config = review_config();
    if (!hash_equals($config["email"], review_normalize_email($_SESSION["email"]))) return false;
    $now = time();
    $started = (int) $_SESSION["login_at"];
    $seen = isset($_SESSION["seen"]) ? (int) $_SESSION["seen"] : $started;
    if ($seen < $now - review_session_lifetime()) return false;
    $_SESSION["seen"] = $now;
    review_touch_session_cookie();
    return true;
}

function review_require_user() {
    review_boot();
    if (!review_logged_in()) {
        $_SESSION = array();
        review_json(401, array("ok" => false, "error" => "로그인이 필요합니다."));
    }
}

function review_require_page() {
    review_boot();
    if (!review_logged_in()) {
        header("Location: " . review_base_path() . "login.php", true, 302);
        exit;
    }
}

function review_csrf_token() {
    if (empty($_SESSION["csrf"]) || !is_string($_SESSION["csrf"]) || strlen($_SESSION["csrf"]) < 32) {
        $_SESSION["csrf"] = bin2hex(random_bytes(32));
    }
    return $_SESSION["csrf"];
}

function review_check_csrf($token) {
    $saved = isset($_SESSION["csrf"]) ? (string) $_SESSION["csrf"] : "";
    $given = (string) $token;
    if ($saved === "" || $given === "") return false;
    return hash_equals($saved, $given);
}

function review_same_origin() {
    $host = review_request_host();
    if ($host === "") return false;
    $expect = ($host === "nuricarrot.com" || review_is_https() ? "https://" : "http://") . $host;
    if ($host === "nuricarrot.com") $expect = "https://nuricarrot.com";
    $origin = isset($_SERVER["HTTP_ORIGIN"]) ? strtolower(trim((string) $_SERVER["HTTP_ORIGIN"])) : "";
    if ($origin !== "") return hash_equals($expect, $origin);
    $referer = isset($_SERVER["HTTP_REFERER"]) ? (string) $_SERVER["HTTP_REFERER"] : "";
    if ($referer === "") return false;
    $parts = parse_url($referer);
    if (!is_array($parts) || empty($parts["host"]) || empty($parts["scheme"])) return false;
    $got = strtolower((string) $parts["scheme"]) . "://" . strtolower((string) $parts["host"]);
    return hash_equals($expect, $got);
}

function review_request_allowed() {
    if (!review_same_origin()) return false;
    $site = isset($_SERVER["HTTP_SEC_FETCH_SITE"]) ? strtolower((string) $_SERVER["HTTP_SEC_FETCH_SITE"]) : "";
    if ($site !== "" && $site !== "same-origin" && $site !== "none") return false;
    $referer = isset($_SERVER["HTTP_REFERER"]) ? (string) $_SERVER["HTTP_REFERER"] : "";
    $parts = parse_url($referer);
    if (!is_array($parts) || empty($parts["path"])) return false;
    $path = (string) $parts["path"];
    $base = review_base_path();
    if ($base !== "/" && strpos($path, $base) !== 0) return false;
    return true;
}

function review_client_ip() {
    $ip = isset($_SERVER["REMOTE_ADDR"]) ? (string) $_SERVER["REMOTE_ADDR"] : "";
    if (strlen($ip) > 64) $ip = substr($ip, 0, 64);
    return $ip;
}

function review_rate_allow($bucket, $max, $window) {
    $file = review_state_dir() . DIRECTORY_SEPARATOR . "rate.json";
    $handle = @fopen($file, "c+");
    if (!$handle) {
        error_log("review rate file unavailable");
        return false;
    }
    flock($handle, LOCK_EX);
    $raw = stream_get_contents($handle);
    $data = json_decode($raw ? $raw : "{}", true);
    if (!is_array($data)) $data = array();
    $key = hash("sha256", $bucket);
    $now = time();
    $hits = isset($data[$key]) && is_array($data[$key]) ? $data[$key] : array();
    $fresh = array();
    foreach ($hits as $stamp) {
        $stamp = (int) $stamp;
        if ($stamp > $now - $window) $fresh[] = $stamp;
    }
    $allowed = count($fresh) < $max;
    if ($allowed) $fresh[] = $now;
    $data[$key] = $fresh;
    if (count($data) > 400) $data = array_slice($data, -200, null, true);
    ftruncate($handle, 0);
    rewind($handle);
    fwrite($handle, json_encode($data));
    fflush($handle);
    flock($handle, LOCK_UN);
    fclose($handle);
    @chmod($file, 0600);
    return $allowed;
}

function review_release_session() {
    if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
}

function review_end_session() {
    review_session_start();
    $_SESSION = array();
    $params = session_get_cookie_params();
    $path = isset($params["path"]) && is_string($params["path"]) && $params["path"] !== "" ? $params["path"] : "/";
    setcookie(session_name(), "", array(
        "expires" => time() - 42000,
        "path" => $path,
        "secure" => !empty($params["secure"]),
        "httponly" => true,
        "samesite" => "Lax",
    ));
    session_destroy();
}

function review_text_page($status, $title, $body) {
    if (!headers_sent()) {
        http_response_code((int) $status);
        header("Content-Type: text/html; charset=utf-8");
        header("Cache-Control: no-store");
    }
    echo "<!DOCTYPE html><html lang=\"ko\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no\"><meta name=\"robots\" content=\"noindex\"><title>";
    echo review_h($title);
    echo "</title><link rel=\"stylesheet\" href=\"";
    echo review_h(review_base_path() . "css/style.css");
    echo "\"></head><body><main class=\"wrap narrow\"><h1>";
    echo review_h($title);
    echo "</h1><p>";
    echo review_h($body);
    echo "</p><p><a href=\"";
    echo review_h(review_base_path() . "login.php");
    echo "\">로그인으로</a></p></main><script src=\"";
    echo review_h(review_base_path() . "js/lock-scale.js");
    echo "\"></script></body></html>";
    exit;
}

function review_show_config_error($error) {
    $message = $error instanceof ReviewConfigException ? $error->getMessage() : "설정 오류가 있습니다.";
    error_log("review config: " . $message);
    if (PHP_SAPI === "cli") throw $error;
    $wantsJson = isset($_SERVER["SCRIPT_NAME"]) && strpos(str_replace("\\", "/", (string) $_SERVER["SCRIPT_NAME"]), "/api/") !== false;
    if ($wantsJson) review_json(500, array("ok" => false, "error" => $message));
    review_text_page(500, "설정 오류", $message);
}
