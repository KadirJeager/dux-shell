.pragma library
.import "ActionParams.js" as ActionParams

// Pure catalog of the shell's directly runnable launcher actions. Nothing here
// reaches a service by name: every call goes through the `ctx` object that
// ActionCatalogService builds from the real singletons, so the same code runs
// against fakes in tests. Titles and state words are English terms that the
// service translates through `ctx.tr`.

const TOGGLE_STATE = { on: "On", off: "Off" };

// ctx.<key>.<member> uses below, checked against the service sources by a
// test. file "" marks a type that lives in Quickshell itself.
const SERVICE_MEMBERS = {
    theme: { file: "Common/Theme.qml", members: ["isLightMode", "setLightMode", "switchTheme", "currentTheme", "matugenAvailable", "dynamic"] },
    night: { file: "Services/NightModeService.qml", members: ["nightModeEnabled", "gammaControlAvailable", "enableNightMode", "disableNightMode"] },
    sessionData: { file: "Common/SessionData.qml", members: ["doNotDisturb", "setDoNotDisturb"] },
    audio: { file: "Services/AudioService.qml", members: ["sink", "source", "sinkVolumePercent", "sourceVolumePercent", "setVolume", "adjustDefaultSinkVolume", "toggleMute", "setMicVolume", "toggleMicMute"] },
    mpris: { file: "Services/MprisController.qml", members: ["activePlayer", "playPause", "play", "pause", "next", "previousOrRewind"] },
    brightness: { file: "Services/BrightnessService.qml", members: ["brightnessAvailable", "devices", "getPreferredDevices", "getCurrentDeviceInfoByName", "getDeviceBrightness", "brightnessMinimum", "brightnessMaximum", "setGroupBrightness", "setBrightness"] },
    network: { file: "Services/NetworkService.qml", members: ["networkAvailable", "wifiAvailable", "wifiEnabled", "wifiToggling", "toggleWifiRadio", "cellularAvailable", "cellularEnabled", "cellularToggling", "toggleCellularRadio"] },
    bluetooth: { file: "Services/BluetoothService.qml", members: ["available", "enabled", "setBluetoothEnabled", "pairedDevices", "connectDeviceWithTrust"] },
    power: { file: "Services/PowerProfileWatcher.qml", members: ["available", "availableProfiles", "currentProfile", "parseProfileSlug", "profileSlug", "applyProfile"] },
    sessionService: { file: "Services/SessionService.qml", members: ["inhibitorAvailable", "idleInhibited", "enableIdleInhibit", "disableIdleInhibit"] },
    compositor: { file: "Services/CompositorService.qml", members: ["compositorDetected", "isHyprland", "isNiri", "isMango", "isSway", "isScroll", "isMiracle", "powerOffMonitors", "getFocusedScreenName"] },
    hyprlandService: { file: "Services/HyprlandService.qml", members: ["luaConfigActive", "luaString", "luaValue"] },
    hyprland: { file: "", members: ["dispatch"] },
    niri: { file: "Services/NiriService.qml", members: ["send"] },
    mango: { file: "Services/MangoService.qml", members: ["available", "dispatch"] },
    i3: { file: "", members: ["dispatch"] }
};

function serviceMembers() {
    return SERVICE_MEMBERS;
}

function formatTerm(term, arg) {
    return arg === undefined || arg === null ? term : String(term).replace("%1", arg);
}

function toggle(spec) {
    return Object.assign({
        kind: "toggle",
        params: [],
        keywords: [],
        stateOn: TOGGLE_STATE.on,
        stateOff: TOGGLE_STATE.off,
        invert: false,
        invertWhen: [],
        opposite: [],
        valueImpliesOn: false,
        feedback: "toast",
        available: () => true
    }, spec);
}

function command(spec) {
    return Object.assign({
        kind: "command",
        params: [],
        keywords: [],
        feedback: "toast",
        available: () => true
    }, spec);
}

const OK = { ok: true, message: "" };

function fail(reason, extra) {
    return Object.assign({ ok: false, message: "", reason: reason }, extra || {});
}

function stateOf(ctx, on, spec) {
    return ctx.tr(on ? spec.stateOn : spec.stateOff);
}

// ---- audio -----------------------------------------------------------------

function sinkAudio(ctx) {
    return ctx.audio.sink ? ctx.audio.sink.audio : null;
}

function sourceAudio(ctx) {
    return ctx.audio.source ? ctx.audio.source.audio : null;
}

function percentText(value) {
    return Math.round(value) + "%";
}

// ---- brightness ------------------------------------------------------------

function displayTargets(ctx) {
    if (!ctx.brightness.brightnessAvailable)
        return [];
    return (ctx.brightness.getPreferredDevices() || []).filter(id => {
        const info = id ? ctx.brightness.getCurrentDeviceInfoByName(id) : null;
        return info && info.class !== "leds";
    });
}

function displayMinimum(ctx, id) {
    const info = ctx.brightness.getCurrentDeviceInfoByName(id);
    return info && (info.class === "backlight" || info.class === "ddc") ? 1 : 0;
}

function setDisplayBrightness(ctx, percent) {
    const targets = displayTargets(ctx);
    if (targets.length === 0)
        return fail("unavailable");
    const value = Math.max(displayMinimum(ctx, targets[0]), Math.min(100, percent));
    ctx.brightness.setGroupBrightness(value, targets, false);
    return OK;
}

function stepDisplayBrightness(ctx, step, direction) {
    const targets = displayTargets(ctx);
    if (targets.length === 0)
        return fail("unavailable");
    const info = ctx.brightness.getCurrentDeviceInfoByName(targets[0]);
    const current = ctx.brightness.getDeviceBrightness(targets[0]);
    const next = current + direction * step;
    const low = ctx.brightness.brightnessMinimum(info);
    const high = ctx.brightness.brightnessMaximum(info);
    ctx.brightness.setGroupBrightness(Math.max(low, Math.min(high, next)), targets, false);
    return OK;
}

function ledDevice(ctx, pattern) {
    if (!ctx.brightness.brightnessAvailable)
        return null;
    return (ctx.brightness.devices || []).find(d => d.class === "leds" && pattern.test(String(d.name || "") + " " + String(d.id || ""))) || null;
}

const KEYBOARD_LED = /kbd|keyboard/i;
const FLASH_LED = /flash|torch/i;

function ledToggle(spec, pattern) {
    return toggle(Object.assign({
        valueImpliesOn: true,
        available: ctx => ledDevice(ctx, pattern) !== null,
        get: ctx => {
            const device = ledDevice(ctx, pattern);
            return device !== null && ctx.brightness.getDeviceBrightness(device.id) > 0;
        },
        set: (ctx, on, values) => {
            const device = ledDevice(ctx, pattern);
            if (!device)
                return fail("unavailable");
            ctx.brightness.setBrightness(on ? (values.percent === undefined ? 100 : values.percent) : 0, device.id, false);
            return OK;
        }
    }, spec));
}

// ---- radios ----------------------------------------------------------------

function radios(ctx) {
    const list = [];
    if (ctx.network.networkAvailable && ctx.network.wifiAvailable)
        list.push({
            enabled: () => ctx.network.wifiEnabled,
            toggle: () => ctx.network.toggleWifiRadio(),
            busy: () => ctx.network.wifiToggling
        });
    if (ctx.network.networkAvailable && ctx.network.cellularAvailable)
        list.push({
            enabled: () => ctx.network.cellularEnabled,
            toggle: () => ctx.network.toggleCellularRadio(),
            busy: () => ctx.network.cellularToggling
        });
    if (ctx.bluetooth.available)
        list.push({
            enabled: () => ctx.bluetooth.enabled,
            toggle: () => ctx.bluetooth.setBluetoothEnabled(!ctx.bluetooth.enabled),
            busy: () => false
        });
    return list;
}

// ---- power profiles --------------------------------------------------------

function powerProfile(slug, title, keywords, icon) {
    return command({
        id: "power.profile." + slug,
        title: title,
        keywords: keywords,
        icon: icon,
        category: "power",
        feedback: "osd",
        available: ctx => ctx.power.available && ctx.power.availableProfiles.indexOf(ctx.power.parseProfileSlug(slug)) !== -1,
        state: ctx => ctx.power.profileSlug(ctx.power.currentProfile) === slug ? ctx.tr("Active") : "",
        run: ctx => ctx.power.applyProfile(ctx.power.parseProfileSlug(slug)) ? OK : fail("failed")
    });
}

// ---- windows ---------------------------------------------------------------

function windowBackend(ctx) {
    if (ctx.compositor.isHyprland)
        return ctx.hyprlandService.luaConfigActive ? "hyprland" : "";
    if (ctx.compositor.isNiri)
        return "niri";
    if (ctx.compositor.isMango)
        return ctx.mango.available ? "mango" : "";
    if (ctx.compositor.isSway || ctx.compositor.isScroll || ctx.compositor.isMiracle)
        return "i3";
    return "";
}

function otherScreen(ctx) {
    const names = ctx.screenNames();
    if (names.length < 2)
        return "";
    const index = names.indexOf(ctx.compositor.getFocusedScreenName());
    return names[(index + 1) % names.length];
}

function windowAction(spec, perBackend) {
    return command(Object.assign({
        category: "window",
        available: ctx => perBackend[windowBackend(ctx)] !== undefined,
        run: (ctx, values) => {
            const backend = windowBackend(ctx);
            const send = perBackend[backend];
            if (!send)
                return fail("unavailable");
            return send(ctx, values) === false ? fail("failed") : OK;
        }
    }, spec));
}

const NIRI_ACTION = (name, args) => ctx => ctx.niri.send({ Action: { [name]: args } });

const WINDOW_BACKENDS = {
    close: {
        hyprland: ctx => ctx.hyprland.dispatch("hl.dsp.window.close()"),
        niri: NIRI_ACTION("CloseWindow", { id: null }),
        mango: ctx => ctx.mango.dispatch("killclient"),
        i3: ctx => ctx.i3.dispatch("kill")
    },
    fullscreen: {
        hyprland: ctx => ctx.hyprland.dispatch("hl.dsp.window.fullscreen({ mode = \"fullscreen\", action = \"toggle\" })"),
        niri: NIRI_ACTION("FullscreenWindow", { id: null }),
        mango: ctx => ctx.mango.dispatch("togglefullscreen"),
        i3: ctx => ctx.i3.dispatch("fullscreen toggle")
    },
    float: {
        hyprland: ctx => ctx.hyprland.dispatch("hl.dsp.window.float({ action = \"toggle\" })"),
        niri: NIRI_ACTION("ToggleWindowFloating", { id: null }),
        mango: ctx => ctx.mango.dispatch("togglefloating"),
        i3: ctx => ctx.i3.dispatch("floating toggle")
    },
    workspace: {
        hyprland: (ctx, values) => ctx.hyprland.dispatch("hl.dsp.window.move({ workspace = " + (values.workspace === undefined ? "\"+1\"" : ctx.hyprlandService.luaValue(values.workspace)) + ", follow = true })"),
        niri: (ctx, values) => values.workspace === undefined ? ctx.niri.send({ Action: { MoveWindowToWorkspaceDown: { focus: true } } }) : ctx.niri.send({ Action: { MoveWindowToWorkspace: { window_id: null, reference: { Index: values.workspace }, focus: true } } }),
        mango: (ctx, values) => ctx.mango.dispatch(values.workspace === undefined ? "tagtoright" : "tag," + values.workspace),
        i3: (ctx, values) => ctx.i3.dispatch(values.workspace === undefined ? "move container to workspace next" : "move container to workspace number " + values.workspace)
    },
    screen: {
        hyprland: ctx => {
            const target = otherScreen(ctx);
            return target === "" ? false : ctx.hyprland.dispatch("hl.dsp.window.move({ monitor = " + ctx.hyprlandService.luaString(target) + ", follow = true })");
        },
        niri: ctx => {
            const target = otherScreen(ctx);
            return target === "" ? false : ctx.niri.send({ Action: { MoveWindowToMonitor: { id: null, output: target } } });
        },
        i3: ctx => {
            const target = otherScreen(ctx);
            return target === "" ? false : ctx.i3.dispatch("move container to output \"" + target.replace(/["\\]/g, "\\$&") + "\"");
        }
    }
};

function screenshot(mode, title, keywords, icon) {
    return command({
        id: "screenshot." + mode,
        title: title,
        keywords: keywords,
        icon: icon,
        category: "screenshot",
        feedback: "osd",
        run: ctx => {
            ctx.exec(["dms", "screenshot", mode]);
            return OK;
        }
    });
}

function mediaCommand(id, title, keywords, icon, act) {
    return command({
        id: "media." + id,
        title: title,
        keywords: keywords,
        icon: icon,
        category: "media",
        feedback: "osd",
        available: ctx => !!ctx.mpris.activePlayer,
        run: ctx => {
            act(ctx);
            return OK;
        }
    });
}

// ---- the static catalog ----------------------------------------------------
// Power session actions (lock, logout, suspend, hibernate, reboot, poweroff)
// live in the built-in dms_power launcher, and VPN connections live in dms_vpn.

function staticDefs() {
    return [
        toggle({
            id: "theme.dark",
            title: "Dark mode",
            keywords: ["dark", "dark mode", "light mode", "theme", "night theme"],
            icon: "dark_mode",
            category: "appearance",
            opposite: ["light"],
            get: ctx => !ctx.theme.isLightMode,
            set: (ctx, on) => {
                ctx.theme.setLightMode(!on, true, true);
                return OK;
            }
        }),
        toggle({
            id: "display.nightlight",
            title: "Night mode",
            keywords: ["night light", "night mode", "blue light", "warm", "eye strain"],
            icon: "nightlight",
            category: "display",
            available: ctx => ctx.night.gammaControlAvailable,
            get: ctx => ctx.night.nightModeEnabled,
            set: (ctx, on) => {
                if (on)
                    ctx.night.enableNightMode();
                else
                    ctx.night.disableNightMode();
                return OK;
            }
        }),
        toggle({
            id: "notifications.dnd",
            title: "Do not disturb",
            keywords: ["do not disturb", "dnd", "notifications", "silence", "focus"],
            icon: "notifications_off",
            category: "notifications",
            invertWhen: ["notif"],
            valueImpliesOn: true,
            params: [{ name: "duration", type: "duration", unit: "minutes", min: 1, max: 10080 }],
            get: ctx => ctx.sessionData.doNotDisturb,
            set: (ctx, on, values) => {
                ctx.sessionData.setDoNotDisturb(on, values.duration || 0);
                return OK;
            }
        }),

        command({
            id: "audio.volume.set",
            title: "Volume",
            keywords: ["volume", "sound", "speaker", "audio"],
            icon: "volume_up",
            category: "audio",
            feedback: "osd",
            params: [{ name: "percent", type: "percent", min: 0, max: 100, required: true, example: "40%" }],
            available: ctx => !!sinkAudio(ctx),
            state: ctx => sinkAudio(ctx) ? (sinkAudio(ctx).muted ? ctx.tr("Muted") : percentText(ctx.audio.sinkVolumePercent)) : "",
            run: (ctx, values) => {
                ctx.audio.setVolume(values.percent);
                return OK;
            }
        }),
        command({
            id: "audio.volume.up",
            title: "Volume up",
            keywords: ["volume up", "louder", "increase volume", "raise volume"],
            icon: "volume_up",
            category: "audio",
            feedback: "osd",
            params: [{ name: "step", type: "int", min: 1, max: 100 }],
            available: ctx => !!sinkAudio(ctx),
            state: ctx => sinkAudio(ctx) ? percentText(ctx.audio.sinkVolumePercent) : "",
            run: (ctx, values) => {
                ctx.audio.adjustDefaultSinkVolume(values.step === undefined ? 5 : values.step, 1);
                return OK;
            }
        }),
        command({
            id: "audio.volume.down",
            title: "Volume down",
            keywords: ["volume down", "quieter", "decrease volume", "lower volume"],
            icon: "volume_down",
            category: "audio",
            feedback: "osd",
            params: [{ name: "step", type: "int", min: 1, max: 100 }],
            available: ctx => !!sinkAudio(ctx),
            state: ctx => sinkAudio(ctx) ? percentText(ctx.audio.sinkVolumePercent) : "",
            run: (ctx, values) => {
                ctx.audio.adjustDefaultSinkVolume(values.step === undefined ? 5 : values.step, -1);
                return OK;
            }
        }),
        toggle({
            id: "audio.mute",
            title: "Mute",
            keywords: ["mute", "unmute", "silence", "sound off"],
            icon: "volume_off",
            category: "audio",
            invert: true,
            stateOn: "Muted",
            stateOff: "Unmuted",
            feedback: "osd",
            available: ctx => !!sinkAudio(ctx),
            get: ctx => !!(sinkAudio(ctx) && sinkAudio(ctx).muted),
            set: ctx => {
                ctx.audio.toggleMute();
                return OK;
            }
        }),
        toggle({
            id: "audio.mic.mute",
            title: "Microphone mute",
            keywords: ["microphone", "mic", "mute mic", "toggle mic"],
            icon: "mic_off",
            category: "audio",
            invert: true,
            stateOn: "Muted",
            stateOff: "Unmuted",
            feedback: "osd",
            available: ctx => !!sourceAudio(ctx),
            get: ctx => !!(sourceAudio(ctx) && sourceAudio(ctx).muted),
            set: ctx => {
                ctx.audio.toggleMicMute();
                return OK;
            }
        }),
        command({
            id: "audio.mic.volume",
            title: "Microphone volume",
            keywords: ["microphone volume", "mic level", "input volume"],
            icon: "mic",
            category: "audio",
            feedback: "osd",
            params: [{ name: "percent", type: "percent", min: 0, max: 100, required: true, example: "60%" }],
            available: ctx => !!sourceAudio(ctx),
            state: ctx => sourceAudio(ctx) ? percentText(ctx.audio.sourceVolumePercent) : "",
            run: (ctx, values) => {
                ctx.audio.setMicVolume(values.percent);
                return OK;
            }
        }),

        command({
            id: "media.playpause",
            title: "Play/Pause",
            keywords: ["play", "pause", "music", "media", "song"],
            icon: "play_pause",
            category: "media",
            feedback: "osd",
            available: ctx => !!ctx.mpris.activePlayer,
            state: ctx => ctx.mpris.activePlayer ? ctx.tr(ctx.mpris.activePlayer.isPlaying ? "Playing" : "Paused") : "",
            run: ctx => {
                ctx.mpris.playPause();
                return OK;
            }
        }),
        mediaCommand("play", "Play", ["play", "resume", "continue"], "play_arrow", ctx => ctx.mpris.play()),
        mediaCommand("pause", "Pause", ["pause", "hold", "media pause"], "pause", ctx => ctx.mpris.pause()),
        mediaCommand("next", "Next", ["next", "skip", "next song"], "skip_next", ctx => ctx.mpris.next()),
        mediaCommand("previous", "Previous", ["previous", "back", "last song"], "skip_previous", ctx => ctx.mpris.previousOrRewind()),

        command({
            id: "display.brightness.set",
            title: "Brightness",
            keywords: ["brightness", "screen", "backlight"],
            icon: "brightness_6",
            category: "display",
            feedback: "osd",
            params: [{ name: "percent", type: "percent", min: 0, max: 100, required: true, example: "40%" }],
            available: ctx => displayTargets(ctx).length > 0,
            state: ctx => {
                const targets = displayTargets(ctx);
                return targets.length > 0 ? percentText(ctx.brightness.getDeviceBrightness(targets[0])) : "";
            },
            run: (ctx, values) => setDisplayBrightness(ctx, values.percent)
        }),
        command({
            id: "display.brightness.up",
            title: "Brightness up",
            keywords: ["brighter", "increase brightness", "brightness up"],
            icon: "brightness_high",
            category: "display",
            feedback: "osd",
            params: [{ name: "step", type: "int", min: 1, max: 100 }],
            available: ctx => displayTargets(ctx).length > 0,
            run: (ctx, values) => stepDisplayBrightness(ctx, values.step === undefined ? 10 : values.step, 1)
        }),
        command({
            id: "display.brightness.down",
            title: "Brightness down",
            keywords: ["dimmer", "decrease brightness", "brightness down"],
            icon: "brightness_low",
            category: "display",
            feedback: "osd",
            params: [{ name: "step", type: "int", min: 1, max: 100 }],
            available: ctx => displayTargets(ctx).length > 0,
            run: (ctx, values) => stepDisplayBrightness(ctx, values.step === undefined ? 10 : values.step, -1)
        }),
        ledToggle({
            id: "keyboard.backlight",
            title: "Keyboard backlight",
            keywords: ["keyboard light", "keyboard backlight", "backlit"],
            icon: "keyboard",
            category: "display",
            feedback: "osd",
            params: [{ name: "percent", type: "percent", min: 0, max: 100 }]
        }, KEYBOARD_LED),
        ledToggle({
            id: "light.flashlight",
            title: "Flashlight",
            keywords: ["flashlight", "torch", "lamp", "flash"],
            icon: "flashlight_on",
            category: "light"
        }, FLASH_LED),

        toggle({
            id: "network.wifi",
            title: "Wi-Fi",
            keywords: ["wifi", "wi-fi", "toggle wifi", "wireless", "internet", "network"],
            icon: "wifi",
            category: "network",
            feedback: "service",
            available: ctx => ctx.network.networkAvailable && ctx.network.wifiAvailable,
            get: ctx => ctx.network.wifiEnabled,
            set: ctx => {
                if (ctx.network.wifiToggling)
                    return fail("busy");
                ctx.network.toggleWifiRadio();
                return OK;
            }
        }),
        toggle({
            id: "bluetooth.power",
            title: "Bluetooth",
            keywords: ["bluetooth", "toggle bluetooth", "wireless headphones", "pairing"],
            icon: "bluetooth",
            category: "network",
            available: ctx => ctx.bluetooth.available,
            get: ctx => ctx.bluetooth.enabled,
            set: (ctx, on) => {
                ctx.bluetooth.setBluetoothEnabled(on);
                return OK;
            }
        }),
        toggle({
            id: "network.airplane",
            title: "Airplane mode",
            keywords: ["airplane", "flight mode", "offline", "radio"],
            icon: "airplanemode_active",
            category: "network",
            feedback: "toast",
            available: ctx => radios(ctx).length > 0,
            get: ctx => {
                const list = radios(ctx);
                return list.length > 0 && list.every(radio => !radio.enabled());
            },
            set: (ctx, on) => {
                const list = radios(ctx);
                if (list.some(radio => radio.busy()))
                    return fail("busy");
                for (const radio of list) {
                    if (radio.enabled() === on)
                        radio.toggle();
                }
                return OK;
            }
        }),

        powerProfile("power-saver", "Power Saver", ["power saver", "battery saver", "save battery"], "battery_saver"),
        powerProfile("balanced", "Balanced", ["balanced", "default power", "normal power"], "balance"),
        powerProfile("performance", "Performance", ["performance", "fast", "gaming", "boost"], "speed"),

        command({
            id: "display.off",
            title: "Turn off displays",
            keywords: ["screen off", "monitor off", "display off"],
            icon: "desktop_access_disabled",
            category: "display",
            feedback: "osd",
            available: ctx => ctx.compositor.compositorDetected,
            run: ctx => {
                ctx.compositor.powerOffMonitors();
                return OK;
            }
        }),
        toggle({
            id: "session.keepawake",
            title: "Keep Awake",
            keywords: ["keep awake", "caffeine", "prevent sleep", "stay awake", "idle inhibit"],
            icon: "coffee",
            category: "session",
            valueImpliesOn: true,
            params: [{ name: "duration", type: "duration", unit: "minutes", min: 1, max: 10080 }],
            available: ctx => ctx.sessionService.inhibitorAvailable,
            get: ctx => ctx.sessionService.idleInhibited,
            set: (ctx, on, values) => {
                if (on)
                    ctx.sessionService.enableIdleInhibit(values.duration || 0);
                else
                    ctx.sessionService.disableIdleInhibit();
                return OK;
            }
        }),

        windowAction({
            id: "window.close",
            title: "Close Window",
            keywords: ["close window", "close", "quit", "kill window"],
            icon: "close",
            feedback: "osd"
        }, WINDOW_BACKENDS.close),
        windowAction({
            id: "window.fullscreen",
            title: "Fullscreen",
            keywords: ["fullscreen", "full screen", "maximize"],
            icon: "fullscreen",
            feedback: "osd"
        }, WINDOW_BACKENDS.fullscreen),
        windowAction({
            id: "window.float",
            title: "Floating",
            keywords: ["floating", "float", "tile", "untile"],
            icon: "picture_in_picture_alt",
            feedback: "osd"
        }, WINDOW_BACKENDS.float),
        windowAction({
            id: "window.move-workspace",
            title: "Move window to workspace",
            keywords: ["move window", "send to workspace", "workspace"],
            icon: "drive_file_move",
            feedback: "osd",
            params: [{ name: "workspace", type: "int", min: 1, max: 99, example: "2" }]
        }, WINDOW_BACKENDS.workspace),
        windowAction({
            id: "window.move-screen",
            title: "Move window to monitor",
            keywords: ["move to monitor", "other screen", "second display", "external monitor"],
            icon: "monitor",
            feedback: "osd",
            available: ctx => ctx.screenNames().length > 1 && windowBackend(ctx) !== "" && WINDOW_BACKENDS.screen[windowBackend(ctx)] !== undefined
        }, WINDOW_BACKENDS.screen),

        screenshot("region", "Screenshot: Region", ["screenshot", "region", "snip", "crop"], "screenshot_region"),
        screenshot("full", "Screenshot: Screen", ["screenshot", "full screen", "print screen"], "screenshot_monitor"),
        screenshot("window", "Screenshot: Window", ["screenshot window", "window capture", "capture window"], "screenshot"),
        screenshot("all", "Screenshot: All screens", ["screenshot all", "all monitors", "all screens"], "devices"),
        screenshot("scroll", "Screenshot: Scrolling", ["scrolling screenshot", "long screenshot", "scroll capture"], "swap_vert")
    ];
}

// ---- dynamic families ------------------------------------------------------

function themeDefs(themes) {
    return (themes || []).map(theme => command({
        id: "theme.scheme." + theme.name,
        title: "Color scheme: %1",
        titleArg: theme.label,
        titleArgTranslated: true,
        keywords: [String(theme.label).toLowerCase(), "color scheme", "accent color", "theme color", "palette"],
        icon: "palette",
        category: "appearance",
        feedback: "toast",
        state: ctx => ctx.theme.currentTheme === theme.name ? ctx.tr("Active") : "",
        run: ctx => {
            ctx.theme.switchTheme(theme.name);
            return OK;
        }
    })).concat([command({
            id: "theme.scheme.dynamic",
            title: "Color scheme: %1",
            titleArg: "Dynamic",
            titleArgTranslated: true,
            keywords: ["dynamic colors", "wallpaper colors", "material you", "matugen"],
            icon: "wallpaper",
            category: "appearance",
            feedback: "toast",
            available: ctx => ctx.theme.matugenAvailable,
            state: ctx => ctx.theme.currentTheme === ctx.theme.dynamic ? ctx.tr("Active") : "",
            run: ctx => {
                ctx.theme.switchTheme(ctx.theme.dynamic);
                return OK;
            }
        })]);
}

function findBluetoothDevice(ctx, address) {
    return (ctx.bluetooth.pairedDevices || []).find(d => String(d.address || "").toUpperCase() === address) || null;
}

function bluetoothDefs(devices) {
    return (devices || []).filter(d => d && d.address).map(device => {
        const address = String(device.address).toUpperCase();
        return toggle({
            id: "bluetooth.device:" + address,
            title: "Bluetooth: %1",
            titleArg: device.name || address,
            keywords: [String(device.name || address).toLowerCase(), "bluetooth", "connect"],
            icon: device.icon || "bluetooth_connected",
            category: "bluetooth",
            stateOn: "Connected",
            stateOff: "Disconnected",
            available: ctx => ctx.bluetooth.available && ctx.bluetooth.enabled && findBluetoothDevice(ctx, address) !== null,
            get: ctx => {
                const found = findBluetoothDevice(ctx, address);
                return found !== null && found.connected === true;
            },
            set: (ctx, on) => {
                const found = findBluetoothDevice(ctx, address);
                if (!found)
                    return fail("unavailable");
                if (on)
                    ctx.bluetooth.connectDeviceWithTrust(found);
                else
                    found.disconnect();
                return OK;
            }
        });
    });
}

// ---- assembling and running ------------------------------------------------

function buildDefs(input) {
    const source = input || {};
    return staticDefs().concat(themeDefs(source.themes), bluetoothDefs(source.bluetoothDevices));
}

function titleOf(def, tr) {
    if (def.literalTitle)
        return def.title;
    const arg = def.titleArg === undefined ? undefined : (def.titleArgTranslated ? tr(def.titleArg) : def.titleArg);
    return formatTerm(tr(def.title), arg);
}

function toItem(def, tr) {
    return {
        id: def.id,
        title: titleOf(def, tr),
        keywords: def.keywords.slice(),
        icon: def.icon,
        category: def.category,
        params: def.params.map(spec => ({ name: spec.name, type: spec.type, min: spec.min, max: spec.max, unit: spec.unit || (spec.type === "percent" ? "%" : spec.type === "duration" ? "minutes" : "") }))
    };
}

function isAvailable(def, ctx) {
    try {
        return def.available(ctx) === true;
    } catch (error) {
        return false;
    }
}

function stateText(def, ctx) {
    try {
        if (def.kind === "toggle")
            return def.available(ctx) ? stateOf(ctx, def.get(ctx), def) : "";
        return def.state ? def.state(ctx) : "";
    } catch (error) {
        return "";
    }
}

// Terms every translation table must offer: titles, state words, plus the
// fixed vocabulary of the states above.
const FIXED_TERMS = ["On", "Off", "Active", "Muted", "Unmuted", "Playing", "Paused", "Connected", "Disconnected", "Dynamic"];

function termsOf(defs) {
    const terms = {};
    for (const term of FIXED_TERMS)
        terms[term] = true;
    for (const def of defs) {
        if (!def.literalTitle)
            terms[def.title] = true;
        if (def.kind === "toggle") {
            terms[def.stateOn] = true;
            terms[def.stateOff] = true;
        }
    }
    return Object.keys(terms);
}

function wordsOf(query) {
    return ActionParams.fold(query).match(/[a-z]+/g) || [];
}

// A switch whose verbs describe the thing it controls rather than the switch:
// "disable notifications" turns Do Not Disturb on.
function mutesSound(def, query) {
    if (def.invert)
        return true;
    return def.invertWhen.length > 0 && wordsOf(query).some(word => def.invertWhen.some(prefix => word.indexOf(prefix) === 0));
}

function desiredState(def, query, wanted, current) {
    // "light mode" names the other side of the switch; the bare name toggles.
    if (def.opposite.length > 0 && wordsOf(query).some(word => def.opposite.indexOf(word) !== -1))
        return wanted === "off";
    return wanted === "" ? !current : wanted === "on";
}

// Executes `def` for the text the user typed. Returns {ok, message, reason}:
// message is the confirmation to show when the shell has no OSD of its own.
function run(def, ctx, query) {
    if (!isAvailable(def, ctx))
        return fail("unavailable");
    const values = ActionParams.parse(query, def.params);
    for (const spec of def.params) {
        if (spec.required && values[spec.name] === undefined)
            return fail("missing", { param: spec });
    }
    let outcome;
    if (def.kind === "toggle") {
        const current = !!def.get(ctx);
        const wanted = ActionParams.intent(query, mutesSound(def, query));
        const valued = def.valueImpliesOn && Object.keys(values).length > 0 && wanted !== "off";
        const target = valued ? true : desiredState(def, query, wanted, current);
        if (target === current && !valued)
            return { ok: true, message: def.feedback === "toast" ? titleOf(def, ctx.tr) + ": " + stateOf(ctx, current, def) : "" };
        outcome = def.set(ctx, target, values);
        if (outcome.ok)
            outcome = { ok: true, message: def.feedback === "toast" ? titleOf(def, ctx.tr) + ": " + stateOf(ctx, target, def) : "" };
        return outcome;
    }
    outcome = def.run(ctx, values, query);
    if (outcome.ok && def.feedback === "toast" && outcome.message === "")
        outcome = { ok: true, message: titleOf(def, ctx.tr) };
    return outcome;
}
