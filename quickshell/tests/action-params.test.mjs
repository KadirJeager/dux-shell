import assert from "node:assert/strict";
import test from "node:test";
import { loadScript } from "./qml-script.mjs";

const params = loadScript(new URL("../Common/ActionParams.js", import.meta.url));
const plain = value => JSON.parse(JSON.stringify(value));

const PERCENT = [{ name: "percent", type: "percent", min: 0, max: 100 }];
const DURATION = [{ name: "duration", type: "duration", unit: "minutes", min: 1, max: 10080 }];
const INT = [{ name: "workspace", type: "int", min: 1, max: 99 }];

test("parse extracts percentages from digits, words, and clamping bounds", () => {
    assert.deepEqual(plain(params.parse("volume 40%", PERCENT)), { percent: 40 });
    assert.deepEqual(plain(params.parse("brightness 75 percent", PERCENT)), { percent: 75 });
    assert.deepEqual(plain(params.parse("volume twenty five per cent", PERCENT)), { percent: 25 });
    assert.deepEqual(plain(params.parse("volume one hundred", PERCENT)), { percent: 100 });
    assert.deepEqual(plain(params.parse("volume 150%", PERCENT)), { percent: 100 });
    assert.deepEqual(plain(params.parse("volume 30", PERCENT)), { percent: 30 });
    assert.deepEqual(plain(params.parse("volume", PERCENT)), {});
});

test("parse handles durations across seconds, minutes, hours, and half an hour", () => {
    assert.deepEqual(plain(params.parse("dnd 1h 30m", DURATION)), { duration: 90 });
    assert.deepEqual(plain(params.parse("keep awake 2 hours", DURATION)), { duration: 120 });
    assert.deepEqual(plain(params.parse("dnd 90 seconds", DURATION)), { duration: 1.5 });
    assert.deepEqual(plain(params.parse("dnd half an hour", DURATION)), { duration: 30 });
    assert.deepEqual(plain(params.parse("dnd 45", DURATION)), { duration: 45 });
    assert.deepEqual(plain(params.parse("dnd", DURATION)), {});
});

test("parse handles integers and ignores empty params", () => {
    assert.deepEqual(plain(params.parse("move to workspace 3", INT)), { workspace: 3 });
    assert.deepEqual(plain(params.parse("move to second workspace", INT)), { workspace: 2 });
    assert.deepEqual(plain(params.parse("move to workspace 120", INT)), { workspace: 99 });
    assert.deepEqual(plain(params.parse("volume 50%", [])), {});
});

test("intent reads English enable, disable, mute, and unmute verbs", () => {
    assert.equal(params.intent("enable wifi", false), "on");
    assert.equal(params.intent("turn on bluetooth", false), "on");
    assert.equal(params.intent("disable wifi", false), "off");
    assert.equal(params.intent("turn off night mode", false), "off");
    assert.equal(params.intent("wifi", false), "");
    assert.equal(params.intent("turn on and off", false), "");

    assert.equal(params.intent("mute", true), "on");
    assert.equal(params.intent("unmute", true), "off");
    assert.equal(params.intent("sound on", true), "off");
    assert.equal(params.intent("sound off", true), "on");
    assert.equal(params.intent("audio", true), "");
});
