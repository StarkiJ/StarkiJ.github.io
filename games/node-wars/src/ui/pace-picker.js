(() => {
    "use strict";

    const { HZ, timings } = NodeWars.rules;
    const $ = id => document.getElementById(id);
    const paceDialog = $("paceDialog");
    const strategies = paceDialog.querySelectorAll("[data-pace]");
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

    function selectStrategy(level) {
        for (const button of strategies) {
            const selected = button.dataset.pace === level;
            button.setAttribute("aria-pressed", selected);
            if (selected) $("strategyHint").textContent = button.dataset.hint;
        }
    }

    for (const button of strategies) button.onclick = () => selectStrategy(button.dataset.pace);

    function prepare({ commandInterval, pace }, hint) {
        const values = { commandInterval, firstDelay: pace.first / HZ, aiInterval: pace.interval / HZ };
        for (const input of inputs) {
            input.valueAsNumber = values[input.id];
            input.oninput();
        }
        selectStrategy(pace.level);
        $("paceHint").textContent = hint;
        paceDialog.returnValue = "";
    }

    function choice() {
        const level = paceDialog.querySelector("[data-pace][aria-pressed=true]").dataset.pace;
        const first = timings.firstDelay.ticks($("firstDelay").valueAsNumber);
        const interval = timings.aiInterval.ticks($("aiInterval").valueAsNumber);
        return { commandInterval: $("commandInterval").valueAsNumber, pace: { level, first, interval } };
    }

    function describe({ commandInterval, pace }) {
        const strategy = [...strategies].find(button => button.dataset.pace === pace.level).textContent;
        return { strategy, command: secondsText(commandInterval, "commandInterval"),
            first: secondsText(pace.first / HZ), interval: secondsText(pace.interval / HZ) };
    }

    NodeWars.pacePicker = { prepare, choice, describe };
})();
