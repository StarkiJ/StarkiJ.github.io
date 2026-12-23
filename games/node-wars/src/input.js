(() => {
    "use strict";

    function connect(map, ui, getState, submit, redraw, view) {
        const board = d3.select("#board");
        const svg = board.node();
        let pointer = null;
        const locked = () => ui.paused || !!getState().result;
        const nodeId = element => element?.closest("[data-node]")?.dataset.node;
        const friendly = id => getState().nodes[id]?.owner === "blue";
        const available = () => ui.selected && (ui.mode === "supply" ||
            NodeWars.rules.sendCount(getState().nodes[ui.selected].troops, ui.mode));
        const canAim = id => id && available() && map.steps(ui.selected, id);

        function clear() {
            const old = pointer;
            pointer = null;
            if (old && svg.hasPointerCapture(old.id)) svg.releasePointerCapture(old.id);
            ui.selected = null;
            ui.target = null;
            ui.drag = null;
            ui.message = "";
        }

        function cancel() {
            clear();
            redraw();
        }

        function choose(id) {
            ui.message = "";
            ui.target = null;
            ui.drag = null;
            if (!id || id === ui.selected) {
                clear();
            } else if (!ui.selected) {
                if (friendly(id)) ui.selected = id;
                else ui.message = "请先选择我方的蓝色节点";
            } else if (!map.steps(ui.selected, id)) {
                ui.message = "只能派往直接相连的节点";
            } else if (submit(ui.selected, id, ui.mode === "supply" ? "supply" : "send")) {
                clear();
            }
            redraw();
        }

        function preview(target) {
            if (target !== ui.target) {
                ui.target = target;
                if (target) ui.message = "";
                redraw();
            } else if (ui.drag) {
                view.aim(ui);
            }
        }

        board.on("pointerdown", event => {
            if (locked() || event.button !== 0) return;
            if (!event.isPrimary || pointer) return cancel();
            const from = nodeId(event.target);
            const picking = !ui.selected && friendly(from);
            pointer = {
                id: event.pointerId, from, picking, x: event.clientX, y: event.clientY,
                threshold: event.pointerType === "touch" ? 12 : 5
            };
            svg.setPointerCapture(event.pointerId);
            if (picking) choose(from);
            else if (canAim(from)) preview(from);
        }).on("pointermove", event => {
            if (locked()) return;
            if (!pointer) {
                if (!ui.selected || event.pointerType === "touch") return;
                const over = nodeId(event.target);
                return preview(canAim(over) ? over : null);
            }
            if (pointer.id !== event.pointerId || !friendly(pointer.from)) return;
            if (!ui.drag) {
                if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) < pointer.threshold) return;
                ui.selected = pointer.from;
                ui.target = null;
                ui.message = "";
                if (!available()) return redraw();
                ui.drag = d3.pointer(event, svg);
                ui.target = view.snap(ui.selected, ui.drag) ?? null;
                redraw();
                return;
            }
            ui.drag = d3.pointer(event, svg);
            preview(view.snap(ui.selected, ui.drag) ?? null);
        }).on("pointerleave", () => {
            if (!pointer && ui.target) preview(null);
        }).on("pointerup", event => {
            if (pointer?.id !== event.pointerId || locked()) return;
            const { from, picking, threshold, x, y } = pointer;
            pointer = null;
            const to = nodeId(document.elementFromPoint(event.clientX, event.clientY));
            if (!ui.drag && (from === to || Math.hypot(event.clientX - x, event.clientY - y) < threshold)) {
                if (!picking) choose(from);
                return;
            }
            if (!friendly(from)) return cancel();
            const target = view.snap(from, d3.pointer(event, svg)) ?? to;
            if (!target || target === from) return cancel();
            ui.selected = from;
            choose(target);
        }).on("pointercancel lostpointercapture", event => {
            if (pointer?.id === event.pointerId) cancel();
        }).on("keydown", event => {
            if (locked() || event.repeat || !["Enter", " "].includes(event.key)) return;
            event.preventDefault();
            choose(nodeId(event.target));
        });

        function setMode(mode) {
            if (locked()) return;
            ui.mode = mode;
            ui.message = "";
            ui.notice = null;
            if (!available()) ui.target = ui.drag = null;
            redraw();
        }

        const modes = d3.selectAll("#ratios button, #supply").on("click", (_, mode) => setMode(mode)).data();
        d3.select(window).on("keydown.nodeWars", event => {
            if (locked() || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
            if (event.key === "Escape") cancel();
            if (/^[1-5]$/.test(event.key)) setMode(modes[Number(event.key) - 1]);
        });
        d3.select("#stopSupply").on("click", () => {
            if (locked() || !ui.selected || pointer) return;
            if (submit(ui.selected, null, "stop")) clear();
            redraw();
        });
        return { clear };
    }

    NodeWars.input = { connect };
})();
