// Checked-against: ultra_page.mjs, vendor/linkedom.cjs. Every way an element can join the page is seen, so a kept miss is never wrong.
import {test} from "node:test"; import assert from "node:assert/strict"; import {createRequire} from "node:module";
import {pageVersion, idFinder} from "./ultra_page.mjs";
const {parseHTML} = createRequire(import.meta.url)("./vendor/linkedom.cjs");
const page = () => { const {document} = parseHTML("<!doctype html><html><body><div id=\"a\"><p id=\"b\">x</p></div></body></html>"), version = pageVersion(document); return {document, version, find: idFinder(document, version), a: document.querySelector("#a"), b: document.querySelector("#b")}; };
const mk = d => { const e = d.createElement("canvas"); e.id = "new"; return e; };
const ways = {
  appendChild: p => p.a.appendChild(mk(p.document)), append: p => p.a.append(mk(p.document)), prepend: p => p.a.prepend(mk(p.document)),
  insertBefore: p => p.a.insertBefore(mk(p.document), p.b), before: p => p.b.before(mk(p.document)), after: p => p.b.after(mk(p.document)),
  replaceWith: p => p.b.replaceWith(mk(p.document)), replaceChild: p => p.a.replaceChild(mk(p.document), p.b), replaceChildren: p => p.a.replaceChildren(mk(p.document)),
  innerHTML: p => { p.a.innerHTML = "<i><canvas id=\"new\"></canvas></i>"; }, outerHTML: p => { p.b.outerHTML = "<canvas id=\"new\"></canvas>"; },
  insertAdjacentHTML: p => p.a.insertAdjacentHTML("beforeend", "<canvas id=\"new\"></canvas>"), insertAdjacentElement: p => p.a.insertAdjacentElement("afterbegin", mk(p.document)),
  fragment: p => { const f = p.document.createDocumentFragment(); f.append(mk(p.document)); p.a.append(f); },
  "built off the page, then joined": p => { const d = p.document.createElement("div"); d.append(mk(p.document)); p.find("new"); p.a.append(d); },
  "id property": p => { p.b.id = "new"; }, setAttribute: p => p.b.setAttribute("id", "new"),
  setAttributeNode: p => { const t = p.document.createAttribute("id"); t.value = "new"; p.b.setAttributeNode(t); }};
for (const [name, add] of Object.entries(ways)) test("found after: " + name, () => { const p = page(); assert.equal(p.find("new"), null); assert.equal(p.find("new"), null); add(p); const e = p.find("new"); assert.ok(e, "a kept miss hid a new element"); assert.equal(e.id, "new"); });
test("a miss is walked for once while only text and style change", () => { const p = page(); p.find("new"); const v = p.version(); p.b.textContent = "12"; p.b.setAttribute("style", "color:red"); p.b.style.width = "4px"; p.b.hidden = true; assert.equal(p.version(), v); });
test("an element taken off the page is not returned, and one that comes back is", () => { const p = page(); assert.equal(p.find("b"), p.b); p.b.remove(); assert.equal(p.find("b"), null); p.a.append(p.b); assert.equal(p.find("b"), p.b); });
test("a layer mark written later is a change", () => { const p = page(); const v = p.version(); p.b.setAttribute("data-ultra-layer", "x"); assert.ok(p.version() > v); const w = p.version(); p.b.removeAttribute("data-ultra-layer"); assert.ok(p.version() > w); });
