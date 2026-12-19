import assert from "node:assert/strict";
import test from "node:test";
import { loadScript } from "./qml-script.mjs";

const scorer = loadScript(new URL("../Modals/DLauncherV2/Scorer.js", import.meta.url));
const catalog = loadScript(new URL("../Common/ActionCatalog.js", import.meta.url));
const transform = loadScript(new URL("../Modals/DLauncherV2/ItemTransformers.js", import.meta.url));

const defs = catalog.buildDefs({ themes: [], bluetoothDevices: [] });
const actionItems = defs.map(def => transform.transformActionItem(catalog.toItem(def, t => t), "On", "Apply", "Action"));
const apps = [
    { id: "wireshark.desktop", type: "app", name: "Wireshark", subtitle: "Network analyzer", section: "apps", keywords: ["network"] },
    { id: "blender.desktop", type: "app", name: "Blender", subtitle: "3D creation suite", section: "apps", keywords: ["3d"] },
    { id: "blueman.desktop", type: "app", name: "Blueman", subtitle: "Bluetooth Manager", section: "apps", keywords: ["bluetooth"] }
];

function ranked(query) {
    return scorer.scoreItems(apps.concat(actionItems), query, null).map(row => row.item);
}

test("apps outrank actions on short prefixes like 'wi' and 'bl'", () => {
    const wi = ranked("wi");
    assert.equal(wi[0].name, "Wireshark");
    assert.equal(wi[0].type, "app");
    const wiActionIdx = wi.findIndex(item => item.id === "action:network.wifi");
    assert.ok(wiActionIdx > 0, "Wi-Fi action should appear after Wireshark");
    assert.equal(scorer.actionsConfident(actionItems, scorer.bestTextScore(apps, "wi"), "wi"), false);

    const bl = ranked("bl");
    assert.equal(bl[0].name, "Blender");
    assert.equal(bl[0].type, "app");
    const btActionIdx = bl.findIndex(item => item.id === "action:bluetooth.power");
    assert.ok(btActionIdx > 0, "Bluetooth action should appear after Blender");
    assert.equal(scorer.actionsConfident(actionItems, scorer.bestTextScore(apps, "bl"), "bl"), false);

    const blu = ranked("blu");
    assert.equal(blu[0].name, "Blueman");
    assert.equal(blu[0].type, "app");
    assert.equal(scorer.actionsConfident(actionItems, scorer.bestTextScore(apps, "blu"), "blu"), false);
});

test("exact and full action queries surface and promote matching actions", () => {
    const wifi = ranked("wifi");
    assert.equal(wifi[0].id, "action:network.wifi");
    assert.equal(scorer.actionsConfident(actionItems, scorer.bestTextScore(apps, "wifi"), "wifi"), true);

    const toggleWifi = ranked("toggle wifi");
    assert.equal(toggleWifi[0].id, "action:network.wifi");
    assert.equal(scorer.actionsConfident(actionItems, scorer.bestTextScore(apps, "toggle wifi"), "toggle wifi"), true);

    const darkMode = ranked("dark mode");
    assert.equal(darkMode[0].id, "action:theme.dark");
    assert.equal(scorer.actionsConfident(actionItems, scorer.bestTextScore(apps, "dark mode"), "dark mode"), true);

    const mute = ranked("mute");
    assert.equal(mute[0].id, "action:audio.mute");
    assert.equal(scorer.actionsConfident(actionItems, scorer.bestTextScore(apps, "mute"), "mute"), true);
});

test("action live-state subtitle is not matched by search", () => {
    const wifiWithState = transform.transformActionItem(
        catalog.toItem(defs.find(d => d.id === "network.wifi"), t => t),
        "Current: Connected",
        "Apply",
        "Action"
    );
    assert.equal(scorer.textScore(wifiWithState, "connected"), 0, "subtitle 'Current: Connected' must not match");
    assert.equal(scorer.scoreItems([wifiWithState], "connected", null).length, 0);
});
