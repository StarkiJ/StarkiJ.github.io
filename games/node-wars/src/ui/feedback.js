(() => {
    "use strict";

    const { HZ, statistics, alive, canSpectate, sendCount, RATIOS } = NodeWars.rules;
    const colors = { blue: "蓝方", orange: "橙方", purple: "紫方", rose: "红方", neutral: "中立" };
    const outcomes = { victory: "胜利", defeat: "失败", draw: "平局" };
    const seconds = steps => Number((steps / HZ).toFixed(2)) + " 秒";
    const clock = tick => {
        const seconds = Math.floor(tick / HZ);
        return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":");
    };

    const ratios = d3.select("#ratios").selectAll("button").data(RATIOS).join("button")
        .attr("type", "button").attr("data-ratio", d => d);
    ratios.append("span").attr("class", "pie").style("--portion", d => d + "%");
    ratios.append("span").text(d => d + "%");
    ratios.append("small");
    d3.select("#supply").datum("supply");
    const modes = d3.selectAll("#ratios button, #supply")
        .attr("aria-keyshortcuts", (_, i) => i + 1).attr("title", (_, i) => "快捷键 " + (i + 1));

    function create(map, localSide = "blue") {
        const names = { ...colors, [localSide]: "我方" };
        const reports = new Map();
        d3.select("#mapName").text(map.name);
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
                .attr("class", side => side);
            const positions = sides.map(side => `${names[side]}从 ${map.spawns[side]} 出发`);
            d3.select("#board").attr("aria-label", [map.name, ...positions].join("，"));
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
            forces.selectAll(".sides h2").classed("eliminated", side => !alive(totals[side]))
                .attr("aria-label", side => names[side] + (alive(totals[side]) ? "" : "已淘汰"));
            forces.selectAll(".balance div").style("width", side => (sum ? totals[side].troops / sum * 100 : 0) + "%");
            return totals;
        }

        function resultDetail(state, totals) {
            if (state.spectator) {
                const ending = state.result === "draw" ? "剩余各方同时覆灭" : `${names[state.result]}最终占领全图`;
                return `我方于 ${clock(state.defeatTick)} 出局，${ending}`;
            }
            if (state.result === "draw") return "各方同时覆灭";
            if (state.result === "victory") return `我方占领全图，剩余 ${totals[localSide].troops} 兵`;
            const remaining = state.sides.filter(side => alive(totals[side]));
            if (remaining.length > 1) return `我方已出局，${remaining.map(side => names[side]).join("、")}仍在交战`;
            const [last] = remaining;
            return totals[last].nodes === map.nodes.length ? `${names[last]}占领了全部 ${map.nodes.length} 个节点` :
                `我方已出局，场上仅剩${names[last]}`;
        }

        function updateOverlay(state, totals, locked) {
            const { result, spectator, peak = state.bluePeak } = state;
            const watch = canSpectate(state, totals);
            d3.select("#overlay").property("hidden", !locked);
            d3.select("#otherMap").property("hidden", !result);
            d3.select("#spectate").property("hidden", !watch);
            d3.select("#summary").property("hidden", !result);
            if (!locked) return;
            d3.select("#resume").classed("primary", !watch)
                .text(result ? "再来一局" : spectator ? "继续观战" : "继续对战");
            if (!result) {
                d3.select("#headline").text(spectator ? "观战已暂停" : "对局已暂停");
                return;
            }
            d3.select("#headline").text(outcomes[result] ?? names[result] + "获胜");
            d3.select("#resultDetail").text(resultDetail(state, totals));
            d3.select("#resultTime").text(clock(state.tick));
            d3.select("#peakNodes").text(`${peak.nodes} / ${map.nodes.length}`);
            d3.select("#peakTroops").text(peak.troops);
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
                    const friendly = previous === localSide || owner === localSide || event.armies.some(a => a.side === localSide);
                    const loss = losses ? ` · 共损 ${2 * losses} 兵` : "";
                    let result;
                    if (!owner) result = "战平转中立";
                    else if (previous !== owner) result = previous ? `被${names[owner]}攻占` : `${names[owner]}占领`;
                    else if (losses) result = names[owner] + "守住";
                    else result = `${names[owner]}增援 +${d3.sum(event.armies, a => a.troops)}`;
                    const priority = (friendly ? 3 : 0) + (losses ? 2 : previous !== owner ? 1 : 0);
                    reports.set(id, { until, loss, combat: !!losses, priority, text: `${id} ${result}${loss}` });
                } else if (type === "cut" && event.side === localSide) {
                    const loss = reports.get(from).loss;
                    reports.set(from, { until: until + HZ * speed, priority: 6, combat: true,
                        text: `起点失守 ${from} → ${to} 断线${loss}` });
                }
            }
            return expired;
        }

        function hint(state, ui, selection, holding, latest) {
            const { selected, message, paused, notice } = ui;
            const { source, continuous, count, target } = selection;
            if (state.result) return state.result === "defeat" ? "我方已出局" : "对局结束";
            if (paused) return "已暂停，继续后恢复行军";
            if (state.spectator) return latest?.text ?? "正在观战，可拖动或缩放战场";
            if (message) return message;
            if (ui.retryAt > state.tick) {
                const wait = Math.ceil((ui.retryAt - state.tick) * 10 / HZ) / 10;
                return `指令冷却中，${wait} 秒后再点目标`;
            }
            if (target) {
                const amount = continuous ? "持续派兵" : `派 ${count} 留 ${source.troops - count}`;
                return `${selected} → ${target}　${amount} · ${seconds(map.steps(selected, target))}${ui.drag ? " · 松手" : ""}`;
            }
            if (source && continuous) {
                return source.supply ? `${selected} → ${source.supply.to} 持续派兵中，双击 ${selected} 停止` :
                    `从 ${selected} 持续派兵，请选相邻节点`;
            }
            if (source?.supply) {
                return `${selected} → ${source.supply.to} 持续派兵中 · ` +
                    (count ? `可手动派 ${count} 兵` : source.troops ? "选 100% 可派最后 1 兵" : "等待产兵");
            }
            if (source) {
                return count ? `已选 ${selected}，派出 ${count} 兵，留守 ${source.troops - count} 兵` :
                    source.troops ? "仅剩 1 兵，选择 100% 可派出" : "驻军为 0，等待产兵";
            }
            if (latest && (!notice || latest.priority >= 4)) {
                return latest.text + (reports.size > 1 ? ` 等 ${reports.size} 处` : "");
            }
            if (notice) return notice.text;
            if (holding) return "全图已占，敌军在途";
            if (continuous) return "持续派兵 · 请选择起点";
            if (ui.side) return `你是${colors[localSide]}，点选或拖动己方节点派兵`;
            if (state.tick) return "点选或拖动蓝方节点，向相邻节点派兵";
            if (map.id === NodeWars.maps.firstMap.id) return "点 A 再点 B 或 C，也可以直接拖动";
            const from = map.spawns.blue;
            const to = map.neighbors(from).find(id => !state.nodes[id].owner);
            return `点 ${from} 再点 ${to}，也可以直接拖动`;
        }

        function update(state, ui, selection) {
            const { selected, mode, paused } = ui;
            const { source, count, continuous, locked } = selection;
            if (!state.tick) reports.clear();
            const latest = d3.greatest(reports.values(), (a, b) => a.priority - b.priority || a.until - b.until);
            d3.select("#speed").property("disabled", locked);
            const totals = updateForces(state);
            const holding = totals[localSide].nodes === map.nodes.length && !state.result;
            d3.select("#objectiveText").text(state.spectator ? "我方已出局" :
                holding ? "全图已占，敌军在途" : "占领全图，消灭敌军");
            modes.attr("aria-pressed", d => !state.spectator && d === mode).property("disabled", locked || state.spectator);
            d3.select("#stopSupply").property("hidden", !source?.supply).property("disabled", locked);
            ratios.select("small").text(d => source ? sendCount(source.troops, d) + "兵" : "");
            d3.select("#preview").text(state.result ? "本局已结算" : state.spectator ? "观战中，无法派兵" :
                continuous ? "每秒派兵，留守 1 兵" : source ? `${selected} · 派出 ${count} 兵` : "");
            const text = hint(state, ui, selection, holding, latest);
            const status = d3.select("#hint");
            if (status.text() !== text) status.text(text);
            d3.select("#timer").text(clock(state.tick));
            d3.select("#phase").classed("paused", locked)
                .text(state.result ? "已结束" : paused ? "已暂停" : state.spectator ? "观战中" : state.tick ? "对战中" : "待出兵");
            d3.select("#pause").property("disabled", !!state.result).select("span").text(paused ? "继续" : "暂停");
            d3.select("#playIcon").attr("d", paused ? "M7 4l12 8-12 8Z" : "M9 5v14m6-14v14");
            updateOverlay(state, totals, locked);
            return reports;
        }

        return { update, report, names };
    }

    NodeWars.feedback = { create, colors, seconds };
})();
