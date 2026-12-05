"use strict";

window.createFamilyAtlasTreeView = function ({ el, element, button, showPerson }) {
    const { relativeEdge, treeBranches, orderBranchLanes } = window.FamilyAtlas;
    let redrawTree;
    const treeObserver = new ResizeObserver(() => redrawTree?.());
    for (const id of ["generations", "route-map"]) {
        const map = el(id);
        treeObserver.observe(map);
        map.parentElement.after(el("tree-key").content.cloneNode(true));
    }

    function clearMap(map) {
        redrawTree = null;
        map.replaceChildren();
    }
    function drawBranches(svg, cards, branches) {
        const origin = svg.getBoundingClientRect();
        if (!origin.width) return;
        const boxes = new Map();
        for (const [id, card] of cards) {
            const rect = card.getBoundingClientRect();
            boxes.set(id, {
                x: rect.left - origin.left + rect.width / 2, top: rect.top - origin.top,
                bottom: rect.bottom - origin.top
            });
        }
        const paths = document.createDocumentFragment();
        function draw(type, d, label) {
            const path = document.createElementNS(svg.namespaceURI, "path");
            path.setAttribute("class", type);
            path.setAttribute("d", d);
            const title = document.createElementNS(svg.namespaceURI, "title");
            title.textContent = label;
            path.append(title);
            paths.append(path);
        }
        const levels = new Map();
        const unions = branches.partners.map(({ from, to }) => {
            const a = boxes.get(from), b = boxes.get(to);
            const y = Math.max(a.bottom, b.bottom) + 8;
            draw("partner", `M ${a.x} ${a.bottom} V ${y} H ${b.x} V ${b.bottom}`, "夫妻");
            return { from, to, x: (a.x + b.x) / 2, bottom: y };
        });
        for (const family of branches.families) {
            // A couple's connector is the origin for their shared children only.
            const individual = new Set(family.parents);
            const parents = [];
            for (const union of unions) {
                if (!family.parents.includes(union.from) || !family.parents.includes(union.to)) continue;
                parents.push(union);
                individual.delete(union.from);
                individual.delete(union.to);
            }
            for (const id of individual) parents.push(boxes.get(id));
            const children = family.children.map(id => boxes.get(id));
            const floor = Math.min(...children.map(b => b.top));
            const row = Math.round((children[0].top + children[0].bottom) / 2);
            const xs = [...parents, ...children].map(b => b.x);
            if (!levels.has(row)) levels.set(row, []);
            levels.get(row).push({ parents, children, floor, left: Math.min(...xs), right: Math.max(...xs) });
        }
        for (const groups of levels.values()) {
            const lanes = orderBranchLanes(groups);
            for (const [i, lane] of lanes.entries()) {
                for (const g of lane) {
                    const ceiling = Math.max(...g.parents.map(p => p.bottom));
                    const y = ceiling + (g.floor - ceiling) * (i + 1) / (lanes.length + 1);
                    const segments = [`M ${g.left} ${y} H ${g.right}`];
                    for (const p of g.parents) segments.push(`M ${p.x} ${p.bottom} V ${y}`);
                    for (const c of g.children) segments.push(`M ${c.x} ${y} V ${c.top}`);
                    draw("parent", segments.join(" "), "共同父辈与子女");
                }
            }
        }
        for (const { children, label } of branches.siblings) {
            const members = children.map(id => boxes.get(id));
            const xs = members.map(b => b.x);
            const y = Math.min(...members.map(b => b.top)) - 12;
            const forks = members.map(b => `M ${b.x} ${b.top} V ${y}`);
            draw("sibling", [`M ${Math.min(...xs)} ${y} H ${Math.max(...xs)}`, ...forks].join(" "), label);
        }
        svg.replaceChildren(paths);
    }
    function generationBand(offset) {
        const labels = ["高祖辈", "曾祖辈", "祖辈", "父辈", "平辈", "子辈", "孙辈", "曾孙辈", "玄孙辈"];
        const band = element("div", undefined, "generation");
        const heading = element("div", undefined, "generation-label");
        const label = labels[offset + 4] ?? ((offset < 0 ? "上" : "下") + Math.abs(offset) + "代");
        heading.append(element("h3", label));
        const items = element("div", undefined, "branch-items");
        band.append(heading, items);
        return band;
    }
    function paintTree(map, bands, cards, branches) {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("class", "tree-lines");
        svg.setAttribute("aria-hidden", "true");
        map.replaceChildren(svg, ...bands);
        const captions = map.querySelectorAll(".card-caption");
        redrawTree = () => {
            for (const caption of captions) {
                const text = caption.firstElementChild;
                caption.lastElementChild.hidden = text.scrollWidth <= text.clientWidth;
            }
            drawBranches(svg, cards, branches);
        };
        redrawTree();
    }
    function personCard(person, name, caption, { current = false, detail = caption } = {}) {
        const card = element("div", undefined, "person-card " + (current ? "focus-card" : "relative-card"));
        const { id, gender } = person;
        card.dataset.gender = gender;
        const genderLabel = { male: "男", female: "女" }[gender] || "性别未记录";
        const identity = name + " · " + genderLabel;
        const heading = element("strong", name);
        card.title = detail ? identity + " · " + detail : identity;
        if (current) {
            card.setAttribute("aria-current", "true");
            card.append(heading, element("span", genderLabel, "sr-label"));
        } else {
            const link = button("", () => showPerson(id), "person-link");
            link.setAttribute("aria-label", "查看家谱，" + card.title);
            link.append(heading);
            card.append(link);
        }
        if (caption) {
            const line = element("span", undefined, "card-caption");
            const reveal = button("", () => {
                el("kin-title").textContent = identity;
                el("kin-description").textContent = detail;
                el("kin-dialog").showModal();
            }, "caption-reveal");
            reveal.setAttribute("aria-label", "查看" + name + "的完整称呼");
            reveal.setAttribute("aria-haspopup", "dialog");
            reveal.hidden = true;
            line.append(element("small", caption), reveal);
            card.append(line);
        }
        return card;
    }
    function renderTree(family, names, focus, treeRange) {
        const map = el("generations");
        if (!focus) {
            clearMap(map);
            return;
        }
        const { rows, focusRow, describe, slots, branches } = family.layoutTree(focus, treeRange);
        const cards = new Map();
        const columns = [...slots.values()];
        const firstSlot = Math.min(...columns);
        map.style.setProperty("--tracks", Math.ceil(Math.max(...columns) - firstSlot) + 2);
        map.style.setProperty("--focus-column", Math.floor(slots.get(focus) - firstSlot) + 1);
        const bands = rows.map((members, level) => {
            const band = generationBand(level - focusRow);
            const items = band.lastElementChild;
            for (const id of members) {
                const current = id === focus;
                const person = family.people.get(id);
                const description = current ? "当前视角" : describe(id);
                const caption = !current && description === person.name ? "" : description;
                const card = personCard(person, names.get(id), caption, { current });
                const position = slots.get(id) - firstSlot;
                const track = Math.floor(position);
                card.style.setProperty("--column", track + 1);
                card.style.setProperty("--slot-fraction", position - track);
                cards.set(id, card);
                items.append(card);
            }
            if (!members.length) items.append(element("span", "暂无记录", "hint"));
            return band;
        });
        paintTree(map, bands, cards, branches);
        const viewport = map.parentElement;
        const center = cards.get(focus).getBoundingClientRect();
        viewport.scrollLeft += center.left + center.width / 2 - viewport.getBoundingClientRect().left - viewport.clientWidth / 2;
    }
    function renderRoute(family, names, from, to) {
        const steps = from && to ? family.path(from, to) : null;
        const result = el("route");
        const map = el("route-map");
        el("route-tree").hidden = !steps;
        if (!steps) {
            result.textContent = from && to ? "暂未找到连接两人的路径。可以从任一人的档案补录关系。" : "请选择起点和终点。";
            clearMap(map);
            return;
        }
        const { describe } = family.generations(from, steps.length);
        let title = "起点和终点是同一个人";
        const rows = new Map(), cards = new Map(), edges = [];
        let level = 0, column = 1;
        for (const step of [{ id: from }, ...steps]) {
            if (step.role === "parent") level--;
            if (step.role === "child") level++;
            if (!rows.has(level)) rows.set(level, generationBand(level));
            const row = rows.get(level).lastElementChild;
            // Continue vertically unless this generation already occupies that column.
            const previous = row.lastElementChild;
            if (previous) column = Math.max(column, Number(previous.style.getPropertyValue("--column")) + 2);
            const { id } = step;
            const endpoint = id === from || id === to;
            const relationship = id === from ? "" : describe(id);
            const caption = [id === from && "起点", id === to && "终点", relationship].filter(Boolean).join(" · ");
            if (step.from) edges.push(relativeEdge(step.from, id, step.role));
            const detail = id === from ? caption : names.get(id) + "是" + names.get(from) + "的" + relationship;
            if (id === to && from !== to) title = detail;
            const card = personCard(family.people.get(id), names.get(id), caption, { detail });
            if (endpoint) card.classList.add("endpoint");
            card.style.setProperty("--column", column);
            cards.set(id, card);
            row.append(card);
        }
        result.replaceChildren(element("h3", title), element("p", "最短关系路径 · " + steps.length + " 步", "hint"));
        map.style.setProperty("--tracks", column + 1);
        const bands = [...rows.entries()].sort(([a], [b]) => a - b).map(([, band]) => band);
        const branches = treeBranches(edges, cards.keys());
        // The path omits off-path parents, including those used to infer a sibling link.
        for (const branch of branches.siblings) branch.label = "手足";
        paintTree(map, bands, cards, branches);
        el("route-tree").scrollLeft = 0;
    }
    return { renderTree, renderRoute };
};
