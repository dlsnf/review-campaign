(function () {
  "use strict";

  var csrfNode = document.querySelector('meta[name="csrf-token"]');
  var csrf = csrfNode ? csrfNode.getAttribute("content") : "";
  var state = { campaigns: [], applications: [], warnings: [], fetchedAt: "" };
  var busy = {};
  var held = {};
  var decisionTab = "미결정";
  var pageSize = 18;
  var shown = { candidates: 0, applications: 0 };
  var queues = {
    candidates: { rows: [], builder: null, emptyText: "" },
    applications: { rows: [], builder: null, emptyText: "" }
  };
  var watcher = null;

  var fields = [
    ["filterCharacter", "character"],
    ["filterPlatform", "platform"],
    ["filterType", "type"],
    ["sortCampaign", "sort"],
    ["filterAppCharacter", "appCharacter"],
    ["filterStatus", "status"]
  ];

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function say(message) {
    var banner = document.getElementById("banner");
    if (!message) {
      banner.hidden = true;
      banner.textContent = "";
      return;
    }
    banner.hidden = false;
    banner.textContent = message;
  }

  function decisionLabel(value) {
    if (value === "수락" || value === "거절") return value;
    return "미결정";
  }

  function badgeClass(value) {
    if (value === "수락" || value === "승인") return "badge is-ok";
    if (value === "거절" || value === "반려" || value === "실패") return "badge is-no";
    return "badge is-wait";
  }

  function loadFilters() {
    var saved = {};
    try { saved = JSON.parse(sessionStorage.getItem("review-filters") || "{}"); } catch (error) { saved = {}; }
    fields.forEach(function (pair) {
      var node = document.getElementById(pair[0]);
      if (node && typeof saved[pair[1]] === "string") node.value = saved[pair[1]];
    });
    if (saved.decision === "수락" || saved.decision === "거절" || saved.decision === "전체" || saved.decision === "선정" || saved.decision === "리뷰완료") {
      decisionTab = saved.decision;
    }
    setDecisionTab(decisionTab);
  }

  function saveFilters() {
    var saved = {};
    fields.forEach(function (pair) {
      var node = document.getElementById(pair[0]);
      saved[pair[1]] = node ? node.value : "";
    });
    saved.decision = decisionTab;
    sessionStorage.setItem("review-filters", JSON.stringify(saved));
  }

  function setDecisionTab(value) {
    decisionTab = value;
    document.querySelectorAll("#decisionTabs .tab").forEach(function (tab) {
      var on = tab.getAttribute("data-decision") === value;
      tab.classList.toggle("is-on", on);
      tab.setAttribute("aria-selected", on ? "true" : "false");
    });
  }

  function undecidedOpen(row) {
    return row["결정"] === "" && !row["마감지남"];
  }

  function isReviewDone(row) {
    if (row["상태"] === "리뷰완료") return true;
    var memo = String(row["메모"] || "");
    return memo.indexOf("리뷰완료") !== -1 || memo.indexOf("리뷰 완료") !== -1 || memo.indexOf("등록완료") !== -1 || memo.indexOf("등록 완료") !== -1 || memo.indexOf("발행완료") !== -1;
  }

  function isSelected(row) {
    return row["상태"] === "승인" && !isReviewDone(row);
  }

  function campaignMap() {
    var map = {};
    state.campaigns.forEach(function (row) {
      if (!map[row.key]) map[row.key] = row;
    });
    return map;
  }

  function appType(row, map) {
    if (row["유형"]) return row["유형"];
    var linked = map[row.key];
    return linked ? linked["유형"] : "";
  }

  function matchesApp(row, character, platform, type, map) {
    if (character && row["캐릭터"] !== character) return false;
    if (platform && row["플랫폼"] !== platform) return false;
    if (type && appType(row, map) !== type) return false;
    return true;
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

  function count(list, test) {
    var total = 0;
    list.forEach(function (row) { if (test(row)) total += 1; });
    return total;
  }

  function metric(label, value, warn) {
    var node = el("div", warn && value > 0 ? "metric is-warn" : "metric");
    node.appendChild(el("b", "", String(value)));
    node.appendChild(el("span", "", label));
    return node;
  }

  function renderStats() {
    var box = document.getElementById("metrics");
    box.textContent = "";
    var campaigns = state.campaigns;
    var apps = state.applications;
    [
      ["후보", campaigns.length, false],
      ["미결정", count(campaigns, function (row) { return undecidedOpen(row); }), false],
      ["수락", count(campaigns, function (row) { return row["결정"] === "수락"; }), false],
      ["거절", count(campaigns, function (row) { return row["결정"] === "거절"; }), false],
      ["3일 이내", count(campaigns, function (row) { return row["결정"] === "" && row["임박"]; }), true],
      ["대기", count(apps, function (row) { return row["상태"] === "대기"; }), false],
      ["승인", count(apps, function (row) { return row["상태"] === "승인"; }), false],
      ["반려", count(apps, function (row) { return row["상태"] === "반려"; }), false],
      ["마감", count(apps, function (row) { return row["상태"] === "마감"; }), false],
      ["실패", count(apps, function (row) { return row["상태"] === "실패"; }), false]
    ].forEach(function (item) {
      box.appendChild(metric(item[0], item[1], item[2]));
    });
    var names = ["나누리", "강도윤", "이다영", "스텔라", "지니박", "공용"];
    document.getElementById("characterLine").textContent = "미결정 · " + names.map(function (name) {
      return name + " " + count(campaigns, function (row) {
        return row["캐릭터"] === name && undecidedOpen(row);
      });
    }).join(" · ");
    var when = state.fetchedAt ? "기준 시각 " + state.fetchedAt : "";
    document.getElementById("asof").textContent = when;
  }

  function passFilters(row, character, platform, type) {
    if (character && row["캐릭터"] !== character) return false;
    if (platform && row["플랫폼"] !== platform) return false;
    if (type && row["유형"] !== type) return false;
    return true;
  }

  function passDecision(row, decision) {
    if (decision === "미결정") return undecidedOpen(row);
    if (decision === "수락" || decision === "거절") return row["결정"] === decision;
    return true;
  }

  function matches(row, character, platform, type, decision) {
    return passFilters(row, character, platform, type) && passDecision(row, decision);
  }

  function shownCampaign(row, character, platform, type, decision) {
    if (!passFilters(row, character, platform, type)) return false;
    if (held[row.key]) return true;
    return passDecision(row, decision);
  }

  function sortedCampaigns(rows) {
    var mode = document.getElementById("sortCampaign").value;
    return rows.slice().sort(function (a, b) {
      if (mode === "title") return String(a["제목"]).localeCompare(String(b["제목"]), "ko");
      if (mode === "collected") {
        var ac = a["수집일순"] || "0000-00-00";
        var bc = b["수집일순"] || "0000-00-00";
        if (ac !== bc) return ac < bc ? 1 : -1;
      } else {
        var ad = a["모집마감일"] || "9999-99-99";
        var bd = b["모집마감일"] || "9999-99-99";
        if (ad !== bd) return ad < bd ? -1 : 1;
      }
      return String(a["제목"]).localeCompare(String(b["제목"]), "ko");
    });
  }

  function addLine(parent, label, value) {
    var line = el("p", "line");
    line.appendChild(el("strong", "", label + " "));
    line.appendChild(document.createTextNode(value || "없음"));
    parent.appendChild(line);
  }

  function addClamp(parent, label, value) {
    addLine(parent, label, value || "없음");
    var line = parent.lastChild;
    line.classList.add("clamp");
    if ((value || "").length > 70) {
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
    var frame = el("div", "photo");
    if (!url) return frame;
    var image = document.createElement("img");
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("error", function () {
      image.remove();
    });
    image.src = url;
    frame.appendChild(image);
    return frame;
  }

  function linkLine(parent, url) {
    if (!url) return;
    var anchor = document.createElement("a");
    anchor.href = url;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.referrerPolicy = "no-referrer";
    anchor.textContent = "원문 보기";
    var line = el("p", "line");
    line.appendChild(anchor);
    parent.appendChild(line);
  }

  function reviewGuide(row) {
    var source = row;
    if (!Object.prototype.hasOwnProperty.call(row, "신청조건")) {
      var linked = campaignMap()[row.key];
      if (linked) source = linked;
    }
    var platform = source["플랫폼"] || row["플랫폼"] || "플랫폼 없음";
    var blob = [source["제목"], source["제공내용"], source["신청조건"], source["유형"], row["메모"]].join("\n");
    var buy = /구매평|구매형|스토어리뷰|스토어\s*리뷰|페이백/.test(blob);
    var blog = /블로그/.test(blob);
    if (buy && blog) return platform + " · 블로그와 구매형";
    if (buy) return platform + " · 구매형";
    if (blog) return platform + " · 블로그";
    return platform + " · 구매형·블로그 구분 없음";
  }

  function addGuide(parent, row) {
    var line = el("p", "line guide");
    line.appendChild(el("strong", "", "채널 "));
    line.appendChild(document.createTextNode(reviewGuide(row)));
    parent.appendChild(line);
  }

  function campaignFields(row) {
    if (Object.prototype.hasOwnProperty.call(row, "신청조건")) return row;
    return campaignMap()[row.key] || row;
  }

  function photoFact(text) {
    var found = text.match(/사진\s*(\d[\d,]*)\s*(장|개|컷)(\s*이상)?/);
    if (found) return "사진 " + found[1] + found[2] + (found[3] ? " 이상" : "");
    if (/사진[^\n]{0,16}없음/.test(text)) return "사진 수 없음";
    return "";
  }

  function videoFact(text) {
    if (/동영상\s*(?:금지|불가)|영상\s*(?:금지|불가)|동영상\s*칩\s*없음/.test(text)) return "동영상 없음";
    if (/동영상[^\n]{0,20}없음|영상[^\n]{0,20}없음/.test(text)) return "동영상 없음";
    if (/영상은\s*선택|동영상은\s*선택/.test(text)) return "동영상 선택";
    var timed = text.match(/(?:동영상|영상)\s*(\d+)\s*초\s*이상(?:\s*(\d+)\s*개)?/);
    if (timed) return "동영상 " + (timed[2] ? timed[2] + "개 · " : "") + timed[1] + "초 이상";
    var count = text.match(/(?:동영상|영상)\s*(\d+)\s*개(\s*이상)?(?:\s*\(각\s*(\d+)\s*초)?/);
    if (count) {
      var label = "동영상 " + count[1] + "개" + (count[2] ? " 이상" : "");
      if (count[3]) label += " · 각 " + count[3] + "초";
      return label;
    }
    var seconds = text.match(/(\d+)\s*초[^\n]{0,12}(?:동영상|영상)/);
    if (seconds) return "동영상 " + seconds[1] + "초";
    if (/동영상|영상/.test(text)) return "동영상 있음";
    return "";
  }

  function letterFact(text) {
    var found = text.match(/(\d[\d,]*)\s*자(\s*이상)?/);
    if (found) return found[1] + "자" + (found[2] ? " 이상" : "");
    if (/글자\s*수[^\n]{0,16}없음/.test(text)) return "글자 수 없음";
    return "";
  }

  function addImportant(parent, className, title, value, facts) {
    var block = el("section", "block " + className);
    block.appendChild(el("h4", "", title));
    if (facts.length) {
      var row = el("div", "facts");
      facts.forEach(function (fact) { row.appendChild(el("span", "fact", fact)); });
      block.appendChild(row);
    }
    var text = el("p", "detail clamp");
    text.textContent = value || "없음";
    block.appendChild(text);
    if ((value || "").length > 120) {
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

  function addOfferAndGuide(parent, row) {
    var fields = campaignFields(row);
    var offer = fields["제공내용"] || "";
    var guide = fields["신청조건"] || "";
    var blob = offer + "\n" + guide;
    var facts = [photoFact(blob), videoFact(blob), letterFact(blob)].filter(function (item) { return item; });
    addImportant(parent, "offer", "제공내용", offer, []);
    addImportant(parent, "guide", "작성 가이드", guide, facts);
  }

  function choiceButton(label, className, row) {
    var chosen = row["결정"] === label;
    var button = el("button", "btn " + className + (chosen ? " is-chosen" : ""), chosen ? label + " 취소" : label);
    button.type = "button";
    button.setAttribute("aria-pressed", chosen ? "true" : "false");
    button.addEventListener("click", function () {
      sendDecision(row.key, chosen ? "" : label);
    });
    return button;
  }

  function decisionActions(row) {
    var actions = el("div", "actions");
    actions.appendChild(choiceButton("수락", "btn-primary", row));
    actions.appendChild(choiceButton("거절", "btn-danger", row));
    return actions;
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

  function addTitle(parent, row, title) {
    var head = el("div", "title-row");
    var mark = el("span", "logo");
    var src = platformLogoSrc(row["플랫폼"]);
    if (src) {
      var image = document.createElement("img");
      image.alt = "";
      image.src = src;
      image.addEventListener("error", function () {
        image.remove();
        mark.textContent = String(row["플랫폼"] || "?").slice(0, 1);
      });
      mark.appendChild(image);
    } else {
      mark.textContent = String(row["플랫폼"] || "?").slice(0, 1);
    }
    head.appendChild(mark);
    head.appendChild(el("h3", "", title));
    parent.appendChild(head);
  }

  function campaignCard(row) {
    var card = el("article", "card");
    card.setAttribute("data-key", row.key);
    if (row["중복"]) card.classList.add("is-dup");
    if (row["결정"] === "" && row["마감지남"]) card.classList.add("is-late");
    card.appendChild(photo(row["대표사진"]));
    var body = el("div", "card-body");
    var badges = el("div", "meta");
    badges.appendChild(el("span", badgeClass(row["결정"]), decisionLabel(row["결정"])));
    if (row["디데이"]) badges.appendChild(el("span", "badge", row["디데이"]));
    body.appendChild(badges);
    addTitle(body, row, row["제목"] || "(제목 없음)");
    addOfferAndGuide(body, row);
    addGuide(body, row);
    addLine(body, "캐릭터", row["캐릭터"]);
    addLine(body, "플랫폼", row["플랫폼"]);
    addLine(body, "유형", row["유형"]);
    var deadline = "날짜 없음";
    if (row["모집마감"] && row["모집마감일"]) deadline = row["모집마감"];
    else if (row["모집마감"]) deadline = row["모집마감"] + " · 날짜 없음";
    addLine(body, "모집마감", deadline);
    addLine(body, "발표일", row["발표일"]);
    linkLine(body, row["링크"]);
    if (row["중복"]) {
      body.appendChild(el("p", "note", "같은 key가 여러 행이라 여기서는 결정하지 않습니다."));
    } else {
      body.appendChild(decisionActions(row));
    }
    card.appendChild(body);
    return card;
  }

  function applicationCard(row) {
    var card = el("article", "card");
    if (row["캠페인없음"] || row["중복"]) card.classList.add("is-dup");
    card.appendChild(photo(row["대표사진"]));
    var body = el("div", "card-body");
    var badges = el("div", "meta");
    badges.appendChild(el("span", badgeClass(row["상태"]), row["상태"] || "상태 없음"));
    if (row["리뷰디데이"]) badges.appendChild(el("span", "badge", "리뷰 " + row["리뷰디데이"]));
    body.appendChild(badges);
    addTitle(body, row, row["제목"] || row.key);
    addOfferAndGuide(body, row);
    addGuide(body, row);
    addLine(body, "캐릭터", row["캐릭터"]);
    addLine(body, "플랫폼", row["플랫폼"]);
    addLine(body, "신청일시", row["신청일시"]);
    addLine(body, "상태확인일", row["상태확인일"]);
    addLine(body, "리뷰마감", row["리뷰마감일"] ? row["리뷰마감"] : (row["리뷰마감"] ? row["리뷰마감"] + " · 날짜 없음" : "날짜 없음"));
    addClamp(body, "메모", row["메모"]);
    linkLine(body, row["링크"]);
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
    for (i = start; i < end; i += 1) box.appendChild(queue.builder(rows[i]));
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

  function showList(id, rows, builder, emptyText) {
    shown[id] = 0;
    queues[id] = { rows: rows, builder: builder, emptyText: emptyText };
    appendPage(id);
  }

  function sortedApplications(rows) {
    var mode = document.getElementById("sortCampaign").value;
    return rows.slice().sort(function (a, b) {
      if (mode === "title") return String(a["제목"] || a.key).localeCompare(String(b["제목"] || b.key), "ko");
      if (mode === "collected") {
        var ac = a["신청일시"] || "";
        var bc = b["신청일시"] || "";
        if (ac !== bc) return ac < bc ? 1 : -1;
      } else {
        var ad = a["리뷰마감일"] || "9999-99-99";
        var bd = b["리뷰마감일"] || "9999-99-99";
        if (ad !== bd) return ad < bd ? -1 : 1;
      }
      return String(a["제목"] || a.key).localeCompare(String(b["제목"] || b.key), "ko");
    });
  }

  function paintDecisionTabs(character, platform, type, map) {
    document.querySelectorAll("#decisionTabs .tab").forEach(function (tab) {
      var value = tab.getAttribute("data-decision");
      var label = tab.getAttribute("data-label") || value;
      var total;
      if (value === "선정" || value === "리뷰완료") {
        total = count(state.applications, function (row) {
          if (!matchesApp(row, character, platform, type, map)) return false;
          return value === "선정" ? isSelected(row) : isReviewDone(row);
        });
      } else {
        total = count(state.campaigns, function (row) {
          return matches(row, character, platform, type, value);
        });
      }
      tab.textContent = label + " " + total;
    });
  }

  function render() {
    renderStats();
    if (watcher) watcher.disconnect();
    var character = document.getElementById("filterCharacter").value;
    var platform = document.getElementById("filterPlatform").value;
    var type = document.getElementById("filterType").value;
    var map = campaignMap();
    paintDecisionTabs(character, platform, type, map);
    var heading = document.getElementById("candidateHeading");
    if (decisionTab === "선정" || decisionTab === "리뷰완료") {
      heading.textContent = decisionTab === "선정" ? "선정된 리스트" : "리뷰완료";
      var picked = sortedApplications(state.applications.filter(function (row) {
        if (!matchesApp(row, character, platform, type, map)) return false;
        return decisionTab === "선정" ? isSelected(row) : isReviewDone(row);
      }));
      var emptyPicked = decisionTab === "선정" ? "선정된 신청이 없습니다." : "리뷰를 마친 신청이 없습니다.";
      showList("candidates", picked, applicationCard, emptyPicked);
    } else {
      heading.textContent = "후보";
      var campaigns = sortedCampaigns(state.campaigns.filter(function (row) {
        return shownCampaign(row, character, platform, type, decisionTab);
      }));
      showList("candidates", campaigns, campaignCard, state.campaigns.length ? "조건에 맞는 후보가 없습니다." : "아직 후보가 없습니다.");
    }
    var apps = state.applications.filter(function (row) {
      var appCharacter = document.getElementById("filterAppCharacter").value;
      var status = document.getElementById("filterStatus").value;
      if (appCharacter && row["캐릭터"] !== appCharacter) return false;
      if (status && row["상태"] !== status) return false;
      return true;
    });
    showList("applications", apps, applicationCard, "조건에 맞는 신청이 없습니다.");
    say(state.warnings.join(" "));
  }

  function load(refresh) {
    var button = document.getElementById("refresh");
    button.disabled = true;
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
        say((result.data && result.data.error) || "목록을 불러오지 못했습니다.");
        return;
      }
      state.campaigns = result.data.campaigns || [];
      state.applications = result.data.applications || [];
      state.warnings = result.data.warnings || [];
      state.fetchedAt = result.data.fetchedAt || "";
      fillPlatforms();
      render();
    }).catch(function () {
      document.getElementById("asof").textContent = "불러오지 못했습니다.";
      say("목록을 불러오지 못했습니다.");
    }).then(function () {
      button.disabled = false;
    });
  }

  function cardsByKey(key) {
    var found = [];
    var nodes = document.querySelectorAll("#candidates [data-key]");
    var i;
    for (i = 0; i < nodes.length; i += 1) {
      if (nodes[i].getAttribute("data-key") === key) found.push(nodes[i]);
    }
    return found;
  }

  function paintChrome() {
    renderStats();
    paintDecisionTabs(
      document.getElementById("filterCharacter").value,
      document.getElementById("filterPlatform").value,
      document.getElementById("filterType").value,
      campaignMap()
    );
  }

  function syncDecisionCard(key) {
    var row = null;
    state.campaigns.forEach(function (item) {
      if (item.key === key) row = item;
    });
    if (!row || row["중복"]) return;
    cardsByKey(key).forEach(function (card) {
      card.classList.toggle("is-late", row["결정"] === "" && row["마감지남"]);
      var badge = card.querySelector(".meta .badge");
      if (badge) {
        badge.className = badgeClass(row["결정"]);
        badge.textContent = decisionLabel(row["결정"]);
      }
      var actions = card.querySelector(".actions");
      if (actions) actions.parentNode.replaceChild(decisionActions(row), actions);
    });
  }

  function sendDecision(key, decision) {
    if (busy[key]) return;
    busy[key] = true;
    var locked = [];
    cardsByKey(key).forEach(function (card) {
      card.querySelectorAll(".actions .btn").forEach(function (button) {
        button.disabled = true;
        locked.push(button);
      });
    });
    fetch("api/decision.php", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "X-CSRF-Token": csrf
      },
      body: JSON.stringify({ key: key, decision: decision })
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
        busy[key] = false;
        locked.forEach(function (button) { button.disabled = false; });
        say((result.data && result.data.error) || "결정을 저장하지 못했습니다.");
        return;
      }
      state.campaigns.forEach(function (row) {
        if (row.key === key) row["결정"] = decision;
      });
      state.applications.forEach(function (row) {
        if (row.key === key) row["결정"] = decision;
      });
      held[key] = true;
      busy[key] = false;
      syncDecisionCard(key);
      paintChrome();
      say(state.warnings.join(" "));
    }).catch(function () {
      busy[key] = false;
      locked.forEach(function (button) { button.disabled = false; });
      say("결정을 저장하지 못했습니다.");
    });
  }

  fields.forEach(function (pair) {
    document.getElementById(pair[0]).addEventListener("change", function () {
      saveFilters();
      render();
    });
  });
  document.getElementById("refresh").addEventListener("click", function () {
    held = {};
    load(true);
  });
  document.getElementById("decisionTabs").addEventListener("click", function (event) {
    var tab = event.target.closest(".tab");
    if (!tab) return;
    held = {};
    setDecisionTab(tab.getAttribute("data-decision"));
    saveFilters();
    render();
  });
  loadFilters();
  load(false);
})();
