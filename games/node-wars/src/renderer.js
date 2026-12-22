(() => {
    "use strict";

    const { HZ, statistics, sendCount, RATIOS } = NodeWars.rules;
    const names = { blue: "我方", orange: "橙方", purple: "紫方", rose: "红方", neutral: "中立" };
    const outcomes = { victory: "胜利", defeat: "失败", draw: "平局" };
    const clock = tick => {
        const seconds = Math.floor(tick / HZ);
        return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":");
    };

    function create(map) {
        const board = d3.select("#board");
        const narrow = window.matchMedia("(max-width: 640px)");
        const x = id => 90 + map.point(id).x * 45;
        const y = id => narrow.matches ? 104 + map.point(id).y * 73 : 90 + map.point(id).y * 50;
        const line = (from, to) => {
            const dx = x(to) - x(from);
            const dy = y(to) - y(from);
            return { dx, dy, angle: Math.atan2(dy, dx) * 180 / Math.PI, length: Math.hypot(dx, dy) };
        };
        d3.select("#mapName").text(map.name);
        const routes = board.append("g").selectAll("g").data(map.edges).join("g").attr("class", "route");
        routes.append("line").attr("class", "border");
        routes.append("line").attr("class", "road");
        routes.append("line").attr("class", "trail");
        const supplies = board.append("g").attr("class", "supplies");
        const labels = board.append("g").selectAll("g").data(map.edges).join("g").attr("class", "duration");
        labels.append("text").text(e => (e.steps / HZ) + " 秒");
        const arrow = board.append("g").attr("class", "aim");
        arrow.append("line");
        arrow.append("path").attr("d", "M0 0L-20 -12L-16 0L-20 12Z");

        const marches = board.append("g").attr("class", "marches");
        let batches = marches.selectAll(".army");
        const points = board.append("g").selectAll("g").data(map.nodes, d => d.id).join("g")
            .attr("data-node", d => d.id).attr("role", "button").attr("tabindex", 0);
        const shapes = points.append("g").attr("class", "shape");
        shapes.append("circle").attr("r", 60).attr("class", "hit");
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
            board.attr("viewBox", narrow.matches ? "0 0 900 646" : "0 0 900 480");
            routes.attr("transform", e => `translate(${x(e.from)} ${y(e.from)}) rotate(${line(e.from, e.to).angle})`);
            routes.selectAll("line").attr("x2", e => line(e.from, e.to).length);
            labels.attr("transform", e => {
                const { dx, dy, length } = line(e.from, e.to);
                const gap = (narrow.matches ? 44 : 31) / length;
                return `translate(${x(e.from) + dx / 2 + dy * gap} ${y(e.from) + dy / 2 - dx * gap})`;
            });
            points.attr("transform", d => `translate(${x(d.id)} ${y(d.id)})`);
            batches.select("text").attr("transform", d => `rotate(${-line(d.from, d.to).angle})`);
        }
        layout();

        const forces = d3.select("#forces");
        const pace = document.getElementById("aiPace");
        let factionCount = 0;

        function configureForces(sides) {
            factionCount = sides.length;
            const multiple = factionCount > 2;
            forces.classed("multiple", multiple);
            const headings = forces.select(".sides").selectAll("h2").data(sides).join("h2")
                .attr("class", side => side).text(side => !multiple && side === "orange" ? "电脑" : names[side]);
            const paceParent = multiple ? forces : headings.filter(side => side === "orange");
            paceParent.node().append(pace);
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
                .each(function ({ id, supply }) {
                    const { angle, length } = line(id, supply.to);
                    const group = d3.select(this);
                    const offset = narrow.matches ? 43 : 32;
                    const margin = narrow.matches ? 65 : 44;
                    group.attr("transform", `translate(${x(id)} ${y(id)}) rotate(${angle}) translate(0 ${offset})`);
                    group.select("line").attr("x1", margin).attr("x2", length - margin);
                    group.select("path").attr("transform", `translate(${length / 2} 0)`);
                });
        }
        const ratios = d3.select("#ratios").selectAll("button").data(RATIOS).join("button")
            .attr("type", "button").attr("data-ratio", d => d)
            .attr("aria-keyshortcuts", (_, i) => i + 1).attr("title", (_, i) => "快捷键 " + (i + 1));
        ratios.append("span").attr("class", "pie").style("--portion", d => d + "%");
        ratios.append("span").text(d => d + "%");
        ratios.append("small");

        // Use the same viewBox and centers for snapping and for the preview.
        function snap(from, position) {
            const [px, py] = position;
            if (px < 0 || px > 900 || py < 0 || py > board.node().viewBox.baseVal.height) return;
            return map.neighbors(from).find(id =>
                Math.hypot(px - x(id), py - y(id)) <= (narrow.matches ? 98 : 74));
        }

        function aim(ui) {
            const { selected, target, drag } = ui;
            if (!selected || (!target && !drag)) {
                arrow.classed("visible", false);
                return;
            }
            const [px, py] = target ? [x(target), y(target)] : drag;
            const dx = px - x(selected);
            const dy = py - y(selected);
            const start = narrow.matches ? 80 : 56;
            const length = Math.hypot(dx, dy) - (target ? start + 5 : 0);
            arrow.attr("transform", `translate(${x(selected)} ${y(selected)}) rotate(${Math.atan2(dy, dx) * 180 / Math.PI})`)
                .classed("snapped", !!target).classed("visible", length > start + 12);
            arrow.select("line").attr("x1", start).attr("x2", length - 12);
            arrow.select("path").attr("transform", `translate(${length} 0)`);
        }

        function update(state, ui) {
            const { selected, target, ratio, paused, message, supplying } = ui;
            const locked = paused || !!state.result;
            updateArmies(state.armies);
            updateSupplies(state);
            const source = state.nodes[selected];
            const count = source ? sendCount(source.troops, ratio) : 0;
            const targets = supplying ? map.neighbors(selected).filter(id => state.nodes[id].owner === "blue") :
                count ? map.neighbors(selected) : [];
            const active = e => (selected === e.from && targets.includes(e.to)) ||
                (selected === e.to && targets.includes(e.from));
            const aimed = e => target && active(e) && (target === e.from || target === e.to);
            routes.classed("active", active).classed("aimed", aimed);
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
                .classed("target", d => targets.includes(d.id))
                .classed("aimed", d => d.id === target)
                .attr("aria-pressed", d => d.id === selected)
                .attr("aria-label", ({ id }) => {
                    const node = state.nodes[id];
                    const route = node.supply ? `，输送至 ${node.supply.to}` : "";
                    return `${id}，${names[node.owner ?? "neutral"]}，${node.troops} 兵${route}`;
                });
            points.select(".troops").text(d => state.nodes[d.id].troops);
            aim(ui);

            const blue = updateForces(state);
            d3.select("#objectiveText").text(blue.nodes === map.nodes.length && !state.result
                ? "全图已占，敌军在途" : "占领全图，消灭敌军");
            d3.select("#supply").property("disabled", locked || !source).attr("aria-pressed", supplying)
                .select("span").text(supplying ? "取消选择" : source?.supply ? "修改输送" : "自动输送");
            d3.select("#stopSupply").property("hidden", !source?.supply).property("disabled", locked);
            ratios.attr("aria-pressed", d => d === ratio).property("disabled", locked || supplying);
            ratios.select("small").text(d => source && !supplying ? sendCount(source.troops, d) + "兵" : "");
            d3.select("#preview").text(supplying ? "每秒留守 1 兵" : source ? `${selected} · 派出 ${count} 兵` : "");
            let hint = state.tick ? "点选或拖动蓝方节点，向相邻节点派兵" : "点 A 再点 B 或 C，也可以直接拖动";
            if (ui.notice) hint = ui.notice.text;
            if (source) {
                hint = count ? `已选 ${selected}，派出 ${count} 兵，留守 ${source.troops - count} 兵` :
                    source.troops ? "仅剩 1 兵，选择 100% 可派出" : "驻军为 0，等待产兵";
                if (source.supply) hint = `${selected} → ${source.supply.to} 输送中 · ` +
                    (count ? `可手动派 ${count} 兵` : source.troops ? "选 100% 可派最后 1 兵" : "等待产兵");
                if (target) hint = `${selected} → ${target}　${count} 兵 · ${map.steps(selected, target) / HZ} 秒 · ${ui.drag ? "松手" : "点击"}派兵`;
                if (supplying) hint = targets.length ? `从 ${selected} 输送，请选相邻的己方节点` : `${selected} 暂无相邻的己方节点`;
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
            if (locked) {
                d3.select("#headline").text(outcomes[state.result] ?? "对局已暂停");
                d3.select("#summary").text(state.result ?
                    `用时 ${clock(state.tick)} · 我方 ${blue.nodes} 个节点 · ${blue.troops} 兵` : "");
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
                const margin = (narrow.matches ? 82 : 66) / length;
                const p = margin + t * (1 - 2 * margin);
                return `translate(${x(d.from) + p * dx} ${y(d.from) + p * dy}) rotate(${angle})`;
            });
        }

        return { update, animate, aim, snap, layout };
    }

    NodeWars.renderer = { create };
})();
