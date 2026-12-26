(() => {
    "use strict";

    const DOUBLE_TAP_MS = 400;

    function connect(map, ui, commit, redraw, view, rememberRatio) {
        const board = d3.select("#board");
        const svg = board.node();
        const { viewport } = view;
        const contacts = new Map();
        const nodeKeys = ui.canManage ? ["Enter"] : ["Enter", " "];
        let pointer;
        let pinch;
        let lastTap;
        const locked = () => ui.paused || !!ui.result;
        const nodeId = element => element?.closest("[data-node]")?.dataset.node;
        const { side } = ui;
        const friendly = id => ui.state.nodes[id]?.owner === side;
        const available = () => ui.selected && (ui.mode === "supply" ||
            NodeWars.rules.sendCount(ui.state.nodes[ui.selected].troops, ui.mode));
        const canAim = id => id && available() && map.steps(ui.selected, id);

        function submit(from, to, action) {
            if (locked() || ui.spectator) return false;
            const { order, wait, error, unchanged } = commit({ from, to, action, ratio: action === "send" ? ui.mode : undefined });
            if (order || unchanged) return true;
            if (wait) ui.retryAt = ui.state.tick + wait;
            else ui.message = error;
            return false;
        }

        function deselect() {
            lastTap = null;
            ui.retryAt = null;
            ui.selected = null;
            ui.target = null;
            ui.drag = null;
            ui.message = "";
        }

        function clear() {
            pointer = pinch = null;
            board.classed("panning", false);
            for (const id of contacts.keys()) {
                if (svg.hasPointerCapture(id)) svg.releasePointerCapture(id);
            }
            contacts.clear();
            deselect();
        }

        function cancel() {
            clear();
            redraw();
        }

        function choose(id) {
            ui.message = "";
            ui.retryAt = null;
            ui.target = null;
            ui.drag = null;
            if (!id || id === ui.selected) {
                clear();
            } else if (!ui.selected) {
                if (friendly(id)) ui.selected = id;
                else ui.message = "请先选择我方节点";
            } else if (!map.steps(ui.selected, id)) {
                ui.message = "只能派往直接相连的节点";
            } else if (submit(ui.selected, id, ui.mode === "supply" ? "supply" : "send")) {
                clear();
            }
            redraw();
        }

        function stopSupply(from, restoreFocus = false) {
            if (submit(from, null, "stop")) {
                clear();
                if (restoreFocus) document.getElementById("supply").focus();
            }
            redraw();
        }

        function tapNode(event, from, picking) {
            // A tap that sends troops or sets a destination must not start a double tap.
            const canStop = (picking || ui.selected === from) && friendly(from) && !!ui.state.nodes[from].supply;
            if (canStop && lastTap?.from === from && lastTap.type === event.pointerType &&
                event.timeStamp - lastTap.time <= DOUBLE_TAP_MS) {
                return stopSupply(from);
            }
            if (!picking) choose(from);
            lastTap = canStop ? { from, type: event.pointerType, time: event.timeStamp } : null;
        }

        function preview(target) {
            if (target !== ui.target) {
                ui.target = target;
                if (target) ui.message = "";
                redraw();
            } else if (ui.drag) {
                view.aim();
            }
        }

        function fingers() {
            const [a, b] = contacts.values();
            return {
                center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
                distance: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]))
            };
        }

        // Once a second finger joins, the remaining contact cannot become an order.
        function beginPinch() {
            pointer = null;
            board.classed("panning", false);
            deselect();
            const { center, distance } = fingers();
            pinch = { anchor: viewport.local(center), ratio: viewport.scale() / distance };
            redraw();
        }

        function moved(event) {
            return Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) >= pointer.threshold;
        }

        board.on("pointerdown", event => {
            if (locked() || event.button !== 0) return;
            const point = d3.pointer(event, svg);
            contacts.set(event.pointerId, point);
            svg.setPointerCapture(event.pointerId);
            if (contacts.size >= 2) return beginPinch();
            if (!event.isPrimary) return;
            // Spectators can start panning even on top of a node.
            const from = ui.spectator ? null : nodeId(event.target);
            const picking = !ui.selected && friendly(from);
            pointer = {
                from, picking, x: event.clientX, y: event.clientY, anchor: viewport.local(point),
                threshold: event.pointerType === "touch" ? 12 : 5
            };
            if (picking) choose(from);
            else if (canAim(from)) preview(from);
        }).on("pointermove", event => {
            if (locked()) return;
            if (!contacts.has(event.pointerId)) {
                if (contacts.size || !ui.selected || event.pointerType === "touch") return;
                const over = nodeId(event.target);
                return preview(canAim(over) ? over : null);
            }
            const point = d3.pointer(event, svg);
            contacts.set(event.pointerId, point);
            if (pinch) {
                const { center, distance } = fingers();
                return viewport.place(pinch.anchor, center, distance * pinch.ratio);
            }
            if (!pointer || (!pointer.moving && !moved(event))) return;
            pointer.moving = true;
            if (!pointer.from) {
                board.classed("panning", true);
                preview(null);
                return viewport.place(pointer.anchor, point);
            }
            if (!friendly(pointer.from)) return preview(null);
            const first = !ui.drag;
            ui.selected = pointer.from;
            ui.message = "";
            if (!available()) return redraw();
            ui.drag = viewport.local(point);
            const target = view.snap(ui.selected, ui.drag) ?? null;
            if (first) {
                ui.target = target;
                redraw();
            } else preview(target);
        }).on("pointerleave", () => {
            if (!contacts.size && ui.target) preview(null);
        }).on("pointerup", event => {
            if (!contacts.delete(event.pointerId)) return;
            if (contacts.size >= 2) return beginPinch();
            pinch = null;
            if (!pointer || locked()) return;
            const { from, picking, moving } = pointer;
            const tap = !moving && !moved(event);
            pointer = null;
            board.classed("panning", false);
            if (tap) return tapNode(event, from, picking);
            lastTap = null;
            if (!from) return;
            if (!friendly(from)) return cancel();
            const target = view.snap(from, viewport.local(d3.pointer(event, svg)));
            if (!target) return cancel();
            ui.selected = from;
            choose(target);
        }).on("pointercancel lostpointercapture", event => {
            if (contacts.has(event.pointerId)) cancel();
        }).on("wheel", event => {
            if (locked()) return;
            event.preventDefault();
            lastTap = null;
            if (contacts.size) return;
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode ? 300 : 1;
            const delta = event.deltaY * unit * (event.ctrlKey ? .01 : .002);
            viewport.zoom(2 ** -Math.max(-1, Math.min(1, delta)), d3.pointer(event, svg));
        }, { passive: false }).on("focusin", event => {
            const id = nodeId(event.target);
            if (!id || contacts.size || locked() || !event.target.matches(":focus-visible")) return;
            view.reveal(id);
            preview(canAim(id) ? id : null);
        }).on("focusout", () => {
            if (!contacts.size && ui.target) preview(null);
        }).on("keydown", event => {
            if (locked() || ui.spectator || contacts.size || event.repeat || !nodeKeys.includes(event.key)) return;
            event.preventDefault();
            choose(nodeId(event.target));
        });

        d3.selectAll(".viewport-tools button").on("click", event => {
            if (locked() || contacts.size) return;
            const { id } = event.currentTarget;
            if (id === "fitMap") viewport.reset();
            else {
                const factor = map.id === NodeWars.maps.firstMap.id ? 1.25 : 1.5;
                const scale = id === "zoomIn" ? factor : 1 / factor;
                if (ui.spectator) viewport.zoom(scale);
                else viewport.zoomAt(scale, view.position(ui.selected ?? map.spawns[side]));
            }
        });
        d3.select(window).on("pointerdown.nodeWars", event => {
            if (svg.contains(event.target)) return;
            lastTap = null;
            if (contacts.size) cancel();
        }, true).on("blur.nodeWars", () => {
            if (contacts.size || ui.selected || lastTap) cancel();
        });

        const modeButtons = d3.selectAll("#ratios button, #supply").on("click", (_, mode) => {
            ui.mode = mode;
            if (mode !== "supply") rememberRatio?.(mode);
            ui.message = "";
            ui.notice = null;
            if (!available()) ui.target = ui.drag = null;
            redraw();
        }).nodes();

        d3.select(window).on("keydown.nodeWars", event => {
            lastTap = null;
            if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing ||
                event.target.closest?.("input, select, textarea, [contenteditable]") || document.querySelector("dialog[open]")) return;
            const togglePause = event.key === " " && ui.canManage && !event.shiftKey;
            if (togglePause) event.preventDefault();
            if (event.repeat || ui.result) return;
            if (togglePause) document.getElementById(ui.paused ? "resume" : "pause").click();
            else if (event.key === "Escape" && !ui.paused) cancel();
            else if (/^[1-5]$/.test(event.key)) modeButtons[Number(event.key) - 1].click();
        });
        d3.select("#stopSupply").on("click", () => {
            if (locked() || !ui.selected || contacts.size) return;
            stopSupply(ui.selected, true);
        });
        return { clear };
    }

    NodeWars.input = { connect };
})();
