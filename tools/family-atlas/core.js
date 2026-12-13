(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory(require("./tree-layout.js"));
    else root.FamilyAtlas = factory(root.FamilyAtlasLayout);
}(globalThis, function (treeLayout) {
    "use strict";
    const { createTreeLayout, treeBranches, centerFamilyBranches, orderBranchLanes } = treeLayout;

    function emptyFamily() {
        return { version: 3, people: [], relations: [] };
    }

    function relativeEdge(center, other, role) {
        if (role === "child") return { from: center, to: other, type: "parent" };
        if (role === "parent") return { from: other, to: center, type: "parent" };
        return { from: center, to: other, type: role };
    }

    function linkRelatives(relations, center, other, role, shared = []) {
        const result = relations.slice();
        function add(edge) {
            const exists = result.some(e => e.type === edge.type && (
                (e.from === edge.from && e.to === edge.to) ||
                (edge.type !== "parent" && e.from === edge.to && e.to === edge.from)));
            if (!exists) result.push(edge);
        }
        if (role !== "sibling" || !shared.length) add(relativeEdge(center, other, role));
        for (const id of shared) {
            if (role === "parent") add(relativeEdge(id, other, "parent"));
            if (role === "sibling") {
                add(relativeEdge(center, id, "parent"));
                add(relativeEdge(other, id, "parent"));
            }
        }
        return result;
    }

    function missingParentLinks(relations, children, parents) {
        const byParent = new Map(Array.from(parents, id => [id, new Set(children)]));
        for (const edge of relations) {
            if (edge.type === "parent") byParent.get(edge.from)?.delete(edge.to);
        }
        const missing = [];
        for (const [parent, ids] of byParent) {
            for (const child of ids) missing.push(relativeEdge(child, parent, "parent"));
        }
        return missing;
    }

    const twoStepTitles = {
        "parent/parent": { male: { male: "爷爷", female: "奶奶" }, female: { male: "外公", female: "外婆" } },
        "child/child": { male: { male: "孙子", female: "孙女" }, female: { male: "外孙", female: "外孙女" } },
        "sibling/child": { male: { male: "侄子", female: "侄女" }, female: { male: "外甥", female: "外甥女" } },
        "partner/parent": {
            male: { male: "公公", female: "婆婆", "": "公公/婆婆" },
            female: { male: "岳父", female: "岳母", "": "岳父/岳母" }
        }
    };
    const spouseSiblingTitles = {
        male: { 哥哥: "大伯子", 弟弟: "小叔子", 姐姐: "大姑子", 妹妹: "小姑子" },
        female: { 哥哥: "大舅子", 弟弟: "小舅子", 姐姐: "大姨子", 妹妹: "小姨子" }
    };

    // A recorded gender takes precedence over the conventional spouse title.
    const wifeTitles = {
        儿子: "儿媳", 哥哥: "嫂子", 弟弟: "弟媳", 伯父: "伯母", 叔叔: "婶婶", 舅舅: "舅妈",
        孙子: "孙媳", 外孙: "外孙媳", 侄子: "侄媳", 外甥: "外甥媳",
        堂哥: "堂嫂", 堂弟: "堂弟媳", 表哥: "表嫂", 表弟: "表弟媳"
    };
    const husbandTitles = {
        女儿: "女婿", 姐姐: "姐夫", 妹妹: "妹夫", 姑妈: "姑父", 姨妈: "姨父",
        孙女: "孙女婿", 外孙女: "外孙女婿", 侄女: "侄女婿", 外甥女: "外甥女婿",
        堂姐: "堂姐夫", 堂妹: "堂妹夫", 表姐: "表姐夫", 表妹: "表妹夫"
    };

    function spouseTitle(word, gender) {
        const titles = word.split("/").map(name => {
            if (gender !== "male" && wifeTitles[name]) return wifeTitles[name];
            if (gender !== "female") return husbandTitles[name];
        });
        if (titles.every(Boolean)) return titles.join("/");
    }

    function validateBirth({ year = "", month = "", day = "" }) {
        if (typeof year !== "string" || !/^(?:\d{4})?$/.test(year)) throw Error("出生年份请填四位数字。");
        if (month !== "" && (typeof month !== "string" || !/^\d{1,2}$/.test(month) || +month < 1 || +month > 12)) {
            throw Error("出生月份请填 1–12。");
        }
        if (day === "") return;
        const februaryMayHave29Days = !year || (+year % 4 === 0 && (+year % 100 !== 0 || +year % 400 === 0));
        const daysInMonth = [31, februaryMayHave29Days ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        const maxDay = month ? daysInMonth[+month - 1] : 31;
        if (typeof day !== "string" || !/^\d{1,2}$/.test(day) || +day < 1 || +day > maxDay) {
            throw Error("出生日请填 1–" + maxDay + "。");
        }
    }

    function birthLabel({ year, month, day }) {
        const parts = (year ? year + "年" : "") + (month ? Number(month) + "月" : "") +
            (day ? Number(day) + "日" : "");
        return parts ? parts + "生" : "";
    }

    function validate(data, { checkMarriage = () => true } = {}) {
        if (!data || ![1, 2, 3].includes(data.version) || !Array.isArray(data.people) || !Array.isArray(data.relations)) {
            throw Error("请选择有效的亲属关系簿 JSON 备份。");
        }
        const peopleById = new Map();
        for (const p of data.people) {
            if (!p || typeof p.id !== "string" || !p.id.trim() || peopleById.has(p.id) ||
                typeof p.name !== "string" || !p.name.trim() ||
                !["", "female", "male"].includes(p.gender) ||
                typeof p.note !== "string") {
                throw Error("人物资料不完整或人物编号重复。");
            }
            validateBirth(p);
            if (p.birthOrder != null && p.birthOrder !== "" &&
                (!["string", "number"].includes(typeof p.birthOrder) || !/^[1-9]\d*$/.test(p.birthOrder) ||
                    !Number.isSafeInteger(Number(p.birthOrder)))) {
                throw Error(p.name + "的手足序号应为从 1 开始的整数。");
            }
            peopleById.set(p.id, p);
        }
        const incoming = new Map(data.people.map(p => [p.id, 0]));
        const children = new Map(data.people.map(p => [p.id, []]));
        const seen = new Set();
        for (const edge of data.relations) {
            if (!edge || !peopleById.has(edge.from) || !peopleById.has(edge.to) || edge.from === edge.to ||
                !["parent", "partner", "sibling"].includes(edge.type)) {
                throw Error("关系需要连接两个不同的已有人物。");
            }
            const pair = [edge.from, edge.to];
            if (edge.elder !== undefined && (edge.type !== "sibling" || !pair.includes(edge.elder))) {
                throw Error("手足排行需要指定双方中年长的一人。");
            }
            if (edge.type === "partner") {
                const first = peopleById.get(edge.from), second = peopleById.get(edge.to);
                if (first.gender && first.gender === second.gender && checkMarriage(edge, first, second)) {
                    throw Error("“" + first.name + "”和“" + second.name + "”的性别记录相同，请核对夫妻关系。");
                }
            }
            if (edge.type !== "parent") pair.sort();
            const key = JSON.stringify([edge.type, ...pair]);
            if (seen.has(key)) throw Error("这条关系已经记录过了。");
            seen.add(key);
            if (edge.type === "parent") {
                children.get(edge.from).push(edge.to);
                incoming.set(edge.to, incoming.get(edge.to) + 1);
            }
        }
        const queue = [...peopleById.keys()].filter(id => !incoming.get(id));
        for (let i = 0; i < queue.length; i++) {
            for (const child of children.get(queue[i])) {
                incoming.set(child, incoming.get(child) - 1);
                if (!incoming.get(child)) queue.push(child);
            }
        }
        if (queue.length !== peopleById.size) throw Error("亲子关系形成了循环，请检查父母和子女的方向。");
        if (data.version === 1) {
            if (!peopleById.has(data.selfId)) throw Error("旧版备份缺少原视角人物。");
            const only = data.people[0];
            if (data.people.length === 1 && only.name === "我" && !only.alias && !only.gender &&
                !only.year && !only.month && !only.day && !only.note) return emptyFamily();
        }
        const people = data.people.map(p => {
            const rename = data.version === 1 && p.id === data.selfId && p.name === "我";
            if (!rename && !Object.hasOwn(p, "alias")) return p;
            const { alias, ...person } = p;
            if (rename) person.name = "待补姓名";
            return person;
        });
        return { version: 3, people, relations: data.relations };
    }

    function graph(data) {
        const people = new Map(data.people.map(p => [p.id, p]));
        const links = new Map(data.people.map(p => [p.id, []]));
        for (const e of data.relations) {
            links.get(e.from).push({ id: e.to, role: e.type === "parent" ? "child" : e.type, edge: e });
            links.get(e.to).push({ id: e.from, role: e.type, edge: e });
        }
        const parentsOf = new Map([...links].map(([id, steps]) =>
            [id, steps.filter(s => s.role === "parent").map(s => s.id)]));
        function numberOrder(a, b) {
            const first = people.get(a).birthOrder, second = people.get(b).birthOrder;
            return first && second ? Math.sign(Number(first) - Number(second)) : 0;
        }
        function siblingChain(start, towardsOlder) {
            const found = new Set();
            const visited = new Map();
            const queue = [];
            function visit(id, parent) {
                if (!visited.has(id)) visited.set(id, new Set());
                if (visited.get(id).has(parent)) return;
                visited.get(id).add(parent);
                queue.push({ id, parent });
                found.add(id);
            }
            const parents = parentsOf.get(start);
            for (const parent of parents.length ? parents : [null]) visit(start, parent);
            for (let i = 0; i < queue.length; i++) {
                const { id, parent } = queue[i];
                for (const step of links.get(id)) {
                    if (step.role !== "sibling") continue;
                    if (towardsOlder !== undefined) {
                        const order = step.edge.elder ? siblingOrder(id, step) : numberOrder(step.id, id);
                        if (!order || (order < 0) !== towardsOlder) continue;
                    }
                    // A chain of half-siblings through different parents does not establish siblinghood.
                    const known = parentsOf.get(step.id);
                    if (parent === null && known.length) {
                        for (const p of known) visit(step.id, p);
                    } else if (!known.length || known.includes(parent)) {
                        visit(step.id, parent);
                    }
                }
            }
            found.delete(start);
            return found;
        }
        const neighborCache = new Map();
        function neighbors(id) {
            if (neighborCache.has(id)) return neighborCache.get(id);
            const direct = links.get(id);
            const result = direct.slice();
            const siblings = new Set([id, ...direct.filter(n => n.role === "sibling").map(n => n.id)]);
            for (const parent of parentsOf.get(id)) {
                for (const child of links.get(parent)) {
                    if (child.role !== "child" || siblings.has(child.id)) continue;
                    result.push({ id: child.id, role: "sibling" });
                    siblings.add(child.id);
                }
            }
            const older = siblingChain(id, true), younger = siblingChain(id, false);
            for (const other of new Set([...older, ...younger])) {
                if (older.has(other) === younger.has(other)) continue;
                if (!siblings.has(other)) {
                    result.push({ id: other, role: "sibling", inferredRank: true });
                    siblings.add(other);
                }
            }
            if (people.get(id).birthOrder) {
                for (const other of siblingChain(id)) {
                    if (!siblings.has(other) && people.get(other).birthOrder) {
                        result.push({ id: other, role: "sibling", inferredRank: true });
                    }
                }
            }
            for (let i = 0; i < result.length; i++) {
                const step = result[i];
                if (step.role === "sibling" && !step.edge?.elder && older.has(step.id) !== younger.has(step.id)) {
                    result[i] = { ...step, elder: older.has(step.id) ? step.id : id };
                }
            }
            neighborCache.set(id, result);
            return result;
        }
        const treeNeighborCache = new Map();
        function treeNeighbors(id) {
            if (treeNeighborCache.has(id)) return treeNeighborCache.get(id);
            const direct = neighbors(id);
            const ids = new Set(direct.map(n => n.id));
            const extra = [...siblingChain(id)].filter(sibling => !ids.has(sibling))
                .map(sibling => ({ id: sibling, role: "sibling" }));
            const result = direct.concat(extra);
            treeNeighborCache.set(id, result);
            return result;
        }
        function traverse(start, end, maxSteps = Infinity, visible, adjacent = neighbors) {
            const queue = [start];
            const via = new Map([[start, null]]);
            let cursor = 0;
            for (let depth = 0; depth < maxSteps && cursor < queue.length && !via.has(end); depth++) {
                const boundary = queue.length;
                while (cursor < boundary && !via.has(end)) {
                    const from = queue[cursor++];
                    for (const step of adjacent(from)) {
                        if (via.has(step.id) || (visible && !visible.has(step.id))) continue;
                        via.set(step.id, { from, ...step });
                        queue.push(step.id);
                    }
                }
            }
            return via;
        }
        function stepsTo(via, end) {
            const steps = [];
            for (let step = via.get(end); step; step = via.get(step.from)) steps.push(step);
            return steps.reverse();
        }
        function path(start, end) {
            const via = traverse(start, end);
            return via.has(end) ? stepsTo(via, end) : null;
        }
        function ageOrder(first, second) {
            for (const part of ["year", "month", "day"]) {
                if (!first[part] || !second[part]) return 0;
                const difference = Number(first[part]) - Number(second[part]);
                if (difference) return Math.sign(difference);
            }
            return 0;
        }
        function genderOf(id) {
            const recorded = people.get(id).gender;
            if (recorded) return recorded;
            let inferred = "";
            for (const link of links.get(id)) {
                if (link.role !== "partner") continue;
                const spouse = people.get(link.id).gender;
                if (!spouse) continue;
                const gender = spouse === "male" ? "female" : "male";
                if (inferred && inferred !== gender) return "";
                inferred = gender;
            }
            return inferred;
        }
        function siblingOrder(from, step) {
            const elder = step.edge?.elder || step.elder;
            const position = numberOrder(step.id, from) || ageOrder(people.get(step.id), people.get(from));
            if (position) return position;
            // Older backups may contain a comparison without ranks or comparable birthdays.
            return elder ? (elder === step.id ? -1 : 1) : 0;
        }
        function rankedTitle(order, older, younger) {
            return order < 0 ? older : order > 0 ? younger : older + "/" + younger;
        }
        function siblingTitle(gender, order) {
            if (gender === "male") return rankedTitle(order, "哥哥", "弟弟");
            if (gender === "female") return rankedTitle(order, "姐姐", "妹妹");
            return order < 0 ? "年长手足" : order > 0 ? "年幼手足" : "兄弟姐妹";
        }
        function term(from, step) {
            const gender = genderOf(step.id);
            if (step.role === "parent") return { male: "父亲", female: "母亲" }[gender] || "父亲/母亲";
            if (step.role === "child") return { male: "儿子", female: "女儿" }[gender] || "儿子/女儿";
            if (step.role === "partner") return { male: "丈夫", female: "妻子" }[gender] || "配偶";
            return siblingTitle(gender, siblingOrder(from, step));
        }
        function cousinBranch(parentGender, siblingGender) {
            if (parentGender === "male" && siblingGender === "male") return "堂";
            if (parentGender === "female" || siblingGender === "female") return "表";
            return "";
        }
        function directTitle(steps) {
            const [first, second, third] = steps;
            if (!second) return term(first.from, first);
            const roles = steps.map(step => step.role).join("/");
            const [firstGender, secondGender, thirdGender, fourthGender] = steps.map(step => genderOf(step.id));
            if (twoStepTitles[roles]) return twoStepTitles[roles][firstGender]?.[secondGender];

            switch (roles) {
                case "partner/sibling":
                    return spouseSiblingTitles[firstGender]?.[term(first.id, second)];
                case "parent/sibling":
                    if (firstGender === "female") return { male: "舅舅", female: "姨妈" }[secondGender];
                    if (firstGender !== "male") return;
                    if (secondGender === "female") return "姑妈";
                    if (secondGender === "male") return rankedTitle(siblingOrder(first.id, second), "伯父", "叔叔");
                    return;
                case "child/partner/parent":
                    return { male: "亲家公", female: "亲家母" }[thirdGender] || "亲家";
                case "partner/sibling/partner": {
                    const startGender = genderOf(first.from);
                    if (startGender === "female" && firstGender === "male" && secondGender === "male" && thirdGender === "female") return "妯娌";
                    if (startGender === "male" && firstGender === "female" && secondGender === "female" && thirdGender === "male") return "连襟";
                    break;
                }
                case "parent/sibling/child": {
                    const branch = cousinBranch(firstGender, secondGender);
                    if (!branch) return "堂亲/表亲";
                    if (!thirdGender) return branch + "亲";
                    const order = ageOrder(people.get(third.id), people.get(first.from));
                    return thirdGender === "male" ? rankedTitle(order, branch + "哥", branch + "弟")
                        : rankedTitle(order, branch + "姐", branch + "妹");
                }
                case "parent/parent/sibling": {
                    if (!firstGender || !secondGender || !thirdGender) return;
                    const branch = firstGender === "male" ? "祖" : "外祖";
                    if (secondGender === "female") return thirdGender === "male" ? "舅" + branch + "父" : "姨" + branch + "母";
                    if (thirdGender === "female") return "姑" + branch + "母";
                    return rankedTitle(siblingOrder(second.id, third), "伯" + branch + "父", "叔" + branch + "父");
                }
                case "parent/parent/parent": {
                    if (!firstGender || secondGender !== "male") return;
                    const branch = firstGender === "male" ? "曾祖" : "外曾祖";
                    const suffix = { male: "父", female: "母" }[thirdGender];
                    return suffix ? branch + suffix : branch + "父/" + branch + "母";
                }
                case "child/child/child":
                    if (firstGender === "male" && secondGender === "male") return { male: "曾孙", female: "曾孙女" }[thirdGender];
                    return;
                case "sibling/child/child":
                    if (firstGender === "male" && secondGender === "male") return { male: "侄孙", female: "侄孙女" }[thirdGender];
                    return;
                case "parent/parent/parent/parent":
                case "child/child/child/child":
                    if (firstGender !== "male" || secondGender !== "male" || thirdGender !== "male") return;
                    if (first.role === "parent") return { male: "高祖父", female: "高祖母" }[fourthGender] || "高祖父/高祖母";
                    return { male: "玄孙", female: "玄孙女" }[fourthGender] || "玄孙/玄孙女";
                case "parent/sibling/child/child": {
                    const branch = cousinBranch(firstGender, secondGender);
                    if (!branch || !thirdGender || !fourthGender) return;
                    return branch + (thirdGender === "male" ? "侄" : "外甥") + (fourthGender === "female" ? "女" : "");
                }
                case "parent/parent/sibling/child": {
                    const branch = cousinBranch(secondGender, thirdGender);
                    if (!branch || !firstGender || !fourthGender) return;
                    if (firstGender === "female") return branch + (fourthGender === "male" ? "舅" : "姨");
                    if (fourthGender === "female") return branch + "姑母";
                    const order = ageOrder(people.get(steps[3].id), people.get(first.id));
                    return rankedTitle(order, branch + "伯父", branch + "叔父");
                }
            }
            const last = steps.at(-1);
            if (last.role === "partner") {
                const relative = directTitle(steps.slice(0, -1));
                if (relative) return spouseTitle(relative, genderOf(last.id));
            }
        }
        function describePath(steps) {
            // Minimize the number of titles. For equal counts, keep the longest matching prefix.
            const best = new Array(steps.length + 1);
            best[steps.length] = { parts: 0 };
            for (let start = steps.length - 1; start >= 0; start--) {
                for (let end = Math.min(start + 4, steps.length); end > start; end--) {
                    const parts = 1 + best[end].parts;
                    if (best[start] && best[start].parts <= parts) continue;
                    const word = directTitle(steps.slice(start, end));
                    if (word) best[start] = { word, end, parts };
                }
            }
            if (best[0].parts === 1) return best[0].word;
            const words = [];
            for (let i = 0; i < steps.length; i = best[i].end) {
                const { word } = best[i];
                if (word === "哥哥/弟弟") words.push("兄弟");
                else if (word === "姐姐/妹妹") words.push("姐妹");
                else words.push(word.includes("/") ? "（" + word + "）" : word);
            }
            return words.join("的");
        }
        function generations(start, maxSteps) {
            const members = new Map();
            const via = traverse(start, undefined, maxSteps, undefined, treeNeighbors);
            const levels = new Map([[start, 0]]);
            let first = -2, last = 0;
            for (const [id, step] of via) {
                if (!step) continue;
                const shift = { parent: -1, child: 1, sibling: 0, partner: 0 }[step.role];
                const level = levels.get(step.from) + shift;
                levels.set(id, level);
                if (!members.has(level)) members.set(level, []);
                members.get(level).push(id);
                first = Math.min(first, level);
                last = Math.max(last, level);
            }
            function describe(id) {
                return describePath(stepsTo(via, id));
            }
            const rows = Array.from({ length: last - first + 1 }, (_, i) => members.get(first + i) || []);
            return { rows, focusRow: -first, describe };
        }
        // Stable topological ordering preserves known comparisons even when another
        // sibling has neither a date nor a rank and could sit anywhere in the row.
        function orderedSiblings(ids) {
            const before = new Map(ids.map(id => [id, new Set()]));
            for (let i = 0; i < ids.length; i++) {
                const a = ids[i];
                const siblings = new Map(neighbors(a).filter(n => n.role === "sibling").map(n => [n.id, n]));
                for (const b of ids.slice(i + 1)) {
                    const order = siblingOrder(a, siblings.get(b) || { id: b });
                    if (order < 0) before.get(a).add(b);
                    if (order > 0) before.get(b).add(a);
                }
            }
            if (![...before.values()].some(earlier => earlier.size)) return null;
            const ordered = [];
            while (before.size) {
                const ready = [...before].find(([, earlier]) => !earlier.size);
                const id = ready ? ready[0] : [...before.keys()].sort((a, b) => numberOrder(a, b))[0];
                ordered.push(id);
                before.delete(id);
                for (const earlier of before.values()) earlier.delete(id);
            }
            return ordered;
        }
        function distances(start, visible) {
            const distance = new Map([[start, 0]]);
            for (const [id, step] of traverse(start, undefined, Infinity, visible, treeNeighbors)) {
                if (step) distance.set(id, distance.get(step.from) + 1);
            }
            return distance;
        }
        const siblingGroups = new Map();
        function siblingGroup(id) {
            if (!siblingGroups.has(id)) {
                const group = siblingChain(id);
                group.add(id);
                for (const step of neighbors(id)) if (step.role === "sibling") group.add(step.id);
                siblingGroups.set(id, [...group]);
            }
            // The member picker sorts its own copy.
            return siblingGroups.get(id).slice();
        }
        const layout = createTreeLayout({
            relations: data.relations, people, links, parentsOf, generations, distances,
            neighbors, siblingGroup, orderedSiblings, genderOf, siblingOrder
        });
        return { people, neighbors, siblingGroup, path, term, generations, describePath, ...layout };
    }
    return { emptyFamily, relativeEdge, linkRelatives, missingParentLinks, validate, graph, birthLabel, treeBranches, centerFamilyBranches, orderBranchLanes };
}));
