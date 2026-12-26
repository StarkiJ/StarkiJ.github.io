(() => {
    "use strict";

    const { HZ, sendCount, commandWait } = NodeWars.rules;
    const { seconds, setAttr } = NodeWars.feedback;

    function updateTroops(label, troops, largeFont) {
        if (label.textContent === String(troops)) return;
        label.textContent = troops;
        label.style.fontSize = troops >= 100 ? largeFont : "";
    }

    function create(map, ui) {
        const localSide = ui.side;
        const board = d3.select("#board");
        const commandProgress = document.getElementById("commandProgress");
        let narrow;
        const original = map.id === NodeWars.maps.firstMap.id;
        const xScale = d3.scaleLinear().domain(d3.extent(map.nodes, p => p.x));
        const yScale = d3.scaleLinear().domain(d3.extent(map.nodes, p => p.y));
        const x = id => xScale(map.point(id).x);
        const y = id => yScale(map.point(id).y);
        let size;
        let snapRadius;
        let wasLocked;
        let target;
        board.classed("expanded", !original);
        const layer = board.append("g").attr("class", "world");
        const viewport = NodeWars.viewport.create(board, layer);
        const position = id => [x(id), y(id)];
        const feedback = NodeWars.feedback.create(map, ui);
        const { names } = feedback;
        const lines = new Map(map.nodes.map(({ id }) => [id, new Map()]));
        const line = (from, to) => lines.get(from).get(to);
        const armyRotation = d => `rotate(${-line(d.from, d.to).angle})`;
        const routes = layer.append("g").selectAll("g").data(map.edges).join("g").attr("class", "route");
        routes.append("line").attr("class", "border");
        routes.append("line").attr("class", "road");
        routes.append("line").attr("class", "trail");
        const supplies = layer.append("g").attr("class", "supplies");
        const labels = layer.append("g").selectAll("g").data(map.edges).join("g").attr("class", "duration");
        labels.append("text").text(e => seconds(e.steps));
        const durations = labels.nodes();
        const arrow = layer.append("g").attr("class", "aim " + localSide);
        arrow.append("line");
        arrow.append("path").attr("d", "M0 0L-20 -12L-16 0L-20 12Z");

        const marches = layer.append("g").attr("class", "marches");
        let batches = marches.selectAll(".army");
        const points = layer.append("g").selectAll("g").data(map.nodes, d => d.id).join("g")
            .attr("data-node", d => d.id);
        const shapes = points.append("g").attr("class", "shape");
        shapes.append("circle").attr("r", 60).attr("class", "hit");
        shapes.append("circle").attr("r", 51).attr("class", "impact");
        shapes.append("circle").attr("r", 55).attr("class", "ring");
        const counter = shapes.append("g").attr("class", "counter");
        for (const layer of ["base", "face"]) {
            counter.append("circle").attr("r", 43).attr("class", layer + " round");
            counter.append("path").attr("d", "M-5 -46Q0 -49 5 -46L36 -28Q41 -25 41 -19V19Q41 25 36 28L5 46Q0 49-5 46L-36 28Q-41 25-41 19V-19Q-41-25-36-28Z")
                .attr("class", layer + " hex");
            counter.append("rect").attr("x", -40).attr("y", -40).attr("width", 80).attr("height", 80)
                .attr("rx", 15).attr("class", layer + " square");
            counter.append("path").attr("d", "M-12 -45Q0 -54 12 -45L42 -21Q49 -15 46 -6L34 32Q31 41 21 41H-21Q-31 41-34 32L-46 -6Q-49 -15-42 -21Z")
                .attr("class", layer + " pentagon");
        }
        counter.append("text").attr("y", -12).attr("class", "letter").text(d => d.id);
        const garrisons = counter.append("text").attr("y", 22).attr("class", "troops").nodes();

        function measureLine(from, [px, py]) {
            const [x0, y0] = position(from);
            const dx = px - x0, dy = py - y0;
            const angle = Math.atan2(dy, dx) * 180 / Math.PI;
            const transform = `translate(${x0} ${y0}) rotate(${angle}) scale(${size})`;
            return { x0, y0, dx, dy, angle, length: Math.hypot(dx, dy), transform };
        }

        function layout() {
            const style = getComputedStyle(board.node());
            narrow = style.getPropertyValue("--board-layout").trim() === "narrow";
            const height = Number(style.getPropertyValue("--board-height"));
            const padding = map.nodes.length > 24 ? 48 : 70;
            const padX = original ? 90 : padding;
            const padY = original ? (narrow ? 104 : 90) : padding;
            xScale.range([padX, 900 - padX]);
            yScale.range([padY, height - padY]);
            // Keep hit areas separate even when the nearest points aren't connected.
            const gap = d3.min(map.nodes, a => d3.min(map.nodes, b =>
                a === b ? Infinity : Math.hypot(x(a.id) - x(b.id), y(a.id) - y(b.id))));
            size = original ? 1 : Math.min(narrow ? 1.15 : 1, gap / 139, padding / 62);
            if (map.config) {
                // Stretching the axes differently must not put a route inside another hit circle.
                const unit = Math.min(xScale(1) - xScale(0), yScale(1) - yScale(0));
                size = Math.min(size, NodeWars.generator.clearance * unit / 60);
            }
            snapRadius = original ? (narrow ? 98 : 74) : Math.min(gap / 2, 77 * size);
            viewport.resize(height, original ? 2.5 : Math.min(6, height / (130 * size)));
            board.classed("compact", size < .8);
            for (const [from, paths] of lines) {
                for (const to of map.neighbors(from)) paths.set(to, measureLine(from, position(to)));
            }
            routes.attr("transform", e => line(e.from, e.to).transform);
            routes.selectAll("line").attr("x2", e => line(e.from, e.to).length / size);
            labels.attr("transform", e => {
                const { x0, y0, dx, dy, length } = line(e.from, e.to);
                const offset = (narrow ? 44 : 31) * size / length;
                return `translate(${x0 + dx / 2 + dy * offset} ${y0 + dy / 2 - dx * offset}) scale(${size})`;
            });
            points.attr("transform", d => `translate(${x(d.id)} ${y(d.id)}) scale(${size})`);
            batches.select("text").attr("transform", armyRotation);
            supplies.selectAll("g").each(layoutSupply);
        }
        layout();

        function layoutSupply({ id, supply }) {
            const { transform, length } = line(id, supply.to);
            const offset = original && narrow ? 43 : 32;
            const margin = original && narrow ? 65 : 44;
            const group = d3.select(this).attr("data-to", supply.to)
                .attr("transform", `${transform} translate(0 ${offset})`);
            group.select("line").attr("x1", margin).attr("x2", length / size - margin);
            group.select("path").attr("transform", `translate(${length / (2 * size)} 0)`);
        }

        function updateSupplies(state) {
            const sources = Object.values(state.nodes).filter(node => node.supply);
            supplies.selectAll("g").data(sources, node => node.id).join(enter => {
                const group = enter.append("g").attr("data-from", node => node.id);
                group.append("line");
                group.append("path").attr("d", "M-16 -10L-5 0L-16 10M-2 -10L9 0L-2 10");
                return group;
            }).each(function (node) {
                const defender = state.nodes[node.supply.to].owner;
                const mine = node.owner === localSide ? " mine" : "";
                const attacking = defender !== null && defender !== node.owner ? " attacking" : "";
                setAttr(this, "class", "supply-line " + node.owner + mine + attacking);
                if (this.dataset.to !== node.supply.to) layoutSupply.call(this, node);
            });
        }

        // Use the same viewBox and centers for snapping and for the preview.
        function snap(from, point) {
            const [px, py] = point;
            if (!viewport.visible(point)) return;
            return map.neighbors(from).find(id => Math.hypot(px - x(id), py - y(id)) <= snapRadius);
        }

        function aim() {
            const { selected, drag } = ui;
            if (!selected || (!target && !drag)) {
                arrow.node().classList.toggle("visible", false);
                return;
            }
            const path = target ? line(selected, target) : measureLine(selected, drag);
            const start = original && narrow ? 80 : 56;
            const length = path.length / size - (target ? start + 5 : 0);
            arrow.attr("transform", path.transform)
                .classed("snapped", !!target).classed("visible", length > start + 12);
            arrow.select("line").attr("x1", start).attr("x2", length - 12);
            arrow.select("path").attr("transform", `translate(${length} 0)`);
        }

        function update(state) {
            const { selected, mode, paused } = ui;
            const continuous = mode === "supply";
            const locked = paused || !!ui.result;
            if (locked !== wasLocked) {
                board.attr("inert", locked ? "" : null);
                points.attr("tabindex", locked ? -1 : 0);
                d3.select(".viewport-tools").property("inert", locked);
                wasLocked = locked;
            }
            updateArmies(state.armies);
            updateSupplies(state);
            const source = state.nodes[selected];
            const count = source && !continuous ? sendCount(source.troops, mode) : 0;
            let targets = source && (continuous || count) ? map.neighbors(selected) : [];
            if (continuous) {
                targets = targets.filter(to => !NodeWars.rules.supplyError(state, map, {
                    action: "supply", from: selected, to, tick: state.tick, side: localSide
                }));
            }
            target = targets.includes(ui.target) ? ui.target : null;
            const { reports, threatened } = feedback.update(state, { source, count, continuous, target, locked });
            routes.each(function ({ from, to }, i) {
                const active = (selected === from && targets.includes(to)) || (selected === to && targets.includes(from));
                const report = reports.get(from + "-" + to);
                this.classList.toggle("active", active);
                this.classList.toggle("intercept", !!report);
                setAttr(this, "aria-label", report?.text ?? null);
                durations[i].classList.toggle("active", active && (!target || target === from || target === to));
            });
            points.each(function ({ id }, i) {
                const node = state.nodes[id];
                const side = node.owner ?? "neutral";
                const report = reports.get(id);
                const danger = threatened.has(id);
                const classes = this.classList;
                const ownerChanged = !classes.contains(side);
                if (ownerChanged) this.setAttribute("class", "point " + side + (side === localSide ? " mine" : ""));
                if (ownerChanged && state.tick && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
                    this.querySelector(".counter").animate([
                        { transform: "scale(.87)" }, { transform: "scale(1.1)" }, { transform: "scale(1)" }
                    ], { duration: 260, easing: "ease-out" });
                }
                classes.toggle("selected", id === selected);
                classes.toggle("threatened", danger);
                classes.toggle("recent", !!report);
                classes.toggle("combat", !!report?.combat);
                classes.toggle("target", targets.includes(id));
                classes.toggle("aimed", id === target);
                setAttr(this, "role", ui.spectator ? "img" : "button");
                setAttr(this, "aria-pressed", ui.spectator ? null : String(id === selected));
                setAttr(this, "aria-description", report?.text ?? null);
                const route = node.supply ? `，持续派兵至 ${node.supply.to}` : "";
                setAttr(this, "aria-label", `${id}，${names[side]}，${node.troops} 兵${route}${danger ? "，敌军来袭" : ""}`);
                updateTroops(garrisons[i], node.troops, "29px");
            });
            aim();
        }

        function updateArmies(armies) {
            const directions = d3.group(armies, d => d.from, d => d.to);
            batches = batches.data(armies, d => d.id).join(enter => {
                const batch = enter.append("g").attr("class", d => "army " + d.side);
                const token = batch.append("g").attr("class", "token");
                token.append("path").attr("d", "M-3 -17H5Q11 -17 15 -12L26 0L15 12Q11 17 5 17H-3A17 17 0 1 1-3 -17Z");
                token.append("text").attr("y", 6.5).attr("transform", armyRotation);
                return batch;
            }).each(function (d) {
                this.classList.toggle("opposing", !!directions.get(d.to)?.has(d.from));
                setAttr(this, "aria-label", `${names[d.side]} ${d.troops} 兵，${d.from} 前往 ${d.to}`);
                updateTroops(this.querySelector("text"), d.troops, "15px");
            });
        }

        function animate(state, fraction) {
            const wait = commandWait(state, localSide);
            commandProgress.style.transform = wait ? `scaleX(${Math.max(0, wait - fraction) / state.commandTicks})` : "";
            batches.attr("transform", d => {
                const { x0, y0, dx, dy, length, angle } = line(d.from, d.to);
                const t = Math.min(1, (state.tick + fraction - d.start) / (d.arrival - d.start));
                // Leave room between consecutive one-second supply batches.
                const margin = (original ? (narrow ? 82 : 66) : 54) * size / length;
                const p = margin + t * (1 - 2 * margin);
                const perSecond = length * (1 - 2 * margin) * HZ / (d.arrival - d.start);
                const scale = original ? 1 : Math.max(.5, Math.min(Math.max(size, .65), perSecond / 49));
                return `translate(${x0 + p * dx} ${y0 + p * dy}) rotate(${angle}) scale(${scale})`;
            });
        }

        return { update, animate, aim, snap, layout, report: feedback.report, viewport, position,
            reveal: id => viewport.reveal(position(id), size * (original && narrow ? 87 : 61)) };
    }

    NodeWars.renderer = { create };
})();
