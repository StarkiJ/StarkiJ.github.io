const diffForm = document.getElementById("diffForm");
const oldTextInput = document.getElementById("oldText");
const newTextInput = document.getElementById("newText");
const oldLineNumbers = document.getElementById("oldLineNumbers");
const newLineNumbers = document.getElementById("newLineNumbers");
const oldHighlightLayer = document.getElementById("oldHighlightLayer");
const newHighlightLayer = document.getElementById("newHighlightLayer");
const swapButton = document.getElementById("swapButton");
const clearButton = document.getElementById("clearButton");
const copyButton = document.getElementById("copyButton");
const resultPanel = document.getElementById("resultPanel");
const resultTitle = document.getElementById("resultTitle");
const resultCopy = document.getElementById("resultCopy");
const diffStats = document.getElementById("diffStats");
const diffOutput = document.getElementById("diffOutput");
let latestDiffText = "";
let liveCompareTimer;
const liveCompareMaxCharacters = 12000;
const { splitLines, getTextStats, buildLineDiff, annotateInlineDifferences } = window.TextDiffCore;

function setupEditor(textarea, lineNumbers, highlightLayer, statsContainer) {
    const fields = [
        ["wordCount", "估算字数", "汉字逐字计数，英文和数字按连续词计数"],
        ["charCount", "字符数", "包含空格和换行"],
        ["charNoSpaceCount", "不含空白", "不计空格、制表符和换行等空白字符"],
        ["lineCount", "行数"],
        ["paragraphCount", "段落数", "以空行分段"]
    ].map(([key, label, hint]) => {
        const item = document.createElement("div");
        const term = document.createElement("dt");
        const value = document.createElement("dd");
        term.textContent = label;
        if (hint) item.title = hint;
        item.append(term, value);
        statsContainer.appendChild(item);
        return { key, value };
    });

    function syncScroll() {
        lineNumbers.scrollTop = textarea.scrollTop;
        highlightLayer.style.transform = `translate(${-textarea.scrollLeft}px, ${-textarea.scrollTop}px)`;
    }
    textarea.addEventListener("scroll", syncScroll);
    let previousText;

    return () => {
        const text = textarea.value;
        if (text === previousText) return;
        previousText = text;
        const stats = getTextStats(text);
        for (const { key, value } of fields) {
            value.textContent = stats[key];
        }
        const lineCount = stats.lineCount || Math.max(1, splitLines(text).length);
        lineNumbers.textContent = Array.from({ length: lineCount }, (_, index) => index + 1).join("\n");
        syncScroll();
    };
}

const updateOldEditor = setupEditor(oldTextInput, oldLineNumbers, oldHighlightLayer, document.getElementById("oldTextStats"));
const updateNewEditor = setupEditor(newTextInput, newLineNumbers, newHighlightLayer, document.getElementById("newTextStats"));

function appendInlineParts(container, parts, changeClassName) {
    parts.forEach((part) => {
        const span = document.createElement("span");

        span.textContent = part.text || " ";

        if (part.type === "change") {
            span.className = changeClassName;
        }

        container.appendChild(span);
    });
}

function renderEditorHighlights(layer, lineCount, states) {
    const rows = Array.from({ length: Math.max(1, lineCount) }, (_, index) => {
        const row = document.createElement("div");
        const state = states[index];

        if (state && Array.isArray(state.parts)) {
            row.className = `editor-highlight-line editor-highlight-has-parts editor-highlight-${state.type}`;
            appendInlineParts(row, state.parts, "editor-highlight-change");
        } else {
            row.className = state ? `editor-highlight-line editor-highlight-${state}` : "editor-highlight-line";
            row.textContent = " ";
        }

        return row;
    });

    layer.replaceChildren(...rows);
}

function clearEditorHighlights() {
    oldHighlightLayer.replaceChildren();
    newHighlightLayer.replaceChildren();
}

function renderInlineHighlights(diffLines, oldLineCount, newLineCount) {
    const oldStates = [];
    const newStates = [];

    diffLines.forEach((line) => {
        if (line.type === "delete") {
            oldStates.push(line.parts ? { type: "delete", parts: line.parts } : "delete");
        } else if (line.type === "add") {
            newStates.push(line.parts ? { type: "add", parts: line.parts } : "add");
        } else {
            oldStates.push("");
            newStates.push("");
        }
    });

    renderEditorHighlights(oldHighlightLayer, oldLineCount, oldStates);
    renderEditorHighlights(newHighlightLayer, newLineCount, newStates);
}

function scheduleLiveCompare() {
    updateOldEditor();
    updateNewEditor();
    window.clearTimeout(liveCompareTimer);
    copyButton.textContent = "复制 diff";
    latestDiffText = "";

    if (!oldTextInput.value || !newTextInput.value ||
            oldTextInput.value.length + newTextInput.value.length > liveCompareMaxCharacters) {
        resultPanel.hidden = true;
        clearEditorHighlights();
        return;
    }

    liveCompareTimer = window.setTimeout(() => {
        diffForm.dispatchEvent(new Event("submit"));
    }, 360);
}

function showMessage(title, message) {
    resultPanel.hidden = false;
    resultPanel.classList.add("is-error");
    resultTitle.textContent = title;
    resultCopy.textContent = message;
}

function showError(message) {
    showMessage("需要再检查一下", message);
    diffStats.replaceChildren();
    diffOutput.replaceChildren();
    latestDiffText = "";
    clearEditorHighlights();
}

function renderStats(addedCount, deletedCount, unchangedCount) {
    const stats = [
        ["新增", `+${addedCount}`],
        ["删除", `-${deletedCount}`],
        ["未变化", String(unchangedCount)]
    ].map(([label, value]) => {
        const item = document.createElement("div");
        const name = document.createElement("span");
        const content = document.createElement("strong");

        item.className = "stat-item";
        name.textContent = label;
        content.textContent = value;
        item.append(name, content);
        return item;
    });

    diffStats.replaceChildren(...stats);
}

function renderDiff(diffLines) {
    let oldLineNumber = 0;
    let newLineNumber = 0;
    const fragments = diffLines.map((line) => {
        const row = document.createElement("div");
        const oldNumber = document.createElement("span");
        const newNumber = document.createElement("span");
        const prefix = document.createElement("span");
        const content = document.createElement("code");
        let oldLabel = "";
        let newLabel = "";

        if (line.type !== "add") {
            oldLineNumber += 1;
            oldLabel = String(oldLineNumber);
        }

        if (line.type !== "delete") {
            newLineNumber += 1;
            newLabel = String(newLineNumber);
        }

        row.className = `diff-line diff-${line.type}`;
        oldNumber.className = "diff-line-number";
        newNumber.className = "diff-line-number";
        prefix.className = "diff-prefix";
        oldNumber.textContent = oldLabel;
        newNumber.textContent = newLabel;
        prefix.textContent = line.type === "add" ? "+" : line.type === "delete" ? "-" : " ";
        if (line.parts) {
            appendInlineParts(content, line.parts, "diff-inline-change");
        } else {
            content.textContent = line.value || " ";
        }

        row.append(oldNumber, newNumber, prefix, content);
        return row;
    });

    diffOutput.replaceChildren(...fragments);
}

function compareTexts(event) {
    event.preventDefault();
    window.clearTimeout(liveCompareTimer);

    const oldLines = splitLines(oldTextInput.value);
    const newLines = splitLines(newTextInput.value);

    if (oldLines.length === 0 && newLines.length === 0) {
        showError("请先输入需要对比的文本。");
        return;
    }

    let diffLines;

    try {
        diffLines = annotateInlineDifferences(buildLineDiff(oldLines, newLines));
    } catch (error) {
        showError(error.message);
        return;
    }

    const addedCount = diffLines.filter((line) => line.type === "add").length;
    const deletedCount = diffLines.filter((line) => line.type === "delete").length;
    const unchangedCount = diffLines.filter((line) => line.type === "context").length;
    latestDiffText = diffLines
        .map((line) => `${line.type === "add" ? "+" : line.type === "delete" ? "-" : " "}${line.value}`)
        .join("\n");

    resultPanel.hidden = false;
    resultPanel.classList.remove("is-error");
    resultTitle.textContent = "对比结果";
    resultCopy.textContent = addedCount || deletedCount
        ? `发现 ${addedCount} 行新增、${deletedCount} 行删除。`
        : "两段文本没有行级差异。";
    renderStats(addedCount, deletedCount, unchangedCount);
    renderDiff(diffLines);
    renderInlineHighlights(diffLines, oldLines.length, newLines.length);
    copyButton.textContent = "复制 diff";
}

function swapTexts() {
    [oldTextInput.value, newTextInput.value] = [newTextInput.value, oldTextInput.value];
    updateOldEditor();
    updateNewEditor();
    if ((oldTextInput.value && newTextInput.value) || latestDiffText) {
        diffForm.dispatchEvent(new Event("submit"));
    }
}

function clearTexts() {
    oldTextInput.value = "";
    newTextInput.value = "";
    scheduleLiveCompare();
    oldTextInput.focus();
}

async function copyDiff() {
    if (!latestDiffText) {
        showError("请先生成 diff 结果。");
        return;
    }

    if (!navigator.clipboard) {
        showMessage("复制未完成", "当前浏览器不支持自动复制，请手动选中 diff 结果复制。");
        return;
    }

    try {
        await navigator.clipboard.writeText(latestDiffText);
        resultPanel.classList.remove("is-error");
        resultTitle.textContent = "对比结果";
        resultCopy.textContent = "已复制到剪贴板。";
        copyButton.textContent = "已复制";
    } catch (error) {
        showMessage("复制未完成", "复制失败了，请手动选中 diff 结果复制。");
    }
}

diffForm.addEventListener("submit", compareTexts);
oldTextInput.addEventListener("input", scheduleLiveCompare);
newTextInput.addEventListener("input", scheduleLiveCompare);
swapButton.addEventListener("click", swapTexts);
clearButton.addEventListener("click", clearTexts);
copyButton.addEventListener("click", copyDiff);
updateOldEditor();
updateNewEditor();
