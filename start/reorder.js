// Touch starts on a dedicated handle so the rest of the list stays scrollable.
function enableSorting(container, { row, handle, touch, move, vertical = false }) {
    let drag;
    let frame;
    let suppressClick = false;

    function finish(commit) {
        if (!drag) return;
        const { trigger, item, target, pointerId, active } = drag;
        drag = null;
        cancelAnimationFrame(frame);
        if (trigger.hasPointerCapture(pointerId)) trigger.releasePointerCapture(pointerId);
        if (!active) return;
        item.style.removeProperty("transform");
        item.classList.remove("dragging");
        target?.classList.remove("drop");
        suppressClick = true;
        if (!commit || !target) return;
        const items = Array.from(container.children);
        move(items.indexOf(item), items.indexOf(target));
    }

    container.addEventListener("pointerdown", event => {
        if (!event.isPrimary || event.button !== 0) return;
        suppressClick = false;
        const trigger = event.target.closest(handle);
        if (!trigger || (event.pointerType === "touch" && !event.target.closest(touch))) return;
        drag = { trigger, item: trigger.closest(row), pointerId: event.pointerId, x: event.clientX, y: event.clientY,
            scroll: container.scrollTop, limit: container.scrollHeight - container.clientHeight };
        trigger.setPointerCapture(event.pointerId);
    });

    function position(x, y) {
        const dx = vertical ? 0 : x - drag.x;
        const dy = y - drag.y + container.scrollTop - drag.scroll;
        drag.item.style.transform = "translate(" + dx + "px, " + dy + "px)";
        const target = document.elementFromPoint(x, y)?.closest(row);
        if (target !== drag.target) {
            drag.target?.classList.remove("drop");
            drag.target = target;
            target?.classList.add("drop");
        }
        if (!vertical || drag.limit <= 0) return;
        const rect = container.getBoundingClientRect();
        const speed = y < rect.top + 20 ? -5 : y > rect.bottom - 20 ? 5 : 0;
        if (speed && y >= rect.top && y <= rect.bottom) {
            frame = requestAnimationFrame(() => {
                const before = container.scrollTop;
                container.scrollTop = Math.min(drag.limit, before + speed);
                if (before !== container.scrollTop) position(x, y);
            });
        }
    }

    container.addEventListener("pointermove", event => {
        if (event.pointerId !== drag?.pointerId) return;
        if (!drag.active) {
            if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7) return;
            drag.active = true;
            drag.item.classList.add("dragging");
        }
        cancelAnimationFrame(frame);
        position(event.clientX, event.clientY);
    });

    container.addEventListener("keydown", event => {
        if (!event.altKey) return;
        const delta = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[event.key];
        const item = event.target.closest(row);
        if (!delta || !item?.querySelector(handle)) return;
        event.preventDefault();
        const from = Array.from(container.children).indexOf(item);
        move(from, from + delta);
    });

    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
        container.addEventListener(type, event => {
            if (event.pointerId === drag?.pointerId) finish(type === "pointerup");
        });
    }
    container.addEventListener("click", event => {
        if (suppressClick && event.detail) {
            event.preventDefault();
            event.stopPropagation();
        }
        suppressClick = false;
    }, true);
    window.addEventListener("blur", () => finish(false));
    document.addEventListener("keydown", event => {
        if (event.key === "Escape") finish(false);
    });
}
