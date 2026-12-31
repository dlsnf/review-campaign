"use strict";
var assert = require("node:assert/strict");
var fs = require("node:fs");
var vm = require("node:vm");
var facts = require("../js/facts.js");
var source = fs.readFileSync(require("node:path").join(__dirname, "../js/app.js"), "utf8");
// Use actual production grouping and text functions, stopping before UI setup
// and network requests for this isolated regression.
var start = source.indexOf("  fields.forEach(function (pair) {", source.indexOf("  function deadlineText("));
assert.ok(start > 0);
var sandbox = {
  window: { ReviewFacts: facts, scrollTo: function () {}, matchMedia: function () { return { matches: false }; } },
  document: { querySelector: function () { return null; }, body: { getAttribute: function () { return ""; } } },
  navigator: { maxTouchPoints: 0 },
  history: {}
};
vm.runInNewContext(source.slice(0, start) + "\nwindow.test = { finishGroup: finishGroup, deadlineText: deadlineText };\n})();", sandbox);
var test = sandbox.window.test;
function row(status, raw, iso, dday, past) {
  return { key: "example_1_nuri", "캐릭터": "나누리", "모집마감상태": status,
    "모집마감": raw || "", "모집마감일": iso || "", "디데이": dday || "", "마감지남": !!past };
}
function group(rows) {
  var g = { members: rows };
  test.finishGroup(g);
  return g;
}
var missing = group([row("마감 미공개"), row("마감 미공개")]);
assert.equal(test.deadlineText(missing), "마감 미공개");
assert.equal(missing.past, false);
assert.equal(missing.sortKey, facts.deadlineSortKey("", false));
assert.equal(test.deadlineText(group([row("실시간 모집")])), "실시간 모집");
assert.equal(test.deadlineText(group([row("")])), "마감일 모름");
assert.equal(test.deadlineText(group([row("마감 미공개"), row("", "12/31")])), "마감 12/31");
assert.equal(test.deadlineText(group([row("마감 미공개"), row("", "종료")])), "마감 종료");
assert.equal(test.deadlineText(group([row("마감 미공개"), row("", "2027-01-01", "2027-01-01", "D-1")])), "마감 01/01 (D-1)");
console.log("OK actual card grouping, status, sorting and labels (8 assertions)");
