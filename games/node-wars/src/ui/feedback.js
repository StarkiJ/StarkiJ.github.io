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

    function setAttr(element, name, value) {
        if (element.getAttribute(name) === value) return;
        if (value === null) element.removeAttribute(name);
        else element.setAttribute(name, value);
    }

    function create(map, ui) {
        const localSide = ui.side;
        const names = { ...colors, [localSide]: "我方" };
        const reports = new Map();
        const cooldowns = new Map();
        let alert;
        let threatened = new Set();
        let lastTick;
        showHighlights([]);
        document.getElementById("summary").scrollTop = 0;
        d3.select("#mapName").text(map.name);
        const forces = d3.select("#forces");

        // Put the local row first without changing the simulation or spawn order.
        const sides = [localSide, ...Object.keys(map.spawns).filter(s => s !== localSide)];
        const row = (_, i) => i + 2;
        const headings = forces.select(".sides").selectAll("h2").data(sides).join("h2")
            .style("grid-row", row).attr("class", side => side).text(side => names[side]);
        forces.selectAll(".score").each(function () {
            const key = this.dataset.key;
            d3.select(this).selectAll("[data-stat]").data(sides).join(key === "troops" ? "strong" : "b")
                .style("grid-row", row).attr("data-stat", key).attr("class", side => side);
        });
        const stats = forces.selectAll("[data-stat]");
        const balance = forces.select(".balance").selectAll("div").data(sides).join("div")
            .attr("class", side => side);
        const positions = sides.map(side => `${names[side]}从 ${map.spawns[side]} 出发`);
        d3.select("#board").attr("aria-label", [map.name, ...positions].join("，"));

        function updateForces(state) {
            const totals = statistics(state);
            const sum = d3.sum(state.sides, side => totals[side].troops);
            stats.each(function (side) {
                const key = this.dataset.stat;
                const text = (key === "income" ? "+" : "") + totals[side][key];
                if (this.textContent !== text) this.textContent = text;
                setAttr(this, "aria-label", names[side] + " " + text);
            });
            headings.each(function (side) {
                const eliminated = !alive(totals[side]);
                this.classList.toggle("eliminated", eliminated);
                setAttr(this, "aria-label", names[side] + (eliminated ? "已淘汰" : ""));
            });
            balance.style("width", side => (sum ? totals[side].troops / sum * 100 : 0) + "%");
            return totals;
        }

        function resultDetail(state, totals, remaining) {
            if (ui.spectator || state.defeats[localSide] < state.tick) {
                const ending = ui.result === "draw" ? "剩余各方同时覆灭" : `${names[remaining[0]]}最终占领全图`;
                return `我方于 ${clock(state.defeats[localSide])} 出局，${ending}`;
            }
            if (ui.result === "draw") return "各方同时覆灭";
            if (ui.result === "victory") return `我方占领全图，剩余 ${totals[localSide].troops} 兵`;
            if (remaining.length > 1) return `我方已出局，${remaining.map(side => names[side]).join("、")}仍在交战`;
            const [last] = remaining;
            return totals[last].nodes === map.nodes.length ? `${names[last]}占领了全部 ${map.nodes.length} 个节点` :
                `我方已出局，场上仅剩${names[last]}`;
        }

        function showHighlights(events) {
            const area = d3.select("#highlights").property("hidden", !events.length);
            const rows = area.select("ol").selectAll("li").data(events).join(enter => {
                const row = enter.append("li");
                row.append("time");
                row.append("span");
                return row;
            });
            rows.select("time").text(event => clock(event.tick));
            rows.select("span").text(({ type, side, value, rival, eliminated, remaining }) => {
                if (type === "elimination") {
                    const duel = remaining.length === 2 ? "，仅剩" + remaining.map(s => names[s]).join("、") : "";
                    return eliminated.map(s => names[s]).join("、") + "出局" + duel;
                }
                if (type === "nodes") return `${names[side]}控制过半节点（${value}/${map.nodes.length}）`;
                const metric = type === "troops" ? "兵力" : "每秒产兵";
                return `${names[side]}${metric}领先（${value} 对 ${rival}）`;
            });
        }

        function updateOverlay(state, totals, locked) {
            const { result, spectator } = ui;
            const peak = state.peaks[localSide];
            const watch = result === "defeat" && canSpectate(state, localSide);
            d3.select("#overlay").property("hidden", !locked);
            d3.select("#otherMap").property("hidden", !ui.canManage || !result);
            d3.select("#spectate").property("hidden", !watch);
            d3.select("#summary").property("hidden", !result);
            if (!locked) return;
            d3.select("#resume").classed("primary", !watch)
                .text(result ? ui.endAction ?? "再来一局" : spectator ? "继续观战" : "继续对战");
            if (!result) {
                d3.select("#headline").text(spectator ? "观战已暂停" : "对局已暂停");
                return;
            }
            d3.select("#headline").text(outcomes[result] ?? names[result] + "获胜");
            const remaining = state.sides.filter(side => alive(totals[side]));
            // A solo defeat can end play before the last opponent captures every neutral node.
            const winner = remaining.length === 1 ? remaining[0] : null;
            d3.select("#resultDetail").text(resultDetail(state, totals, remaining));
            d3.select("#resultTime").text(clock(state.tick));
            d3.select("#peakNodes").text(`${peak.nodes} / ${map.nodes.length}`);
            d3.select("#peakTroops").text(peak.troops);
            showHighlights((state.highlights ?? []).filter(event => event.type === "elimination" || event.side === winner));
        }

        // Only changes that require attention can interrupt the objective. Never replace an order preview.
        function warn(tick, speed, key, text, priority, compact = text) {
            if (alert?.priority >= priority || cooldowns.get(key) > tick) return;
            cooldowns.set(key, tick + 6 * HZ * speed);
            alert = { text, compact, priority, until: tick + Math.round(2.5 * HZ * speed) };
        }

        function report(state, events, speed = 1) {
            const { tick } = state;
            let changed = events.length > 0;
            if (ui.notice && tick >= ui.notice.until) {
                ui.notice = null;
                changed = true;
            }
            if (alert && tick >= alert.until) {
                alert = null;
                changed = true;
            }
            for (const [key, item] of reports) {
                if (tick >= item.until) {
                    reports.delete(key);
                    changed = true;
                }
            }
            // Routine arrivals only update the troop counter. Preserve an earlier battle's highlight.
            const cuts = [];
            const until = tick + Math.round(1.6 * HZ * speed);
            for (const event of events) {
                const { type, from, to, losses, id, previous } = event;
                if (type === "intercept") {
                    const key = from + "-" + to;
                    const total = (reports.get(key)?.total ?? 0) + losses;
                    reports.set(key, { until, total, text: `${from} ↔ ${to} 拦截 · 各损 ${total} 兵` });
                } else if (type === "arrive") {
                    const { owner } = state.nodes[id];
                    if (!losses && previous === owner) continue;
                    const loss = losses ? ` · 共损 ${2 * losses} 兵` : "";
                    const result = !owner ? "战平转中立" : names[owner] + (previous === owner ? "守住" : "占领");
                    reports.set(id, { until, combat: !!losses, text: `${id} ${result}${loss}` });
                } else if (type === "reject" && event.order.side === localSide) {
                    ui.notice = { text: event.error, until: tick + 1.5 * HZ * speed };
                } else if (type === "supply" && event.side === localSide) {
                    ui.notice = { from, text: `${from} → ${to}　持续派兵，双击 ${from} 停止`, until: tick + 2 * HZ * speed };
                } else if (type === "stop" && event.side === localSide) {
                    ui.notice = { text: `${from} 已停止持续派兵`, until: tick + 1.5 * HZ * speed };
                } else if (type === "cut" && event.side === localSide) {
                    if (ui.notice?.from === from) ui.notice = null;
                    cuts.push(event);
                }
            }
            if (cuts.length) {
                const { from, to } = cuts[0];
                const message = cuts.length > 1 ? `${cuts.length} 条路线已停派` : `${from} 失守 · ${from} → ${to} 已停派`;
                warn(tick, speed, "cut:" + from, message, 3, cuts.length > 1 ? message : `${from}→${to}\n已停派`);
            }
            // A room snapshot may contain several steps, or be the first frame after reconnecting.
            const out = lastTick === undefined ? [] :
                state.sides.filter(side => state.defeats[side] > lastTick && side !== localSide);
            if (out.length) {
                const left = state.sides.filter(side => !Object.hasOwn(state.defeats, side));
                warn(tick, speed, "out:" + tick, left.length === 2 ? "仅剩" + left.map(s => names[s]).join("、") :
                    out.map(s => names[s]).join("、") + "出局", 1, left.length === 2 ? "仅剩两方" : names[out[0]] + "出局");
                changed = true;
            }
            lastTick = tick;
            if (changed || !ui.canManage) {
                const targets = new Set();
                for (const army of state.armies) {
                    if (army.side !== localSide && state.nodes[army.to].owner === localSide) targets.add(army.to);
                }
                if (targets.size) {
                    const last = Object.values(state.nodes).filter(n => n.owner === localSide).length === 1;
                    for (const id of targets) {
                        if (threatened.has(id) || (!last && !state.nodes[id].supply)) continue;
                        warn(tick, speed, "attack:" + id, last ? `最后据点 ${id} 遇袭` : `补给起点 ${id} 遇袭`, 2, `${id} 遇袭`);
                        break;
                    }
                }
                threatened = targets;
            }
            return changed;
        }

        function hint(state, selection) {
            const { selected, message, paused, notice } = ui;
            const { source, continuous, count, target } = selection;
            if (ui.result) return ui.result === "defeat" ? "我方已出局" : "对局结束";
            if (paused) return "已暂停，继续后恢复行军";
            if (ui.spectator) return "正在观战，可拖动或缩放战场";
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
            if (notice) return notice.text;
            if (continuous) return "持续派兵 · 请选择起点";
            if (state.tick) return `点选或拖动${colors[localSide]}节点，向相邻节点派兵`;
            const from = map.spawns[localSide];
            const neighbors = map.neighbors(from);
            const free = neighbors.filter(id => !state.nodes[id].owner);
            const targets = (free.length ? free : neighbors).slice(0, map.id === NodeWars.maps.firstMap.id ? 2 : 1);
            return `点 ${from} 再点 ${targets.join(" 或 ")}，也可以直接拖动`;
        }

        function update(state, selection) {
            const { selected, mode, paused } = ui;
            const { source, count, continuous, locked } = selection;
            d3.select("#speed").property("disabled", locked);
            const totals = updateForces(state);
            const holding = totals[localSide].nodes === map.nodes.length && !ui.result;
            d3.select("#objectiveText").text(ui.spectator ? "我方已出局" :
                holding ? "全图已占，敌军在途" : "占领全图，消灭敌军");
            modes.attr("aria-pressed", d => !ui.spectator && d === mode).property("disabled", !!ui.result || ui.spectator);
            d3.select("#stopSupply").property("hidden", !source?.supply).property("disabled", locked);
            ratios.select("small").text(d => source ? sendCount(source.troops, d) + "兵" : "");
            d3.select("#preview").text(ui.result ? "本局已结算" : ui.spectator ? "观战中，无法派兵" :
                continuous ? "每秒派兵，留守 1 兵" : source ? `${selected} · 派出 ${count} 兵` : "");
            const warning = locked || ui.spectator ? "" : holding ? "全图已占，敌军在途" : alert?.text ?? "";
            const banner = d3.select("#battleAlert");
            if (banner.text() !== warning) {
                banner.text(warning).attr("data-compact", holding ? "敌军在途" : alert?.compact ?? null);
            }
            const text = hint(state, selection);
            const status = d3.select("#hint");
            if (status.text() !== text) status.text(text);
            d3.select("#timer").text(clock(state.tick));
            d3.select("#phase").classed("paused", locked)
                .text(ui.result ? "已结束" : paused ? "已暂停" : ui.spectator ? "观战中" : state.tick ? "对战中" : "待出兵");
            d3.select("#pause").property("disabled", !!ui.result).select("span").text(paused ? "继续" : "暂停");
            d3.select("#playIcon").attr("d", paused ? "M7 4l12 8-12 8Z" : "M9 5v14m6-14v14");
            updateOverlay(state, totals, locked);
            return { reports, threatened };
        }

        return { update, report, names };
    }

    NodeWars.feedback = { create, colors, seconds, setAttr };
})();
