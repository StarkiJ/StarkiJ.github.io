import assert from "node:assert/strict";

const dense = "#version=1&seed=42&nodeCount=50&sideCount=4&density=dense";
const clean = `phase.textContent === "待出兵" && timer.textContent === "00:00" && speed.textContent === "1×" &&
    !document.querySelector("dialog[open], .army, .supply-line, .recent, .intercept, .selected, .aim.visible, .zoomed")`;

// Use the real game loop with controllable frame times. Only scripted replays supply orders.
export function manualFrames(orders) {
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
    if (orders) NodeWars.ai.decide = state => orders.filter(order => order.tick === state.tick);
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

export async function runRelease(controls) {
    const { client, read, wait, initial } = controls;
    const url = await read("location.href.split('#')[0]");
    async function visit(address = url, { manual = true } = {}) {
        await read("window.leaving = true");
        if (await read("location.href.split('#')[0]") === address.split("#")[0]) {
            await read(`history.replaceState(null, "", ${JSON.stringify(address)})`);
            await client.send("Page.reload");
        } else {
            await client.send("Page.navigate", { url: address });
        }
        await wait("!window.leaving && document.readyState === 'complete' && document.querySelector('.point')");
        if (manual) await read(`(${manualFrames})()`);
    }
    async function restart() {
        await read("restart.click(); if (confirmRestart.open) confirmRestart.querySelector('.primary').click()");
        await wait(clean);
    }
    const tools = { ...controls, visit, restart, url };
    await read("localStorage.removeItem(NodeWars.preferences.key)");
    await visit();
    await wait(initial);
    await runGestures(tools);
    await runKeyboard(tools);
    await runCommandInterval(tools);
    await runTimingControls(tools);
    await runHardSupply(tools);
    await runPreferences(tools);
    await runLayouts(tools);
    await runDenseMap(tools);
    await runBattles(tools);
    await runSpectating(tools);
    await runOffline(tools);
}

async function runGestures({ client, read, wait, center, dispatchMouse, mouse, touch, key, metrics, restart, visit, url }) {
    const point = id => center(`[data-node=${id}] .hit`);
    const fingers = (type, ...touchPoints) => client.send("Input.dispatchTouchEvent", { type, touchPoints });
    const idle = "!document.querySelector('.aim.visible, .selected, .army, .supply-line') && phase.textContent === '待出兵'";
    const drag = async (a, b) => {
        await dispatchMouse("mousePressed", a);
        await dispatchMouse("mouseMoved", b);
    };
    const a = await point("A");
    const b = await point("B");
    await read("board.addEventListener('pointerdown', e => window.contact = e.pointerId)");
    for (const interrupt of ["board.releasePointerCapture(contact)", "window.dispatchEvent(new Event('blur'))",
        "window.dispatchEvent(new Event('resize'))", "pause.click(); resume.click()"]) {
        await drag(a, b);
        assert.ok(await read("!!document.querySelector('.aim.visible.snapped')"));
        await read(interrupt);
        await dispatchMouse("mouseReleased", b);
        assert.ok(await read(idle));
    }

    for (const [from, steps] of [["A", 60], ["D", 54]]) {
        if (from === "D") await visit(url + dense);
        for (const zoom of [false, true]) {
            for (const method of ["click", "drag", "supply"]) {
                if (zoom) {
                    const pivot = await point(from);
                    await client.send("Input.dispatchMouseEvent", { type: "mouseWheel", ...pivot, deltaX: 0, deltaY: -125 });
                    await wait("board.classList.contains('zoomed')");
                    const after = await point(from);
                    assert.ok(Math.hypot(after.x - pivot.x, after.y - pivot.y) < 1);
                    const blank = await read("(() => { const r = board.getBoundingClientRect(); return { x: r.left+4, y: r.bottom-5 }; })()");
                    const end = { x: blank.x + 25, y: blank.y + 12 };
                    await drag(blank, end);
                    await dispatchMouse("mouseReleased", end);
                    assert.ok(await read(idle));
                    assert.ok((await point(from)).x > after.x);
                }
                if (method === "supply") await key("5");
                if (method === "click") {
                    await mouse(from);
                    await mouse("B");
                } else {
                    const target = await point("B");
                    await drag(await point(from), target);
                    assert.ok(await read("!!document.querySelector('.aim.snapped.visible') && !!document.querySelector('[data-node=B].aimed')"));
                    await dispatchMouse("mouseReleased", target);
                }
                if (method === "supply") {
                    await read("frameBy(1000)");
                    assert.deepEqual(await read("[game.tick, game.armies.filter(a => a.side === 'blue').length, document.querySelectorAll('.supply-line').length]"), [30, 0, 1]);
                    await read("frameBy(34)");
                    assert.equal(await read("game.armies.find(a => a.side === 'blue').start"), 30);
                    if (zoom) await key("2");
                    await mouse(from);
                    assert.ok(await read("!stopSupply.hidden && !!document.querySelector('.selected')"));
                    await mouse(from);
                    await read("frameBy(100)");
                    assert.ok(await read("!document.querySelector('.supply-line, .selected, .aim.visible') && stopSupply.hidden"));
                    assert.deepEqual(await read("game.armies.filter(a => a.side === 'blue').map(a => a.start)"), [30]);
                    assert.match(await read("hint.textContent"), /已停止持续派兵/);
                } else {
                    await read("frameBy(100)");
                    assert.deepEqual(await read("game.armies.filter(a => a.side === 'blue').map(a => [a.from,a.to,a.troops,a.arrival])"), [[from, "B", 15, steps]]);
                }
                await restart();
            }
        }
        await read("zoomIn.click(); zoomIn.click()");
        const blank = await read("(() => { const r = board.getBoundingClientRect(); return { x: r.left+5, y: r.top+5 }; })()");
        const far = { x: -2000, y: -2000 };
        await drag(blank, far);
        await dispatchMouse("mouseReleased", far);
        assert.ok(await read(`(() => {
            const {a, e, f} = document.querySelector('.world').transform.baseVal.consolidate().matrix;
            return Math.abs(e - 900*(1-a)) < .01 && Math.abs(f - board.viewBox.baseVal.height*(1-a)) < .01;
        })()`));
        await read("zoomOut.click(); fitMap.click()");
        await wait(clean);
    }

    await metrics(390, 844);
    await client.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    await visit();
    await wait("board.viewBox.baseVal.height === 646");
    const releases = [];
    await read("board.addEventListener('pointerup', e => window.lifted.push(e.isPrimary))");
    for (const supply of [false, true]) {
        for (const reverse of [false, true]) {
            await read("window.lifted = []");
            if (supply) await key("5");
            // Restarting can move the board when the browser restores focus or scroll.
            const start = await point("A");
            const end = await point("B");
            const id = reverse ? 2 : 1;
            const one = { ...end, id };
            const two = { x: end.x + 80, y: end.y, id: 3 - id };
            await fingers("touchStart", { ...start, id });
            await fingers("touchMove", one);
            await wait("document.querySelector('.aim.snapped.visible')");
            await fingers("touchStart", one, two);
            assert.ok(await read(idle));
            await fingers("touchMove", { ...one, x: one.x - 24 }, { ...two, x: two.x + 24 });
            await wait("document.querySelector('.world').getCTM().a / board.getCTM().a > 1.55");
            const zoomed = await point("B");
            assert.ok(Math.hypot(zoomed.x - end.x + 24, zoomed.y - end.y) < 2,
                `Pinch anchor drift: ${JSON.stringify({ supply, reverse, end, zoomed })}`);
            await fingers("touchEnd");
            releases.push(await read("lifted.join()"));
            assert.ok(await read(idle));
            await touch("#fitMap");
            await wait("!board.classList.contains('zoomed')");
            await touch("[data-node=A]", false, 8);
            await touch("[data-node=B]");
            await read("frameBy(100)");
            assert.equal(await read(supply ? "document.querySelectorAll('.supply-line').length" : "game.armies.filter(a => a.side === 'blue').length"), 1);
            if (supply) {
                await touch("[data-node=A]", false, 8);
                await touch("[data-node=A]");
                await read("frameBy(1100)");
                assert.ok(await read(`!board.classList.contains("zoomed") && !game.nodes.A.supply &&
                    !document.querySelector('.supply-line, .selected, .army.blue')`));
            }
            await restart();
        }
    }
    assert.equal(new Set(releases).size, 2, "test primary-first and secondary-first release");
    await fingers("touchStart", await point("A"));
    await fingers("touchMove", await point("B"));
    await fingers("touchCancel");
    assert.ok(await read(idle));
    await client.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await metrics(1440, 1000);
}

async function runKeyboard({ read, wait, key, visit }) {
    await visit();
    async function tabTo(selector, back = false) {
        for (let i = 0; i < 30; i++) {
            if (await read(`document.activeElement.matches('${selector}:focus-visible')`)) return;
            await key("Tab", back);
        }
        assert.fail("Could not focus " + selector);
    }
    async function activate(selector, back, command = "Enter") {
        await tabTo(selector, back);
        await key(command);
    }
    await activate("#zoomIn");
    await key("Enter");
    assert.ok(await read("board.classList.contains('zoomed')"));
    await tabTo("[data-node=G]");
    assert.ok(await read(`(() => {
        const r = document.activeElement.getBoundingClientRect();
        return r.right <= board.getBoundingClientRect().right && document.activeElement.getAttribute("aria-label").includes("G，橙方，30 兵");
    })()`));
    await activate("[data-node=A]", true);
    await key("Escape");
    await activate("[data-node=A]", false, " ");
    await key("2");
    await activate("[data-node=B]");
    await read("frameBy(100)");
    assert.equal(await read("game.armies[0].troops"), 15);
    await key("5");
    await activate("[data-node=A]", true);
    await activate("[data-node=B]");
    assert.match(await read("hint.textContent"), /冷却中.*0.1 秒/);
    assert.ok(await read("document.querySelector('[data-node=A].selected') && !game.nodes.A.supply"));
    await read("frameBy(100)");
    assert.doesNotMatch(await read("hint.textContent"), /冷却中/);
    await key("Enter");
    await read("frameBy(50)");
    await activate("[data-node=A]", true);
    assert.match(await read("document.activeElement.getAttribute('aria-label')"), /持续派兵至 B/);
    await activate("#stopSupply");
    await read("frameBy(50)");
    assert.equal(await read("document.querySelectorAll('.supply-line').length"), 0);
    await activate("#pause");
    await key("1");
    assert.ok(await read("document.activeElement === resume && supply.getAttribute('aria-pressed') === 'true'"));
    await activate("#resume");
    await activate("#restart");
    await activate("#confirmRestart .primary");
    await wait(clean);
    await activate("#chooseMap", true);
    await activate("#randomMode");
    await tabTo("#mapSeed");
    await key("1");
    await key("2");
    await key("3");
    await key("4");
    await key("5");
    assert.equal(await read("mapSeed.value"), "12345");
    await key("Escape");
    await wait(clean + " && document.activeElement === chooseMap");
    assert.ok(await read("document.querySelector('#ratios [aria-pressed=true]')?.textContent === '50%'"));
}

async function runCommandInterval({ read, wait, key, mouse, restart, visit }) {
    await visit();
    const changeCommandInterval = async (seconds, action = "apply") => {
        await read(`aiPace.click(); commandInterval.value = ${seconds};
            commandInterval.dispatchEvent(new Event('input', { bubbles: true }))`);
        assert.equal(await read("commandInterval.getAttribute('aria-valuetext')"), seconds ? seconds + " 秒" : "不限制");
        await read(`paceDialog.querySelector('[value=${action}]').click()`);
        await wait("!paceDialog.open && phase.textContent !== '已暂停'");
    };
    await mouse("A", "B");
    await key("5");
    await mouse("A", "C"); // Still in the same frame as the first order.
    assert.match(await read("hint.textContent"), /冷却中.*0.2 秒/);
    await read("frameBy(200)");
    assert.ok(await read("game.tick === 6 && !game.nodes.A.supply"));
    assert.deepEqual(await read("game.armies.map(a => [a.side, a.start])"), [["blue", 0], ["orange", 0]]);
    await mouse("C");
    await read("frameBy(100)");
    assert.equal(await read("game.nodes.A.supply.to"), "C");
    await changeCommandInterval(0, "cancel");
    assert.equal(await read("game.commandTicks"), 6);
    await changeCommandInterval(1.5);
    assert.ok(await read("game.commandTicks === 45 && NodeWars.rules.commandWait(game, 'blue') === 42"));
    await mouse("A");
    await mouse("A");
    await read("speed.click(); frameBy(200)");
    assert.ok(await read("!game.nodes.A.supply && NodeWars.rules.commandWait(game, 'blue') === 30"));
    await restart();
    await mouse("A", "B");
    await read("frameBy(100)");
    assert.ok(await read("game.commandTicks === 45 && game.armies.filter(a => a.side === 'blue').length === 1"));
    await changeCommandInterval(0);
    await key("5");
    await mouse("A", "C");
    await read("frameBy(100)");
    assert.equal(await read("game.nodes.A.supply.to"), "C");
    await visit();
    await read("aiPace.click(); document.querySelector('[data-pace=normal]').click()");
    assert.equal(await read("commandInterval.value"), "0");
    await key("Escape");
    await wait(clean);
    await mouse("A", "B");
    await key("5");
    await mouse("A", "C");
    await read("frameBy(100)");
    assert.ok(await read("game.commandTicks === 0 && game.armies.filter(a => a.side === 'blue').length === 1 && game.nodes.A.supply.to === 'C'"));
    await read("localStorage.removeItem(NodeWars.preferences.key)");
    await visit();
}

async function runTimingControls({ read, wait, mouse, visit, restart }) {
    assert.match(await read("aiPace.title"), /普通.*等待 0 秒，决策间隔 1 秒/);
    await read("frameBy(1000)");
    assert.ok(await read(clean));
    await mouse("A", "B");
    await read("frameBy(1100)");
    assert.deepEqual(await read("game.armies.map(a => [a.side, a.start])"), [["blue", 0], ["orange", 0], ["orange", 30]]);
    await restart();
    await read("aiPace.click()");
    for (const [id, min, max] of [["commandInterval", 0, 2], ["firstDelay", 0, 5], ["aiInterval", 0, 5]]) {
        const values = await read(`(() => {
            const input = document.getElementById('${id}');
            const minus = input.previousElementSibling;
            const plus = input.nextElementSibling;
            const output = paceDialog.querySelector('output[for="${id}"]');
            const snapshot = () => [input.valueAsNumber, output.value, input.getAttribute('aria-valuetext'),
                minus.disabled, plus.disabled];
            input.value = input.min;
            input.dispatchEvent(new Event("input"));
            const low = snapshot();
            plus.click();
            const up = snapshot();
            input.value = input.max;
            input.dispatchEvent(new Event("input"));
            const high = snapshot();
            minus.click();
            return [input.step, low, up, high, snapshot()];
        })()`);
        const expected = v => {
            const text = id === "commandInterval" && v === 0 ? "不限制" : v + " 秒";
            return [v, text, text, v === min, v === max];
        };
        assert.deepEqual(values, ["0.1", expected(min), expected(min + 0.1), expected(max), expected(max - 0.1)]);
    }
    await read(`commandInterval.value = 0.2; firstDelay.value = 4; firstDelay.nextElementSibling.click();
        aiInterval.value = 0.8; aiInterval.previousElementSibling.click(); paceDialog.querySelector('.primary').click()`);
    await wait(clean);
    await visit();
    await wait(clean);
    assert.match(await read("aiPace.title"), /普通.*等待 4.1 秒，决策间隔 0.7 秒/);
    await mouse("A", "B");
    await read("frameBy(4900)");
    assert.deepEqual(await read("game.armies.filter(a => a.side === 'orange').map(a => a.start)"), [123, 144]);
    await read("aiPace.click(); firstDelay.value = 0; aiInterval.value = 0; paceDialog.querySelector('.primary').click()");
    await wait("!paceDialog.open && phase.textContent === '对战中'");
    await visit();
    await wait(clean);
    assert.match(await read("aiPace.title"), /等待 0 秒，决策间隔 0 秒/);
    await read("frameBy(1000)");
    assert.ok(await read(clean));
    await mouse("A", "B");
    await read("frameBy(300)");
    assert.deepEqual(await read("game.armies.map(a => [a.side, a.start])"), [["blue", 0], ["orange", 0], ["orange", 6]]);
    await read("localStorage.removeItem(NodeWars.preferences.key)");
    await visit();
    await wait(clean);
}

async function runHardSupply({ read, wait, key, mouse, visit }) {
    await read(`aiPace.click(); document.querySelector('[data-pace=hard]').click();
        aiInterval.value = 0.5; paceDialog.querySelector('.primary').click()`);
    await wait(clean + " && aiPace.textContent.includes('困难')");
    await visit();
    await wait(clean);
    assert.match(await read("aiPace.title"), /困难.*决策间隔 0.5 秒/);
    await key("5");
    await mouse("A", "B");
    await read("frameBy(4100)");
    assert.ok(await read("game.nodes.A.supply && game.nodes.G.supply && !stopSupply.checkVisibility()"));
    assert.ok(await read("!!document.querySelector('.supply-line.orange[data-from=G][data-to=E]')"));
    assert.doesNotMatch(await read("hint.textContent"), /双击 G/);
    await read("frameBy(1000)");
    assert.ok(await read("game.armies.some(a => a.side === 'orange' && a.from === 'G' && a.start === 150)"));
    await read("aiPace.click(); document.querySelector('[data-pace=normal]').click()");
    assert.equal(await read("aiInterval.value"), "0.5");
    await read("paceDialog.querySelector('.primary').click()");
    await wait("phase.textContent === '对战中' && aiPace.textContent.includes('普通')");
    await read("frameBy(100)");
    assert.ok(await read("game.nodes.A.supply && !game.nodes.G.supply && !document.querySelector('.supply-line.orange')"));
    assert.doesNotMatch(await read("hint.textContent"), /已停止持续派兵/);
    await read("localStorage.removeItem(NodeWars.preferences.key)");
    await visit();
    await wait(clean);
}

async function runPreferences({ read, wait, key, mouse, restart, visit, url }) {
    const values = `[mapName.textContent, sideCount.value, aiPace.querySelector('span').textContent,
        document.querySelector('#ratios [aria-pressed=true]')?.textContent, speed.textContent]`;
    const hard = ["初次交锋", "2", "困难", "75%", "1×"];
    await read("aiPace.click(); document.querySelector('[data-pace=hard]').click(); paceDialog.querySelector('.primary').click()");
    await wait(clean + " && aiPace.textContent.includes('困难')");
    await key("3");
    await read("speed.click(); zoomIn.click(); frameBy(5000)");
    assert.equal(await read("phase.textContent"), "待出兵");
    await key("5");
    await mouse("A", "B");
    await read("frameBy(550)");
    assert.equal(await read("game.tick"), 33);
    await restart();
    assert.deepEqual(await read(values), hard);
    await mouse("A", "B");
    await read("frameBy(100)");
    assert.equal(await read("game.armies[0].troops"), 22);
    await read("chooseMap.click(); document.querySelector('[data-map=ring]').click(); playMap.click()");
    await wait(clean + " && mapName.textContent === '环形战争'");
    await visit(url + dense);
    assert.deepEqual(await read(values), ["随机地图", "4", ...hard.slice(2)]);
    await key("1");
    await key("3");
    await restart();
    await visit();
    assert.deepEqual(await read(values), ["环形战争", "3", ...hard.slice(2)]);
    await mouse("A", "B");
    await read(`frameBy(400); location.hash = '${dense}'`);
    await wait("mapDialog.open");
    await read("frameBy(5000)");
    await key("Escape");
    await wait("!location.hash && phase.textContent === '对战中'");
    assert.equal(await read("game.tick"), 12);
    await read("chooseMap.click(); document.querySelector('[data-map=first-encounter]').click(); playMap.click()");
    await wait(clean + " && !sideCount.hidden");
    await read(`sideCount.value = '4'; sideCount.dispatchEvent(new Event('change'));
        aiPace.click(); firstDelay.value = 5; aiInterval.value = 3; paceDialog.querySelector('.primary').click()`);
    await wait(clean + " && aiPace.textContent.includes('困难') && aiPace.title.includes('决策间隔 3 秒')");
    await read(`location.hash = '${dense}'`);
    await wait("document.querySelectorAll('.point').length === 50");
    await read("location.hash = ''");
    await wait("!sideCount.hidden && sideCount.value === '4' && document.querySelector('[data-node=B].purple')");
    await read("chooseMap.click(); document.querySelector('[data-map=triad]').click()");
    await key("Escape");
    await wait(clean);
    await read("aiPace.click(); document.querySelector('[data-pace=easy]').click()");
    await key("Escape");
    await wait(clean);
    await visit();
    assert.deepEqual(await read(values), ["初次交锋", "4", "困难", "75%", "1×"]);
    for (const [count, starts] of [[3, ["A", "D", "G"]], [4, ["A", "B", "F", "G"]]]) {
        await read(`sideCount.value = '${count}'; sideCount.dispatchEvent(new Event('change')); chooseMap.click()`);
        const card = "#mapList [aria-pressed=true]";
        assert.equal(await read(`document.querySelector('${card} small').textContent`), `7 点 · ${count} 方`);
        assert.deepEqual(await read(`d3.selectAll('${card} circle:not(.neutral)').data().map(n => n.id)`), starts);
        await read("playMap.click()");
        await wait(clean + " && document.activeElement === chooseMap");
        assert.equal(await read("sideCount.value"), String(count));
        await visit();
        assert.deepEqual(await read("[...document.querySelectorAll('.point:not(.neutral)')].map(p => p.dataset.node)"), starts);
    }
    await mouse("A", "C");
    await read("frameBy(5000)");
    assert.equal(await read("game.nextId"), 2);
    await read("frameBy(100)");
    assert.ok(await read("game.armies.some(a => a.start === 150)"));
    await read("frameBy(3000)");
    assert.ok(await read("game.armies.some(a => a.start === 240)"));

    await visit(url + dense);
    await read("chooseMap.click(); playMap.click()");
    await wait(clean);
    await visit();
    assert.deepEqual(await read(values), ["随机地图", "4", "困难", "75%", "1×"]);
    assert.equal(await read("document.querySelectorAll('.route').length"), 95);
    await read("chooseMap.click(); playMap.click()");
    await wait(clean + " && !!location.hash");
    assert.equal(await read("location.hash"), dense);
    await read("localStorage.removeItem(NodeWars.preferences.key)");
}

async function runLayouts({ read, wait, metrics, visit, url }) {
    for (const hash of ["", dense]) {
        // Hit testing needs native paints after resizing and scrolling. No battle is running.
        await visit(url + hash, { manual: false });
        if (!hash) await read("sideCount.value='4'; sideCount.dispatchEvent(new Event('change'))");
        for (const [width, height] of [[1440, 1000], [320, 640], [375, 667], [390, 844], [640, 320], [844, 390]]) {
            await metrics(width, height);
            await wait("board.viewBox.baseVal.height === Number(getComputedStyle(board).getPropertyValue('--board-height'))");
            // Mobile viewport restoration can undo a scroll issued in the resize frame.
            await wait(`(async () => {
                await document.fonts.ready;
                const paint = () => new Promise(resolve => requestAnimationFrame(resolve));
                const root = document.scrollingElement;
                await paint();
                window.scrollTo({ top: root.scrollHeight, behavior: "instant" });
                await paint();
                await paint();
                return Math.abs(root.scrollHeight - root.clientHeight - root.scrollTop) <= 1;
            })()`);
            const layout = await read(`(() => {
                const items = document.querySelectorAll(".sides h2, #ratios button, #pause, #zoomIn, #zoomOut, #fitMap, #speed, .point .hit");
                const missed = [];
                for (const el of items) {
                    const r = el.getBoundingClientRect();
                    const at = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2);
                    if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight || !el.contains(at)) {
                        missed.push({ target: el.id || el.closest('.point')?.dataset.node || el.textContent,
                            bounds: [r.left, r.top, r.right, r.bottom], hit: at?.id || at?.getAttribute('class') || at?.tagName });
                    }
                }
                return { width: innerWidth, height: innerHeight, scrollY, contentHeight: document.documentElement.scrollHeight,
                    contentWidth: document.documentElement.scrollWidth,
                    sides: document.querySelectorAll(".sides h2").length, missed };
            })()`);
            assert.ok(layout.width === width && layout.height === height && layout.contentWidth <= width &&
                layout.sides === 4 && !layout.missed.length,
                `controls and nodes at ${width} × ${height} ${hash}: ${JSON.stringify(layout)}`);
        }
    }
    await metrics(1440, 1000);
    await read("localStorage.removeItem(NodeWars.preferences.key)");
}

async function runDenseMap({ read, wait, mouse, metrics, restart, visit, url, dispatchMouse }) {
    await visit(url + dense);
    for (let i = 0; i < 3; i++) {
        await read("speed.click(); zoomIn.click(); zoomIn.click()");
        await mouse("D", "B");
        await read("frameBy(200); supply.click()");
        await mouse("D", "B");
        await read("frameBy(650)");
        assert.equal(await read("document.querySelectorAll('.supply-line').length"), 1);
        const blank = await read("(() => {const r = board.getBoundingClientRect(); return {x:r.x+5,y:r.y+5}})()");
        const end = { x: blank.x - 30, y: blank.y - 20 };
        await dispatchMouse("mousePressed", blank);
        await dispatchMouse("mouseMoved", end);
        await dispatchMouse("mouseReleased", end);
        assert.ok(await read("document.querySelector('.world').getCTM().e < 0"));
        await metrics(390, 844);
        await wait("board.viewBox.baseVal.height === 790");
        await read("zoomOut.click(); frameBy(1200)");
        await metrics(844, 390);
        await wait("board.viewBox.baseVal.height === 530");
        await read("fitMap.click(); frameBy(3500)");
        assert.ok(await read(`(() => {
            const armies = [...board.querySelectorAll('.army')];
            return game.tick === 333 && armies.length === game.armies.length &&
                armies.every((el, i) => el.__data__.id === game.armies[i].id && !el.getAttribute('transform').includes("NaN"));
        })()`));
        await metrics(1440, 1000);
        await restart();
        await read("chooseMap.click(); presetMode.click(); document.querySelector('[data-map=ring]').click(); playMap.click()");
        await wait(clean + " && mapName.textContent === '环形战争'");
        await read(`location.hash = '${dense}'`);
        await wait(clean + " && document.querySelectorAll('.point').length === 50");
    }
}

async function runBattles({ client, read, visit, mouse, restart }) {
    await read("localStorage.removeItem(NodeWars.preferences.key)");
    for (const motion of ["no-preference", "reduce"]) {
        await client.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: motion }] });
        await visit(undefined, { manual: false });
        // Script both sides so the computer doesn't send an extra army on the first step.
        await read(`(${manualFrames})([])`);
        await mouse("A", "B");
        await read(`frameBy(100);
            game.armies[0].troops = 13;
            game.armies.push({ id: 2, side: 'orange', troops: 8, from: 'B', to: 'A', start: 0, arrival: 60 });
            game.nextId = 3; frameBy(1450)`);
        assert.match(await read("hint.textContent"), /A ↔ B 拦截 · 各损 8/);
        assert.equal(await read("document.querySelector('.army.blue').textContent"), "5");
        await read("game.nodes.B.owner='orange'; game.nodes.B.troops=5; frameBy(450)");
        assert.match(await read("hint.textContent"), /B 战平转中立 · 共损 10/);
        if (motion === "reduce") assert.equal(await read("board.getAnimations({subtree:true}).length"), 0);
        await restart();
        await read("supply.click()");
        await mouse("A", "B");
        await read(`frameBy(100); game.nodes.B.owner = "blue"; game.nodes.A.troops = 1;
            game.armies.push({ id: 1, side: 'orange', troops: 3, from: 'B', to: 'A', start: -30, arrival: 30 });
            frameBy(900)`);
        assert.match(await read("hint.textContent"), /起点失守 A → B 断线 · 共损 4/);
        assert.ok(await read("!document.querySelector('.supply-line') && !!document.querySelector('[data-node=A].orange')"));
        await restart();
        await mouse("A", "B");
        await read(`frameBy(100); for (const n of Object.values(game.nodes)) n.owner = "blue";
            game.armies.push({ id: 2, side: 'orange', troops: 2, from: 'B', to: 'A', start: 0, arrival: 60 });
            frameBy(800); document.querySelectorAll('#ratios button')[1].click()`);
        assert.equal(await read("objectiveText.textContent"), "全图已占，敌军在途");
        await read("frameBy(5000)");
        assert.deepEqual(await read("[game.tick, headline.textContent, document.querySelectorAll('.army').length]"), [30, "胜利", 1]);
        assert.ok(await read("spectate.hidden && peakNodes.textContent === '7 / 7'"));
        assert.doesNotMatch(await read("summary.textContent"), /易主|共损|拦截/);
        await restart();
    }
    await client.send("Emulation.setEmulatedMedia", { features: [] });
}

async function runSpectating({ read, wait, visit, mouse, key, metrics }) {
    await visit();
    await read("sideCount.value = '3'; sideCount.dispatchEvent(new Event('change')); supply.click(); speed.click()");
    await mouse("A", "C");
    // Real AI with a continuous A → C route. The first frame runs past both possible endings.
    await read("frameBy(90000); frameBy(5000)");
    assert.deepEqual(await read("[game.tick, headline.textContent, resultTime.textContent, peakNodes.textContent, peakTroops.textContent]"),
        [1560, "失败", "00:52", "2 / 7", "74"]);
    assert.match(await read("resultDetail.textContent"), /橙方、紫方仍在交战/);
    assert.doesNotMatch(await read("summary.textContent"), /易主|共损|断线/);
    assert.ok(await read("!spectate.hidden && document.activeElement === spectate"));
    await metrics(320, 640);
    await wait("board.viewBox.baseVal.height === 646");
    assert.ok(await read(`[otherMap, resume, spectate].every(button => {
        const rect = button.getBoundingClientRect();
        return rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth &&
            button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    })`));
    await key("Enter");
    assert.deepEqual(await read("[phase.textContent, timer.textContent, speed.textContent, overlay.hidden, game.tick]"),
        ["观战中", "00:52", "2×", true, 1560]);
    await key("4");
    await mouse("A", "B");
    await read("zoomIn.click(); frameBy(500)");
    assert.ok(await read(`board.classList.contains('zoomed') && !speed.disabled && !pause.disabled && supply.disabled &&
        !document.querySelector('#ratios button:enabled, .selected, .aim.visible, .army.blue')`));
    await read("pause.click(); frameBy(5000)");
    assert.deepEqual(await read("[game.tick, headline.textContent, resume.textContent, summary.hidden]"),
        [1590, "观战已暂停", "继续观战", true]);
    await read("resume.click(); speed.click(); frameBy(30000)");
    assert.deepEqual(await read("[game.tick, headline.textContent, resultTime.textContent, spectate.hidden]"),
        [1830, "橙方获胜", "01:01", true]);
    assert.match(await read("resultDetail.textContent"), /我方于 00:52 出局/);
    await metrics(1440, 1000);
    await wait("board.viewBox.baseVal.height === 480");
    await read("resume.click()");
    await wait(clean);
    assert.ok(await read(`!supply.disabled && document.querySelector('#ratios [aria-pressed=true]').textContent === '50%'`));
    // Edge can report the desktop viewBox before the resized board accepts pointer input.
    // Restore native paints and discard the previous match captured by manualFrames.
    await read("window.finishSimulation()");
    await wait(`(async () => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return ["A", "B"].every(id => {
            const node = document.querySelector('[data-node="' + id + '"]');
            const r = node.getBoundingClientRect();
            return node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        });
    })()`);
    await read(`(${manualFrames})()`);
    // With just one manual order, purple falls first. A three-way start alone is insufficient.
    await mouse("A", "B");
    await read("frameBy(100)");
    assert.ok(await read("window.game?.armies.some(a => a.side === 'blue' && a.from === 'A' && a.to === 'B')"),
        "Expected a new A → B dispatch after leaving spectator mode");
    await read("frameBy(89900)");
    assert.deepEqual(await read("[game.spectator, headline.textContent, spectate.hidden, peakTroops.textContent]"),
        [false, "失败", true, "128"]);
    await read("localStorage.removeItem(NodeWars.preferences.key)");
}

async function runOffline({ client, read, wait, mouse, key, visit, restart, initial }) {
    const file = new URL("../../games/node-wars/index.html", import.meta.url).href;
    await client.send("Network.enable");
    const network = offline => client.send("Network.emulateNetworkConditions", {
        offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1
    });
    try {
        await network(true);
        await visit(file);
        assert.ok(await read("!navigator.onLine && performance.getEntriesByType('resource').every(r => r.name.startsWith('file:'))"));
        await mouse("A", "B");
        await read("frameBy(100); pause.click(); frameBy(2000)");
        assert.equal(await read("game.tick"), 3);
        await read("resume.click(); frameBy(1900)");
        assert.deepEqual(await read("[game.nodes.B.troops, timer.textContent]"), [15, "00:02"]);
        await restart();
        await read("chooseMap.click(); document.querySelector('[data-map=ring]').click(); playMap.click()");
        await wait(clean + " && mapName.textContent === '环形战争'");
        await visit(file + dense);
        await mouse("D", "B");
        await read("frameBy(100)");
        assert.equal(await read("game.armies[0].arrival"), 54);
        await restart();
    } finally {
        await network(false);
        await client.send("Network.disable");
    }
    await visit();
    for (const value of ["bad json", '{"version":9,"ratio":25}', '{"version":1,"ratio":55,"map":{"id":"invalid"}}']) {
        await read(`localStorage.setItem(NodeWars.preferences.key, ${JSON.stringify(value)})`);
        await visit();
        await wait(initial);
        await mouse("A", "B");
        await read("frameBy(60000)");
        assert.equal(await read("headline.textContent"), "失败");
        await restart();
    }
    await read("localStorage.removeItem(NodeWars.preferences.key)");
    for (const source of [
        "Object.defineProperty(window,'localStorage',{get(){ throw Error('denied'); }})",
        "Storage.prototype.setItem = () => { throw Error('quota'); }"
    ]) {
        const { identifier } = await client.send("Page.addScriptToEvaluateOnNewDocument", { source });
        try {
            await visit();
            await wait(initial);
            await key("3");
            await restart();
            await mouse("A", "B");
            await read("speed.click(); frameBy(100)");
            assert.equal(await read("game.armies[0].troops"), 22);
            await read("frameBy(180000)");
            assert.equal(await read("headline.textContent"), "失败");
            await restart();
            await visit((await read("location.href")) + dense);
            assert.equal(await read("document.querySelectorAll('.point').length"), 50);
        } finally {
            await client.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
        }
    }
    await visit();
}
