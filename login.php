<?php

require_once __DIR__ . "/lib/auth.php";

try {
    review_boot();
    $start = isset($_GET["start"]) && (string) $_GET["start"] === "1";
    if ($_SERVER["REQUEST_METHOD"] === "POST" || $start) {
        if ($_SERVER["REQUEST_METHOD"] === "POST" && !review_request_allowed()) {
            review_text_page(403, "로그인 실패", "로그인 요청이 올바르지 않습니다.");
        }
        review_begin_login();
    }
    review_config();
} catch (ReviewConfigException $error) {
    review_show_config_error($error);
}

if (review_logged_in()) {
    header("Location: " . review_base_path() . "index.php", true, 302);
    exit;
}

$messages = array(
    "denied" => "이 계정으로는 들어갈 수 없습니다.",
    "state" => "로그인이 만료되었습니다. 다시 시도하세요.",
    "failed" => "로그인에 실패했습니다.",
);
$code = isset($_GET["e"]) ? (string) $_GET["e"] : "";
$message = isset($messages[$code]) ? $messages[$code] : "";
?>
<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no">
  <meta name="robots" content="noindex, nofollow, noarchive, nosnippet, noimageindex">
  <meta name="theme-color" content="#07070f">
  <title>로그인 · 리뷰체험단</title>
  <link rel="icon" href="img/favicon.svg">
  <link rel="stylesheet" href="css/style.css">
</head>
<body data-page="login">
  <div class="login-shell">
    <section class="login-hero">
      <div>
        <p class="eyebrow">REVIEW</p>
        <h1>후보를 보고 수락합니다. 다시 누르면 취소됩니다.</h1>
      </div>
      <p>신청은 봇이 합니다. 이 화면은 시트의 결정만 바꿉니다.</p>
    </section>
    <section class="login-panel">
      <div class="login-card">
        <div class="login-card-top">
          <h2>로그인</h2>
        </div>
        <p>허용된 Google 계정으로만 들어옵니다.</p>
        <?php if ($message !== "") { ?>
          <p class="alert" role="alert"><?php echo review_h($message); ?></p>
        <?php } ?>
        <div class="login-form">
          <a class="submit" href="login.php?start=1">Google 로그인</a>
        </div>
      </div>
    </section>
  </div>
  <script src="js/lock-scale.js"></script>
</body>
</html>
