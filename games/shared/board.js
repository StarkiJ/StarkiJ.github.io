// Shared controls for the canvas games. Each game keeps its own movement clock.
function createBoardGame({ storageKey, pauseHint, reset, update }) {
    const startButton = document.getElementById("startButton");
    const pauseButton = document.getElementById("pauseButton");
    const message = document.getElementById("boardMessage");
    const best = document.getElementById("bestScore");
    let state = "idle";
    let frameId = 0;
    let firstFrame = true;
    let bestScore = 0;

    try {
        const saved = Number.parseInt(localStorage.getItem(storageKey), 10);
        if (Number.isFinite(saved)) bestScore = saved;
    } catch { /* Storage may be blocked for local pages. */ }
    best.textContent = bestScore;

    function record(score) {
        if (score <= bestScore) return;
        bestScore = score;
        best.textContent = score;
        try {
            localStorage.setItem(storageKey, String(score));
        } catch { /* Keep the record for this session. */ }
    }

    function showMessage(title, copy) {
        message.hidden = false;
        message.querySelector("strong").textContent = title;
        message.querySelector("span").textContent = copy;
    }

    function frame(time) {
        if (state !== "playing") return;
        update(time, firstFrame);
        firstFrame = false;
        if (state === "playing") frameId = requestAnimationFrame(frame);
    }

    function resume() {
        state = "playing";
        pauseButton.textContent = "暂停";
        message.hidden = true;
        firstFrame = true;
        frameId = requestAnimationFrame(frame);
    }

    function start() {
        cancelAnimationFrame(frameId);
        reset();
        startButton.textContent = "重新开始";
        pauseButton.disabled = false;
        resume();
    }

    function togglePause() {
        if (state === "paused") {
            resume();
        } else if (state === "playing") {
            state = "paused";
            cancelAnimationFrame(frameId);
            pauseButton.textContent = "继续";
            showMessage("已暂停", pauseHint);
        }
    }

    function finish(score, title, copy) {
        state = "gameover";
        cancelAnimationFrame(frameId);
        pauseButton.disabled = true;
        startButton.textContent = "再来一局";
        record(score);
        showMessage(title, copy);
    }

    function resumeForGesture() {
        if (state === "paused") resume();
        else if (state !== "playing") start();
    }

    startButton.addEventListener("click", start);
    pauseButton.addEventListener("click", togglePause);
    document.addEventListener("visibilitychange", () => {
        if (document.hidden && state === "playing") togglePause();
    });

    return { get state() { return state; }, start, togglePause, resumeForGesture, record, finish };
}

function bindBoardInput(canvas, game, { keys, action, move, finish }) {
    const stage = canvas.closest(".board-stage");
    let gesture = null;

    document.addEventListener("keydown", event => {
        if (event.target instanceof Element && event.target.closest("a, button, input, select, textarea")) return;
        const command = keys[event.key];
        if (!command) return;
        event.preventDefault();
        if (command === "pause") game.togglePause();
        else if (command === "start") {
            if (game.state !== "playing") game.start();
        } else action(command);
    });

    stage.addEventListener("pointerdown", event => {
        if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
        gesture = {
            pointerId: event.pointerId,
            startX: event.clientX, startY: event.clientY,
            lastX: event.clientX, lastY: event.clientY,
            startTime: event.timeStamp, initialState: game.state,
        };
        stage.classList.add("is-gesturing");
        stage.setPointerCapture(event.pointerId);
    });

    stage.addEventListener("pointermove", event => {
        if (gesture?.pointerId !== event.pointerId) return;
        event.preventDefault();
        move(event, gesture);
    });

    function release(event) {
        if (gesture?.pointerId !== event.pointerId) return;
        if (event.type === "pointerup") {
            move(event, gesture);
            finish(event, gesture);
        }
        gesture = null;
        stage.classList.remove("is-gesturing");
    }
    stage.addEventListener("pointerup", release);
    stage.addEventListener("pointercancel", release);
    stage.addEventListener("lostpointercapture", release);
}
