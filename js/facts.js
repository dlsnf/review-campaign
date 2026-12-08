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
    var best = "";
    real.forEach(function (text) {
      if (text.length > best.length) best = text;
    });
    return best;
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

  function deadlineSortKey(iso, past) {
    if (!iso) return "2";
    return (past ? "1" : "0") + iso;
  }

  function isReviewDone(row) {
    var record = row || {};
    var status = textOf(record["상태"]).replace(/\s+/g, "");
    if (status === "리뷰완료" || status === "등록완료" || status === "발행완료") return true;
    var memo = textOf(record["메모"]);
    var phrases = [
      "리뷰완료", "리뷰 완료", "등록완료", "등록 완료", "발행완료", "발행 완료",
      "구매평 등록", "인증 제출", "제출 완료", "검수중", "지급 대기", "리뷰 등록"
    ];
    var i;
    for (i = 0; i < phrases.length; i += 1) {
      if (memo.indexOf(phrases[i]) !== -1) return true;
    }
    return false;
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
    writingKind: writingKind,
    groupId: groupId,
    deadlineSortKey: deadlineSortKey,
    isReviewDone: isReviewDone
  };
});
