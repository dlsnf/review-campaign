(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.ReviewFacts = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function textOf(value) {
    return String(value || "");
  }

  function isBotMemo(value) {
    return /^(?:주의|기록|원본 상태)\s*:/.test(textOf(value).replace(/^\s+/, ""));
  }

  function isRecordNote(value) {
    var text = textOf(value);
    if (isBotMemo(text)) return true;
    if (/원본\s*상태\s*:|비고\s*:/.test(text)) return true;
    if (/로\s*미제출/.test(text)) return true;
    if (/안내\s*답변\s*입력\s*완료/.test(text)) return true;
    return /(?:^|[\/·])\s*사이트\s*오류\s*$/.test(text.trim());
  }

  function photoFact(value) {
    var text = textOf(value);
    var found = text.match(/사진(?:\s*[가-힣]{1,6})?\s*(\d[\d,]*)\s*(장|개|컷)(\s*이상|\s*\+)?/);
    if (found) return "사진 " + found[1] + found[2] + (found[3] ? " 이상" : "");
    var plus = text.match(/사진\s*(\d[\d,]*)\s*\+/);
    if (plus) return "사진 " + plus[1] + "+";
    var count = text.match(/(\d[\d,]*)\s*장\s*이상/);
    if (count) return "사진 " + count[1] + "장 이상";
    if (/사진\s*없이|사진[^\n]{0,16}없음/.test(text)) return "사진 수 없음";
    return "";
  }

  function videoToken(text, tail) {
    return new RegExp("(?:^|[^가-힣])(?:동영상|영상)" + tail).test(text);
  }

  function videoFact(value) {
    var text = textOf(value);
    if (videoToken(text, "\\s*(?:금지|불가)") || /동영상\s*칩\s*없음/.test(text)) return "동영상 없음";
    if (videoToken(text, "[^\\n가-힣]{0,20}없음")) return "동영상 없음";
    if (/영상은\s*선택|동영상은\s*선택/.test(text)) return "동영상 선택";
    var timed = text.match(/(?:^|[^가-힣])(?:동영상|영상)\s*(\d+)\s*초\s*이상(?:\s*(\d+)\s*개)?/);
    if (timed) return "동영상 " + (timed[2] ? timed[2] + "개 · " : "") + timed[1] + "초 이상";
    var count = text.match(/(?:^|[^가-힣])(?:동영상|영상)\s*(\d+)\s*개(\s*이상)?(?:\s*\(각\s*(\d+)\s*초)?/);
    if (count) {
      var label = "동영상 " + count[1] + "개" + (count[2] ? " 이상" : "");
      if (count[3]) label += " · 각 " + count[3] + "초";
      return label;
    }
    var seconds = text.match(/(\d+)\s*초[^\n가-힣]{0,12}(?:동영상|영상)/);
    if (seconds) return "동영상 " + seconds[1] + "초";
    if (videoToken(text, "\\s*필수") || /필수\s*(?:동영상|영상)/.test(text)) return "동영상 필수";
    if (videoToken(text, "\\s*첨부") || /첨부\s*(?:동영상|영상)/.test(text)) return "동영상 첨부";
    return "";
  }

  function letterFact(value) {
    var text = textOf(value);
    var pattern = /(\d[\d,]*)\s*자(?!\s*[동원])(\s*(?:이상|이내|이하)|\s*\+)?/g;
    var match;
    var plain = "";
    var least = "";
    var bound = "";
    while ((match = pattern.exec(text))) {
      var suffix = match[2] ? match[2].replace(/\s+/g, "") : "";
      if (suffix === "+") suffix = "이상";
      var label = match[1] + "자" + (suffix ? " " + suffix : "");
      if (!plain) plain = label;
      if (suffix === "이상" && !least) least = label;
      if ((suffix === "이내" || suffix === "이하") && !bound) bound = label;
    }
    if (least) return least;
    if (bound) return bound;
    if (plain) return plain;
    if (/글자\s*수[^\n]{0,16}없음/.test(text)) return "글자 수 없음";
    return "";
  }

  function memoFactChips(value) {
    if (!isRecordNote(value)) return [];
    var chips = [];
    var photo = photoFact(value);
    var letter = letterFact(value);
    if (photo) chips.push("📷 " + photo);
    if (letter) chips.push("✍ " + letter);
    return chips;
  }

  function classifyCondition(value) {
    var text = textOf(value).trim();
    if (!text) return "empty";
    if (text.replace(/\s+/g, "") === "가이드없음(사이트미기재)") return "none";
    if (isRecordNote(text)) return "memo";
    if (/사진|글자|동영상|키워드|미션/.test(text)) return "guide";
    if (/(?:^|[^가-힣])영상\s*(?:\d|필수|첨부)/.test(text)) return "guide";
    if (letterFact(text)) return "guide";
    if (/#[0-9A-Za-z가-힣_]+/.test(text)) return "guide";
    return "memo";
  }

  function pickGuide(values) {
    var real = [];
    var none = "";
    (values || []).forEach(function (value) {
      var kind = classifyCondition(value);
      var text = textOf(value).trim();
      if (kind === "guide") real.push(text);
      if (kind === "none" && !none) none = text;
    });
    if (!real.length) return none;
    return real.filter(function (text, i) { return real.indexOf(text) === i; }).join("\n");
  }

  // Compare whole fields first. Never let a keyword miss suppress review.
  function termsReview(saved, offer, condition) {
    if (!saved || typeof saved.offer !== "string" || typeof saved.condition !== "string") return null;
    function canonical(value) { return textOf(value).normalize("NFC").replace(/\s/g, ""); }
    var changes = [];
    function compare(label, before, after) {
      if (canonical(before) === canonical(after)) return;
      changes.push({
        label: label,
        previous: changedTerms(after, before),
        current: changedTerms(before, after)
      });
    }
    compare("제공 내용", saved.offer, offer);
    compare("신청 조건", saved.condition, condition);
    return changes;
  }

  // Compare new clauses only. These are review hints, never an automatic decision.
  function changedTerms(before, after) {
    var material = /비용|부담|추가요금|배송비|택배비|교통비|추가금|결제|구매|환급|페이백|보증금|유료|자비|[0-9]원|책임|배상|위약|패널티|페널티|벌금|반납|반환|회수|손해|저작권|초상권|사용권|소유권|권리|활용|재사용|2차사용|양도|영구|개인정보|제3자|신상정보|본인인증|얼굴공개|이름|실명|주소|전화번호|연락처|계좌|신분증|주민번호|제공동의|필수|의무|반드시|금지|불가|해야|이상|최소|제출|방문|동의|유지기간|사진\d|영상\d|글자수|\d자/;
    function clauses(value) {
      return textOf(value).split(/[\n;|·]|(?=[①-⑨])/).map(function (v) { return v.trim(); }).filter(Boolean);
    }
    function normalized(v) { return v.replace(/[①-⑨\s]/g, ""); }
    var old = new Set(clauses(before).map(normalized));
    return clauses(after).filter(function (v) {
      var key = normalized(v);
      return !old.has(key) && material.test(key);
    });
  }

  function writingKind(value) {
    var text = textOf(value);
    var buy = /구매평|구매형|스토어리뷰|스토어\s*리뷰/.test(text);
    var blog = /블로그/.test(text);
    if (buy && blog) return "블로그 · 구매평";
    if (blog) return "블로그";
    if (buy) return "구매평";
    return "구분 없음";
  }

  function guideChips(value) {
    var chips = [];
    var photo = photoFact(value);
    var letter = letterFact(value);
    var video = videoFact(value);
    if (photo) chips.push("📷 " + photo);
    if (letter) chips.push("✍ " + letter);
    if (video) chips.push("🎬 " + video);
    return chips;
  }

  function groupId(key, character) {
    key = textOf(key);
    character = textOf(character);
    var suffix = "_" + character;
    if (!character || key.length <= suffix.length || key.slice(-suffix.length) !== suffix) return key;
    var prefix = key.slice(0, -suffix.length);
    return prefix || key;
  }

  function buyRequired(kind) {
    return textOf(kind).indexOf("구매평") !== -1;
  }

  function pairBuckets(rows) {
    var buckets = { "남": [], "여": [] };
    var seen = {};
    (rows || []).forEach(function (row) {
      if (!row || row.duplicate) return;
      var gender = row.gender;
      if (gender !== "남" && gender !== "여") return;
      var key = textOf(row.key).replace(/^\s+|\s+$/g, "");
      if (!key || seen[key]) return;
      seen[key] = true;
      buckets[gender].push({ key: key, decision: textOf(row.decision).replace(/^\s+|\s+$/g, "") });
    });
    return buckets;
  }

  function pairList(rows, buy, allow) {
    if (buy) return [];
    var buckets = pairBuckets(rows);
    if (!buckets["남"].length || !buckets["여"].length) return [];
    var all = buckets["남"].concat(buckets["여"]);
    var keys = [];
    var i;
    for (i = 0; i < all.length; i += 1) {
      if (!allow(all[i].decision)) return [];
      keys.push(all[i].key);
    }
    return keys;
  }

  function pairKeys(rows, buy) {
    return pairList(rows, buy, function (decision) { return decision === ""; });
  }

  function pairSameKeys(rows, buy) {
    var decision = "";
    return pairList(rows, buy, function (value) {
      if (value !== "수락" && value !== "거절") return false;
      if (!decision) decision = value;
      return value === decision;
    });
  }

  function claimPair(keys, busy) {
    if (!keys || keys.length < 2) return false;
    var i;
    for (i = 0; i < keys.length; i += 1) {
      if (busy && busy[keys[i]]) return false;
    }
    return true;
  }

  function assignDecision(rows, keys, decision) {
    var wanted = {};
    var i;
    if (!rows || !keys) return;
    for (i = 0; i < keys.length; i += 1) wanted[keys[i]] = true;
    for (i = 0; i < rows.length; i += 1) {
      if (!rows[i] || !wanted[rows[i].key]) continue;
      rows[i]["결정"] = decision;
    }
  }

  function deadlineSortKey(iso, past) {
    if (!iso) return past ? "1~" : "2";
    return (past ? "1" : "0") + iso;
  }

  function characterAlias(name) {
    var text = textOf(name).replace(/^\s+|\s+$/g, "");
    if (text === "박진영") return "지니박";
    return text;
  }

  function undecidedCardOpen(members, includePast) {
    var saved = false;
    var open = false;
    var i;
    for (i = 0; i < members.length; i += 1) {
      var decision = members[i]["결정"];
      if (decision === "수락" || decision === "거절") saved = true;
      if (decision === "" && (includePast || !members[i]["마감지남"])) open = true;
    }
    return !saved && open;
  }

  function undecidedSummary(order, rows, includePast) {
    var canonical = {};
    (order || []).forEach(function (name) {
      var raw = textOf(name).replace(/^\s+|\s+$/g, "");
      if (raw && characterAlias(raw) === raw) canonical[raw] = true;
    });
    var groups = {};
    (rows || []).forEach(function (row) {
      if (!row) return;
      var id = groupId(row.key, row["캐릭터"]);
      if (!groups[id]) groups[id] = [];
      groups[id].push(row);
    });
    var visible = {};
    Object.keys(groups).forEach(function (id) {
      if (undecidedCardOpen(groups[id], includePast)) visible[id] = true;
    });
    var emitted = {};
    var parts = [];
    (order || []).forEach(function (name) {
      var raw = textOf(name).replace(/^\s+|\s+$/g, "");
      var label = characterAlias(raw);
      if (!label || emitted[label]) return;
      if (label !== raw && canonical[label]) return;
      emitted[label] = true;
      var total = 0;
      (rows || []).forEach(function (row) {
        if (!row || row["결정"] !== "" || (!includePast && row["마감지남"])) return;
        if (!visible[groupId(row.key, row["캐릭터"])]) return;
        if (characterAlias(row["캐릭터"]) !== label) return;
        total += 1;
      });
      parts.push(label + " " + total);
    });
    return "미결정 · " + parts.join(" · ");
  }

  function statusCompact(row) {
    return textOf((row || {})["상태"]).replace(/\s+/g, "");
  }

  function listBucket(row) {
    var status = statusCompact(row);
    if (status === "승인") return "선정";
    if (status === "검수중") return "검수중";
    if (status === "리뷰완료" || status === "완료") return "리뷰완료";
    return "";
  }

  function isReviewDone(row) {
    return statusCompact(row) === "리뷰완료";
  }

  function payoutKind(row) {
    var status = statusCompact(row);
    if (status === "리뷰완료") return "대기";
    if (status === "완료") return "완료";
    return "";
  }

  function payoutLabel(row) {
    var kind = payoutKind(row);
    if (kind === "대기") return "리뷰완료 · 지급 대기";
    if (kind === "완료") return "완료 · 지급 완료";
    return "";
  }

  function compactNote(value) {
    return textOf(value).replace(/\s+/g, "");
  }

  // 리뷰 승인은 리뷰완료로 남고, 캐시백 약정이 없다고 적힌 제공형만 체험완료다.
  // 금액이 안 보이거나 포인트 이력이 비어 있다는 사실만으로 체험완료로 올리지 않는다.
  function confirmedNoCashback(value) {
    var text = compactNote(value);
    if (!text) return false;
    var absent = /지급대상없음|지급비대상/.test(text);
    var provision = /제품제공형|서비스제공형|상품제공형|제공형|제품제공|서비스제공/.test(text);
    return absent && provision;
  }

  function doneView(row, offer, note) {
    var kind = payoutKind(row);
    if (kind === "완료") return "완료";
    if (kind !== "대기") return "";
    if (pointAmount(offer) != null) return "대기";
    if (confirmedNoCashback(textOf(offer) + "\n" + textOf(note))) return "체험";
    return "대기";
  }

  function doneViewLabel(row, offer, note) {
    var view = doneView(row, offer, note);
    if (view === "대기") return "리뷰완료 · 지급 대기";
    if (view === "완료") return "완료 · 지급 완료";
    if (view === "체험") return "리뷰완료 · 체험완료";
    return "";
  }

  function readPointTail(body) {
    var match = /^(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(\s*만(?:\s*(\d{1,4})\s*천)?|\s*천|\s*[PpCc]|\s*원)?/.exec(body);
    if (!match) return null;
    var raw = match[1];
    var tail = match[2] || "";
    var rest = body.slice(match[0].length);
    if (/^\s*[%장자개매일월초회]/.test(rest)) return null;
    var man = /만/.test(tail);
    var cheonOnly = !man && /천/.test(tail);
    var unit = /[PpCc원]/.test(tail);
    if (!man && !cheonOnly && !unit) {
      if (raw.indexOf(".") !== -1) return null;
      if (raw.indexOf(",") === -1 && raw.length < 3) return null;
    }
    if (raw.indexOf(".") !== -1 && !man) return null;
    var base = Number(raw.replace(/,/g, ""));
    if (!isFinite(base) || base <= 0) return null;
    var amount = base;
    if (man) {
      var cheon = tail.match(/(\d{1,4})\s*천/);
      amount = Math.round(base * 10000 + (cheon ? Number(cheon[1]) * 1000 : 0));
    } else if (cheonOnly) amount = Math.round(base * 1000);
    if (amount <= 0 || amount > 10000000) return null;
    return amount;
  }

  function keywordPointHits(text) {
    var hits = [];
    var re = /현금\s*포인트|페이백|캐시백|포인트|캐시/g;
    var match;
    while ((match = re.exec(text))) {
      var rest = text.slice(match.index + match[0].length);
      var gap = /^(?:[\s:：()\[\]·,.~→\-]|비용|금액|지급|약)*/.exec(rest);
      var skipped = gap ? gap[0].length : 0;
      if (skipped > 12) continue;
      var amount = readPointTail(rest.slice(skipped));
      if (amount == null) continue;
      hits.push(amount);
    }
    return hits;
  }

  function unitPointHits(text) {
    var hits = [];
    var re = /(?:^|[^0-9A-Za-z])(\d{1,3}(?:,\d{3})+|\d+)\s*([PpCc])(?![A-Za-z])/g;
    var match;
    while ((match = re.exec(text))) {
      var amount = Number(match[1].replace(/,/g, ""));
      if (amount > 0 && amount <= 10000000) hits.push(amount);
    }
    return hits;
  }

  function pointAmount(value) {
    var text = textOf(value).replace(/[*_`]/g, " ");
    if (!text.trim()) return null;
    var keywordHits = keywordPointHits(text);
    var hits = keywordHits.length ? keywordHits : unitPointHits(text);
    if (!hits.length) return null;
    var seen = {};
    var total = 0;
    var i;
    for (i = 0; i < hits.length; i += 1) {
      if (seen[hits[i]]) continue;
      seen[hits[i]] = true;
      total += hits[i];
    }
    return total > 0 ? total : null;
  }

  function doneIdentity(row) {
    var record = row || {};
    var key = textOf(record.key).replace(/^\s+|\s+$/g, "");
    var account = textOf(record["캐릭터"]).replace(/^\s+|\s+$/g, "");
    if (!account) return "\0" + key;
    return account + "\0" + groupId(key, account);
  }

  function preferDoneRow(next, current) {
    var nextPaid = payoutKind(next) === "완료" ? 1 : 0;
    var currentPaid = payoutKind(current) === "완료" ? 1 : 0;
    if (nextPaid !== currentPaid) return nextPaid > currentPaid;
    var nextStamp = textOf(next["상태확인일"]) + "\0" + textOf(next["신청일시"]);
    var currentStamp = textOf(current["상태확인일"]) + "\0" + textOf(current["신청일시"]);
    return nextStamp > currentStamp;
  }

  function uniqueDoneRows(rows) {
    var items = [];
    (rows || []).forEach(function (row) {
      if (listBucket(row) !== "리뷰완료") return;
      items.push(row);
    });
    var parent = [];
    function find(index) {
      var root = index;
      while (parent[root] !== root) root = parent[root];
      while (parent[index] !== root) {
        var next = parent[index];
        parent[index] = root;
        index = next;
      }
      return root;
    }
    function unite(left, right) {
      var a = find(left);
      var b = find(right);
      if (a !== b) parent[b] = a;
    }
    var byIdentity = {};
    var byKey = {};
    var i;
    for (i = 0; i < items.length; i += 1) {
      parent[i] = i;
      var id = doneIdentity(items[i]);
      var key = textOf(items[i].key).replace(/^\s+|\s+$/g, "");
      if (Object.prototype.hasOwnProperty.call(byIdentity, id)) unite(i, byIdentity[id]);
      else byIdentity[id] = i;
      if (key) {
        if (Object.prototype.hasOwnProperty.call(byKey, key)) unite(i, byKey[key]);
        else byKey[key] = i;
      }
    }
    var best = {};
    var order = [];
    for (i = 0; i < items.length; i += 1) {
      var root = find(i);
      if (!Object.prototype.hasOwnProperty.call(best, root)) {
        best[root] = items[i];
        order.push(root);
        continue;
      }
      if (preferDoneRow(items[i], best[root])) best[root] = items[i];
    }
    var out = [];
    for (i = 0; i < order.length; i += 1) out.push(best[order[i]]);
    return out;
  }

  function dateBeside(text, year, anchor, fromEnd) {
    var raw = textOf(text);
    var isos = raw.match(/\d{4}-\d{2}-\d{2}/g);
    if (isos && isos.length) {
      var iso = fromEnd ? isos[isos.length - 1] : isos[0];
      var parsed = isoStamp(iso);
      if (parsed) return parsed.slice(0, 10);
    }
    var slashes = raw.match(/\d{1,2}\s*\/\s*\d{1,2}/g);
    if (!slashes || !slashes.length) return "";
    return nearDate(fromEnd ? slashes[slashes.length - 1] : slashes[0], year, anchor);
  }

  function plannedPhraseAt(memo) {
    var phrases = ["승인 완료 예정", "승인완료 예정", "승인 예정"];
    var best = null;
    var i;
    var at;
    for (i = 0; i < phrases.length; i += 1) {
      at = memo.indexOf(phrases[i]);
      if (at < 0) continue;
      if (!best || at < best.at) best = { at: at, length: phrases[i].length };
    }
    return best;
  }

  function reviewCheckDate(row, today) {
    var record = row || {};
    var memo = textOf(record["메모"]);
    var checked = isoStamp(record["상태확인일"]).slice(0, 10);
    var anchor = checked || textOf(today).slice(0, 10);
    var year = anchor.slice(0, 4);
    var hit = plannedPhraseAt(memo);
    if (hit) {
      var before = dateBeside(memo.slice(Math.max(0, hit.at - 18), hit.at), year, anchor, true);
      var after = dateBeside(memo.slice(hit.at + hit.length, hit.at + hit.length + 18), year, anchor, false);
      var found = before || after;
      if (found) return { kind: "예정", iso: found };
    }
    return { kind: "확인", iso: checked };
  }

  function pad2(value) {
    var text = String(value);
    return text.length === 1 ? "0" + text : text;
  }

  function validYmd(year, month, day) {
    var dt = new Date(Date.UTC(year, month - 1, day));
    return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
  }

  function isoStamp(value) {
    var text = textOf(value).trim();
    var iso = text.match(/(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
    if (!iso) return "";
    var year = Number(iso[1]);
    var month = Number(iso[2]);
    var day = Number(iso[3]);
    if (!validYmd(year, month, day)) return "";
    var stamp = iso[1] + "-" + iso[2] + "-" + iso[3];
    if (!iso[4]) return stamp;
    var hour = Number(iso[4]);
    var minute = Number(iso[5]);
    if (hour > 23 || minute > 59) return stamp;
    return stamp + "T" + iso[4] + ":" + iso[5];
  }

  function slashStamp(text, year) {
    var found = textOf(text).match(/(\d{1,2})\s*\/\s*(\d{1,2})/);
    if (!found) return "";
    var month = Number(found[1]);
    var day = Number(found[2]);
    if (year < 2000 || year > 2100 || !validYmd(year, month, day)) return "";
    return String(year) + "-" + pad2(month) + "-" + pad2(day);
  }

  function daysAfter(later, earlier) {
    var a = later.split("-");
    var b = earlier.split("-");
    var left = Date.UTC(Number(a[0]), Number(a[1]) - 1, Number(a[2]));
    var right = Date.UTC(Number(b[0]), Number(b[1]) - 1, Number(b[2]));
    return Math.round((left - right) / 86400000);
  }

  function nearDate(text, yearHint, anchor) {
    var iso = isoStamp(text);
    if (iso) return iso.slice(0, 10);
    var year = Number(yearHint);
    var slash = slashStamp(text, year);
    if (!slash) return "";
    if (anchor && daysAfter(slash, anchor.slice(0, 10)) > 31) {
      var previous = slashStamp(text, year - 1);
      if (previous) return previous;
    }
    return slash;
  }

  function registeredStamp(row, today) {
    var record = row || {};
    var memo = textOf(record["메모"]);
    var checked = isoStamp(record["상태확인일"]).slice(0, 10);
    var anchor = checked || textOf(today).slice(0, 10);
    var year = anchor.slice(0, 4);
    var phrases = ["구매평 등록", "리뷰 등록", "등록 완료", "등록완료", "발행 완료", "발행완료", "리뷰 완료", "리뷰완료"];
    var i;
    var at;
    var windowText;
    var found;
    for (i = 0; i < phrases.length; i += 1) {
      at = memo.indexOf(phrases[i]);
      if (at < 0) continue;
      windowText = memo.slice(at + phrases[i].length, at + phrases[i].length + 16);
      found = nearDate(windowText, year, anchor);
      if (found) return found;
    }
    return checked;
  }

  function checkedStamp(row) {
    return isoStamp((row || {})["상태확인일"]);
  }

  function selectedStamp(row) {
    var record = row || {};
    return isoStamp(record["상태확인일"]) || isoStamp(record["신청일시"]);
  }

  function quoteKey(platform, postingId) {
    var name = textOf(platform).replace(/^\s+|\s+$/g, "");
    var id = textOf(postingId).replace(/^\s+|\s+$/g, "");
    if (!name || !id) return "";
    return name + "_" + id;
  }

  function postingId(key, platform, character) {
    var name = textOf(platform).replace(/^\s+|\s+$/g, "");
    var body = groupId(key, character);
    var head = name + "_";
    if (!name || body.length <= head.length || body.slice(0, head.length) !== head) return "";
    return body.slice(head.length);
  }

  function quotedExpected(source) {
    if (!source || typeof source !== "object") return null;
    if (!Object.prototype.hasOwnProperty.call(source, "expectedAccounts")) return null;
    var value = source.expectedAccounts;
    if (typeof value === "string" && /^[0-9]+$/.test(value)) value = Number(value);
    if (typeof value !== "number" || !isFinite(value) || value < 0 || Math.floor(value) !== value) return null;
    return value;
  }

  function quotedFromMap(map, platform, postingIdValue) {
    var key = quoteKey(platform, postingIdValue);
    if (!key || !map || typeof map !== "object") return null;
    if (!Object.prototype.hasOwnProperty.call(map, key)) return null;
    return quotedExpected({ expectedAccounts: map[key] });
  }

  function quotedExpectedLine(source) {
    var count = quotedExpected(source);
    if (count === null) return "";
    return "예상 신청 계정 " + count;
  }

  function quotedExpectedTotal(list) {
    var total = 0;
    var quoted = 0;
    var known = 0;
    (list || []).forEach(function (item) {
      if (!item) return;
      known += 1;
      var count = quotedExpected(item);
      if (count === null) return;
      quoted += 1;
      total += count;
    });
    if (!quoted) return null;
    return { total: total, quoted: quoted, known: known, partial: quoted < known };
  }

  function quotedExpectedTotalLine(summary) {
    if (!summary || summary.total === null || summary.total === undefined) return "";
    var line = "예상 신청 계정 " + summary.total;
    if (summary.partial) line += " · 확인된 공고 기준";
    return line;
  }

  return {
    isBotMemo: isBotMemo,
    photoFact: photoFact,
    videoFact: videoFact,
    letterFact: letterFact,
    guideChips: guideChips,
    memoFactChips: memoFactChips,
    classifyCondition: classifyCondition,
    pickGuide: pickGuide,
    changedTerms: changedTerms,
    termsReview: termsReview,
    writingKind: writingKind,
    groupId: groupId,
    buyRequired: buyRequired,
    pairKeys: pairKeys,
    pairSameKeys: pairSameKeys,
    claimPair: claimPair,
    assignDecision: assignDecision,
    deadlineSortKey: deadlineSortKey,
    characterAlias: characterAlias,
    undecidedSummary: undecidedSummary,
    isReviewDone: isReviewDone,
    listBucket: listBucket,
    payoutKind: payoutKind,
    payoutLabel: payoutLabel,
    doneView: doneView,
    doneViewLabel: doneViewLabel,
    pointAmount: pointAmount,
    uniqueDoneRows: uniqueDoneRows,
    reviewCheckDate: reviewCheckDate,
    checkedStamp: checkedStamp,
    registeredStamp: registeredStamp,
    selectedStamp: selectedStamp,
    quoteKey: quoteKey,
    postingId: postingId,
    quotedExpected: quotedExpected,
    quotedFromMap: quotedFromMap,
    quotedExpectedLine: quotedExpectedLine,
    quotedExpectedTotal: quotedExpectedTotal,
    quotedExpectedTotalLine: quotedExpectedTotalLine
  };
});
