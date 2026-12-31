<?php

require_once __DIR__ . "/lib/bootstrap.php";

try {
    review_require_page();
    $email = review_normalize_email($_SESSION["email"]);
    $csrf = review_csrf_token();
} catch (ReviewConfigException $error) {
    review_show_config_error($error);
}

function review_options($values) {
    $html = "";
    foreach ($values as $value) {
        $html .= "<option value=\"" . review_h($value) . "\">" . review_h($value) . "</option>";
    }
    return $html;
}

function review_skeletons($count) {
    $html = "";
    for ($i = 0; $i < $count; $i++) {
        $html .= "<article class=\"card is-skeleton\" aria-hidden=\"true\">"
            . "<div class=\"card-body\">"
            . "<div class=\"sk-row\"><div class=\"sk sk-line\"></div><div class=\"sk sk-chip\"></div></div>"
            . "<div class=\"sk sk-title\"></div><div class=\"sk sk-block\"></div>"
            . "</div></article>";
    }
    return $html;
}
?>
<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no">
  <meta name="robots" content="noindex, nofollow, noarchive, nosnippet, noimageindex">
  <meta name="csrf-token" content="<?php echo review_h($csrf); ?>">
  <meta name="theme-color" content="#07070f">
  <title>리뷰체험단</title>
  <link rel="icon" href="img/favicon.svg">
  <link rel="stylesheet" href="css/style.css?v=12">
</head>
<body>
  <a class="skip" href="#candidates">후보로 건너뛰기</a>
  <header class="topbar">
    <div class="wrap topbar-inner">
      <div class="brand-row">
        <div class="brand">
          <h1>리뷰체험단</h1>
        </div>
        <div class="top-actions">
          <button type="button" class="filter-toggle" id="moreTabsToggle" aria-expanded="false" aria-controls="moreTabs" aria-label="필터">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/><circle cx="8" cy="7" r="2.2"/><circle cx="15" cy="12" r="2.2"/><circle cx="10" cy="17" r="2.2"/></svg>
          </button>
          <button type="button" class="btn" id="refresh">새로고침</button>
          <form method="post" action="logout.php">
            <input type="hidden" name="csrf" value="<?php echo review_h($csrf); ?>">
            <button type="submit" class="btn btn-logout">로그아웃</button>
          </form>
        </div>
      </div>
      <p class="meta-line">
        <span class="who"><?php echo review_h($email); ?></span>
        <span class="asof" id="asof">목록을 불러오는 중입니다.</span>
      </p>
      <p class="character-line" id="characterLine"></p>
      <p class="account-total" id="accountLine" hidden></p>
      <div class="tabs" id="decisionTabs" role="tablist" aria-label="결정">
        <div class="tabbar-main">
          <button type="button" class="tab is-on" role="tab" data-decision="미결정" data-label="미결정" aria-selected="true" aria-controls="candidates">미결정 <span class="tab-spin" aria-hidden="true"></span></button>
          <button type="button" class="tab" role="tab" data-decision="선정" data-label="선정됨" aria-selected="false" aria-controls="candidates">선정됨 <span class="tab-spin" aria-hidden="true"></span></button>
          <button type="button" class="tab" role="tab" data-decision="검수중" data-label="검수중" aria-selected="false" aria-controls="candidates">검수중 <span class="tab-spin" aria-hidden="true"></span></button>
          <button type="button" class="tab" role="tab" data-decision="리뷰완료" data-label="리뷰완료" aria-selected="false" aria-controls="candidates">리뷰완료 <span class="tab-spin" aria-hidden="true"></span></button>
        </div>
        <div class="filter-panel" id="moreTabs" hidden>
          <div class="tabs more-tabs">
            <button type="button" class="tab" role="tab" data-decision="수락" data-label="수락" aria-selected="false" aria-controls="candidates">수락 <span class="tab-spin" aria-hidden="true"></span></button>
            <button type="button" class="tab" role="tab" data-decision="신청전" data-label="신청 전" aria-selected="false" aria-controls="candidates">신청 전 <span class="tab-spin" aria-hidden="true"></span></button>
            <button type="button" class="tab" role="tab" data-decision="거절" data-label="거절" aria-selected="false" aria-controls="candidates">거절 <span class="tab-spin" aria-hidden="true"></span></button>
            <button type="button" class="tab" role="tab" data-decision="전체" data-label="전체" aria-selected="false" aria-controls="candidates">전체 <span class="tab-spin" aria-hidden="true"></span></button>
          </div>
          <div class="tabs" id="genderTabs" role="tablist" aria-label="성별">
            <button type="button" class="tab is-on" role="tab" data-gender="" aria-selected="true">전체</button>
            <button type="button" class="tab" role="tab" data-gender="남" aria-selected="false">남</button>
            <button type="button" class="tab" role="tab" data-gender="여" aria-selected="false">여</button>
          </div>
          <div class="filters">
            <label>플랫폼 <select id="filterPlatform"><option value="">전체</option></select></label>
            <label>유형 <select id="filterType"><option value="">전체</option><?php echo review_options(review_types()); ?></select></label>
            <label>검색 <input id="filterQuery" type="search" placeholder="제목·플랫폼" autocomplete="off" enterkeyhint="search"></label>
            <label class="check" id="showLateWrap"><input type="checkbox" id="showLate"> 마감 지난 것도 보기</label>
          </div>
        </div>
      </div>
    </div>
  </header>
  <main class="wrap">
    <div id="banner" class="banner" role="status" hidden></div>
    <section class="panel" aria-labelledby="candidateHeading">
      <div class="section-head">
        <div class="head-row">
          <h2 id="candidateHeading">후보</h2>
          <div class="head-tools">
            <label class="sort-box">정렬
              <select id="sortCampaign">
                <option value="collected" selected>수집일 최신</option>
                <option value="deadline">모집마감 임박</option>
                <option value="picked">선정 최신</option>
                <option value="submitted">제출일 최신</option>
                <option value="planned">승인 예정 빠른순</option>
                <option value="registered">등록 최신</option>
                <option value="title">제목</option>
              </select>
            </label>
            <p class="payout-total" id="payoutTotal" hidden></p>
          </div>
        </div>
        <div class="tabs payout-tabs" id="payoutTabs" role="tablist" aria-label="지급" hidden>
          <button type="button" class="tab is-on" role="tab" data-payout="" data-label="전체" aria-selected="true">전체</button>
          <button type="button" class="tab" role="tab" data-payout="대기" data-label="지급 대기" aria-selected="false">지급 대기</button>
          <button type="button" class="tab" role="tab" data-payout="완료" data-label="지급 완료" aria-selected="false">지급 완료</button>
          <button type="button" class="tab" role="tab" data-payout="체험" data-label="체험완료" aria-selected="false">체험완료</button>
        </div>
      </div>
      <div id="candidates" class="cards" aria-busy="true"><?php echo review_skeletons(3); ?></div>
    </section>
    <section class="panel" aria-labelledby="applicationHeading" hidden>
      <div class="section-head">
        <h2 id="applicationHeading">신청 현황</h2>
        <div class="tabs" id="appGenderTabs" role="tablist" aria-label="신청 성별">
          <button type="button" class="tab is-on" role="tab" data-gender="" aria-selected="true">전체</button>
          <button type="button" class="tab" role="tab" data-gender="남" aria-selected="false">남</button>
          <button type="button" class="tab" role="tab" data-gender="여" aria-selected="false">여</button>
        </div>
        <div class="filters">
          <label>상태 <select id="filterStatus"><option value="">전체</option><?php echo review_options(review_statuses()); ?></select></label>
        </div>
      </div>
      <div id="applications" class="cards" aria-busy="true"><?php echo review_skeletons(3); ?></div>
    </section>
  </main>
  <script src="js/lock-scale.js"></script>
  <script src="js/facts.js?v=13"></script>
  <script src="js/app.js?v=26"></script>
</body>
</html>
