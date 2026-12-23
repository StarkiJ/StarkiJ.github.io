// Simple tool pages share the status region, but render different result content.
function createResultPanel(clearResults) {
    const panel = document.getElementById("resultPanel");
    const heading = document.getElementById("resultTitle");
    const copy = document.getElementById("resultCopy");

    function show(title, message, isError = false) {
        panel.hidden = false;
        if (isError) panel.classList.add("is-error");
        else panel.classList.remove("is-error");
        heading.textContent = title;
        copy.textContent = message;
    }

    return {
        show,
        hide() { panel.hidden = true; },
        error(message) {
            show("需要再检查一下", message, true);
            clearResults();
        }
    };
}
