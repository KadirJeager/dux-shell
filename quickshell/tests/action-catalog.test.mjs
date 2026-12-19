import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadScript } from "./qml-script.mjs";

const catalog = loadScript(new URL("../Common/ActionCatalog.js", import.meta.url));
const root = new URL("../", import.meta.url);

function build(input) {
    return catalog.buildDefs(Object.assign({
        themes: [{ name: "blue", label: "Blue" }],
        bluetoothDevices: [{ address: "aa:bb:cc:dd:ee:ff", name: "WH-1000XM5", icon: "headset" }]
    }, input));
}

function byId(defs, id) {
    const def = defs.find(d => d.id === id);
    assert.ok(def, "missing action " + id);
    return def;
}

function makeCtx(overrides = {}) {
    const calls = [];
    const rec = name => (...args) => {
        calls.push([name, ...args]);
        return true;
    };
    const ctx = {
        tr: term => term,
        theme: { isLightMode: false, currentTheme: "blue", matugenAvailable: true, dynamic: "dynamic", setLightMode: rec("setLightMode"), switchTheme: rec("switchTheme") },
        night: { nightModeEnabled: false, gammaControlAvailable: true, enableNightMode: rec("enableNight"), disableNightMode: rec("disableNight") },
        sessionData: { doNotDisturb: false, setDoNotDisturb: rec("setDnd") },
        audio: {
            sink: { audio: { muted: false } }, source: { audio: { muted: false } }, sinkVolumePercent: 30, sourceVolumePercent: 60,
            setVolume: rec("setVolume"), adjustDefaultSinkVolume: rec("adjustVolume"), toggleMute: rec("toggleMute"), setMicVolume: rec("setMicVolume"), toggleMicMute: rec("toggleMicMute")
        },
        mpris: { activePlayer: { isPlaying: true }, playPause: rec("playPause"), play: rec("play"), pause: rec("pause"), next: rec("next"), previousOrRewind: rec("previous") },
        brightness: {
            brightnessAvailable: true,
            devices: [{ id: "backlight:intel", name: "intel", class: "backlight" }, { id: "leds:tpacpi::kbd_backlight", name: "tpacpi::kbd_backlight", class: "leds" }],
            levels: { "backlight:intel": 50, "leds:tpacpi::kbd_backlight": 0 },
            getPreferredDevices() { return ["backlight:intel"]; },
            getCurrentDeviceInfoByName(id) { return this.devices.find(d => d.id === id) || null; },
            getDeviceBrightness(id) { return this.levels[id]; },
            brightnessMinimum: info => info && info.class === "backlight" ? 1 : 0,
            brightnessMaximum: () => 100,
            setGroupBrightness: rec("setGroupBrightness"), setBrightness: rec("setBrightness")
        },
        network: { networkAvailable: true, wifiAvailable: true, wifiEnabled: true, wifiToggling: false, cellularAvailable: false, cellularEnabled: false, cellularToggling: false, toggleWifiRadio: rec("toggleWifi"), toggleCellularRadio: rec("toggleCellular") },
        bluetooth: {
            available: true, enabled: true, setBluetoothEnabled: rec("setBluetooth"), connectDeviceWithTrust: rec("connectBluetooth"),
            pairedDevices: [{ address: "AA:BB:CC:DD:EE:FF", connected: false, disconnect: rec("disconnectBluetooth") }]
        },
        power: {
            available: true, availableProfiles: [0, 1, 2], currentProfile: 1,
            parseProfileSlug: slug => ({ "power-saver": 0, balanced: 1, performance: 2 })[slug] ?? -1,
            profileSlug: profile => ["power-saver", "balanced", "performance"][profile] ?? "unknown",
            applyProfile: rec("applyProfile")
        },
        sessionService: { inhibitorAvailable: true, idleInhibited: false, enableIdleInhibit: rec("inhibit"), disableIdleInhibit: rec("uninhibit") },
        compositor: {
            compositorDetected: true, isHyprland: false, isNiri: false, isMango: false, isSway: false, isScroll: false, isMiracle: false,
            powerOffMonitors: rec("monitorsOff"), getFocusedScreenName: () => "DP-1"
        },
        hyprlandService: { luaConfigActive: true, luaString: v => JSON.stringify(v), luaValue: v => typeof v === "number" ? String(v) : JSON.stringify(v) },
        hyprland: { dispatch: rec("hyprland") },
        niri: { send: rec("niri") },
        mango: { available: true, dispatch: rec("mango") },
        i3: { dispatch: rec("i3") },
        screenNames: () => ["DP-1", "HDMI-A-1"],
        exec: rec("exec")
    };
    for (const [key, value] of Object.entries(overrides))
        ctx[key] = Object.assign({}, ctx[key], value);
    ctx.calls = calls;
    return ctx;
}

const plain = value => JSON.parse(JSON.stringify(value));

test("every action has a unique id, English keywords, and no dms_power/dms_vpn duplicates", () => {
    const defs = build();
    const ids = new Set(defs.map(d => d.id));
    assert.equal(ids.size, defs.length);
    for (const forbidden of [
        "session.lock", "session.logout", "session.suspend",
        "session.hibernate", "session.reboot", "session.poweroff",
        "network.vpn"
    ]) {
        assert.equal(ids.has(forbidden), false, forbidden + " duplicates built-in launcher");
    }
    assert.equal(defs.some(d => d.id.startsWith("network.vpn:")), false, "VPN profiles belong to dms_vpn");
    for (const def of defs) {
        assert.ok(def.keywords.length >= 3, def.id + " needs keywords");
        assert.ok(def.icon && def.category, def.id);
        for (const kw of def.keywords)
            assert.match(kw, /^[\x20-\x7e]+$/, def.id + " keyword must be ASCII English: " + kw);
    }
});

test("items carry contract fields and param units", () => {
    const defs = build();
    const item = plain(catalog.toItem(byId(defs, "audio.volume.set"), t => t));
    assert.deepEqual(Object.keys(item).sort(), ["category", "icon", "id", "keywords", "params", "title"]);
    assert.deepEqual(item.params, [{ name: "percent", type: "percent", min: 0, max: 100, unit: "%" }]);
    const timer = plain(catalog.toItem(byId(defs, "notifications.dnd"), t => t));
    assert.equal(timer.params[0].unit, "minutes");
});

test("dynamic families come from real data and titles use the translator", () => {
    const defs = build();
    const tr = term => term === "Color scheme: %1" ? "Palette: %1" : term;
    assert.equal(catalog.toItem(byId(defs, "theme.scheme.blue"), tr).title, "Palette: Blue");
    assert.equal(catalog.toItem(byId(defs, "bluetooth.device:AA:BB:CC:DD:EE:FF"), tr).title, "Bluetooth: WH-1000XM5");
    assert.equal(build({ bluetoothDevices: [] }).some(d => d.id.startsWith("bluetooth.device:")), false);
});

test("dark mode follows typed intent and opposite side naming", () => {
    const def = byId(build(), "theme.dark");
    let ctx = makeCtx();
    assert.equal(catalog.stateText(def, ctx), "On");
    assert.equal(catalog.run(def, ctx, "turn off dark mode").ok, true);
    assert.deepEqual(ctx.calls, [["setLightMode", true, true, true]]);

    ctx = makeCtx();
    catalog.run(def, ctx, "dark mode");
    assert.deepEqual(ctx.calls, [["setLightMode", true, true, true]]);

    ctx = makeCtx();
    const same = plain(catalog.run(def, ctx, "enable dark mode"));
    assert.deepEqual(ctx.calls, []);
    assert.deepEqual(same, { ok: true, message: "Dark mode: On" });

    ctx = makeCtx();
    catalog.run(def, ctx, "light mode");
    assert.deepEqual(ctx.calls, [["setLightMode", true, true, true]]);

    ctx = makeCtx({ theme: { isLightMode: true } });
    catalog.run(def, ctx, "light mode");
    assert.deepEqual(ctx.calls, []);
});

test("notification verbs describe notifications rather than the switch", () => {
    const def = byId(build(), "notifications.dnd");
    const cases = [
        [false, "disable notifications", [["setDnd", true, 0]]],
        [true, "enable notifications", [["setDnd", false, 0]]],
        [false, "do not disturb on", [["setDnd", true, 0]]],
        [true, "do not disturb off", [["setDnd", false, 0]]],
        [false, "dnd 30m", [["setDnd", true, 30]]]
    ];
    for (const [on, query, expected] of cases) {
        const ctx = makeCtx({ sessionData: { doNotDisturb: on } });
        catalog.run(def, ctx, query);
        assert.deepEqual(plain(ctx.calls), expected, query);
    }
});

test("mute switches invert sound verbs", () => {
    const def = byId(build(), "audio.mute");
    let ctx = makeCtx({ audio: { sink: { audio: { muted: true } } } });
    assert.equal(catalog.stateText(def, ctx), "Muted");
    catalog.run(def, ctx, "unmute");
    assert.deepEqual(ctx.calls, [["toggleMute"]]);
    ctx = makeCtx();
    catalog.run(def, ctx, "unmute");
    assert.deepEqual(ctx.calls, []);
    catalog.run(def, ctx, "mute");
    assert.deepEqual(ctx.calls, [["toggleMute"]]);
});

test("volume and brightness require values when setting explicitly", () => {
    const defs = build();
    let ctx = makeCtx();
    assert.equal(catalog.run(byId(defs, "audio.volume.set"), ctx, "volume 40%").ok, true);
    assert.deepEqual(ctx.calls, [["setVolume", 40]]);

    ctx = makeCtx();
    const missing = plain(catalog.run(byId(defs, "audio.volume.set"), ctx, "volume"));
    assert.equal(missing.ok, false);
    assert.equal(missing.reason, "missing");

    ctx = makeCtx();
    catalog.run(byId(defs, "display.brightness.set"), ctx, "brightness 0%");
    assert.deepEqual(ctx.calls, [["setGroupBrightness", 1, ["backlight:intel"], false]]);
});

test("wifi radio reports busy while toggling", () => {
    const def = byId(build(), "network.wifi");
    let ctx = makeCtx({ network: { wifiToggling: true } });
    assert.equal(catalog.run(def, ctx, "wifi").reason, "busy");
    assert.deepEqual(ctx.calls, []);

    ctx = makeCtx();
    assert.equal(catalog.run(def, ctx, "toggle wifi").ok, true);
    assert.deepEqual(ctx.calls, [["toggleWifi"]]);
});

test("power profile actions remain available without duplicating dms_power", () => {
    const defs = build();
    const ctx = makeCtx();
    assert.equal(catalog.stateText(byId(defs, "power.profile.balanced"), ctx), "Active");
    assert.equal(catalog.stateText(byId(defs, "power.profile.performance"), ctx), "");
    assert.equal(catalog.run(byId(defs, "power.profile.performance"), ctx, "performance").ok, true);
    assert.deepEqual(ctx.calls, [["applyProfile", 2]]);
});

test("all SERVICE_MEMBERS exist in upstream service sources", () => {
    const members = catalog.serviceMembers();
    for (const [key, entry] of Object.entries(members)) {
        if (!entry.file)
            continue;
        const src = readFileSync(new URL(entry.file, root), "utf8");
        for (const member of entry.members)
            assert.match(src, new RegExp("\\b" + member + "\\b"), key + "." + member + " missing from " + entry.file);
    }
});

test("every term returned by termsOf is declared in ActionCatalogService._terms", () => {
    const serviceSource = readFileSync(new URL("Services/ActionCatalogService.qml", root), "utf8");
    const terms = catalog.termsOf(build());
    for (const term of terms) {
        const needle = JSON.stringify(term) + ": I18n.tr(" + JSON.stringify(term);
        assert.ok(serviceSource.includes(needle), "missing translation literal for: " + term);
    }
});

test("JS files avoid Array.prototype.flatMap for QV4 compatibility", () => {
    for (const file of ["Common/ActionCatalog.js", "Common/ActionParams.js", "Modals/DLauncherV2/Scorer.js", "Modals/DLauncherV2/ItemTransformers.js"]) {
        const src = readFileSync(new URL(file, root), "utf8");
        assert.equal(/\.flatMap\s*\(/.test(src), false, file + " must not use Array.prototype.flatMap");
    }
});
