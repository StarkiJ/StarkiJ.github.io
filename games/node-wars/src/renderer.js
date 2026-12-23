(() => {
    "use strict";

    const { HZ, statistics, sendCount, RATIOS } = NodeWars.rules;
    const names = { blue: "我方", orange: "橙方", purple: "紫方", rose: "红方", neutral: "中立" };
    const outcomes = { victory: "胜利", defeat: "失败", draw: "平局" };
    const seconds = steps => Number((steps / HZ).toFixed(2)) + " 秒";
    const clock = tick => {
        const seconds = Math.floor(tick / HZ);
        return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":");
    };

    function create(map) {
        const board = d3.select("#board");
        const narrow = window.matchMedia("(max-width: 567px), (max-width: 640px) and (min-height: 501px)");
        const original = map.id === NodeWars.maps.firstMap.id;
        const xScale = d3.scaleLinear().domain(d3.extent(map.nodes, p => p.x));
        const yScale = d3.scaleLinear().domain(d3.extent(map.nodes, p => p.y));
        const x = id => xScale(map.point(id).x);
        const y = id => yScale(map.point(id).y);
        let size;
        let snapRadius;
        let targets = [];
        board.selectAll("*").remove();
        board.classed("expanded", !original);
        const layer = board.append("g").attr("class", "world");
        const viewport = NodeWars.viewport.create(board, layer);
        const position = id => [x(id), y(id)];
        const reports = new Map();
        d3.select("#ratios").selectAll("button").remove();
        const line = (from, to) => {
            const dx = x(to) - x(from);
            const dy = y(to) - y(from);
            return { dx, dy, angle: Math.atan2(dy, dx) * 180 / Math.PI, length: Math.hypot(dx, dy) };
        };
        d3.select("#mapName").text(map.name);
        const routes = layer.append("g").selectAll("g").data(map.edges).join("g").attr("class", "route");
        routes.append("line").attr("class", "border");
        routes.append("line").attr("class", "road");
        routes.append("line").attr("class", "trail");
        const supplies = layer.append("g").attr("class", "supplies");
        const labels = layer.append("g").selectAll("g").data(map.edges).join("g").attr("class", "duration");
        labels.append("text").text(e => seconds(e.steps));
        const arrow = layer.append("g").attr("class", "aim");
        arrow.append("line");
        arrow.append("path").attr("d", "M0 0L-20 -12L-16 0L-20 12Z");

        const marches = layer.append("g").attr("class", "marches");
        let batches = marches.selectAll(".army");
        const points = layer.append("g").selectAll("g").data(map.nodes, d => d.id).join("g")
            .attr("data-node", d => d.id).attr("role", "button").attr("tabindex", 0);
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
            const mobile = narrow.matches;
            const short = window.matchMedia("(max-height: 760px)").matches;
            const height = mobile ? (original || short ? 646 : 790) : (original ? 480 : 530);
            const padding = map.nodes.length > 24 ? 48 : 70;
            const padX = original ? 90 : padding;
            const padY = original ? (mobile ? 104 : 90) : padding;
            xScale.range([padX, 900 - padX]);
            yScale.range([padY, height - padY]);
            // Keep hit areas separate even when the nearest points aren't connected.
            const gap = d3.min(map.nodes, a => d3.min(map.nodes, b =>
                a === b ? Infinity : Math.hypot(x(a.id) - x(b.id), y(a.id) - y(b.id))));
            size = original ? 1 : Math.min(mobile ? 1.15 : 1, gap / 139, padding / 62);
            if (map.config) {
                // Stretching the axes differently must not put a route inside another hit circle.
                const unit = Math.min(xScale(1) - xScale(0), yScale(1) - yScale(0));
                size = Math.min(size, NodeWars.generator.clearance * unit / 60);
            }
            snapRadius = original ? (mobile ? 98 : 74) : Math.min(gap / 2, 77 * size);
            viewport.resize(height, original ? 2.5 : Math.min(6, height / (130 * size)));
            board.classed("compact", size < .8);
            routes.attr("transform", e =>
                `translate(${x(e.from)} ${y(e.from)}) rotate(${line(e.from, e.to).angle}) scale(${size})`);
            routes.selectAll("line").attr("x2", e => line(e.from, e.to).length / size);
            labels.attr("transform", e => {
                const { dx, dy, length } = line(e.from, e.to);
                const offset = (mobile ? 44 : 31) * size / length;
                return `translate(${x(e.from) + dx / 2 + dy * offset} ${y(e.from) + dy / 2 - dx * offset}) scale(${size})`;
            });
            points.attr("transform", d => `translate(${x(d.id)} ${y(d.id)}) scale(${size})`);
            batches.select("text").attr("transform", d => `rotate(${-line(d.from, d.to).angle})`);
        }
        layout();

        const forces = d3.select("#forces");
        let factionCount = 0;

        function configureForces(sides) {
            factionCount = sides.length;
            forces.select(".sides").selectAll("h2").data(sides).join("h2")
                .attr("class", side => side).text(side => names[side]);
            forces.selectAll(".score").each(function () {
                const key = this.dataset.key;
                d3.select(this).selectAll("[data-stat]").data(sides).join(key === "troops" ? "strong" : "b")
                    .attr("data-stat", key).attr("class", side => side);
            });
            forces.select(".balance").selectAll("div").data(sides).join("div")
                .attr("class", side => side).attr("id", side => side + "Share");
            const positions = sides.map(side => `${names[side]}从 ${map.spawns[side]} 出发`);
            board.attr("aria-label", [map.name, ...positions].join("，"));
        }

        function updateForces(state) {
            if (factionCount !== state.sides.length) configureForces(state.sides);
            const totals = statistics(state);
            const sum = d3.sum(state.sides, side => totals[side].troops);
            forces.selectAll("[data-stat]").each(function (side) {
                const key = this.dataset.stat;
                const value = totals[side][key];
                this.textContent = key === "income" ? "+" + value : value;
                this.setAttribute("aria-label", names[side] + " " + this.textContent);
            });
            forces.selectAll(".sides h2").classed("eliminated", side => !totals[side].nodes && !totals[side].troops)
                .attr("aria-label", side => names[side] + (!totals[side].nodes && !totals[side].troops ? "已淘汰" : ""));
            forces.selectAll(".balance div").style("width", side => (sum ? totals[side].troops / sum * 100 : 0) + "%");
            return totals.blue;
        }

        function updateSupplies(state) {
            const sources = Object.values(state.nodes).filter(node => node.supply);
            const paths = supplies.selectAll("g").data(sources, node => node.id).join(enter => {
                const group = enter.append("g").attr("class", "supply-line");
                group.append("line");
                group.append("path").attr("d", "M-16 -10L-5 0L-16 10M-2 -10L9 0L-2 10");
                return group;
            });
            paths.attr("data-from", node => node.id).attr("data-to", node => node.supply.to)
                .classed("attacking", node => {
                    const defender = state.nodes[node.supply.to].owner;
                    return defender !== null && defender !== node.owner;
                })
                .each(function ({ id, supply }) {
                    const { angle, length } = line(id, supply.to);
                    const group = d3.select(this);
                    const offset = original && narrow.matches ? 43 : 32;
                    const margin = original && narrow.matches ? 65 : 44;
                    group.attr("transform", `translate(${x(id)} ${y(id)}) rotate(${angle}) scale(${size}) translate(0 ${offset})`);
                    group.select("line").attr("x1", margin).attr("x2", length / size - margin);
                    group.select("path").attr("transform", `translate(${length / (2 * size)} 0)`);
                });
        }
        const ratios = d3.select("#ratios").selectAll("button").data(RATIOS).join("button")
            .attr("type", "button").attr("data-ratio", d => d);
        ratios.append("span").attr("class", "pie").style("--portion", d => d + "%");
        ratios.append("span").text(d => d + "%");
        ratios.append("small");
        d3.select("#supply").datum("supply");
        const modes = d3.selectAll("#ratios button, #supply")
            .attr("aria-keyshortcuts", (_, i) => i + 1).attr("title", (_, i) => "快捷键 " + (i + 1));

        // Use the same viewBox and centers for snapping and for the preview.
        function snap(from, point) {
            const [px, py] = point;
            if (!viewport.visible(point)) return;
            return map.neighbors(from).find(id => Math.hypot(px - x(id), py - y(id)) <= snapRadius);
        }

        function aim(ui) {
            const { selected, drag } = ui;
            const target = targets.includes(ui.target) ? ui.target : null;
            if (!selected || (!target && !drag)) {
                arrow.classed("visible", false);
                return;
            }
            const [px, py] = target ? [x(target), y(target)] : drag;
            const dx = px - x(selected);
            const dy = py - y(selected);
            const start = original && narrow.matches ? 80 : 56;
            const length = Math.hypot(dx, dy) / size - (target ? start + 5 : 0);
            arrow.attr("transform", `translate(${x(selected)} ${y(selected)}) rotate(${Math.atan2(dy, dx) * 180 / Math.PI}) scale(${size})`)
                .classed("snapped", !!target).classed("visible", length > start + 12);
            arrow.select("line").attr("x1", start).attr("x2", length - 12);
            arrow.select("path").attr("transform", `translate(${length} 0)`);
        }

        // Keep one short-lived result per road or node. The hint prioritizes player losses.
        function report(state, events, speed) {
            let expired = false;
            for (const [key, item] of reports) {
                if (state.tick >= item.until) {
                    reports.delete(key);
                    expired = true;
                }
            }
            for (const event of events) {
                const { type, from, to, losses, id, previous } = event;
                const until = state.tick + 1.6 * HZ * speed;
                if (type === "intercept") {
                    const key = from + "-" + to;
                    const total = (reports.get(key)?.total ?? 0) + losses;
                    reports.set(key, { until, total, priority: 4, text: `${from} ↔ ${to} 拦截 · 各损 ${total} 兵` });
                } else if (type === "arrive") {
                    const { owner } = state.nodes[id];
                    const friendly = previous === "blue" || owner === "blue" || event.armies.some(a => a.side === "blue");
                    const loss = losses ? ` · 共损 ${2 * losses} 兵` : "";
                    let result;
                    if (!owner) result = "战平转中立";
                    else if (previous !== owner) result = previous ? `易主归${names[owner]}` : `${names[owner]}占领`;
                    else if (losses) result = names[owner] + "守住";
                    else result = `${names[owner]}增援 +${d3.sum(event.armies, a => a.troops)}`;
                    const priority = (friendly ? 3 : 0) + (losses ? 2 : previous !== owner ? 1 : 0);
                    reports.set(id, { until, loss, priority, text: `${id} ${result}${loss}` });
                } else if (type === "cut") {
                    const loss = reports.get(from).loss;
                    reports.set(from, { until: until + HZ * speed, priority: 6,
                        text: `起点失守 ${from} → ${to} 断线${loss}` });
                }
            }
            return expired;
        }

        function update(state, ui) {
            if (!state.tick) reports.clear();
            const latest = d3.greatest(reports.values(), (a, b) => a.priority - b.priority || a.until - b.until);
            const resultText = latest ? latest.text + (reports.size > 1 ? ` 等 ${reports.size} 处` : "") : "";
            const { selected, mode, paused, message } = ui;
            const continuous = mode === "supply";
            const locked = paused || !!state.result;
            board.attr("inert", locked ? "" : null);
            points.attr("tabindex", locked ? -1 : 0);
            d3.select(".viewport-tools").property("inert", locked);
            d3.select("#speed").property("disabled", locked);
            updateArmies(state.armies);
            updateSupplies(state);
            const source = state.nodes[selected];
            const count = source && !continuous ? sendCount(source.troops, mode) : 0;
            targets = source && (continuous || count) ? map.neighbors(selected) : [];
            if (continuous) {
                targets = targets.filter(to => !NodeWars.rules.supplyError(state, map, {
                    action: "supply", from: selected, to, tick: state.tick, side: "blue"
                }));
            }
            const target = targets.includes(ui.target) ? ui.target : null;
            const active = e => (selected === e.from && targets.includes(e.to)) ||
                (selected === e.to && targets.includes(e.from));
            const aimed = e => target && active(e) && (target === e.from || target === e.to);
            routes.classed("active", active).classed("aimed", aimed)
                .classed("intercept", e => reports.has(e.from + "-" + e.to));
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
                .classed("selected", d => d.id === selected)
                .classed("recent", d => reports.has(d.id))
                .classed("combat", d => !!reports.get(d.id)?.loss || reports.get(d.id)?.priority === 6)
                .classed("target", d => targets.includes(d.id))
                .classed("aimed", d => d.id === target)
                .attr("aria-pressed", d => d.id === selected)
                .attr("aria-description", d => reports.get(d.id)?.text ?? null)
                .attr("aria-label", ({ id }) => {
                    const node = state.nodes[id];
                    const route = node.supply ? `，持续派兵至 ${node.supply.to}` : "";
                    return `${id}，${names[node.owner ?? "neutral"]}，${node.troops} 兵${route}`;
                });
            points.select(".troops").text(d => state.nodes[d.id].troops)
                .style("font-size", d => state.nodes[d.id].troops >= 100 ? "29px" : null);
            aim(ui);

            const blue = updateForces(state);
            const holding = blue.nodes === map.nodes.length && !state.result;
            d3.select("#objectiveText").text(holding ? "全图已占，敌军在途" : "占领全图，消灭敌军");
            modes.attr("aria-pressed", d => d === mode).property("disabled", locked);
            d3.select("#stopSupply").property("hidden", !source?.supply).property("disabled", locked);
            ratios.select("small").text(d => source ? sendCount(source.troops, d) + "兵" : "");
            d3.select("#preview").text(continuous ? "每秒派兵，留守 1 兵" : source ? `${selected} · 派出 ${count} 兵` : "");
            let hint = continuous ? "持续派兵 · 请选择起点" : "点选或拖动蓝方节点，向相邻节点派兵";
            if (!state.tick && !continuous) {
                const from = map.spawns.blue;
                const to = map.neighbors(from).find(id => !state.nodes[id].owner);
                hint = original ? "点 A 再点 B 或 C，也可以直接拖动" : `点 ${from} 再点 ${to}，也可以直接拖动`;
            }
            if (holding) hint = "全图已占，敌军在途";
            if (ui.notice) hint = ui.notice.text;
            if (resultText && (!ui.notice || latest.priority >= 4)) hint = resultText;
            if (source && continuous) {
                hint = source.supply ? `${selected} → ${source.supply.to} 持续派兵中，可改选目标` :
                    `从 ${selected} 持续派兵，请选相邻节点`;
            } else if (source) {
                hint = count ? `已选 ${selected}，派出 ${count} 兵，留守 ${source.troops - count} 兵` :
                    source.troops ? "仅剩 1 兵，选择 100% 可派出" : "驻军为 0，等待产兵";
                if (source.supply) hint = `${selected} → ${source.supply.to} 持续派兵中 · ` +
                    (count ? `可手动派 ${count} 兵` : source.troops ? "选 100% 可派最后 1 兵" : "等待产兵");
            }
            if (target) {
                const amount = continuous ? "持续派兵" : `派 ${count} 留 ${source.troops - count}`;
                hint = `${selected} → ${target}　${amount} · ${seconds(map.steps(selected, target))}${ui.drag ? " · 松手" : ""}`;
            }
            if (message) hint = message;
            if (paused) hint = "已暂停，继续后恢复行军";
            if (state.result) hint = "对局结束，可在相同地图上再来一局";
            const status = d3.select("#hint");
            if (status.text() !== hint) status.text(hint);
            d3.select("#timer").text(clock(state.tick));
            d3.select("#phase").classed("paused", locked)
                .text(state.result ? "已结束" : paused ? "已暂停" : state.tick ? "对战中" : "待出兵");
            d3.select("#pause").property("disabled", !!state.result).select("span").text(paused ? "继续" : "暂停");
            d3.select("#playIcon").attr("d", paused ? "M7 4l12 8-12 8Z" : "M9 5v14m6-14v14");
            d3.select("#overlay").property("hidden", !locked);
            d3.select("#otherMap").property("hidden", !state.result);
            if (locked) {
                d3.select("#headline").text(outcomes[state.result] ?? "对局已暂停");
                d3.select("#summary").text(state.result ?
                    `用时 ${clock(state.tick)} · 我方 ${blue.nodes} 个节点 · ${blue.troops} 兵` +
                    (latest ? "\n" + latest.text : "") : "");
                d3.select("#resume").text(state.result ? "再来一局" : "继续对战");
            }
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
            batches.attr("transform", d => {
                const { dx, dy, length, angle } = line(d.from, d.to);
                const t = (state.tick + fraction - d.start) / (d.arrival - d.start);
                // Leave room between consecutive one-second supply batches.
                const margin = (original ? (narrow.matches ? 82 : 66) : 54) * size / length;
                const p = margin + t * (1 - 2 * margin);
                const perSecond = length * (1 - 2 * margin) * HZ / (d.arrival - d.start);
                const scale = original ? 1 : Math.max(.5, Math.min(Math.max(size, .65), perSecond / 49));
                return `translate(${x(d.from) + p * dx} ${y(d.from) + p * dy}) rotate(${angle}) scale(${scale})`;
            });
        }

        return { update, animate, aim, snap, layout, report, viewport, position,
            reveal: id => viewport.reveal(position(id), size * (original && narrow.matches ? 87 : 61)) };
    }

    NodeWars.renderer = { create };
})();
