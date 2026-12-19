import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";
import { loadScript } from "./qml-script.mjs";

const source = readFileSync(new URL("../Services/ActionCatalogService.qml", import.meta.url), "utf8");
const ActionCatalog = loadScript(new URL("../Common/ActionCatalog.js", import.meta.url));
const plain = value => JSON.parse(JSON.stringify(value));

function service() {
    const toasts = [];
    const warnings = [];
    const context = vm.createContext({
        ActionCatalog,
        ToastService: {
            showInfo: message => toasts.push(["info", message]),
            showError: (title, details) => toasts.push(["error", title, details])
        },
        log: {
            warn: (...args) => warnings.push(args.join(" ")),
            error: (...args) => warnings.push(args.join(" "))
        },
        items: [],
        revision: 0,
        _appliedKey: "",
        _catalogKey: "k1",
        _itemList: [],
        _defById: {},
        _terms: { "Dark mode": "Night theme" },
        _ctxObject: { tr: t => t }
    });
    vm.runInContext("var I18n = { tr: t => t }; String.prototype.arg = function(value) { return this.replace('%1', value); };", context);
    context.root = context;
    for (const match of source.matchAll(/^    function (\w+)\([^\n]*\) \{\n[\s\S]*?^    \}/gm))
        vm.runInContext(match[0], context);
    context.toasts = toasts;
    context.warnings = warnings;
    return context;
}

function expose(context, defs) {
    context._defById = Object.fromEntries(defs.map(d => [d.id, d]));
    context.items = defs.map(d => plain(ActionCatalog.toItem(d, t => t)));
}

test("revision moves only when the catalog key changes", () => {
    const s = service();
    s._itemList = [{ id: "a" }];
    s._sync();
    assert.equal(s.revision, 1);
    assert.deepEqual(plain(s.items), [{ id: "a" }]);
    s._itemList = [{ id: "a" }, { id: "b" }];
    s._sync();
    assert.equal(s.revision, 1, "same key keeps same revision");
    s._catalogKey = "k2";
    s._sync();
    assert.equal(s.revision, 2);
    assert.equal(s.items.length, 2);
});

test("execute runs actions, reports failures, and never throws", () => {
    const s = service();
    const ran = [];
    const okDef = { id: "test.ok", title: "Test OK", kind: "command", keywords: [], params: [], feedback: "toast", available: () => true, run: (_ctx, _values, query) => { ran.push(query); return { ok: true, message: "" }; } };
    const failDef = { id: "test.fail", title: "Test Fail", kind: "command", keywords: [], params: [], feedback: "toast", available: () => true, run: () => ({ ok: false, message: "", reason: "failed" }) };
    const offDef = { id: "test.off", title: "Test Off", kind: "command", keywords: [], params: [], feedback: "toast", available: () => false, run: () => ({ ok: true, message: "" }) };
    const boomDef = { id: "test.boom", title: "Test Boom", kind: "command", keywords: [], params: [], feedback: "toast", available: () => true, run: () => { throw new Error("boom"); } };
    expose(s, [okDef, failDef, offDef, boomDef]);

    assert.equal(s.execute("missing", ""), false);
    assert.equal(s.execute("test.ok", "run now"), true);
    assert.deepEqual(ran, ["run now"]);
    assert.deepEqual(plain(s.toasts), [["info", "Test OK"]]);

    s.toasts.length = 0;
    assert.equal(s.execute("test.fail", ""), false);
    assert.equal(s.execute("test.off", ""), false);
    assert.deepEqual(plain(s.toasts), [["error", "Test Fail", "Action failed"], ["error", "Test Off", "Not available"]]);

    s.toasts.length = 0;
    assert.equal(s.execute("test.boom", ""), false);
    assert.equal(s.warnings.length > 0, true);
    assert.equal(s.toasts[0][0], "error");
});

test("a missing required value tells the user an example", () => {
    const s = service();
    const dimDef = {
        id: "test.dim",
        title: "Brightness",
        kind: "command",
        keywords: [],
        params: [{ name: "percent", type: "percent", min: 0, max: 100, required: true, example: "40%" }],
        feedback: "osd",
        available: () => true,
        run: () => ({ ok: true, message: "" })
    };
    expose(s, [dimDef]);
    assert.equal(s.execute("test.dim", "brightness"), false);
    assert.deepEqual(plain(s.toasts), [["error", "Brightness", "Add a value, for example 40%"]]);
    assert.equal(s.execute("test.dim", "brightness 40%"), true);
});

test("availability, stateText, itemById, and _translate behave correctly", () => {
    const s = service();
    const def = { id: "test.state", title: "State", kind: "command", keywords: [], params: [], available: () => true, state: () => "Active" };
    expose(s, [def]);
    assert.equal(s.available("test.state"), true);
    assert.equal(s.available("missing"), false);
    assert.equal(s.stateText("test.state"), "Active");
    assert.equal(s.stateText("missing"), "");
    assert.equal(s.itemById("test.state").id, "test.state");
    assert.equal(s.itemById("missing"), null);
    assert.equal(s._translate("Dark mode"), "Night theme");
    assert.equal(s._translate("Other"), "Other");
});
