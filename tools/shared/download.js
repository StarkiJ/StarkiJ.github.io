// Call from a user action. Some browsers need the URL until the download starts.
function downloadBlob(blob, filename, revokeDelay = 0) {
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    try {
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
    } finally {
        link.remove();
        if (revokeDelay) setTimeout(() => URL.revokeObjectURL(url), revokeDelay);
        else URL.revokeObjectURL(url);
    }
}
