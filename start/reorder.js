// Touch starts on a dedicated handle so the rest of the list stays scrollable.
function enableSorting(container, { row, handle, touch, move, longPress, vertical = false }) {
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let drag;
    let frame;
    let suppressClick = false;

    const stopMotion = item => item.getAnimations().find(animation => animation.id === "reorder")?.cancel();

    // Animate from the current visual positions, even when reversing mid-slide.
    // Batch the reads on either side of the layout change.
    function animate(items, change) {
        if (reducedMotion.matches) return change();
        const before = items.map(item => item.getBoundingClientRect());
        items.forEach(stopMotion);
        change();
        const after = items.map(item => item.getBoundingClientRect());
        items.forEach((item, i) => {
            const dx = before[i].left - after[i].left;
            const dy = before[i].top - after[i].top;
            if (Math.abs(dx) < .5 && Math.abs(dy) < .5) return;
            const start = `translate(${dx}px, ${dy}px)`;
            // Fade out before the next tile slides in, then reappear once
            // the opposite end of the row is clear.
            const wrap = !vertical && Math.abs(dy) > after[i].height / 2 && Math.abs(dx) > after[i].width / 2;
            const frames = wrap ? [
                { transform: start, opacity: 1 },
                { transform: start, opacity: 0, offset: .18 },
                { transform: "none", opacity: 0, offset: .18 },
                { transform: "none", opacity: 0, offset: .5 },
                { transform: "none", opacity: 1 }
            ] : [{ transform: start }, { transform: "none" }];
            item.animate(frames, { id: "reorder", duration: 180, easing: wrap ? "linear" : "cubic-bezier(.2, 0, 0, 1)" });
        });
    }

    function startPreview() {
        const items = Array.from(container.querySelectorAll(row));
        items.forEach(stopMotion);
        drag.slots = items.map(item => item.getBoundingClientRect());
        drag.peers = items.filter(item => item !== drag.item);
        drag.from = drag.to = items.indexOf(drag.item);
        // The trailing add button accepts a drop at the end but never shifts.
        drag.last = items.findLastIndex(item => item.querySelector(handle));
        drag.gap = (parseFloat(getComputedStyle(container).rowGap) || 0) / 2;
        drag.top = container.getBoundingClientRect().top - container.scrollTop;
        drag.limit = container.scrollHeight - container.clientHeight;
        drag.item.classList.add("dragging");
    }

    function preview(to) {
        const { from, slots, peers } = drag;
        if (to === drag.to) return;
        // In the list without the dragged item, only peers between the two
        // gap positions move. Each can occupy either slot i or slot i + 1.
        const first = Math.min(drag.to, to);
        const changed = peers.slice(first, Math.max(drag.to, to));
        drag.to = to;
        animate(changed, () => {
            for (const [offset, item] of changed.entries()) {
                const i = first + offset;
                const origin = slots[i < from ? i : i + 1];
                const target = slots[i < to ? i : i + 1];
                item.style.translate = origin === target ? "" : `${target.left - origin.left}px ${target.top - origin.top}px`;
            }
        });
    }

    function finish(commit) {
        if (!drag) return;
        const { trigger, item, peers, pointerId, held, timer, from, to } = drag;
        drag = null;
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        if (trigger.hasPointerCapture(pointerId)) trigger.releasePointerCapture(pointerId);
        suppressClick = held || !!peers;
        if (!peers) return;
        const changed = [item, ...peers.slice(Math.min(from, to), Math.max(from, to))];
        animate(commit ? [item] : changed, () => {
            item.classList.remove("dragging");
            for (const node of changed) node.style.translate = "";
            if (commit && from !== to) move(from, to);
        });
    }

    container.addEventListener("pointerdown", event => {
        if (event.button !== 0) return;
        // A second contact cancels the current hold or drag.
        finish(false);
        if (!event.isPrimary) return;
        suppressClick = false;
        const trigger = event.target.closest(handle);
        const touching = event.pointerType === "touch";
        const wait = touching && longPress && !container.classList.contains("managing");
        if (!trigger || (touching && !wait && !event.target.closest(touch))) return;
        drag = { trigger, item: trigger.closest(row), pointerId: event.pointerId, x: event.clientX, y: event.clientY };
        trigger.setPointerCapture(event.pointerId);
        if (wait) {
            drag.timer = setTimeout(() => {
                drag.timer = null;
                drag.held = true;
                longPress();
            }, 450);
        }
    });

    if (longPress) {
        // touch-action is fixed at pointerdown. Only claim the original gesture
        // after the hold, so a swipe before the timeout still scrolls the page.
        container.addEventListener("touchmove", event => {
            if (drag?.held && event.cancelable) event.preventDefault();
        }, { passive: false });
    }

    function position(x, y) {
        cancelAnimationFrame(frame);
        const rect = container.getBoundingClientRect();
        const offset = drag.top - rect.top + container.scrollTop;
        const dx = vertical ? 0 : x - drag.x;
        const dy = y - drag.y + offset;
        drag.item.style.translate = `${dx}px ${dy}px`;
        // Hit-test the original slots, not the moving elements. Keep a small
        // margin on the current slot so jitter at a boundary doesn't swap it.
        const inside = x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
        if (!inside) {
            preview(drag.from);
            return;
        }
        const contains = (box, margin) => x >= box.left - margin && x < box.right + margin &&
            y + offset >= box.top - drag.gap - margin && y + offset < box.bottom + drag.gap + margin;
        if (!contains(drag.slots[drag.to], 4)) {
            const index = drag.slots.findIndex(slot => contains(slot, 0));
            preview(index < 0 ? drag.from : Math.min(index, drag.last));
        }
        if (!vertical || drag.limit <= 0) return;
        const speed = y < rect.top + 20 ? -5 : y > rect.bottom - 20 ? 5 : 0;
        if (speed) {
            frame = requestAnimationFrame(() => {
                const before = container.scrollTop;
                container.scrollTop = Math.min(drag.limit, before + speed);
                if (before !== container.scrollTop) position(x, y);
            });
        }
    }

    container.addEventListener("pointermove", event => {
        if (event.pointerId !== drag?.pointerId) return;
        if (!drag.slots) {
            if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7) return;
            if (drag.timer) {
                finish(false);
                suppressClick = true;
                return;
            }
            startPreview();
        }
        position(event.clientX, event.clientY);
    });

    container.addEventListener("keydown", event => {
        if (!event.altKey) return;
        const delta = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[event.key];
        const item = event.target.closest(row);
        if (!delta || !item?.querySelector(handle)) return;
        event.preventDefault();
        finish(false);
        const from = Array.from(container.children).indexOf(item);
        move(from, from + delta);
    });

    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
        container.addEventListener(type, event => {
            if (event.pointerId !== drag?.pointerId) return;
            const commit = type === "pointerup";
            if (commit && drag.slots) position(event.clientX, event.clientY);
            finish(commit);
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
    window.addEventListener("resize", () => finish(false));
    document.addEventListener("keydown", event => {
        if (event.key === "Escape") finish(false);
    });
}
