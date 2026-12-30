// Call from a user action. Some browsers need the URL until the download starts.
function downloadJsonBackup(prefix, json) {
    const date = new Date();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const link = document.createElement("a");
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    try {
        link.href = url;
        link.download = `${prefix}-${date.getFullYear()}-${month}-${day}.json`;
        document.body.appendChild(link);
        link.click();
    } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
}
