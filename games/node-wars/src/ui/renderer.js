(() => {
    "use strict";

    const { HZ, sendCount, commandWait } = NodeWars.rules;
    const { seconds } = NodeWars.feedback;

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
        let targets = [];
        board.classed("expanded", !original);
        const layer = board.append("g").attr("class", "world");
        const viewport = NodeWars.viewport.create(board, layer);
        const position = id => [x(id), y(id)];
        const feedback = NodeWars.feedback.create(map, ui);
        const { names } = feedback;
        const line = (from, to) => {
            const dx = x(to) - x(from);
            const dy = y(to) - y(from);
            return { dx, dy, angle: Math.atan2(dy, dx) * 180 / Math.PI, length: Math.hypot(dx, dy) };
        };
        const routes = layer.append("g").selectAll("g").data(map.edges).join("g").attr("class", "route");
        routes.append("line").attr("class", "border");
        routes.append("line").attr("class", "road");
        routes.append("line").attr("class", "trail");
        const supplies = layer.append("g").attr("class", "supplies");
        const labels = layer.append("g").selectAll("g").data(map.edges).join("g").attr("class", "duration");
        labels.append("text").text(e => seconds(e.steps));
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
        counter.append("text").attr("y", 22).attr("class", "troops");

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
            routes.attr("transform", e =>
                `translate(${x(e.from)} ${y(e.from)}) rotate(${line(e.from, e.to).angle}) scale(${size})`);
            routes.selectAll("line").attr("x2", e => line(e.from, e.to).length / size);
            labels.attr("transform", e => {
                const { dx, dy, length } = line(e.from, e.to);
                const offset = (narrow ? 44 : 31) * size / length;
                return `translate(${x(e.from) + dx / 2 + dy * offset} ${y(e.from) + dy / 2 - dx * offset}) scale(${size})`;
            });
            points.attr("transform", d => `translate(${x(d.id)} ${y(d.id)}) scale(${size})`);
            batches.select("text").attr("transform", d => `rotate(${-line(d.from, d.to).angle})`);
        }
        layout();

        function updateSupplies(state) {
            const sources = Object.values(state.nodes).filter(node => node.supply);
            const paths = supplies.selectAll("g").data(sources, node => node.id).join(enter => {
                const group = enter.append("g");
                group.append("line");
                group.append("path").attr("d", "M-16 -10L-5 0L-16 10M-2 -10L9 0L-2 10");
                return group;
            });
            paths.attr("class", node => "supply-line " + node.owner)
                .classed("mine", node => node.owner === localSide)
                .attr("data-from", node => node.id).attr("data-to", node => node.supply.to)
                .classed("attacking", node => {
                    const defender = state.nodes[node.supply.to].owner;
                    return defender !== null && defender !== node.owner;
                })
                .each(function ({ id, supply }) {
                    const { angle, length } = line(id, supply.to);
                    const group = d3.select(this);
                    const offset = original && narrow ? 43 : 32;
                    const margin = original && narrow ? 65 : 44;
                    group.attr("transform", `translate(${x(id)} ${y(id)}) rotate(${angle}) scale(${size}) translate(0 ${offset})`);
                    group.select("line").attr("x1", margin).attr("x2", length / size - margin);
                    group.select("path").attr("transform", `translate(${length / (2 * size)} 0)`);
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
            const target = targets.includes(ui.target) ? ui.target : null;
            if (!selected || (!target && !drag)) {
                arrow.classed("visible", false);
                return;
            }
            const [px, py] = target ? [x(target), y(target)] : drag;
            const dx = px - x(selected);
            const dy = py - y(selected);
            const start = original && narrow ? 80 : 56;
            const length = Math.hypot(dx, dy) / size - (target ? start + 5 : 0);
            arrow.attr("transform", `translate(${x(selected)} ${y(selected)}) rotate(${Math.atan2(dy, dx) * 180 / Math.PI}) scale(${size})`)
                .classed("snapped", !!target).classed("visible", length > start + 12);
            arrow.select("line").attr("x1", start).attr("x2", length - 12);
            arrow.select("path").attr("transform", `translate(${length} 0)`);
        }

        function update(state) {
            const { selected, mode, paused } = ui;
            const continuous = mode === "supply";
            const locked = paused || !!ui.result;
            board.attr("inert", locked ? "" : null);
            points.attr("tabindex", locked ? -1 : 0).attr("role", ui.spectator ? "img" : "button");
            d3.select(".viewport-tools").property("inert", locked);
            updateArmies(state.armies);
            updateSupplies(state);
            const source = state.nodes[selected];
            const count = source && !continuous ? sendCount(source.troops, mode) : 0;
            targets = source && (continuous || count) ? map.neighbors(selected) : [];
            if (continuous) {
                targets = targets.filter(to => !NodeWars.rules.supplyError(state, map, {
                    action: "supply", from: selected, to, tick: state.tick, side: localSide
                }));
            }
            const target = targets.includes(ui.target) ? ui.target : null;
            const { reports, threatened } = feedback.update(state, { source, count, continuous, target, locked });
            const active = e => (selected === e.from && targets.includes(e.to)) ||
                (selected === e.to && targets.includes(e.from));
            const aimed = e => target && active(e) && (target === e.from || target === e.to);
            routes.classed("active", active)
                .classed("intercept", e => reports.has(e.from + "-" + e.to))
                .attr("aria-label", e => reports.get(e.from + "-" + e.to)?.text ?? null);
            labels.classed("active", target ? aimed : active);
            points.each(function ({ id }) {
                const side = state.nodes[id].owner ?? "neutral";
                if (this.classList.contains(side)) return;
                this.setAttribute("class", "point " + side);
                if (state.tick && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
                    this.querySelector(".counter").animate([
                        { transform: "scale(.87)" }, { transform: "scale(1.1)" }, { transform: "scale(1)" }
                    ], { duration: 260, easing: "ease-out" });
                }
            })
                .classed("mine", d => state.nodes[d.id].owner === localSide)
                .classed("selected", d => d.id === selected)
                .classed("threatened", d => threatened.has(d.id))
                .classed("recent", d => reports.has(d.id))
                .classed("combat", d => !!reports.get(d.id)?.combat)
                .classed("target", d => targets.includes(d.id))
                .classed("aimed", d => d.id === target)
                .attr("aria-pressed", d => ui.spectator ? null : d.id === selected)
                .attr("aria-description", d => reports.get(d.id)?.text ?? null)
                .attr("aria-label", ({ id }) => {
                    const node = state.nodes[id];
                    const route = node.supply ? `，持续派兵至 ${node.supply.to}` : "";
                    const danger = threatened.has(id) ? "，敌军来袭" : "";
                    return `${id}，${names[node.owner ?? "neutral"]}，${node.troops} 兵${route}${danger}`;
                });
            points.select(".troops").text(d => state.nodes[d.id].troops)
                .style("font-size", d => state.nodes[d.id].troops >= 100 ? "29px" : null);
            aim();
        }

        function updateArmies(armies) {
            const directions = d3.group(armies, d => d.from, d => d.to);
            batches = batches.data(armies, d => d.id).join(enter => {
                const batch = enter.append("g").attr("class", d => "army " + d.side);
                const token = batch.append("g").attr("class", "token");
                token.append("path").attr("d", "M-3 -17H5Q11 -17 15 -12L26 0L15 12Q11 17 5 17H-3A17 17 0 1 1-3 -17Z");
                token.append("text").attr("y", 6.5)
                    .attr("transform", d => `rotate(${-line(d.from, d.to).angle})`);
                return batch;
            }).classed("opposing", d => directions.get(d.to)?.has(d.from))
                .attr("aria-label", d => `${names[d.side]} ${d.troops} 兵，${d.from} 前往 ${d.to}`);
            batches.select("text").text(d => d.troops).style("font-size", d => d.troops >= 100 ? "15px" : null);
        }

        function animate(state, fraction) {
            const wait = commandWait(state, localSide);
            commandProgress.style.transform = wait ? `scaleX(${Math.max(0, wait - fraction) / state.commandTicks})` : "";
            batches.attr("transform", d => {
                const { dx, dy, length, angle } = line(d.from, d.to);
                const t = Math.min(1, (state.tick + fraction - d.start) / (d.arrival - d.start));
                // Leave room between consecutive one-second supply batches.
                const margin = (original ? (narrow ? 82 : 66) : 54) * size / length;
                const p = margin + t * (1 - 2 * margin);
                const perSecond = length * (1 - 2 * margin) * HZ / (d.arrival - d.start);
                const scale = original ? 1 : Math.max(.5, Math.min(Math.max(size, .65), perSecond / 49));
                return `translate(${x(d.from) + p * dx} ${y(d.from) + p * dy}) rotate(${angle}) scale(${scale})`;
            });
        }

        return { update, animate, aim, snap, layout, report: feedback.report, viewport, position,
            reveal: id => viewport.reveal(position(id), size * (original && narrow ? 87 : 61)) };
    }

    NodeWars.renderer = { create };
})();
