import { evaluate, waitFor } from "./harness.mjs";

export const dense = "#version=1&seed=42&nodeCount=50&sideCount=4&density=dense";
export const clean = `phase.textContent === "待出兵" && timer.textContent === "00:00" && speed.textContent === "1×" &&
    !document.querySelector("dialog[open], .army, .supply-line, .recent, .intercept, .selected, .aim.visible, .zoomed")`;

// Use the real game loop with controllable frame times. Disable bots for staged battles.
export function manualFrames(bots = true) {
    const request = window.requestAnimationFrame;
    const cancel = window.cancelAnimationFrame;
    let time = 0;
    let next;
    let id = 0;
    performance.now = () => time;
    window.requestAnimationFrame = callback => {
        if (next) throw Error("duplicate simulation loop");
        next = callback;
        return ++id;
    };
    window.cancelAnimationFrame = () => { next = null; };
    window.frameBy = ms => {
        time += ms;
        const callback = next;
        next = null;
        callback?.(time);
    };
    const decide = NodeWars.ai.decide;
    if (!bots) NodeWars.ai.decide = () => [];
    const step = NodeWars.engine.step;
    NodeWars.engine.step = (state, ...args) => {
        window.game = state;
        return step(state, ...args);
    };
    window.finishSimulation = () => {
        if (next) throw Error("stop the replay before restoring live frames");
        window.requestAnimationFrame = request;
        window.cancelAnimationFrame = cancel;
        delete performance.now;
        NodeWars.engine.step = step;
        NodeWars.ai.decide = decide;
        delete window.finishSimulation;
        delete window.frameBy;
        delete window.game;
    };
}

export function gameControls(client) {
    const read = expression => evaluate(client, expression);
    const wait = condition => waitFor(client, condition, "Node Wars timed out: " + condition);
    const initial = `document.querySelector('#phase').textContent === '待出兵' &&
        document.querySelector('#timer').textContent === '00:00' &&
        document.querySelectorAll('.point.neutral').length === 5 &&
        document.querySelector('[data-node=A].blue .troops')?.textContent === '30' &&
        document.querySelector('[data-node=G].orange .troops')?.textContent === '30' &&
        document.querySelector('#ratios [aria-pressed=true]').textContent === '50%' &&
        !document.querySelector('.army, .supply-line, .point.selected, dialog[open]')`;

    const metrics = (width, height) => client.send("Emulation.setDeviceMetricsOverride", {
        width, height, deviceScaleFactor: 1, mobile: width < 1000
    });

    async function center(selector) {
        return read(`(() => {
            const rect = document.querySelector('${selector}').getBoundingClientRect();
            return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        })()`);
    }

    const dispatchMouse = (type, point) => client.send("Input.dispatchMouseEvent", {
        type, ...point, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1
    });

    async function mouse(from, to) {
        const start = await center(`[data-node=${from}]`);
        const end = to ? await center(`[data-node=${to}]`) : start;
        await dispatchMouse("mousePressed", start);
        if (to) await dispatchMouse("mouseMoved", end);
        await dispatchMouse("mouseReleased", end);
    }

    async function touch(selector, cancel = false, drift = 0) {
        const point = await center(selector);
        await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
        if (drift) {
            await client.send("Input.dispatchTouchEvent", {
                type: "touchMove", touchPoints: [{ ...point, x: point.x + drift }]
            });
        }
        await client.send("Input.dispatchTouchEvent", { type: cancel ? "touchCancel" : "touchEnd", touchPoints: [] });
    }

    // Wait for Edge to finish moving the controls after a mobile resize.
    async function touchDialog(button, dialog) {
        await wait(`(async () => {
            await document.fonts.ready;
            const target = document.querySelector('${button}');
            const before = target.getBoundingClientRect();
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const { x, y, width, height } = target.getBoundingClientRect();
            return x === before.x && y === before.y && !target.disabled &&
                target.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        })()`);
        await touch(button);
        await wait(`document.querySelector('${dialog}').open`);
    }

    async function key(key, shift = false) {
        const code = { Tab: 9, Enter: 13, Escape: 27, " ": 32 }[key] ?? key.charCodeAt(0);
        const event = { key, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0 };
        const text = key === "Enter" ? "\r" : key.length === 1 ? key : "";
        await client.send("Input.dispatchKeyEvent", { type: "keyDown", ...event, text });
        await client.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
    }

    async function changeSides(count) {
        await read(`chooseMap.click(); presetMode.click(); document.querySelector('[data-map=first-encounter]').click();
            presetSides.value = '${count}'; presetSides.onchange(); playMap.click()`);
        await wait(`document.querySelectorAll('.sides h2').length === ${count} && phase.textContent === '待出兵'`);
    }

    async function restart() {
        await read("restart.click(); if (confirmRestart.open) confirmRestart.querySelector('.primary').click()");
        await wait(clean);
    }

    return { client, read, wait, initial, changeSides, restart, center, dispatchMouse, mouse, touch, touchDialog, metrics, key };
}
