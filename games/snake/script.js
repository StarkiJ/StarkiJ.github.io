const GRID_SIZE = 21;
const CELL_SIZE = 28;
const CANVAS_SIZE = GRID_SIZE * CELL_SIZE;
const START_INTERVAL = 200;
const MIN_INTERVAL = 70;
const SPEED_STEP = 10;
const FOOD_SCORE = 10;
const BEST_SCORE_KEY = "starki-snake-best-score";
const SWIPE_THRESHOLD = 18;
const TAP_THRESHOLD = 10;

const DIRECTIONS = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
};

const boardCanvas = document.getElementById("snakeBoard");
const context = boardCanvas.getContext("2d");
const scoreElement = document.getElementById("score");
const lengthElement = document.getElementById("snakeLength");
const speedElement = document.getElementById("speedLevel");
const game = createBoardGame({
    storageKey: BEST_SCORE_KEY,
    pauseHint: "轻点或滑动棋盘继续游戏。",
    reset: resetGame,
    update,
});

let snake = createStartSnake();
let direction = DIRECTIONS.right;
let pendingDirection = DIRECTIONS.right;
let food = { x: 15, y: 10 };
let score = 0;
let foodsEaten = 0;
let moveInterval = START_INTERVAL;
let lastMoveTime = 0;

updateStats();
drawGame();

function createStartSnake() {
    return [
        { x: 10, y: 10 },
        { x: 9, y: 10 },
        { x: 8, y: 10 },
    ];
}

function resetGame() {
    snake = createStartSnake();
    direction = DIRECTIONS.right;
    pendingDirection = DIRECTIONS.right;
    score = 0;
    foodsEaten = 0;
    moveInterval = START_INTERVAL;
    food = createFood();
    updateStats();
    drawGame();
}

function finishGame(title, copy) {
    game.finish(score, title, copy);
    drawGame();
}

function update(time, firstFrame) {
    if (firstFrame || !lastMoveTime) lastMoveTime = time;
    if (time - lastMoveTime >= moveInterval) {
        stepGame();
        lastMoveTime = time;
    }
}

function stepGame() {
    direction = pendingDirection;

    const head = snake[0];
    const nextHead = {
        x: head.x + direction.x,
        y: head.y + direction.y,
    };
    const willEatFood = isSameCell(nextHead, food);
    const bodyToCheck = willEatFood ? snake : snake.slice(0, -1);

    if (isOutsideBoard(nextHead) || bodyToCheck.some((cell) => isSameCell(cell, nextHead))) {
        finishGame("游戏结束", "撞到了，轻点或滑动棋盘再来一局。");
        return;
    }

    snake.unshift(nextHead);

    if (willEatFood) {
        foodsEaten += 1;
        score += FOOD_SCORE + getSpeedLevel() - 1;
        moveInterval = Math.max(MIN_INTERVAL, START_INTERVAL - (getSpeedLevel() - 1) * SPEED_STEP);

        if (snake.length === GRID_SIZE * GRID_SIZE) {
            updateStats();
            finishGame("通关成功", "整张棋盘都被你填满了。");
            return;
        }

        food = createFood();
        game.record(score);
    } else {
        snake.pop();
    }

    updateStats();
    drawGame();
}

function setDirection(nextDirectionName) {
    const nextDirection = DIRECTIONS[nextDirectionName];

    if (!nextDirection || game.state !== "playing") {
        return false;
    }

    const isReverse = direction.x + nextDirection.x === 0 && direction.y + nextDirection.y === 0;

    if (!isReverse) {
        pendingDirection = nextDirection;
        return true;
    }

    return false;
}

function createFood() {
    const emptyCells = [];

    for (let y = 0; y < GRID_SIZE; y += 1) {
        for (let x = 0; x < GRID_SIZE; x += 1) {
            const cell = { x, y };

            if (!snake.some((segment) => isSameCell(segment, cell))) {
                emptyCells.push(cell);
            }
        }
    }

    if (emptyCells.length === 0) {
        return { x: 0, y: 0 };
    }

    return emptyCells[Math.floor(Math.random() * emptyCells.length)];
}

function getSpeedLevel() {
    return Math.floor(foodsEaten / 4) + 1;
}

function isOutsideBoard(cell) {
    return cell.x < 0 || cell.x >= GRID_SIZE || cell.y < 0 || cell.y >= GRID_SIZE;
}

function isSameCell(first, second) {
    return first.x === second.x && first.y === second.y;
}

function updateStats() {
    scoreElement.textContent = score;
    lengthElement.textContent = snake.length;
    speedElement.textContent = getSpeedLevel();
}

function drawGame() {
    context.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    drawBoard();
    drawFood();
    drawSnake();
}

function drawBoard() {
    for (let y = 0; y < GRID_SIZE; y += 1) {
        for (let x = 0; x < GRID_SIZE; x += 1) {
            context.fillStyle = (x + y) % 2 === 0 ? "#111a14" : "#0f1712";
            context.fillRect(x * CELL_SIZE, y * CELL_SIZE, CELL_SIZE, CELL_SIZE);
        }
    }

    context.strokeStyle = "rgba(255, 255, 255, 0.06)";
    context.lineWidth = 1;

    for (let line = 0; line <= GRID_SIZE; line += 1) {
        context.beginPath();
        context.moveTo(line * CELL_SIZE + 0.5, 0);
        context.lineTo(line * CELL_SIZE + 0.5, CANVAS_SIZE);
        context.stroke();
        context.beginPath();
        context.moveTo(0, line * CELL_SIZE + 0.5);
        context.lineTo(CANVAS_SIZE, line * CELL_SIZE + 0.5);
        context.stroke();
    }
}

function drawSnake() {
    for (let index = snake.length - 1; index >= 0; index -= 1) {
        const segment = snake[index];
        const isHead = index === 0;
        drawSnakeSegment(segment, isHead, index);
    }
}

function drawSnakeSegment(segment, isHead, index) {
    const padding = isHead ? 2 : 3;
    const x = segment.x * CELL_SIZE + padding;
    const y = segment.y * CELL_SIZE + padding;
    const size = CELL_SIZE - padding * 2;
    const color = isHead ? "#14b8a6" : index % 2 === 0 ? "#22c55e" : "#2dd4bf";

    context.fillStyle = color;
    fillRoundedRect(x, y, size, size, 7);
    context.fillStyle = "rgba(255, 255, 255, 0.16)";
    fillRoundedRect(x + 5, y + 5, size - 10, 5, 3);

    if (isHead) {
        drawSnakeFace(segment);
    }
}

function drawSnakeFace(head) {
    const centerX = head.x * CELL_SIZE + CELL_SIZE / 2;
    const centerY = head.y * CELL_SIZE + CELL_SIZE / 2;
    const eyeOffset = 6;
    const eyeForward = 5;
    const eyes = getEyePositions(centerX, centerY, eyeOffset, eyeForward);

    context.fillStyle = "#ffffff";
    eyes.forEach((eye) => {
        context.beginPath();
        context.arc(eye.x, eye.y, 3.2, 0, Math.PI * 2);
        context.fill();
    });

    context.fillStyle = "#111612";
    eyes.forEach((eye) => {
        context.beginPath();
        context.arc(eye.x + direction.x, eye.y + direction.y, 1.4, 0, Math.PI * 2);
        context.fill();
    });

    context.strokeStyle = "#ef4444";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(centerX + direction.x * 8, centerY + direction.y * 8);
    context.lineTo(centerX + direction.x * 13, centerY + direction.y * 13);
    context.stroke();
}

function getEyePositions(centerX, centerY, eyeOffset, eyeForward) {
    if (Math.abs(direction.x) > 0) {
        return [
            { x: centerX + direction.x * eyeForward, y: centerY - eyeOffset },
            { x: centerX + direction.x * eyeForward, y: centerY + eyeOffset },
        ];
    }

    return [
        { x: centerX - eyeOffset, y: centerY + direction.y * eyeForward },
        { x: centerX + eyeOffset, y: centerY + direction.y * eyeForward },
    ];
}

function drawFood() {
    const centerX = food.x * CELL_SIZE + CELL_SIZE / 2;
    const centerY = food.y * CELL_SIZE + CELL_SIZE / 2 + 1;

    context.fillStyle = "#be123c";
    context.beginPath();
    context.arc(centerX, centerY, CELL_SIZE * 0.34, 0, Math.PI * 2);
    context.fill();

    context.fillStyle = "#f59e0b";
    context.beginPath();
    context.arc(centerX - 3, centerY - 4, CELL_SIZE * 0.15, 0, Math.PI * 2);
    context.fill();

    context.strokeStyle = "#7c2d12";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(centerX + 1, centerY - 8);
    context.lineTo(centerX + 5, centerY - 13);
    context.stroke();

    context.fillStyle = "#84cc16";
    context.beginPath();
    context.ellipse(centerX + 9, centerY - 12, 5, 3, -0.4, 0, Math.PI * 2);
    context.fill();
}

function fillRoundedRect(x, y, width, height, radius) {
    const safeRadius = Math.min(radius, width / 2, height / 2);

    context.beginPath();
    context.moveTo(x + safeRadius, y);
    context.lineTo(x + width - safeRadius, y);
    context.quadraticCurveTo(x + width, y, x + width, y + safeRadius);
    context.lineTo(x + width, y + height - safeRadius);
    context.quadraticCurveTo(x + width, y + height, x + width - safeRadius, y + height);
    context.lineTo(x + safeRadius, y + height);
    context.quadraticCurveTo(x, y + height, x, y + height - safeRadius);
    context.lineTo(x, y + safeRadius);
    context.quadraticCurveTo(x, y, x + safeRadius, y);
    context.closePath();
    context.fill();
}

bindBoardInput(boardCanvas, game, {
    keys: {
        ArrowUp: "up",
        ArrowDown: "down",
        ArrowLeft: "left",
        ArrowRight: "right",
        w: "up",
        W: "up",
        s: "down",
        S: "down",
        a: "left",
        A: "left",
        d: "right",
        D: "right",
        p: "pause",
        P: "pause",
        " ": "start",
        Spacebar: "start",
    },
    action: setDirection,
    move: applySwipe,
    finish: finishGesture,
});

function getSwipeDirection(deltaX, deltaY) {
    if (Math.abs(deltaX) > Math.abs(deltaY)) {
        return deltaX > 0 ? "right" : "left";
    }

    return deltaY > 0 ? "down" : "up";
}

function applySwipe(event, gesture) {
    const deltaX = event.clientX - gesture.lastX;
    const deltaY = event.clientY - gesture.lastY;

    if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < SWIPE_THRESHOLD) {
        return;
    }

    game.resumeForGesture();
    setDirection(getSwipeDirection(deltaX, deltaY));
    gesture.lastX = event.clientX;
    gesture.lastY = event.clientY;
}

function finishGesture(event, gesture) {
    const distance = Math.hypot(
        event.clientX - gesture.startX,
        event.clientY - gesture.startY,
    );

    if (distance <= TAP_THRESHOLD) {
        if (gesture.initialState === "paused") {
            game.togglePause();
        } else if (gesture.initialState !== "playing") {
            game.start();
        }
    }
}
