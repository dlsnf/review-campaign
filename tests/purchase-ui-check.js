"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const facts = require("../js/facts.js");
const source = fs.readFileSync(require("node:path").join(__dirname, "../js/app.js"), "utf8");
const stop = source.indexOf("  fields.forEach(function (pair) {", source.indexOf("  function deadlineText("));
assert.ok(stop > 0);
// Production grouping, decision dock, buttons and click handlers with no
// network. The server's reviewMission field is supplied by test fixtures.
const calls = [];
function node(tag, value) {
  return {
    tag, textContent: value || "", children: [], attrs: {}, events: {},
    classList: { add() {}, remove() {}, contains() { return false; } },
    appendChild(child) { this.children.push(child); return child; },
    setAttribute(name, value) { this.attrs[name] = value; },
    getAttribute(name) { return this.attrs[name]; },
    addEventListener(name, handler) { this.events[name] = handler; }
  };
}
const sandbox = {
  window: { ReviewFacts: facts, scrollTo() {}, confirm() { return true; }, matchMedia() { return {matches:false}; } },
  document: { querySelector() {return null;}, querySelectorAll(){return [];}, createElement: node, createTextNode(value){return node("#text",value);}, body:{ getAttribute(){return "";} } },
  navigator:{maxTouchPoints:0}, history:{}, calls
};
vm.runInNewContext(source.slice(0, stop) + `
applyGenders({"강도윤":"남","지니박":"남","박진영":"남","나누리":"여","이다영":"여","스텔라":"여"});
settleCard = function () {};
sendDecision = function (key, decision, done) { calls.push({key,decision}); if (done) done(true); };
sendPair = function (groupId, keys, decision) { calls.push({keys:Array.prototype.slice.call(keys),decision}); };
window.test = { buildGroups, decisionDock, genderedRows, pairKeyList, groupHasSavedDecision, undecidedGroupHits };
})();`, sandbox);
const ui = sandbox.window.test;
function row(name, mission, decision = "", condition = "① 블로그 1건 배송형(구매평 필수 표시 없음)") {
  return { key:"test_1_" + name, "캐릭터":name, reviewMission:mission, "결정":decision, "신청조건":condition, "제목":"테스트", "유형":"배송형" };
}
function group(rows) {return ui.buildGroups(rows)[0];}
function buttons(dock) {
  const out = [];
  function visit(n) {if (n.tag === "button") out.push(n); (n.children || []).forEach(visit);}
  visit(dock);
  return out;
}
let g = group([row("강도윤","blog"),row("나누리","blog")]);
assert.equal(g.kind,"블로그");
let items = buttons(ui.decisionDock(g));
assert.equal(items.filter(x => x.attrs["data-choice"] === "accept").length, 2);
const pair = items.find(x => x.attrs["data-choice"] === "pair-accept");
assert.ok(pair);
pair.events.click();
assert.deepEqual(JSON.parse(JSON.stringify(calls.pop())), { keys:["test_1_강도윤","test_1_나누리"],decision:"수락" });
for (const mission of ["purchase","mixed"]) {
  g = group([row("강도윤",mission),row("나누리",mission),row("지니박",mission),row("박진영",mission)]);
  items = buttons(ui.decisionDock(g));
  assert.deepEqual(items.map(x => x.attrs["data-choice"]), ["accept","reject"]);
  assert.equal(items[0].textContent,"강도윤 수락");
  assert.equal(ui.genderedRows(g.id,"남").length,1);
  assert.equal(ui.genderedRows(g.id,"여").length,0);
  assert.equal(ui.pairKeyList(g).length,0);
  items[0].events.click();
  assert.deepEqual(JSON.parse(JSON.stringify(calls.pop())), {key:"test_1_강도윤",decision:"수락"});
}
g = group([row("강도윤","mixed"),row("나누리","mixed","수락"),row("지니박","mixed","거절")]);
items = buttons(ui.decisionDock(g));
// An invalid historical acceptance must not hide an undecided eligible Doyun
// from the candidate view or treat the record as Doyun's own decision.
assert.equal(ui.groupHasSavedDecision(g),false);
assert.equal(ui.undecidedGroupHits(g,"남","","","",false),true);
assert.equal(ui.undecidedGroupHits(g,"여","","","",false),false);
assert.equal(items.filter(x => x.attrs["data-choice"] === "accept").length,1);
const legacy = items.find(x => x.textContent === "나누리 기존 수락 취소");
assert.ok(legacy);
legacy.events.click();
assert.deepEqual(JSON.parse(JSON.stringify(calls.pop())), {key:"test_1_나누리",decision:""});
for (const mission of ["unknown","conflict",undefined]) {
  g = group([row("강도윤",mission), row("나누리",mission)]);
  assert.equal(buttons(ui.decisionDock(g)).length,0);
}
g = group([row("강도윤","blog"),row("나누리","mixed")]);
assert.equal(g.mission,"conflict");
assert.equal(buttons(ui.decisionDock(g)).length,0);
g = group([row("나누리","purchase")]);
assert.equal(buttons(ui.decisionDock(g)).length,0);
assert.equal(calls.length,0);
console.log("OK production purchase classification labels, eligible controls, paired and single click targets, legacy cancel and holds");
