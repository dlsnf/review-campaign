(function () {
  "use strict";

  var facts = window.ReviewFacts;
  var csrfNode = document.querySelector('meta[name="csrf-token"]');
  var csrf = csrfNode ? csrfNode.getAttribute("content") : "";
  var state = { campaigns: [], applications: [], warnings: [], fetchedAt: "", appByKey: {}, expectedByGroup: {} };
  var groupsById = {};
  var busy = {};
  var batch = {};
  var held = {};
  var pairSession = {};
  var flightSerial = 0;
  var keyFlight = {};
  var pairHold = {};
  var decisionNote = "";
  var decisionTab = "미결정";
  var pageSize = 18;
  var shown = { candidates: 0, applications: 0 };
  var queues = {
    candidates: { rows: [], builder: null, emptyText: "" },
    applications: { rows: [], builder: null, emptyText: "" }
  };
  var watcher = null;
  var queryTimer = null;
  var characterOrder = [];
  var genderMap = {};
  var genderTab = "";
  var appGenderTab = "";
  var payoutFilter = "";
  var listReady = false;

  function scrollToTop() {
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    window.scrollTo(0, 0);
  }

  scrollToTop();

  var fields = [
    ["filterPlatform", "platform"],
    ["filterType", "type"],
    ["filterStatus", "status"],
    ["filterQuery", "query"]
  ];
  var sortModes = { collected: 1, deadline: 1, title: 1, picked: 1, submitted: 1, planned: 1, registered: 1 };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  // 터치 기기에서 맨 위를 아래로 당겼다 놓으면 페이지를 다시 연다.
  // 아이콘은 화면 밖에서 반 바퀴 돌아 있고, 끝까지 내리면 한 바퀴 반을 더 돌아 정방향이 된다.
  // 기준 전에는 당긴 만큼 나타났다가 올리면 사라진다. 기준을 넘으면 불투명하다.
  // 기준을 넘겨 놓으면 그 자리에서 계속 돌고, 0.5초 뒤에 페이지를 다시 연다.
  function bindPullRefresh() {
    if (document.body.getAttribute("data-pull-refresh")) return;
    var coarse = window.matchMedia("(hover: none) and (pointer: coarse)").matches;
    var touchDesktop = navigator.maxTouchPoints > 0 && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (!coarse && !touchDesktop) return;
    document.documentElement.classList.add("can-pull-refresh");
    document.body.setAttribute("data-pull-refresh", "1");
    var pill = el("p", "pull-refresh-pill");
    pill.innerHTML = "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M21 12a9 9 0 1 1-2.64-6.36\"/><path d=\"M21 3v6h-6\"/></svg>";
    var pullHost = el("div", "pull-refresh");
    pullHost.setAttribute("aria-hidden", "true");
    pullHost.appendChild(pill);
    document.body.appendChild(pullHost);
    var startY = 0;
    var startX = 0;
    var tracking = false;
    var owned = false;
    var paging = false;
    var raw = 0;
    var fired = false;
    var queued = false;
    var paintGen = 0;
    var spinAnim = null;
    var FIRE = 76;
    var MAX = 140;
    var view = { distance: 0, ready: false, angle: 0, opacity: 0, snap: false };

    function scrolledTop() {
      var root = document.scrollingElement || document.documentElement;
      var y = window.scrollY || 0;
      var top = root && root.scrollTop || 0;
      return Math.max(y, top) <= 1;
    }

    function verticalScroller(node) {
      while (node && node !== document.body && node !== document.documentElement) {
        if (node.scrollHeight > node.clientHeight + 1) {
          var oy = window.getComputedStyle(node).overflowY;
          if (oy === "auto" || oy === "scroll" || oy === "overlay") return node;
        }
        node = node.parentElement;
      }
      return null;
    }

    function pullAngle(distance) {
      var span = Math.min(Math.max(distance, 0), MAX) / MAX * 540;
      return Math.round((180 + span) * 10) / 10;
    }

    function pullOpacity(dy) {
      if (dy >= FIRE) return 1;
      if (dy <= 0) return 0;
      return Math.round(dy / FIRE * 100) / 100;
    }

    function pullDistance(dy) {
      return Math.min(MAX, Math.round(dy * 12) / 10);
    }

    function place(distance, angle) {
      return "translate3d(0, calc(-100% - 16px + " + distance + "px), 0) rotate(" + angle + "deg)";
    }

    function paintPull() {
      queued = false;
      pullHost.classList.toggle("is-snap", view.snap);
      pullHost.classList.toggle("is-ready", view.ready);
      if (view.distance > 0) {
        pill.style.transform = place(view.distance, view.angle);
        pill.style.opacity = String(view.opacity);
      } else {
        pill.style.transform = "";
        pill.style.opacity = "0";
      }
    }

    function schedulePull() {
      if (queued) return;
      queued = true;
      var gen = paintGen;
      requestAnimationFrame(function () {
        if (gen !== paintGen) return;
        paintPull();
      });
    }

    function resetPull() {
      tracking = false;
      raw = 0;
      view.distance = 0;
      view.ready = false;
      view.angle = 0;
      view.opacity = 0;
      view.snap = true;
      if (spinAnim) {
        spinAnim.cancel();
        spinAnim = null;
      }
      paintPull();
    }

    function spinInPlace() {
      paintGen += 1;
      queued = false;
      var from = place(view.distance, view.angle);
      var to = place(view.distance, view.angle + 360);
      pill.style.opacity = "1";
      pill.style.transform = from;
      spinAnim = pill.animate([
        { transform: from, opacity: 1 },
        { transform: to, opacity: 1 }
      ], { duration: 750, iterations: Infinity, easing: "linear" });
    }

    function followFinger(dy) {
      if (dy > 0) {
        if (paging) {
          paging = false;
          window.scrollTo(0, 0);
        }
        raw = dy;
        view.distance = pullDistance(dy);
        view.ready = dy >= FIRE;
        view.angle = pullAngle(view.distance);
        view.opacity = pullOpacity(dy);
        view.snap = false;
        schedulePull();
        return;
      }
      paging = true;
      raw = dy;
      view.distance = 0;
      view.ready = false;
      view.angle = 0;
      view.opacity = 0;
      view.snap = false;
      schedulePull();
      window.scrollTo(0, -dy);
    }

    document.addEventListener("touchstart", function (event) {
      if (fired || event.touches.length !== 1) return;
      if (!scrolledTop()) return;
      var scroller = verticalScroller(event.target);
      if (scroller && scroller.scrollTop > 1) return;
      var touch = event.touches[0];
      startY = touch.clientY;
      startX = touch.clientX;
      tracking = true;
      owned = false;
      paging = false;
      raw = 0;
      view.snap = false;
      pullHost.classList.remove("is-snap");
    }, { passive: true });

    document.addEventListener("touchmove", function (event) {
      if (!tracking || fired || event.touches.length !== 1) return;
      var touch = event.touches[0];
      var dy = touch.clientY - startY;
      var dx = touch.clientX - startX;
      if (!owned && dy > 0 && Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 12) {
        tracking = false;
        return;
      }
      // 아래로 당기는 첫 이동부터 기본 동작을 막는다.
      // 8px 뒤에 막으면 Chromium은 그 전에 제스처를 스크롤로 확정하고, 이후 preventDefault가 무시된다.
      var pullingDown = dy > 0 && Math.abs(dy) >= Math.abs(dx);
      if (pullingDown && event.cancelable) event.preventDefault();
      if (!owned && dy < 8) return;
      if (!pullingDown && event.cancelable) event.preventDefault();
      owned = true;
      followFinger(dy);
    }, { passive: false });

    document.addEventListener("touchend", function () {
      if (!tracking || fired) return;
      var ready = raw >= FIRE;
      tracking = false;
      if (!ready) {
        resetPull();
        return;
      }
      fired = true;
      view.ready = true;
      view.opacity = 1;
      view.snap = false;
      paintPull();
      spinInPlace();
      setTimeout(function () { location.reload(); }, 500);
    });

    document.addEventListener("touchcancel", function () {
      if (!fired) resetPull();
    });
  }

  bindPullRefresh();

  function say(message) {
    decisionNote = message || "";
    var banner = document.getElementById("banner");
    if (!banner) return;
    if (!decisionNote) {
      paintWarnings(state.warnings);
      return;
    }
    banner.hidden = false;
    banner.textContent = decisionNote;
  }

  var warningsOpen = false;

  function paintWarnings(list) {
    var banner = document.getElementById("banner");
    if (!banner || decisionNote) return;
    if (!list || !list.length) {
      banner.hidden = true;
      banner.textContent = "";
      return;
    }
    banner.hidden = false;
    banner.textContent = "";
    var button = el("button", "warn-toggle", "경고 " + list.length + "건");
    button.type = "button";
    button.setAttribute("aria-expanded", warningsOpen ? "true" : "false");
    var items = el("ul", "warn-list");
    items.hidden = !warningsOpen;
    list.forEach(function (text) {
      items.appendChild(el("li", "", text));
    });
    button.addEventListener("click", function () {
      warningsOpen = !warningsOpen;
      items.hidden = !warningsOpen;
      button.setAttribute("aria-expanded", warningsOpen ? "true" : "false");
    });
    banner.appendChild(button);
    banner.appendChild(items);
  }

  var limitDialog = null;
  var limitKeyHandler = null;

  function closeLimitDialog() {
    if (limitKeyHandler) {
      document.removeEventListener("keydown", limitKeyHandler);
      limitKeyHandler = null;
    }
    if (!limitDialog) return;
    limitDialog.remove();
    limitDialog = null;
  }

  var pairDialog = null;
  var pairKeyHandler = null;

  function closePairDialog() {
    if (pairKeyHandler) {
      document.removeEventListener("keydown", pairKeyHandler);
      pairKeyHandler = null;
    }
    if (!pairDialog) return;
    pairDialog.remove();
    pairDialog = null;
  }

  function noticePairFailure() {
    if (pairDialog) return;
    var back = el("div", "modal-back");
    var card = el("div", "modal");
    card.setAttribute("role", "alertdialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-labelledby", "pairFailTitle");
    var title = el("h2", "", "저장을 확인하지 못했습니다");
    title.id = "pairFailTitle";
    card.appendChild(title);
    card.appendChild(el("p", "", "새로고침 후 다시 시도해 주세요."));
    var button = el("button", "btn btn-primary", "확인");
    button.type = "button";
    button.addEventListener("click", closePairDialog);
    card.appendChild(button);
    back.appendChild(card);
    back.addEventListener("click", function (event) {
      if (event.target === back) closePairDialog();
    });
    pairKeyHandler = function (event) {
      if (event.key !== "Escape") return;
      closePairDialog();
    };
    document.addEventListener("keydown", pairKeyHandler);
    document.body.appendChild(back);
    pairDialog = back;
    button.focus();
  }

  function noticeLimit(message) {
    var text = message || "결정이 너무 빨라 잠시 막혀 있습니다. 1분 뒤에 다시 누르세요.";
    say(text);
    if (limitDialog) return;
    var back = el("div", "modal-back");
    var card = el("div", "modal");
    card.setAttribute("role", "alertdialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-labelledby", "limitTitle");
    var title = el("h2", "", "잠시 후 다시 이용");
    title.id = "limitTitle";
    card.appendChild(title);
    card.appendChild(el("p", "", text));
    var button = el("button", "btn btn-primary", "확인");
    button.type = "button";
    button.addEventListener("click", closeLimitDialog);
    card.appendChild(button);
    back.appendChild(card);
    back.addEventListener("click", function (event) {
      if (event.target === back) closeLimitDialog();
    });
    limitKeyHandler = function (event) {
      if (event.key !== "Escape") return;
      closeLimitDialog();
    };
    document.addEventListener("keydown", limitKeyHandler);
    document.body.appendChild(back);
    limitDialog = back;
    button.focus();
  }

  function decisionLabel(value) {
    if (value === "수락" || value === "거절") return value;
    return "미결정";
  }

  function badgeClass(value) {
    var compact = String(value || "").replace(/\s+/g, "");
    if (compact === "승인") return "badge is-blue";
    if (compact === "검수중") return "badge is-wait";
    if (compact === "완료") return "badge is-paid";
    if (compact === "수락" || compact === "리뷰완료") return "badge is-ok";
    if (compact === "거절" || compact === "반려" || compact === "실패") return "badge is-no";
    return "badge is-wait";
  }

  function savedFilters() {
    try { return JSON.parse(sessionStorage.getItem("review-filters") || "{}"); } catch (error) { return {}; }
  }

  function restoreSelect(id, key) {
    var saved = savedFilters();
    var node = document.getElementById(id);
    if (node && typeof saved[key] === "string") node.value = saved[key];
  }

  function sortBucket(tab) {
    if (tab === "선정") return "picked";
    if (tab === "검수중") return "reviewing";
    if (tab === "리뷰완료") return "registered";
    return "campaign";
  }

  function defaultSort(tab) {
    if (tab === "검수중") return "submitted";
    if (tab === "선정") return "picked";
    if (tab === "리뷰완료") return "registered";
    return "collected";
  }

  function applySortForTab(tab) {
    var node = document.getElementById("sortCampaign");
    if (!node) return;
    var saved = savedFilters();
    var sorts = saved.sorts && typeof saved.sorts === "object" ? saved.sorts : {};
    var mode = sorts[sortBucket(tab)];
    if (!sortModes[mode]) mode = defaultSort(tab);
    node.value = mode;
  }

  function loadFilters() {
    var saved = savedFilters();
    fields.forEach(function (pair) {
      var node = document.getElementById(pair[0]);
      if (node && typeof saved[pair[1]] === "string") node.value = saved[pair[1]];
    });
    var known = { "수락": 1, "거절": 1, "전체": 1, "선정": 1, "검수중": 1, "리뷰완료": 1, "신청전": 1 };
    if (known[saved.decision]) decisionTab = saved.decision;
    if (saved.gender === "남" || saved.gender === "여") genderTab = saved.gender;
    if (saved.appGender === "남" || saved.appGender === "여") appGenderTab = saved.appGender;
    if (saved.payout === "대기" || saved.payout === "완료" || saved.payout === "체험") payoutFilter = saved.payout;
    var late = document.getElementById("showLate");
    if (late) late.checked = saved.showLate === true;
    setDecisionTab(decisionTab);
    paintGenderTabs();
    applySortForTab(decisionTab);
  }

  function saveFilters() {
    var saved = {};
    fields.forEach(function (pair) {
      var node = document.getElementById(pair[0]);
      saved[pair[1]] = node ? node.value : "";
    });
    var previous = savedFilters();
    var sorts = {};
    if (previous.sorts && typeof previous.sorts === "object") {
      Object.keys(previous.sorts).forEach(function (key) {
        if (sortModes[previous.sorts[key]]) sorts[key] = previous.sorts[key];
      });
    }
    var sortNode = document.getElementById("sortCampaign");
    if (sortNode && sortModes[sortNode.value]) sorts[sortBucket(decisionTab)] = sortNode.value;
    saved.sorts = sorts;
    saved.decision = decisionTab;
    saved.gender = genderTab;
    saved.appGender = appGenderTab;
    saved.payout = payoutFilter;
    var late = document.getElementById("showLate");
    saved.showLate = !!(late && late.checked);
    sessionStorage.setItem("review-filters", JSON.stringify(saved));
  }

  function setDecisionTab(value) {
    decisionTab = value;
    document.querySelectorAll("#decisionTabs .tab[data-decision]").forEach(function (tab) {
      var on = tab.getAttribute("data-decision") === value;
      tab.classList.toggle("is-on", on);
      tab.setAttribute("aria-selected", on ? "true" : "false");
    });
    var wrap = document.getElementById("showLateWrap");
    if (wrap) wrap.hidden = value !== "미결정";
    syncFilterToggle();
  }

  function syncFilterToggle() {
    var toggle = document.getElementById("moreTabsToggle");
    var more = document.getElementById("moreTabs");
    if (!toggle || !more) return;
    var active = more.querySelector(".tab[data-decision].is-on");
    var platform = document.getElementById("filterPlatform");
    var type = document.getElementById("filterType");
    var query = document.getElementById("filterQuery");
    var late = document.getElementById("showLate");
    var extra = genderTab === "남" || genderTab === "여" || !!(platform && platform.value) || !!(type && type.value) || !!(query && query.value.trim()) || !!(late && late.checked);
    toggle.classList.toggle("is-on", !!active || extra);
    toggle.setAttribute("aria-label", active ? active.textContent : "필터");
  }

  function paintGenderTabs() {
    [["genderTabs", genderTab], ["appGenderTabs", appGenderTab]].forEach(function (pair) {
      document.querySelectorAll("#" + pair[0] + " .tab").forEach(function (tab) {
        var on = (tab.getAttribute("data-gender") || "") === pair[1];
        tab.classList.toggle("is-on", on);
        tab.setAttribute("aria-selected", on ? "true" : "false");
      });
    });
  }

  function applyGenders(map) {
    genderMap = {};
    characterOrder = [];
    if (!map || typeof map !== "object") return;
    Object.keys(map).forEach(function (name) {
      if (map[name] !== "남" && map[name] !== "여") return;
      genderMap[name] = map[name];
      characterOrder.push(name);
    });
  }

  function genderOf(name) {
    return genderMap[String(name || "")] || "";
  }

  function noteUnknownGenders() {
    var missing = {};
    function see(name) {
      var text = String(name || "").trim();
      if (!text || genderOf(text)) return;
      missing[text] = true;
    }
    state.campaigns.forEach(function (row) { see(row["캐릭터"]); });
    state.applications.forEach(function (row) { see(row["캐릭터"]); });
    var names = Object.keys(missing);
    if (!names.length) return;
    var text = "성별을 알 수 없는 캐릭터가 있습니다: " + names.join(", ");
    var i;
    for (i = 0; i < state.warnings.length; i += 1) {
      if (String(state.warnings[i]).indexOf("성별을 알 수 없는 캐릭터") !== -1) return;
    }
    state.warnings.push(text);
  }

  function showLateChecked() {
    var node = document.getElementById("showLate");
    return !!(node && node.checked);
  }

  function currentQuery() {
    var node = document.getElementById("filterQuery");
    return node ? node.value.trim().toLowerCase() : "";
  }

  function isReviewDone(row) {
    return facts.isReviewDone(row);
  }

  function isSelected(row) {
    return String(row["상태"] || "").replace(/\s+/g, "") === "승인" && !isReviewDone(row);
  }

  function indexApps() {
    var map = {};
    state.applications.forEach(function (row) {
      if (!map[row.key]) map[row.key] = [];
      map[row.key].push(row);
    });
    state.appByKey = map;
  }

  function appFor(row) {
    var list = state.appByKey[row.key] || [];
    if (!list.length) return null;
    var best = list[0];
    var i;
    for (i = 1; i < list.length; i += 1) {
      if (String(list[i]["신청일시"] || "") > String(best["신청일시"] || "")) best = list[i];
    }
    return best;
  }

  function monthDay(value) {
    var text = String(value || "").trim();
    var iso = text.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return iso[2] + "/" + iso[3];
    var slash = text.match(/(?:^|\D)(\d{1,2})\/(\d{1,2})(?:\D|$)/);
    if (!slash) return "";
    var month = slash[1].length === 1 ? "0" + slash[1] : slash[1];
    var day = slash[2].length === 1 ? "0" + slash[2] : slash[2];
    return month + "/" + day;
  }

  function reviewBit(app) {
    if (!app) return "";
    var review = monthDay(app["리뷰마감일"] || app["리뷰마감"]);
    if (!review) return "";
    return "리뷰마감 " + review + (app["리뷰디데이"] ? " (" + app["리뷰디데이"] + ")" : "");
  }

  function memberStatusText(row) {
    if (row["결정"] !== "수락") return decisionLabel(row["결정"]);
    var app = appFor(row);
    if (!app) return "수락 · 아직 신청 전";
    var status = String(app["상태"] || "");
    var compact = status.replace(/\s+/g, "");
    var checked = monthDay(app["상태확인일"]);
    var review = reviewBit(app);
    if (compact === "승인") return review ? "승인 · " + review : "승인";
    if (compact === "검수중") return reviewHeadLine(app);
    if (isReviewDone(app)) return review ? (status || "리뷰완료") + " · " + review : (status || "리뷰완료");
    if (compact === "대기") {
      var waiting = "수락 · 신청 대기";
      if (checked) waiting += " (상태확인 " + checked + ")";
      if (review) waiting += " · " + review;
      return waiting;
    }
    var base = "수락 · " + (status || "상태 없음");
    if (checked) base += " (상태확인 " + checked + ")";
    if (review) base += " · " + review;
    return base;
  }

  function campaignMap() {
    var map = {};
    state.campaigns.forEach(function (row) {
      if (!map[row.key]) map[row.key] = row;
    });
    return map;
  }

  function typeOf(row) {
    return row["유형"] ? row["유형"] : "유형 미기재";
  }

  function resolvedType(row, map) {
    if (row["유형"]) return row["유형"];
    var linked = map[row.key];
    if (linked && linked["유형"]) return linked["유형"];
    return "유형 미기재";
  }

  function fillPlatforms() {
    var select = document.getElementById("filterPlatform");
    var current = select.value;
    var seen = {};
    state.campaigns.forEach(function (row) {
      if (row["플랫폼"]) seen[row["플랫폼"]] = true;
    });
    var names = Object.keys(seen).sort(function (a, b) { return a.localeCompare(b, "ko"); });
    select.textContent = "";
    select.appendChild(new Option("전체", ""));
    names.forEach(function (name) { select.appendChild(new Option(name, name)); });
    if (names.indexOf(current) !== -1) select.value = current;
  }

  function fillTypes() {
    var select = document.getElementById("filterType");
    var current = select.value;
    var seen = {};
    ["배송형", "방문형", "구매평", "기자단", "기타"].forEach(function (name) { seen[name] = true; });
    state.campaigns.forEach(function (row) {
      if (row["유형"]) seen[row["유형"]] = true;
    });
    var names = Object.keys(seen).sort(function (a, b) { return a.localeCompare(b, "ko"); });
    select.textContent = "";
    select.appendChild(new Option("전체", ""));
    names.forEach(function (name) { select.appendChild(new Option(name, name)); });
    select.appendChild(new Option("유형 미기재", "유형 미기재"));
    if (current === "유형 미기재" || names.indexOf(current) !== -1) select.value = current;
  }

  function count(list, test) {
    var total = 0;
    list.forEach(function (row) { if (test(row)) total += 1; });
    return total;
  }

  function undecidedOpen(row) {
    return row["결정"] === "" && !row["마감지남"];
  }

  function renderStats() {
    var campaigns = state.campaigns;
    document.getElementById("characterLine").textContent = facts.undecidedSummary(characterOrder, campaigns, showLateChecked());
    document.getElementById("asof").textContent = state.fetchedAt ? "기준 시각 " + state.fetchedAt : "";
    var accountLine = document.getElementById("accountLine");
    if (!accountLine) return;
    var summary = typeof facts.quotedExpectedTotal === "function"
      ? facts.quotedExpectedTotal(buildGroups(campaigns).map(quotedAccountSource))
      : null;
    var line = summary && typeof facts.quotedExpectedTotalLine === "function"
      ? facts.quotedExpectedTotalLine(summary)
      : "";
    if (!line) {
      accountLine.textContent = "";
      accountLine.hidden = true;
      return;
    }
    accountLine.hidden = false;
    accountLine.textContent = line;
  }

  function characterRank(name) {
    var index = characterOrder.indexOf(name);
    return index === -1 ? characterOrder.length : index;
  }

  function longest(list) {
    var best = "";
    list.forEach(function (text) {
      if (text && text.length > best.length) best = text;
    });
    return best;
  }

  function finishGroup(group) {
    var members = group.members.slice().sort(function (a, b) {
      var rank = characterRank(a["캐릭터"]) - characterRank(b["캐릭터"]);
      if (rank !== 0) return rank;
      return String(a["캐릭터"]).localeCompare(String(b["캐릭터"]), "ko");
    });
    group.members = members;
    var titles = [];
    var offers = [];
    var guides = [];
    var conditions = [];
    var memos = [];
    var memoSeen = {};
    var deadline = "";
    var deadlineRaw = "";
    var dday = "";
    var past = false;
    var sawEnded = false;
    var sawAlways = false;
    var deadlineNotice = "";
    var collected = "";
    var photoUrl = "";
    var link = "";
    var announce = "";
    var platform = "";
    var types = [];
    var typeSeen = {};
    members.forEach(function (row) {
      if (row["제목"]) titles.push(row["제목"]);
      if (row["제공내용"]) offers.push(row["제공내용"]);
      var raw = String(row["신청조건"] || "").trim();
      if (raw) conditions.push(raw);
      var kind = facts.classifyCondition(raw);
      if (kind === "guide") guides.push(raw);
      else if (kind === "memo" && !memoSeen[raw]) {
        memoSeen[raw] = true;
        memos.push(raw);
      }
      var iso = row["모집마감일"] || "";
      var word = recruitWord(row["모집마감"]);
      if (iso && (!deadline || iso < deadline)) {
        deadline = iso;
        deadlineRaw = row["모집마감"] || "";
        dday = row["디데이"] || "";
        past = !!row["마감지남"];
      }
      if (!iso && word === "종료") sawEnded = true;
      if (!iso && word === "상시") sawAlways = true;
      var notice = row["모집마감상태"] || "";
      if (!iso && !word && (notice === "실시간 모집" || notice === "마감 미공개")) {
        if (!deadlineNotice || notice === "실시간 모집") deadlineNotice = notice;
      }
      if (!iso && !word && !deadline && !deadlineRaw && row["모집마감"]) deadlineRaw = row["모집마감"];
      if ((row["수집일순"] || "") > collected) collected = row["수집일순"] || "";
      if (!photoUrl && row["대표사진"]) photoUrl = row["대표사진"];
      if (!link && row["링크"]) link = row["링크"];
      if (!announce && row["발표일"]) announce = row["발표일"];
      if (!platform && row["플랫폼"]) platform = row["플랫폼"];
      if (row["유형"] && !typeSeen[row["유형"]]) {
        typeSeen[row["유형"]] = true;
        types.push(row["유형"]);
      }
    });
    group.title = longest(titles);
    group.offer = longest(offers);
    group.guide = facts.pickGuide(conditions);
    group.memos = memos;
    group.blob = titles.concat(offers, guides).join("\n");
    group.mission = facts.groupMission(members);
    group.kind = facts.writingKind(group.mission);
    if (!deadline && sawEnded) {
      deadlineRaw = "종료";
      dday = "";
      past = true;
    } else if (!deadline && sawAlways) {
      deadlineRaw = "상시";
      dday = "";
      past = false;
    }
    group.deadline = deadline;
    group.deadlineRaw = deadlineRaw;
    group.deadlineNotice = !deadline && !deadlineRaw ? deadlineNotice : "";
    group.dday = dday;
    group.past = past;
    group.collected = collected;
    group.photo = photoUrl;
    group.link = link;
    group.announce = announce;
    group.platform = platform;
    group.postingId = "";
    members.forEach(function (row) {
      if (group.postingId || typeof facts.postingId !== "function") return;
      var id = facts.postingId(row.key, row["플랫폼"] || platform, row["캐릭터"]);
      if (id) group.postingId = id;
    });
    group.type = types.join(" · ");
    group.sortKey = facts.deadlineSortKey(deadline, past);
    var dup = false;
    var open = false;
    members.forEach(function (row) {
      if (row["중복"]) dup = true;
      if (row["결정"] === "") open = true;
    });
    group.dup = dup;
    group.open = open;
  }

  function buildGroups(rows) {
    var map = {};
    var order = [];
    rows.forEach(function (row) {
      var id = facts.groupId(row.key, row["캐릭터"]);
      if (!map[id]) {
        map[id] = { id: id, members: [] };
        order.push(map[id]);
      }
      map[id].members.push(row);
    });
    groupsById = {};
    order.forEach(function (group) {
      finishGroup(group);
      groupsById[group.id] = group;
    });
    return order;
  }

  function queryMatch(row, query) {
    if (!query) return true;
    var hay = (String(row["제목"] || "") + "\n" + String(row["플랫폼"] || "")).toLowerCase();
    return hay.indexOf(query) !== -1;
  }

  function memberContext(row, gender, platform, type, query) {
    if (gender && genderOf(row["캐릭터"]) !== gender) return false;
    if (platform && row["플랫폼"] !== platform) return false;
    if (type && typeOf(row) !== type) return false;
    return queryMatch(row, query);
  }

  function passDecision(row, decision) {
    if (decision === "미결정") {
      if (row["결정"] !== "") return false;
      if (row["마감지남"] && !showLateChecked()) return false;
      return true;
    }
    if (decision === "수락" || decision === "거절") return row["결정"] === decision;
    if (decision === "신청전") return row["결정"] === "수락" && !appFor(row);
    return true;
  }

  function groupHasSavedDecision(group) {
    var i;
    for (i = 0; i < group.members.length; i += 1) {
      var member = group.members[i];
      // A historical decision by an ineligible account must not count as
      // consent or rejection for the actual Doyun-only candidate.
      if (facts.purchaseMission(group.mission) && !actionableMissionRow(group, member)) continue;
      var saved = member["결정"];
      if (saved === "수락" || saved === "거절") return true;
    }
    return false;
  }

  // 미결정은 행이 아니라 카드 기준이다. 한쪽이라도 수락·거절이 있으면 새로고침 후 탭에서 빠진다.
  // 이번 화면에서 방금 저장한 카드는 새로고침 전까지 남겨, 반대쪽을 누르거나 취소할 수 있게 한다.
  function undecidedGroupHits(group, gender, platform, type, query, useHeld) {
    var matched = false;
    var heldHere = false;
    var i;
    for (i = 0; i < group.members.length; i += 1) {
      var row = group.members[i];
      if (facts.purchaseMission(group.mission) && !actionableMissionRow(group, row)) continue;
      if (useHeld && heldOnTab(row.key, "미결정")) heldHere = true;
      if (!memberContext(row, gender, platform, type, query)) continue;
      matched = true;
    }
    if (!matched) return false;
    if (heldHere) return true;
    if (groupHasSavedDecision(group)) return false;
    for (i = 0; i < group.members.length; i += 1) {
      var open = group.members[i];
      if (facts.purchaseMission(group.mission) && !actionableMissionRow(group, open)) continue;
      if (!memberContext(open, gender, platform, type, query)) continue;
      if (passDecision(open, "미결정")) return true;
    }
    return false;
  }

  function groupHits(group, gender, platform, type, decision, query, useHeld) {
    if (decision === "미결정") return undecidedGroupHits(group, gender, platform, type, query, useHeld);
    var i;
    for (i = 0; i < group.members.length; i += 1) {
      var row = group.members[i];
      if (!memberContext(row, gender, platform, type, query)) continue;
      if (passDecision(row, decision) || (useHeld && heldOnTab(row.key, decision))) return true;
    }
    return false;
  }

  function newestFirst(left, right) {
    var a = left || "0000-00-00";
    var b = right || "0000-00-00";
    if (a === b) return 0;
    return a < b ? 1 : -1;
  }

  function todayIso() {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    } catch (error) {
      return "";
    }
  }

  function soonestFirst(left, right) {
    if (!left && !right) return 0;
    if (!left) return 1;
    if (!right) return -1;
    if (left === right) return 0;
    return left < right ? -1 : 1;
  }

  function groupCheckedStamp(group) {
    var best = "";
    group.members.forEach(function (row) {
      var list = state.appByKey[row.key] || [];
      list.forEach(function (app) {
        var stamp = facts.checkedStamp(app);
        if (stamp > best) best = stamp;
      });
    });
    return best;
  }

  function groupPlannedStamp(group, today) {
    var best = "";
    group.members.forEach(function (row) {
      var list = state.appByKey[row.key] || [];
      list.forEach(function (app) {
        var check = facts.reviewCheckDate(app, today);
        if (check.kind !== "예정" || !check.iso) return;
        if (!best || check.iso < best) best = check.iso;
      });
    });
    return best;
  }

  function plannedStamp(row, today) {
    var check = facts.reviewCheckDate(row, today);
    if (check.kind === "예정" && check.iso) return check.iso;
    return "";
  }

  function groupAppStamp(group, mode) {
    var today = todayIso();
    var best = "";
    group.members.forEach(function (row) {
      var list = state.appByKey[row.key] || [];
      list.forEach(function (app) {
        var stamp = mode === "picked" ? facts.selectedStamp(app) : facts.registeredStamp(app, today);
        if (stamp > best) best = stamp;
      });
    });
    return best;
  }

  function sortedGroups(groups) {
    var mode = document.getElementById("sortCampaign").value;
    return groups.slice().sort(function (a, b) {
      var title = String(a.title).localeCompare(String(b.title), "ko");
      if (mode === "title") return title;
      if (mode === "picked" || mode === "registered") return newestFirst(groupAppStamp(a, mode), groupAppStamp(b, mode)) || title;
      if (mode === "submitted") return newestFirst(groupCheckedStamp(a), groupCheckedStamp(b)) || title;
      if (mode === "planned") return soonestFirst(groupPlannedStamp(a, todayIso()), groupPlannedStamp(b, todayIso())) || title;
      if (mode === "collected") return newestFirst(a.collected, b.collected) || title;
      if (a.sortKey !== b.sortKey) return a.sortKey < b.sortKey ? -1 : 1;
      return title;
    });
  }

  function summaryStatus(group) {
    var labels = [];
    var seenLabel = {};
    group.members.forEach(function (row) {
      var label = decisionLabel(row["결정"]);
      if (seenLabel[label]) return;
      seenLabel[label] = true;
      labels.push(label);
    });
    return labels.join(" · ");
  }

  function recruitWord(value) {
    var text = String(value || "").trim();
    if (text === "상시" || text === "종료") return text;
    return "";
  }

  function deadlineText(group) {
    var label = monthDay(group.deadline) || "";
    if (!label && group.deadlineRaw && String(group.deadlineRaw).trim() && !group.deadline) {
      return "마감 " + String(group.deadlineRaw).trim();
    }
    if (!label) return group.deadlineNotice || "마감일 모름";
    return "마감 " + label + (group.dday ? " (" + group.dday + ")" : "");
  }

  function summaryText(group) {
    var parts = [summaryStatus(group)];
    var due = deadlineText(group);
    if (due) parts.push(due);
    if (group.type) parts.push(group.type);
    return parts.join(" · ");
  }

  function addLine(parent, label, value) {
    if (value == null || String(value).trim() === "") return;
    var line = el("p", "line");
    line.appendChild(el("strong", "", label + " "));
    line.appendChild(document.createTextNode(String(value)));
    parent.appendChild(line);
  }

  function addClamp(parent, label, value) {
    if (value == null || String(value).trim() === "") return;
    addLine(parent, label, value);
    var line = parent.lastChild;
    line.classList.add("clamp");
    if (String(value).length > 70) {
      var button = el("button", "more", "더 보기");
      button.type = "button";
      button.addEventListener("click", function () {
        var open = line.classList.toggle("clamp");
        button.textContent = open ? "더 보기" : "접기";
      });
      parent.appendChild(button);
    }
  }

  function photo(url) {
    if (!url) return null;
    var frame = el("div", "photo");
    var image = document.createElement("img");
    image.alt = "";
    image.decoding = "async";
    // 목록은 이미 페이지로 나눠 그린다. lazy는 스크롤에 건너뛴 사진을 요청하지 않은 채 남긴다.
    image.loading = "eager";
    image.referrerPolicy = "no-referrer";
    var retried = false;
    image.addEventListener("error", function () {
      if (!retried) {
        retried = true;
        image.referrerPolicy = "origin";
        image.src = url;
        return;
      }
      image.remove();
    });
    frame.appendChild(image);
    image.src = url;
    return frame;
  }

  function sourceLink(url) {
    if (!url) return null;
    var anchor = document.createElement("a");
    anchor.className = "source-link";
    anchor.href = url;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.referrerPolicy = "no-referrer";
    anchor.textContent = "원문보기";
    return anchor;
  }

  function addCharacterLine(parent, name, url) {
    if ((name == null || String(name).trim() === "") && !url) return;
    var line = el("p", "line with-source");
    line.appendChild(el("strong", "", "캐릭터 "));
    if (name != null && String(name).trim() !== "") line.appendChild(document.createTextNode(String(name)));
    var link = sourceLink(url);
    if (link) line.appendChild(link);
    parent.appendChild(line);
  }

  function campaignFields(row) {
    if (Object.prototype.hasOwnProperty.call(row, "신청조건")) return row;
    return campaignMap()[row.key] || row;
  }

  function addImportant(parent, className, title, value, chips) {
    var block = el("section", "block " + className);
    block.appendChild(el("h4", "", title));
    if (chips.length) {
      var row = el("div", "facts");
      chips.forEach(function (chip) { row.appendChild(el("span", "fact", chip)); });
      block.appendChild(row);
    }
    if (!value) return parent.appendChild(block);
    var text = el("p", "detail clamp");
    text.textContent = value;
    block.appendChild(text);
    if (value.length > 120) {
      var button = el("button", "more", "더 보기");
      button.type = "button";
      button.addEventListener("click", function () {
        var closed = text.classList.toggle("clamp");
        button.textContent = closed ? "더 보기" : "접기";
      });
      block.appendChild(button);
    }
    parent.appendChild(block);
  }

  function addMemo(parent, memo) {
    var line = el("p", "memo clamp");
    line.appendChild(el("strong", "", "메모 "));
    line.appendChild(document.createTextNode(memo));
    parent.appendChild(line);
    if (memo.length > 80) {
      var button = el("button", "more", "더 보기");
      button.type = "button";
      button.addEventListener("click", function () {
        var closed = line.classList.toggle("clamp");
        button.textContent = closed ? "더 보기" : "접기";
      });
      parent.appendChild(button);
    }
  }

  function factChips(view) {
    var chips = facts.guideChips(view.blob);
    var seen = {};
    chips.forEach(function (chip) { seen[chip] = true; });
    (view.memos || []).forEach(function (memo) {
      facts.memoFactChips(memo).forEach(function (chip) {
        if (seen[chip]) return;
        seen[chip] = true;
        chips.push(chip);
      });
    });
    return chips;
  }

  function addGuideView(parent, view) {
    var chips = factChips(view);
    var guideText = view.guide || "";
    if (!guideText && !chips.length) guideText = "가이드 미수집";
    if (view.offer) addImportant(parent, "offer", "제공", view.offer, []);
    addImportant(parent, "guide", "작성 가이드", guideText, chips);
    view.memos.forEach(function (memo) { addMemo(parent, memo); });
  }

  function addOfferAndGuide(parent, row) {
    var fieldsRow = campaignFields(row);
    var raw = String(fieldsRow["신청조건"] || "").trim();
    var kind = facts.classifyCondition(raw);
    var guide = kind === "guide" || kind === "none" ? raw : "";
    var memos = kind === "memo" && raw ? [raw] : [];
    var offer = fieldsRow["제공내용"] || "";
    var title = fieldsRow["제목"] || row["제목"] || "";
    var written = kindNode(facts.writingKind(fieldsRow.reviewMission));
    if (written) parent.appendChild(written);
    addGuideView(parent, {
      offer: offer,
      guide: guide,
      memos: memos,
      blob: [title, offer, kind === "guide" ? guide : ""].join("\n")
    });
  }

  function kindNode(label) {
    if (!label) return null;
    var tone = "both";
    if (label === "작성 유형 미확인" || label === "작성 유형 상충") tone = "unknown";
    else if (label.indexOf("블로그") === -1) tone = "buy";
    else if (label.indexOf("구매평") === -1) tone = "blog";
    var line = el("p", "kind");
    line.appendChild(el("strong", "", "작성"));
    line.appendChild(el("span", "kind-value is-" + tone, label));
    return line;
  }

  function actionableMissionRow(group, row) {
    return facts.missionAllowsCharacter(group.mission, row["캐릭터"], genderOf(row["캐릭터"]));
  }

  function genderBuckets(group, eligibleOnly) {
    var buckets = { "남": [], "여": [] };
    var unknown = [];
    group.members.forEach(function (row) {
      var gender = genderOf(row["캐릭터"]);
      if (gender !== "남" && gender !== "여") {
        unknown.push(row);
        return;
      }
      if (!eligibleOnly || actionableMissionRow(group, row)) buckets[gender].push(row);
    });
    var list = [];
    ["남", "여"].forEach(function (gender) {
      if (buckets[gender].length) list.push({ gender: gender, rows: buckets[gender] });
    });
    return { list: list, unknown: unknown };
  }

  function genderedRows(groupId, gender) {
    var group = groupsById[groupId];
    var rows = [];
    var seen = {};
    if (!group) return rows;
    group.members.forEach(function (row) {
      if (row["중복"] || !actionableMissionRow(group, row) || genderOf(row["캐릭터"]) !== gender || seen[row.key]) return;
      seen[row.key] = true;
      rows.push(row);
    });
    return rows;
  }

  function runGenderWrites(groupId, gender, keys, decision) {
    if (!keys.length) return;
    var pending = keys.slice();
    var saved = [];
    var total = keys.length;
    pending.forEach(function (key) { batch[key] = true; });
    function step() {
      if (!pending.length) {
        var anchor = saved[saved.length - 1];
        if (anchor) settleCard(anchor);
        return;
      }
      var key = pending.shift();
      sendDecision(key, decision, function (ok, message) {
        delete batch[key];
        if (!ok) {
          pending.forEach(function (left) { delete batch[left]; });
          settleCard(saved.length ? saved[saved.length - 1] : key);
          if (saved.length) say(gender + " " + total + "건 중 " + saved.length + "건만 저장됐습니다. 나머지는 저장하지 못했습니다.");
          else if (message) say(message);
          return;
        }
        saved.push(key);
        step();
      });
    }
    step();
  }

  function genderMark(bucket) {
    var actionable = [];
    bucket.rows.forEach(function (row) {
      if (!row["중복"]) actionable.push(row);
    });
    var tone = bucket.gender === "남" ? " is-male" : " is-female";
    var node = el("span", "pick" + tone);
    if (!actionable.length) {
      node.classList.add("is-dup");
      node.title = "같은 key가 여러 행이라 여기서는 결정하지 않습니다.";
      node.appendChild(document.createTextNode(bucket.gender));
      return node;
    }
    var accepted = false;
    var rejected = false;
    var onlyRejected = true;
    actionable.forEach(function (row) {
      if (row["결정"] === "수락") accepted = true;
      if (row["결정"] === "거절") rejected = true;
      if (row["결정"] !== "거절") onlyRejected = false;
    });
    if (accepted) {
      node.classList.add("is-on");
      node.appendChild(el("span", "pick-mark", "✓"));
    } else if (onlyRejected && rejected) node.classList.add("is-no");
    node.appendChild(document.createTextNode(bucket.gender));
    if (accepted && rejected) node.appendChild(el("span", "pick-part", "일부"));
    return node;
  }

  function rowDecisions(groupId, gender) {
    var accepted = [];
    var empty = [];
    var rejected = [];
    genderedRows(groupId, gender).forEach(function (row) {
      if (row["결정"] === "수락") accepted.push(row.key);
      else if (row["결정"] === "거절") rejected.push(row.key);
      else if (row["결정"] === "") empty.push(row.key);
    });
    return { accepted: accepted, empty: empty, rejected: rejected };
  }

  function genderButton(group, gender, kind) {
    var choices = rowDecisions(group.id, gender);
    var spinning = genderSaving(group, gender);
    var cancel = kind === "accept" ? choices.accepted.length > 0 && choices.empty.length === 0 : choices.rejected.length > 0 && choices.empty.length === 0 && choices.accepted.length === 0;
    var action = kind === "accept" ? (cancel ? "수락 취소" : "수락") : (cancel ? "거절 취소" : "거절");
    var tone = gender === "남" ? " is-male" : " is-female";
    var side = facts.purchaseMission(group.mission) ? "강도윤" : gender;
    var label = kind === "accept" ? side + " " + action : action;
    var button = el("button", "btn " + (kind === "accept" ? "accept" : "reject") + tone + (cancel ? " is-on" : kind === "accept" ? " btn-primary" : ""), label);
    button.type = "button";
    button.setAttribute("data-gender", gender);
    button.setAttribute("data-choice", kind);
    button.setAttribute("aria-pressed", cancel ? "true" : "false");
    button.setAttribute("aria-label", label);
    if (spinning) {
      button.disabled = true;
      button.classList.add("is-loading");
      button.setAttribute("aria-busy", "true");
    }
    button.addEventListener("click", function () {
      if (button.disabled || genderSaving(group, gender)) return;
      var live = rowDecisions(group.id, gender);
      var targets = [];
      var next = kind === "accept" ? "수락" : "거절";
      if (kind === "accept") {
        if (live.empty.length) targets = live.empty.slice();
        else if (live.accepted.length) {
          targets = live.accepted.slice();
          next = "";
        } else if (live.rejected.length && window.confirm("거절했던 건이에요. 수락할까요?")) {
          targets = live.rejected.slice();
        }
      } else if (live.empty.length) {
        targets = live.empty.slice();
      } else if (live.rejected.length && !live.accepted.length) {
        targets = live.rejected.slice();
        next = "";
      } else if (live.accepted.length && window.confirm("수락했던 건이에요. 거절할까요?")) {
        targets = live.accepted.slice();
      }
      if (!targets.length) return;
      lockGender(group.id, gender);
      runGenderWrites(group.id, gender, targets, next);
    });
    return button;
  }

  function genderControl(group, gender) {
    if (!genderedRows(group.id, gender).length) {
      return el("p", "note", gender + " · 같은 key가 여러 행이라 여기서는 결정하지 않습니다.");
    }
    var pair = el("div", "decision-pair");
    pair.appendChild(genderButton(group, gender, "accept"));
    pair.appendChild(genderButton(group, gender, "reject"));
    return pair;
  }

  function summaryRow(group) {
    var row = el("div", "summary-row");
    row.appendChild(el("p", "summary", summaryText(group)));
    var picks = el("div", "picks");
    genderBuckets(group, true).list.forEach(function (bucket) {
      picks.appendChild(genderMark(bucket));
    });
    var link = sourceLink(group.link);
    if (link) picks.appendChild(link);
    row.appendChild(picks);
    return row;
  }

  function pairRows(group) {
    var rows = [];
    if (!group) return rows;
    ["남", "여"].forEach(function (gender) {
      genderedRows(group.id, gender).forEach(function (row) {
        rows.push({
          key: row.key,
          gender: gender,
          decision: row["결정"],
          duplicate: false
        });
      });
    });
    return rows;
  }

  function pairKeyList(group) {
    if (!group || group.mission !== "blog" || typeof facts.pairKeys !== "function") return [];
    var rows = pairRows(group);
    var open = facts.pairKeys(rows, false);
    if (open.length) return open;
    if (typeof facts.pairSameKeys !== "function") return [];
    var same = facts.pairSameKeys(rows, false);
    if (same.length < 2) return [];
    var i;
    for (i = 0; i < same.length; i += 1) {
      if (!pairSession[same[i]]) return [];
    }
    return same;
  }

  function pairUniform(group, keys) {
    var wanted = {};
    keys.forEach(function (key) { wanted[key] = true; });
    var found = null;
    pairRows(group).forEach(function (row) {
      if (!wanted[row.key]) return;
      var decision = String(row.decision || "").replace(/^\s+|\s+$/g, "");
      if (found === null) found = decision;
      if (decision !== found) found = "";
    });
    return found || "";
  }

  function pairButton(group, decision) {
    var accept = decision === "수락";
    var cancel = pairUniform(group, pairKeyList(group)) === decision;
    var label = accept ? (cancel ? "둘 다 수락 취소" : "둘 다 수락") : (cancel ? "둘 다 거절 취소" : "둘 다 거절");
    var button = el("button", "btn pair " + (accept ? "pair-accept" : "pair-reject") + (cancel ? " is-on" : ""), label);
    var spinning = !!pairHold[group.id];
    var locked = spinning || cardSaving(group);
    button.type = "button";
    button.setAttribute("data-choice", accept ? "pair-accept" : "pair-reject");
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", cancel ? "true" : "false");
    if (locked) button.disabled = true;
    if (spinning) {
      button.classList.add("is-loading");
      button.setAttribute("aria-busy", "true");
    }
    button.addEventListener("click", function () {
      if (button.disabled || cardSaving(group)) return;
      var live = pairKeyList(group);
      if (live.length < 2) return;
      var current = pairUniform(group, live);
      var next = current === decision ? "" : decision;
      if (next === "수락" && current === "거절" && !window.confirm("거절했던 건이에요. 수락할까요?")) return;
      if (next === "거절" && current === "수락" && !window.confirm("수락했던 건이에요. 거절할까요?")) return;
      if (typeof facts.claimPair !== "function" || !facts.claimPair(live, busy)) return;
      sendPair(group.id, live, next);
    });
    return button;
  }

  function pairControl(group) {
    var keys = pairKeyList(group);
    if (keys.length < 2) return null;
    var pair = el("div", "decision-pair");
    pair.appendChild(pairButton(group, "수락"));
    pair.appendChild(pairButton(group, "거절"));
    return pair;
  }

  function legacyDecisionCancel(group, row) {
    var decision = row["결정"];
    if (actionableMissionRow(group, row) || row["중복"] || !row.key || (decision !== "수락" && decision !== "거절")) return null;
    var label = row["캐릭터"] + " 기존 " + decision + " 취소";
    var button = el("button", "btn reject", label);
    button.type = "button";
    button.setAttribute("data-choice", "legacy-cancel");
    if (cardSaving(group)) button.disabled = true;
    button.addEventListener("click", function () {
      if (button.disabled || cardSaving(group)) return;
      if (!window.confirm(label + "만 초기화할까요?")) return;
      lockCard(group.id);
      sendDecision(row.key, "", function () { settleCard(row.key); });
    });
    return button;
  }

  function decisionDock(group) {
    var dock = el("div", "decision-dock");
    var both = pairControl(group);
    if (both) dock.appendChild(both);
    var grouped = genderBuckets(group, true);
    grouped.list.forEach(function (bucket) {
      dock.appendChild(genderControl(group, bucket.gender));
    });
    if (facts.purchaseMission(group.mission) && !grouped.list.length) {
      dock.appendChild(el("p", "note", "구매평 필수 · 강도윤 후보 등록 필요"));
    } else if (group.mission !== "blog" && !facts.purchaseMission(group.mission)) {
      dock.appendChild(el("p", "note", "공식 작성 유형 확인 전 수락 보류"));
    }
    // Old, ineligible decisions remain visible and can only be deliberately
    // cancelled by their exact key; they never become new eligibility.
    group.members.forEach(function (row) {
      var button = legacyDecisionCancel(group, row);
      if (button) dock.appendChild(button);
    });
    var seenUnknown = {};
    grouped.unknown.forEach(function (row) {
      var name = String(row["캐릭터"] || "").trim() || "(없음)";
      if (seenUnknown[name]) return;
      seenUnknown[name] = true;
      dock.appendChild(el("p", "note", name + " · 성별을 알 수 없어 여기서는 결정하지 않습니다."));
    });
    return dock;
  }

  function quotedAccountSource(group) {
    if (!group) return null;
    if (Object.prototype.hasOwnProperty.call(group, "expectedAccounts")) {
      return { expectedAccounts: group.expectedAccounts };
    }
    var count = typeof facts.quotedFromMap === "function"
      ? facts.quotedFromMap(state.expectedByGroup, group.platform, group.postingId)
      : null;
    if (count === null) return {};
    return { expectedAccounts: count };
  }

  function accountBlock(group) {
    if (typeof facts.quotedExpectedLine !== "function") return null;
    var line = facts.quotedExpectedLine(quotedAccountSource(group));
    if (!line) return null;
    var box = el("div", "account-lines");
    box.appendChild(el("p", "account-line", line));
    return box;
  }

  function paintAccount(card, group) {
    var next = accountBlock(group);
    var lines = card.querySelector(".account-lines");
    if (!next) {
      if (lines) lines.remove();
      return;
    }
    if (lines) lines.parentNode.replaceChild(next, lines);
    else {
      var status = card.querySelector(".status-lines");
      if (status) status.parentNode.insertBefore(next, status);
      else card.querySelector(".card-body").appendChild(next);
    }
  }

  function statusBlock(group) {
    var box = el("div", "status-lines");
    var grouped = genderBuckets(group);
    if (!grouped.list.length) {
      box.appendChild(el("p", "status-line is-blank", "상태"));
      return box;
    }
    grouped.list.forEach(function (bucket) {
      var tone = bucket.gender === "남" ? " is-male" : " is-female";
      var texts = [];
      var seen = {};
      bucket.rows.forEach(function (row) {
        if (row["중복"] || row["결정"] !== "수락") return;
        var text = memberStatusText(row);
        if (seen[text]) return;
        seen[text] = true;
        texts.push(text);
      });
      if (!texts.length) {
        box.appendChild(el("p", "status-line is-blank" + tone, "상태"));
        return;
      }
      texts.forEach(function (text) {
        box.appendChild(el("p", "status-line" + tone, bucket.gender + " · " + text));
      });
    });
    return box;
  }

  function platformLogoSrc(name) {
    var text = String(name || "").replace(/\s+/g, "").toLowerCase();
    var list = [
      ["리뷰플레이스", "reviewplace.png"],
      ["리뷰노트", "reviewnote.png"],
      ["리뷰웨이브", "reviewwave.png"],
      ["리얼리뷰", "realreview.png"],
      ["택배의여왕", "tqueens.png"],
      ["디너의여왕", "dinnerqueen.png"],
      ["파블로", "pavlovu.png"],
      ["서울오빠", "seoulouba.ico"],
      ["포블로그", "4blog.jpg"],
      ["4blog", "4blog.jpg"],
      ["체험인", "cheheomin.png"],
      ["스타일씨", "stylec.png"],
      ["링블", "ringble.png"],
      ["레뷰", "revu.png"],
      ["revu", "revu.png"],
      ["티블", "tble.png"],
      ["tble", "tble.png"],
      ["미블", "mrblog.jpg"]
    ];
    var i;
    for (i = 0; i < list.length; i += 1) {
      if (text.indexOf(list[i][0].toLowerCase()) !== -1) return "img/platforms/" + list[i][1];
    }
    return "";
  }

  function addTitle(parent, platform, title) {
    var head = el("div", "title-row");
    var mark = el("span", "logo");
    var src = platformLogoSrc(platform);
    if (src) {
      var image = document.createElement("img");
      image.alt = "";
      image.src = src;
      image.addEventListener("error", function () {
        image.remove();
        mark.textContent = String(platform || "?").slice(0, 1);
      });
      mark.appendChild(image);
    } else {
      mark.textContent = String(platform || "?").slice(0, 1);
    }
    head.appendChild(mark);
    var copy = el("div", "title-copy");
    if (platform) copy.appendChild(el("p", "platform-name", platform));
    copy.appendChild(el("h3", "", title || "(제목 없음)"));
    head.appendChild(copy);
    parent.appendChild(head);
  }

  function announceText(value) {
    var short = monthDay(value);
    return short || String(value || "");
  }

  function campaignCard(group) {
    var card = el("article", "card");
    card.setAttribute("data-group", group.id);
    if (group.dup) card.classList.add("is-dup");
    if (group.open && group.past) card.classList.add("is-late");
    var shot = photo(group.photo);
    if (shot) card.appendChild(shot);
    var body = el("div", "card-body");
    body.appendChild(summaryRow(group));
    var written = kindNode(group.kind);
    if (written) body.appendChild(written);
    addTitle(body, group.platform, group.title);
    body.appendChild(decisionDock(group));
    addGuideView(body, {
      offer: group.offer,
      guide: group.guide,
      memos: group.memos,
      blob: group.blob
    });
    if (group.announce) addLine(body, "발표일", announceText(group.announce));
    var accounts = accountBlock(group);
    if (accounts) body.appendChild(accounts);
    body.appendChild(statusBlock(group));
    card.appendChild(body);
    return card;
  }

  function reviewHeadLine(row) {
    var check = facts.reviewCheckDate(row, todayIso());
    var submitted = monthDay(row["상태확인일"]);
    var parts = ["검수중"];
    if (submitted) parts.push("제출 " + submitted);
    if (check.kind === "예정" && check.iso) parts.push("승인 예정 " + monthDay(check.iso));
    return parts.join(" · ");
  }

  function applicationCard(row) {
    var card = el("article", "card");
    if (row["캠페인없음"] || row["중복"]) card.classList.add("is-dup");
    var shot = photo(row["대표사진"]);
    if (shot) card.appendChild(shot);
    var body = el("div", "card-body");
    var reviewing = String(row["상태"] || "").replace(/\s+/g, "") === "검수중";
    var badges = el("div", "meta");
    if (row["상태"]) {
      var evidence = payoutEvidence(row);
      var view = facts.doneView(row, evidence.offer, evidence.note);
      var payoutText = facts.doneViewLabel(row, evidence.offer, evidence.note);
      var tone = view === "체험" ? "badge is-exp" : badgeClass(row["상태"]);
      badges.appendChild(el("span", tone, payoutText || row["상태"]));
    }
    if (!reviewing && row["리뷰디데이"]) badges.appendChild(el("span", "badge", "리뷰 " + row["리뷰디데이"]));
    if (badges.childNodes.length) body.appendChild(badges);
    addTitle(body, row["플랫폼"], row["제목"] || row.key);
    addOfferAndGuide(body, row);
    addCharacterLine(body, row["캐릭터"], row["링크"]);
    addLine(body, "신청일시", String(row["신청일시"] || "").trim() || "신청일 모름");
    if (reviewing) {
      var check = facts.reviewCheckDate(row, todayIso());
      addLine(body, "제출", monthDay(row["상태확인일"]) || row["상태확인일"] || "없음");
      if (check.kind === "예정" && check.iso) addLine(body, "승인 예정", monthDay(check.iso));
    } else {
      addLine(body, "상태확인일", row["상태확인일"]);
      if (row["리뷰마감일"]) addLine(body, "리뷰마감", monthDay(row["리뷰마감일"]) + (row["리뷰디데이"] ? " (" + row["리뷰디데이"] + ")" : ""));
      else addLine(body, "리뷰마감", row["리뷰마감"]);
    }
    addClamp(body, "메모", row["메모"]);
    if (row["캠페인없음"]) body.appendChild(el("p", "note", "원본 캠페인이 없습니다."));
    if (row["중복"]) body.appendChild(el("p", "note", "같은 key가 여러 행입니다."));
    card.appendChild(body);
    return card;
  }

  function ensureWatcher() {
    if (watcher || typeof IntersectionObserver !== "function") return;
    watcher = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var id = entry.target.getAttribute("data-list");
        watcher.unobserve(entry.target);
        appendPage(id);
      });
    }, { rootMargin: "240px 0px" });
  }

  function appendPage(id) {
    var box = document.getElementById(id);
    var queue = queues[id];
    var rows = queue.rows;
    if (!rows.length) {
      box.textContent = "";
      box.appendChild(el("p", "empty", queue.emptyText));
      return;
    }
    var start = shown[id];
    var end = typeof IntersectionObserver === "function" ? Math.min(rows.length, start + pageSize) : rows.length;
    if (start === 0) box.textContent = "";
    var i;
    for (i = start; i < end; i += 1) {
      try {
        box.appendChild(queue.builder(rows[i]));
      } catch (error) {
        box.appendChild(el("p", "empty", "이 카드를 표시하지 못했습니다."));
      }
    }
    shown[id] = end;
    var old = box.querySelector(".more-sentinel");
    if (old) old.remove();
    if (end < rows.length) {
      var sentinel = el("p", "more-sentinel", end + " / " + rows.length);
      sentinel.setAttribute("data-list", id);
      box.appendChild(sentinel);
      ensureWatcher();
      if (watcher) watcher.observe(sentinel);
    }
  }

  function skeletonCard() {
    var card = el("article", "card is-skeleton");
    card.setAttribute("aria-hidden", "true");
    var body = el("div", "card-body");
    var top = el("div", "sk-row");
    top.appendChild(el("div", "sk sk-line"));
    top.appendChild(el("div", "sk sk-chip"));
    body.appendChild(top);
    body.appendChild(el("div", "sk sk-title"));
    body.appendChild(el("div", "sk sk-block"));
    card.appendChild(body);
    return card;
  }

  function headingFor(tab) {
    if (tab === "선정") return "선정됨";
    if (tab === "검수중") return "검수중";
    if (tab === "리뷰완료") return "리뷰완료";
    if (tab === "신청전") return "신청 전";
    return "후보";
  }

  function paintTabLoading() {
    document.querySelectorAll("#decisionTabs .tab[data-decision]").forEach(function (tab) {
      var label = tab.getAttribute("data-label") || "";
      tab.textContent = label + " ";
      var spin = el("span", "tab-spin");
      spin.setAttribute("aria-hidden", "true");
      tab.appendChild(spin);
    });
    syncFilterToggle();
  }

  function showSkeletons() {
    ["candidates", "applications"].forEach(function (id) {
      var box = document.getElementById(id);
      if (!box) return;
      box.textContent = "";
      box.setAttribute("aria-busy", "true");
      var i;
      for (i = 0; i < 3; i += 1) box.appendChild(skeletonCard());
    });
    hidePayoutTabs();
    var heading = document.getElementById("candidateHeading");
    if (heading) heading.textContent = headingFor(decisionTab);
    var asof = document.getElementById("asof");
    if (asof) asof.textContent = "목록을 불러오는 중입니다.";
    paintTabLoading();
  }

  function showLoadError(message) {
    ["candidates", "applications"].forEach(function (id) {
      var box = document.getElementById(id);
      if (!box) return;
      box.removeAttribute("aria-busy");
      box.textContent = "";
    });
    hidePayoutTabs();
    var box = document.getElementById("candidates");
    if (box) box.appendChild(el("p", "empty", message));
    document.querySelectorAll("#decisionTabs .tab[data-decision]").forEach(function (tab) {
      tab.textContent = tab.getAttribute("data-label") || "";
    });
  }

  function showList(id, rows, builder, emptyText) {
    shown[id] = 0;
    queues[id] = { rows: rows, builder: builder, emptyText: emptyText };
    appendPage(id);
  }

  function linkedCollected(row, map) {
    var linked = map[row.key];
    if (linked && linked["수집일순"]) return linked["수집일순"];
    return String(row["신청일시"] || "").slice(0, 10);
  }

  function linkedDeadlineKey(row, map) {
    var linked = map[row.key];
    if (linked) return facts.deadlineSortKey(linked["모집마감일"] || "", !!linked["마감지남"]);
    return facts.deadlineSortKey(row["리뷰마감일"] || "", false);
  }

  function sortedApplications(rows, map) {
    var mode = document.getElementById("sortCampaign").value;
    var today = todayIso();
    var linked = map || {};
    return rows.slice().sort(function (a, b) {
      var title = String(a["제목"] || a.key).localeCompare(String(b["제목"] || b.key), "ko");
      if (mode === "title") return title;
      if (mode === "picked") return newestFirst(facts.selectedStamp(a), facts.selectedStamp(b)) || title;
      if (mode === "submitted") return newestFirst(facts.checkedStamp(a), facts.checkedStamp(b)) || title;
      if (mode === "planned") return soonestFirst(plannedStamp(a, today), plannedStamp(b, today)) || title;
      if (mode === "registered") return newestFirst(facts.registeredStamp(a, today), facts.registeredStamp(b, today)) || title;
      if (mode === "collected") return newestFirst(linkedCollected(a, linked), linkedCollected(b, linked)) || title;
      var ad = linkedDeadlineKey(a, linked);
      var bd = linkedDeadlineKey(b, linked);
      if (ad !== bd) return ad < bd ? -1 : 1;
      return title;
    });
  }

  function matchesApp(row, gender, platform, type, query, map) {
    if (gender && genderOf(row["캐릭터"]) !== gender) return false;
    if (platform && row["플랫폼"] !== platform) return false;
    if (type && resolvedType(row, map) !== type) return false;
    return queryMatch(row, query);
  }

  function matchedApplications(gender, platform, type, query, map) {
    return state.applications.filter(function (row) {
      return matchesApp(row, gender, platform, type, query, map);
    });
  }

  function hidePayoutTabs() {
    var box = document.getElementById("payoutTabs");
    if (box) box.hidden = true;
    var total = document.getElementById("payoutTotal");
    if (total) total.hidden = true;
  }

  function formatPoints(amount) {
    return String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "P";
  }

  function payoutEvidence(row, map) {
    var linked = (map && map[row.key]) || (campaignMap()[row.key] || {});
    return {
      offer: linked["제공내용"] || row["제공내용"] || "",
      note: [linked["유형"] || "", linked["신청조건"] || "", row["유형"] || "", row["메모"] || ""].join("\n")
    };
  }

  function doneViewOf(row, map) {
    var evidence = payoutEvidence(row, map);
    return facts.doneView(row, evidence.offer, evidence.note);
  }

  function paintPaidTotal(rows, map) {
    var node = document.getElementById("payoutTotal");
    if (!node) return;
    if (decisionTab !== "리뷰완료") {
      node.hidden = true;
      return;
    }
    var total = 0;
    var paid = 0;
    rows.forEach(function (row) {
      var evidence = payoutEvidence(row, map);
      if (facts.doneView(row, evidence.offer, evidence.note) !== "완료") return;
      var offer = evidence.offer;
      var amount = facts.pointAmount(offer);
      if (amount == null) return;
      paid += 1;
      total += amount;
    });
    node.hidden = false;
    node.textContent = paid ? "지급 완료 " + formatPoints(total) : "지급 완료 0P";
  }

  function syncPayoutTabs(rows, map) {
    var box = document.getElementById("payoutTabs");
    if (!box) return;
    var show = decisionTab === "리뷰완료";
    box.hidden = !show;
    if (!show) return;
    var waiting = 0;
    var paid = 0;
    var experience = 0;
    rows.forEach(function (row) {
      var view = doneViewOf(row, map);
      if (view === "대기") waiting += 1;
      else if (view === "완료") paid += 1;
      else if (view === "체험") experience += 1;
    });
    box.querySelectorAll(".tab[data-payout]").forEach(function (tab) {
      var kind = tab.getAttribute("data-payout") || "";
      var label = tab.getAttribute("data-label") || "";
      var total = rows.length;
      if (kind === "대기") total = waiting;
      if (kind === "완료") total = paid;
      if (kind === "체험") total = experience;
      var on = kind === payoutFilter;
      tab.classList.toggle("is-on", on);
      tab.setAttribute("aria-selected", on ? "true" : "false");
      tab.textContent = label + " " + total;
    });
  }

  function paintDecisionTabs(groups, character, platform, type, query, map, doneRows) {
    document.querySelectorAll("#decisionTabs .tab[data-decision]").forEach(function (tab) {
      var value = tab.getAttribute("data-decision");
      var label = tab.getAttribute("data-label") || value;
      var total;
      if (value === "리뷰완료") {
        total = doneRows.length;
      } else if (value === "선정" || value === "검수중") {
        total = count(state.applications, function (row) {
          if (!matchesApp(row, character, platform, type, query, map)) return false;
          return facts.listBucket(row) === value;
        });
      } else {
        total = count(groups, function (group) {
          return groupHits(group, character, platform, type, value, query, false);
        });
      }
      tab.textContent = label + " " + total;
    });
    syncFilterToggle();
  }

  function render() {
    if (!listReady) {
      showSkeletons();
      return;
    }
    ["candidates", "applications"].forEach(function (id) {
      var box = document.getElementById(id);
      if (box) box.removeAttribute("aria-busy");
    });
    indexApps();
    renderStats();
    if (watcher) watcher.disconnect();
    var gender = genderTab;
    var platform = document.getElementById("filterPlatform").value;
    var type = document.getElementById("filterType").value;
    var query = currentQuery();
    var map = campaignMap();
    var groups = buildGroups(state.campaigns);
    var doneRows = facts.uniqueDoneRows(matchedApplications(gender, platform, type, query, map));
    paintDecisionTabs(groups, gender, platform, type, query, map, doneRows);
    syncPayoutTabs(doneRows, map);
    paintPaidTotal(doneRows, map);
    var heading = document.getElementById("candidateHeading");
    if (decisionTab === "선정" || decisionTab === "검수중" || decisionTab === "리뷰완료") {
      heading.textContent = headingFor(decisionTab);
      var pickedRows = decisionTab === "리뷰완료" ? doneRows.filter(function (row) {
        if (!payoutFilter) return true;
        return doneViewOf(row, map) === payoutFilter;
      }) : state.applications.filter(function (row) {
        if (!matchesApp(row, gender, platform, type, query, map)) return false;
        return facts.listBucket(row) === decisionTab;
      });
      var picked = sortedApplications(pickedRows, map);
      var emptyPicked = "조건에 맞는 신청이 없습니다.";
      if (decisionTab === "선정") emptyPicked = "선정된 신청이 없습니다.";
      if (decisionTab === "검수중") emptyPicked = "검수중인 신청이 없습니다.";
      if (decisionTab === "리뷰완료" && !payoutFilter) emptyPicked = "리뷰를 마친 신청이 없습니다.";
      if (decisionTab === "리뷰완료" && payoutFilter === "대기") emptyPicked = "지급 대기인 신청이 없습니다.";
      if (decisionTab === "리뷰완료" && payoutFilter === "완료") emptyPicked = "지급이 완료된 신청이 없습니다.";
      if (decisionTab === "리뷰완료" && payoutFilter === "체험") emptyPicked = "체험이 완료된 신청이 없습니다.";
      showList("candidates", picked, applicationCard, emptyPicked);
    } else {
      heading.textContent = decisionTab === "신청전" ? "신청 전" : "후보";
      var visible = sortedGroups(groups.filter(function (group) {
        return groupHits(group, gender, platform, type, decisionTab, query, true);
      }));
      var emptyText = decisionTab === "신청전" ? "수락 후 아직 신청하지 않은 캠페인이 없습니다." : (state.campaigns.length ? "조건에 맞는 후보가 없습니다." : "아직 후보가 없습니다.");
      showList("candidates", visible, campaignCard, emptyText);
    }
    var status = document.getElementById("filterStatus").value;
    var apps = state.applications.filter(function (row) {
      if (appGenderTab && genderOf(row["캐릭터"]) !== appGenderTab) return false;
      if (status && row["상태"] !== status) return false;
      return queryMatch(row, query);
    });
    showList("applications", apps, applicationCard, "조건에 맞는 신청이 없습니다.");
    paintWarnings(state.warnings);
  }

  function load(refresh) {
    var button = document.getElementById("refresh");
    button.disabled = true;
    listReady = false;
    if (refresh) scrollToTop();
    showSkeletons();
    fetch("api/campaigns.php" + (refresh ? "?refresh=1" : ""), {
      credentials: "same-origin",
      headers: { "Accept": "application/json" },
      cache: "no-store"
    }).then(function (response) {
      if (response.status === 401) {
        window.location.href = "login.php";
        return null;
      }
      return response.json().then(function (data) {
        return { ok: response.ok, data: data };
      });
    }).then(function (result) {
      if (!result) return;
      if (!result.ok || !result.data || !result.data.ok) {
        var message = (result.data && result.data.error) || "목록을 불러오지 못했습니다.";
        say(message);
        listReady = true;
        showLoadError(message);
        return;
      }
      applyGenders(result.data.genders);
      state.campaigns = result.data.campaigns || [];
      state.applications = result.data.applications || [];
      state.expectedByGroup = result.data.expectedByGroup && typeof result.data.expectedByGroup === "object" ? result.data.expectedByGroup : {};
      state.warnings = (result.data.warnings || []).slice();
      state.fetchedAt = result.data.fetchedAt || "";
      noteUnknownGenders();
      listReady = true;
      fillPlatforms();
      fillTypes();
      restoreSelect("filterPlatform", "platform");
      restoreSelect("filterType", "type");
      render();
    }).catch(function () {
      document.getElementById("asof").textContent = "불러오지 못했습니다.";
      say("목록을 불러오지 못했습니다.");
      listReady = true;
      showLoadError("목록을 불러오지 못했습니다.");
    }).then(function () {
      button.disabled = false;
    });
  }

  function paintChrome() {
    var platform = document.getElementById("filterPlatform").value;
    var type = document.getElementById("filterType").value;
    renderStats();
    paintDecisionTabs(buildGroups(state.campaigns), genderTab, platform, type, currentQuery(), campaignMap());
  }

  function paintCard(card, group) {
    var summary = card.querySelector(".summary-row");
    if (summary) summary.parentNode.replaceChild(summaryRow(group), summary);
    var open = false;
    group.members.forEach(function (row) {
      if (row["결정"] === "") open = true;
    });
    card.classList.toggle("is-late", open && group.past);
    paintAccount(card, group);
    var lines = card.querySelector(".status-lines");
    var next = statusBlock(group);
    if (lines) lines.parentNode.replaceChild(next, lines);
    else card.querySelector(".card-body").appendChild(next);
    var dock = card.querySelector(".decision-dock");
    if (dock) dock.parentNode.replaceChild(decisionDock(group), dock);
    else card.querySelector(".card-body").appendChild(decisionDock(group));
  }

  function heldOnTab(key, decision) {
    var pin = held[key];
    if (!pin) return false;
    if (pin === true) return true;
    return pin === decision;
  }

  function releaseSessionHeld() {
    var next = {};
    Object.keys(held).forEach(function (key) {
      if (held[key] !== true) next[key] = held[key];
    });
    held = next;
  }

  function syncDecisionCard(key) {
    var row = null;
    state.campaigns.forEach(function (item) {
      if (item.key === key) row = item;
    });
    if (!row) return false;
    var group = groupsById[facts.groupId(row.key, row["캐릭터"])];
    if (!group) return false;
    finishGroup(group);
    var cards = document.querySelectorAll("#candidates .card");
    var seen = false;
    var i;
    for (i = 0; i < cards.length; i += 1) {
      if (cards[i].getAttribute("data-group") !== group.id) continue;
      paintCard(cards[i], group);
      seen = true;
    }
    return seen;
  }

  function cardButtons(groupId) {
    var cards = document.querySelectorAll("#candidates .card");
    var found = [];
    var i;
    var j;
    for (i = 0; i < cards.length; i += 1) {
      if (cards[i].getAttribute("data-group") !== groupId) continue;
      var buttons = cards[i].querySelectorAll(".decision-dock button");
      for (j = 0; j < buttons.length; j += 1) found.push(buttons[j]);
    }
    return found;
  }

  function cardKeys(group) {
    var keys = [];
    var seen = {};
    if (!group) return keys;
    group.members.forEach(function (row) {
      if (row["중복"] || !row.key || seen[row.key]) return;
      seen[row.key] = true;
      keys.push(row.key);
    });
    return keys;
  }

  function keysSaving(keys) {
    var i;
    for (i = 0; i < keys.length; i += 1) {
      if (batch[keys[i]] || busy[keys[i]]) return true;
    }
    return false;
  }

  function cardSaving(group) {
    return keysSaving(cardKeys(group));
  }

  function genderSaving(group, gender) {
    if (!group) return false;
    if (pairHold[group.id]) return true;
    var keys = [];
    genderedRows(group.id, gender).forEach(function (row) { keys.push(row.key); });
    return keysSaving(keys);
  }

  function lockButtons(buttons, loading) {
    buttons.forEach(function (button) {
      button.disabled = true;
      if (!loading) return;
      button.classList.add("is-loading");
      button.setAttribute("aria-busy", "true");
    });
  }

  function lockGender(groupId, gender) {
    var cards = document.querySelectorAll("#candidates .card");
    var i;
    var j;
    for (i = 0; i < cards.length; i += 1) {
      if (cards[i].getAttribute("data-group") !== groupId) continue;
      var buttons = cards[i].querySelectorAll(".decision-dock button");
      var own = [];
      var pairs = [];
      for (j = 0; j < buttons.length; j += 1) {
        if (buttons[j].classList.contains("pair")) pairs.push(buttons[j]);
        else if (buttons[j].getAttribute("data-gender") === gender) own.push(buttons[j]);
      }
      lockButtons(own, true);
      lockButtons(pairs, false);
    }
  }

  function lockCard(groupId) {
    lockButtons(cardButtons(groupId), true);
  }

  function listsBusy() {
    return Object.keys(busy).length > 0 || Object.keys(batch).length > 0;
  }

  function settleCard(key) {
    if (syncDecisionCard(key)) paintChrome();
    else if (!listsBusy()) render();
    else paintChrome();
    paintWarnings(state.warnings);
  }

  function snapshotDecisions(keys) {
    var wanted = {};
    var snap = [];
    keys.forEach(function (key) { wanted[key] = true; });
    function take(list) {
      list.forEach(function (row) {
        if (!wanted[row.key]) return;
        snap.push({ row: row, decision: row["결정"] });
      });
    }
    take(state.campaigns);
    take(state.applications);
    return snap;
  }

  function restoreDecisions(snap) {
    snap.forEach(function (item) {
      item.row["결정"] = item.decision;
    });
  }

  function writeDecisions(keys, decision) {
    facts.assignDecision(state.campaigns, keys, decision);
    facts.assignDecision(state.applications, keys, decision);
  }

  // 응답이 늦게 도착해도 그 요청의 키만 바꾸고, 다른 카드의 저장은 그대로 둔다.
  function beginFlight(keys) {
    flightSerial += 1;
    var token = flightSerial;
    keys.forEach(function (key) {
      busy[key] = true;
      keyFlight[key] = token;
    });
    return token;
  }

  function flightCurrent(keys, token) {
    var i;
    for (i = 0; i < keys.length; i += 1) {
      if (keyFlight[keys[i]] !== token) return false;
    }
    return keys.length > 0;
  }

  function endFlight(keys, token) {
    keys.forEach(function (key) {
      if (keyFlight[key] !== token) return;
      delete busy[key];
      delete batch[key];
      delete keyFlight[key];
    });
  }

  function groupIdForKey(key) {
    var row = null;
    state.campaigns.forEach(function (item) {
      if (item.key === key) row = item;
    });
    if (!row) return "";
    return facts.groupId(row.key, row["캐릭터"]);
  }

  function pairSaved(keys, decision, data) {
    if (!data || data.decision !== decision || !data.keys || data.keys.length !== keys.length) return false;
    var seen = {};
    data.keys.forEach(function (key) { seen[key] = true; });
    var i;
    for (i = 0; i < keys.length; i += 1) {
      if (!seen[keys[i]]) return false;
    }
    return true;
  }

  function postDecision(body) {
    return fetch("api/decision.php", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "X-CSRF-Token": csrf
      },
      body: JSON.stringify(body)
    }).then(function (response) {
      if (response.status === 401) {
        window.location.href = "login.php";
        return null;
      }
      return response.json().then(function (data) {
        return { ok: response.ok, status: response.status, data: data };
      });
    });
  }

  function rememberDecision(keys, decision) {
    keys.forEach(function (key) {
      pairSession[key] = true;
      held[key] = decision === "거절" ? decisionTab : true;
    });
  }

  function sendPair(groupId, keys, decision) {
    var i;
    if (typeof facts.claimPair !== "function" || !facts.claimPair(keys, busy)) return;
    for (i = 0; i < keys.length; i += 1) {
      if (batch[keys[i]]) return;
    }
    var snap = snapshotDecisions(keys);
    var token = beginFlight(keys);
    keys.forEach(function (key) { batch[key] = true; });
    pairHold[groupId] = true;
    lockCard(groupId);
    function finishPair() {
      if (pairHold[groupId]) delete pairHold[groupId];
      endFlight(keys, token);
      settleCard(keys[0]);
    }
    postDecision({ keys: keys, decision: decision }).then(function (result) {
      if (!result || !flightCurrent(keys, token)) return;
      if (result.status === 429) {
        restoreDecisions(snap);
        finishPair();
        noticeLimit(result.data && result.data.error);
        return;
      }
      if (!result.ok || !pairSaved(keys, decision, result.data)) {
        restoreDecisions(snap);
        finishPair();
        noticePairFailure();
        return;
      }
      writeDecisions(keys, decision);
      rememberDecision(keys, decision);
      finishPair();
    }).catch(function () {
      if (!flightCurrent(keys, token)) return;
      restoreDecisions(snap);
      finishPair();
      noticePairFailure();
    });
  }

  function sendDecision(key, decision, done) {
    var keys = [key];
    if (busy[key]) {
      if (done) done(false);
      return;
    }
    var snap = snapshotDecisions(keys);
    var token = beginFlight(keys);
    postDecision({ key: key, decision: decision }).then(function (result) {
      if (!result || !flightCurrent(keys, token)) return;
      if (!result.ok || !result.data || !result.data.ok) {
        restoreDecisions(snap);
        endFlight(keys, token);
        var message = (result.data && result.data.error) || "결정을 저장하지 못했습니다.";
        if (result.status === 429) {
          noticeLimit(result.data && result.data.error);
          message = "";
        }
        if (done) done(false, message);
        else {
          settleCard(key);
          if (message) say(message);
        }
        return;
      }
      writeDecisions(keys, decision);
      held[key] = decision === "거절" ? decisionTab : true;
      endFlight(keys, token);
      settleCard(key);
      if (done) done(true);
    }).catch(function () {
      if (!flightCurrent(keys, token)) return;
      restoreDecisions(snap);
      endFlight(keys, token);
      if (done) done(false, "결정을 저장하지 못했습니다.");
      else {
        settleCard(key);
        say("결정을 저장하지 못했습니다.");
      }
    });
  }

  fields.forEach(function (pair) {
    var node = document.getElementById(pair[0]);
    if (!node) return;
    node.addEventListener("change", function () {
      saveFilters();
      render();
    });
  });
  var sortCampaign = document.getElementById("sortCampaign");
  if (sortCampaign) {
    sortCampaign.addEventListener("change", function () {
      saveFilters();
      render();
    });
  }
  document.getElementById("filterQuery").addEventListener("input", function () {
    clearTimeout(queryTimer);
    queryTimer = setTimeout(function () {
      saveFilters();
      render();
    }, 120);
  });
  document.getElementById("showLate").addEventListener("change", function () {
    saveFilters();
    render();
  });
  document.getElementById("refresh").addEventListener("click", function () {
    held = {};
    pairSession = {};
    decisionNote = "";
    load(true);
  });
  document.getElementById("decisionTabs").addEventListener("click", function (event) {
    var tab = event.target.closest(".tab");
    if (!tab || !tab.hasAttribute("data-decision")) return;
    releaseSessionHeld();
    setDecisionTab(tab.getAttribute("data-decision"));
    applySortForTab(decisionTab);
    var more = document.getElementById("moreTabs");
    if (more && !more.contains(tab)) {
      more.hidden = true;
      var toggle = document.getElementById("moreTabsToggle");
      if (toggle) toggle.setAttribute("aria-expanded", "false");
    }
    saveFilters();
    render();
    scrollToTop();
  });
  document.getElementById("moreTabsToggle").addEventListener("click", function () {
    var more = document.getElementById("moreTabs");
    var open = more.hidden;
    more.hidden = !open;
    this.setAttribute("aria-expanded", open ? "true" : "false");
  });
  function bindGenderTabs(id, apply) {
    var root = document.getElementById(id);
    if (!root) return;
    root.addEventListener("click", function (event) {
      var tab = event.target.closest(".tab");
      if (!tab || !root.contains(tab)) return;
      var value = tab.getAttribute("data-gender") || "";
      if (value !== "" && value !== "남" && value !== "여") return;
      apply(value);
      paintGenderTabs();
      saveFilters();
      render();
      scrollToTop();
    });
  }
  bindGenderTabs("genderTabs", function (value) { genderTab = value; });
  bindGenderTabs("appGenderTabs", function (value) { appGenderTab = value; });
  var payoutTabs = document.getElementById("payoutTabs");
  if (payoutTabs) {
    payoutTabs.addEventListener("click", function (event) {
      var tab = event.target.closest(".tab");
      if (!tab || !payoutTabs.contains(tab)) return;
      var value = tab.getAttribute("data-payout") || "";
      if (value !== "" && value !== "대기" && value !== "완료" && value !== "체험") return;
      payoutFilter = value;
      saveFilters();
      render();
      scrollToTop();
    });
  }
  loadFilters();
  load(false);
})();
