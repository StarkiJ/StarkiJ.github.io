(() => {
    "use strict";

    const { HZ, timings, defaultSettings } = NodeWars.rules;
    const $ = id => document.getElementById(id);
    const paceDialog = $("paceDialog");
    const strategies = {
        easy: { name: "简单", hint: "优先占领附近的中立节点，兵力占优时再进攻。" },
        normal: { name: "普通", hint: "优先救援危急节点，留足守军后从多点集火。" },
        hard: { name: "困难", hint: "从后方持续派兵支援前线，遇到威胁及时停派。" }
    };
    const inputs = paceDialog.querySelectorAll("input[type=range]");

    function secondsText(seconds, id) {
        return seconds === 0 && id === "commandInterval" ? "不限制" : seconds + " 秒";
    }

    for (const input of inputs) {
        const { id } = input;
        const label = input.labels[0];
        const row = input.parentElement;
        row.append($("timingControl").content.cloneNode(true));
        const output = row.querySelector("output");
        const [minus, plus] = row.querySelectorAll("button");
        const [low, high] = row.querySelectorAll("span");
        const { min, max, step } = timings[id];
        minus.after(input);
        Object.assign(input, { min, max, step });
        output.setAttribute("for", id);
        low.textContent = secondsText(min, id);
        high.textContent = secondsText(max, id);
        minus.setAttribute("aria-label", `${label.textContent}减少 ${secondsText(step)}`);
        plus.setAttribute("aria-label", `${label.textContent}增加 ${secondsText(step)}`);

        function update() {
            const value = input.valueAsNumber;
            output.value = secondsText(value, id);
            input.setAttribute("aria-valuetext", output.value);
            minus.disabled = value <= min;
            plus.disabled = value >= max;
        }
        input.oninput = update;
        minus.onclick = () => { input.stepDown(); update(); };
        plus.onclick = () => { input.stepUp(); update(); };
    }

    function strategyButtons(selector, onSelect) {
        const buttons = d3.select(selector).selectAll("button").data(Object.keys(strategies)).join("button")
            .attr("type", "button").attr("data-pace", level => level)
            .text(level => strategies[level].name)
            .on("click", (_, level) => select(level));
        function select(level) {
            buttons.attr("aria-pressed", value => value === level);
            onSelect(level);
        }
        return select;
    }

    let level;
    const selectStrategy = strategyButtons("#paceDialog .presets", value => {
        level = value;
        $("strategyHint").textContent = strategies[value].hint;
    });

    function fill({ commandInterval, pace }) {
        const values = { commandInterval, firstDelay: pace.first / HZ, aiInterval: pace.interval / HZ };
        for (const input of inputs) {
            input.valueAsNumber = values[input.id];
            input.oninput();
        }
        selectStrategy(pace.level);
    }
    $("resetPace").onclick = () => fill(defaultSettings);

    function prepare(settings, hint) {
        fill(settings);
        $("paceHint").textContent = hint;
        paceDialog.returnValue = "";
    }

    function choice() {
        const first = timings.firstDelay.ticks($("firstDelay").valueAsNumber);
        const interval = timings.aiInterval.ticks($("aiInterval").valueAsNumber);
        return { commandInterval: $("commandInterval").valueAsNumber, pace: { level, first, interval } };
    }

    function describe({ commandInterval, pace }) {
        const strategy = strategies[pace.level].name;
        return { strategy, command: secondsText(commandInterval, "commandInterval"),
            first: secondsText(pace.first / HZ), interval: secondsText(pace.interval / HZ) };
    }

    NodeWars.pacePicker = { prepare, choice, describe, strategyButtons };
})();
