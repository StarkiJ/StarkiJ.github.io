(() => {
    "use strict";
    const { emptyFamily, linkRelatives, missingParentLinks, graph, validate, birthLabel } = window.FamilyAtlas;
    const key = "starki.familyAtlas.v1";
    const el = id => document.getElementById(id);
    function element(tag, text, className) {
        const node = document.createElement(tag);
        if (text !== undefined) node.textContent = text;
        if (className) node.className = className;
        return node;
    }
    function button(label, action, className) {
        const node = element("button", label, className);
        node.type = "button";
        node.addEventListener("click", action);
        return node;
    }
    function message(id, text = "") {
        el(id).textContent = text;
        el(id).hidden = !text;
    }

    const profileForm = el("profile-form");
    const profileDrafts = new Map();
    const personFields = el("person-fields").content;
    el("fields").append(personFields.cloneNode(true));
    const inlineFields = personFields.cloneNode(true);
    for (const input of inlineFields.querySelectorAll("[name]")) input.id = "profile-" + input.name;
    el("profile-fields").append(inlineFields);

    function readPerson(form, original) {
        const person = { ...original };
        for (const input of form.querySelectorAll("[name]")) person[input.name] = input.value.trim();
        if (!person.name) throw Error("请填写姓名。");
        return person;
    }
    function relatedIds(id, role) {
        return family.neighbors(id).filter(step => step.role === role).map(step => step.id);
    }
    function orderPosition(id) {
        return Number(family.people.get(id).birthOrder) || Infinity;
    }

    let data = emptyFamily();
    let saved = null;
    let damaged = false;
    try {
        saved = localStorage.getItem(key);
        if (saved !== null) {
            const stored = JSON.parse(saved);
            data = validate(stored, { checkMarriage: () => false });
            el("save-status").textContent = "已保存到此浏览器";
            if (stored.version !== data.version && localStorage.getItem(key) === saved) {
                const migrated = JSON.stringify(data);
                try {
                    localStorage.setItem(key, migrated);
                    saved = migrated;
                } catch { el("save-status").textContent = "档案格式更新待保存"; }
            }
        }
    } catch {
        damaged = saved !== null;
        el("save-status").textContent = damaged ? "本地档案读取失败" : "浏览器存储不可用";
        message("notice", damaged ? "原记录已保留。可以先导出原记录，再导入有效备份。" : "本次记录可通过导出备份保存。");
    }
    let family = graph(data);
    const navigationKey = "starki.familyAtlas.navigation";
    function readNavigation() {
        try {
            return JSON.parse(sessionStorage.getItem(navigationKey)) ||
                { focus: sessionStorage.getItem("starki.familyAtlas.viewpoint") };
        } catch { return {}; }
    }
    const navigation = readNavigation();
    let focus = family.people.has(navigation.focus) ? navigation.focus : null;
    let mode = "tree";
    const rangeInput = el("tree-range");
    const rangeKey = "starki.familyAtlas.treeRange";
    try { rangeInput.value = localStorage.getItem(rangeKey) ?? rangeInput.defaultValue; }
    catch { rangeInput.value = rangeInput.defaultValue; }
    if (!rangeInput.validity.valid) rangeInput.value = rangeInput.defaultValue;
    let treeRange = rangeInput.valueAsNumber;
    let editorMode;
    let editedLink;
    let parentCandidates = [];
    let names = indexNames(data.people);
    const treeView = window.createFamilyAtlasTreeView({ el, element, button, showPerson });

    function persist(next, restore = false) {
        // An imported backup was validated before the replacement prompt.
        if (!restore) validate(next, {
            checkMarriage: (edge, first, second) => !data.relations.includes(edge) ||
                family.people.get(first.id)?.gender !== first.gender || family.people.get(second.id)?.gender !== second.gender
        });
        if (damaged && !restore) throw Error("请先导出原记录，再导入有效备份。");
        let latest;
        try { latest = localStorage.getItem(key); } catch { /* Allow an in-memory session. */ }
        if (latest !== undefined && latest !== saved) {
            throw Error("其他标签页已修改家谱。请先导出本页备份，再刷新以读取最新记录。");
        }
        const raw = JSON.stringify(next);
        try {
            localStorage.setItem(key, raw);
            saved = raw;
            el("save-status").textContent = "已保存到此浏览器";
            message("notice");
        } catch {
            el("save-status").textContent = "仅在本页，尚未保存";
            message("notice", "浏览器保存失败。关闭或刷新前，请导出备份。");
        }
        damaged = false;
        data = next;
        family = graph(data);
        names = indexNames(data.people);
    }

    function indexNames(people) {
        const total = new Map();
        const counts = new Map();
        for (const p of people) total.set(p.name, (total.get(p.name) || 0) + 1);
        return new Map(people.map(p => {
            const n = (counts.get(p.name) || 0) + 1;
            counts.set(p.name, n);
            const suffix = total.get(p.name) > 1 ? " #" + n : "";
            return [p.id, p.name + suffix];
        }));
    }
    function nameFilter(query) {
        const text = query.trim().toLocaleLowerCase();
        return id => names.get(id).toLocaleLowerCase().includes(text);
    }
    function memberPicker(id, onPick, { restoreOnBlur = false, inline = () => false } = {}) {
        const input = el(id);
        const list = el(id + "-list");
        let candidates = [], choices = [], selected = "", pending = false, active = -1;
        function close() {
            list.hidden = true;
            input.setAttribute("aria-expanded", "false");
            input.removeAttribute("aria-activedescendant");
        }
        function restore() {
            input.value = selected ? names.get(selected) : "";
            pending = false;
            input.setCustomValidity("");
            close();
        }
        function highlight(index) {
            list.children[active]?.classList.remove("active");
            active = index;
            const item = list.children[index];
            if (!item) { input.removeAttribute("aria-activedescendant"); return; }
            item.classList.add("active");
            input.setAttribute("aria-activedescendant", item.id);
            const top = item.offsetTop;
            if (top < list.scrollTop) list.scrollTop = top;
            else if (top + item.offsetHeight > list.scrollTop + list.clientHeight) {
                list.scrollTop = top + item.offsetHeight - list.clientHeight;
            }
        }
        function open() {
            const query = pending ? input.value.trim() : "";
            const matches = nameFilter(query);
            choices = candidates.filter(p => matches(p.id));
            const rows = choices.map((choice, i) => {
                const item = element("li", names.get(choice.id));
                item.id = id + "-option-" + i;
                item.setAttribute("role", "option");
                item.setAttribute("aria-selected", String(!pending && selected === choice.id));
                item.onclick = () => choose(i);
                return item;
            });
            list.replaceChildren(...(rows.length ? rows : [element("li", "没有匹配的成员", "hint")]));
            list.hidden = false;
            input.setAttribute("aria-expanded", "true");
            active = -1;
            highlight(query && choices.length ? 0 : choices.findIndex(c => c.id === selected));
        }
        function choose(index) {
            selected = choices[index].id;
            restore();
            onPick?.(selected);
            if (inline()) open();
        }
        input.onfocus = () => { if (!pending) input.select(); open(); };
        input.onclick = () => { if (list.hidden) { input.select(); open(); } };
        input.onblur = () => {
            if (restoreOnBlur) restore();
            else if (!inline()) close();
        };
        list.onmousedown = event => event.preventDefault();
        input.oninput = () => {
            pending = Boolean(input.value.trim() || selected);
            input.setCustomValidity(pending ? "请从候选项中选择人物。" : "");
            open();
        };
        input.onkeydown = event => {
            if (event.isComposing || event.keyCode === 229) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (list.hidden) open();
                if (choices.length) highlight(Math.max(0, Math.min(choices.length - 1, active + (event.key === "ArrowDown" ? 1 : -1))));
            } else if (event.key === "Escape" && (!list.hidden || pending)) {
                if (inline() && !pending) return;
                event.preventDefault();
                event.stopPropagation();
                restore();
                if (inline()) open();
            } else if (event.key === "Enter" && !list.hidden) {
                if (inline() && !pending && selected && choices[active]?.id === selected) return;
                event.preventDefault();
                if (active >= 0) choose(active);
            }
        };
        return {
            get value() { return selected; },
            reset(people, value = "") {
                candidates = people;
                selected = value;
                restore();
            }
        };
    }
    function rememberNavigation() {
        try {
            sessionStorage.setItem(navigationKey, JSON.stringify({
                mode, focus, origin: originPicker.value, destination: destinationPicker.value, search: el("search").value
            }));
        } catch { /* In-memory navigation is sufficient. */ }
    }
    function showPerson(id) {
        focus = id || null;
        switchMode("tree");
    }
    function renderDirectRelations() {
        const neighbors = family.neighbors(focus);
        const summary = document.createDocumentFragment();
        for (const [role, group] of Object.entries(roleLabels)) {
            const relatives = neighbors.filter(relative => relative.role === role);
            if (role === "sibling" || role === "child") relatives.sort((a, b) => orderPosition(a.id) - orderPosition(b.id));
            const members = element("dd");
            for (const relative of relatives) {
                const id = relative.id;
                const name = names.get(id);
                const title = family.term(focus, relative);
                const label = title && title !== name && title !== group ? name + " · " + title : name;
                const chip = element("span", undefined, "relative-actions");
                const edit = button("", () => openEditor("relative", { link: relative }), "edit-relation");
                edit.title = "编辑与" + name + "的关系";
                edit.setAttribute("aria-label", edit.title);
                edit.append(el("pencil-icon").content.cloneNode(true));
                chip.append(button(label, () => showPerson(id)), edit);
                members.append(chip);
            }
            const add = button("+", () => openEditor("relative", { role }), "add-relation");
            add.title = "关联" + group;
            add.setAttribute("aria-label", add.title);
            const last = members.lastElementChild;
            if (last) {
                const tail = element("span", undefined, "relative-tail");
                tail.append(last, add);
                members.append(tail);
            } else members.append(add);
            summary.append(element("dt", group), members);
        }
        el("family-summary").replaceChildren(summary);
        el("shared-parents").hidden = !neighbors.some(n => n.role === "sibling");
        el("edit-orders").hidden = el("shared-parents").hidden;
    }
    function renderProfile() {
        const person = family.people.get(focus);
        el("detail-title").textContent = names.get(focus) + "的档案";
        const draft = profileDrafts.get(focus);
        for (const input of profileForm.querySelectorAll("[name]")) {
            input.value = draft?.[input.name] ?? person[input.name] ?? "";
        }
        el("save-profile").disabled = !draft;
        message("profile-error");
    }
    function renderRoster() {
        const list = document.createDocumentFragment();
        const matches = nameFilter(el("search").value);
        for (const p of data.people) {
            if (!matches(p.id)) continue;
            const item = button(names.get(p.id), () => showPerson(p.id));
            item.setAttribute("aria-current", String(mode === "tree" && p.id === focus));
            const info = [birthLabel(p)];
            if (!family.neighbors(p.id).length) info.push("关系待补");
            const sub = info.filter(Boolean).join(" · ");
            if (sub) item.append(element("span", sub, "sub"));
            list.append(item);
        }
        el("roster").replaceChildren(list.childElementCount ? list : element("p", data.people.length ? "没有匹配的人物。" : "暂无成员", "hint"));
        el("count").textContent = data.people.length + " 人";
    }
    function render() {
        if (!family.people.has(focus)) focus = data.people.length === 1 ? data.people[0].id : null;
        const hasPeople = data.people.length > 0;
        const treeMode = mode === "tree";
        const treeFocus = treeMode ? focus : null;
        viewpointPicker.reset(data.people, focus);
        el("viewpoint-label").hidden = !hasPeople || !treeMode;
        el("tree-range-label").hidden = !treeFocus;
        el("show-query").disabled = !hasPeople;
        el("tree-start").hidden = !treeMode || Boolean(focus);
        el("tree-view").hidden = !treeFocus;
        el("start-message").textContent = hasPeople ? "从名册中选择一位成员，展开此人的家谱。" : "可以从家族中的任何一位成员开始建谱。";
        el("first-person").hidden = hasPeople;
        treeView.renderTree(family, names, treeFocus, treeRange);
        if (treeFocus) {
            renderDirectRelations();
            renderProfile();
        }
        renderRoster();
        if (mode === "query") treeView.renderRoute(family, names, originPicker.value, destinationPicker.value);
    }
    function switchMode(view) {
        if (view === "query" && mode === "tree") {
            const savedTo = family.people.has(destinationPicker.value) ? destinationPicker.value : null;
            const from = family.people.has(originPicker.value) ? originPicker.value
                : (focus && focus !== savedTo ? focus : data.people.find(p => p.id !== savedTo)?.id || savedTo);
            originPicker.reset(data.people, from);
            destinationPicker.reset(data.people, savedTo || data.people.find(p => p.id !== from)?.id || from);
        }
        mode = view;
        el("query-view").hidden = view !== "query";
        el("show-tree").setAttribute("aria-pressed", String(view === "tree"));
        el("show-query").setAttribute("aria-pressed", String(view === "query"));
        render();
        rememberNavigation();
    }

    const roleLabels = { parent: "父母", partner: "配偶", sibling: "手足", child: "子女" };
    const memberFieldTemplate = el("member-field").cloneNode(true);
    const draftLinks = new Map();
    let nextLinkRow = 0;
    el("add-link-row").onclick = () => {
        const row = element("div", undefined, "draft-relation");
        const roleLabel = element("label", "与新人物的关系", "field");
        const role = element("select");
        for (const [key, label] of Object.entries(roleLabels)) {
            role.add(new Option(label, key));
        }
        roleLabel.append(role);
        const id = "draft-person-" + ++nextLinkRow;
        const member = memberFieldTemplate.cloneNode(true);
        member.removeAttribute("id");
        member.querySelector("label").htmlFor = id;
        const input = member.querySelector("input");
        input.id = id;
        input.setAttribute("aria-controls", id + "-list");
        member.querySelector("ul").id = id + "-list";
        const remove = button("移除", () => {
            draftLinks.delete(row);
            row.remove();
            el("add-link-row").focus();
        });
        row.append(roleLabel, member, remove);
        el("link-rows").append(row);
        const picker = memberPicker(id);
        picker.reset(data.people);
        draftLinks.set(row, { role, picker });
        role.focus();
    };
    function recordRelation(next, center, id, role, shared = [], link) {
        if (link?.edge && link.role !== role) {
            next.relations = next.relations.filter(edge => edge !== link.edge);
        }
        if (!link?.inferredRank || shared.length) {
            next.relations = linkRelatives(next.relations, center, id, role, shared);
        }
    }
    function personCheckbox(id, checked, locked = false) {
        const label = element("label");
        const input = element("input");
        input.type = "checkbox";
        input.value = id;
        input.checked = checked;
        input.disabled = locked;
        label.append(input, document.createTextNode(names.get(id)));
        return label;
    }
    function setParentCandidates(people) {
        parentCandidates = people;
        parentPicker.reset(people);
        el("other-parent-field").hidden = !people.length;
    }
    function renderSharedFamily() {
        const role = el("role").value;
        const other = existingPicker.value;
        const sibling = role === "sibling";
        const fieldset = el("shared-family");
        el("shared-options").replaceChildren();
        fieldset.hidden = editorMode !== "relative" || (!sibling && (role !== "parent" || !editedLink));
        if (fieldset.hidden) {
            setParentCandidates([]);
            return;
        }
        const candidates = new Set();
        const known = new Set();
        if (sibling) {
            const first = relatedIds(focus, "parent");
            const second = other ? relatedIds(other, "parent") : [];
            for (const id of [...first, ...second]) candidates.add(id);
            for (const id of first) if (second.includes(id)) known.add(id);
        } else {
            for (const id of relatedIds(focus, "sibling")) candidates.add(id);
            if (other) {
                for (const id of relatedIds(other, "child")) known.add(id);
            }
        }
        candidates.delete(other);
        candidates.delete(focus);
        setParentCandidates(sibling ? data.people.filter(p => p.id !== focus && p.id !== other && !candidates.has(p.id)) : []);
        fieldset.hidden = !sibling && !candidates.size;
        el("shared-title").textContent = sibling ? "两人的共同父辈（选填）" : "这位父辈还有哪些子女？";
        el("shared-hint").textContent = sibling && !candidates.size
            ? "也可以稍后在「添加共同父母」里为多位手足一起补录。"
            : "只勾选已确认的人物。已关联的亲子关系会保留。";
        for (const id of candidates) {
            el("shared-options").append(personCheckbox(id, known.has(id), known.has(id)));
        }
    }
    function openEditor(action, { role, link } = {}) {
        editorMode = action;
        editedLink = link;
        const relative = action === "relative";
        const adding = relative && !link;
        el("editor").classList.toggle("link-picker", adding);
        el("role-label").parentElement.hidden = adding;
        el("manage-parents").hidden = !adding || role !== "parent";
        el("shared-family").open = false;
        el("editor-title").textContent = link ? "编辑" + names.get(focus) + "与" + names.get(link.id) + "的关系"
            : relative ? "关联" + names.get(focus) + "的" + roleLabels[role] : "新增人物";
        el("connection").hidden = !relative;
        el("fields").hidden = relative;
        for (const input of el("fields").querySelectorAll("[name]")) {
            input.disabled = relative;
            input.value = "";
        }
        el("new-relations").hidden = relative || !data.people.length;
        draftLinks.clear();
        el("link-rows").replaceChildren();
        el("role-label").textContent = (link ? names.get(link.id) : "所选人物") + "是" + names.get(focus) + "的";
        el("member-field").hidden = Boolean(link);
        const parents = link?.role === "sibling" ? relatedIds(focus, "parent") : [];
        const common = parents.length ? relatedIds(link.id, "parent").filter(id => parents.includes(id)) : [];
        el("role").disabled = !relative || Boolean(role) || common.length > 0 || Boolean(link?.inferredRank);
        message("derived-hint", common.length ? "两人共同的父辈：" + common.map(id => names.get(id)).join("、") +
            "。如需更正亲子关系，请在子女的亲属名单中编辑对应父辈。" :
            link?.inferredRank ? "根据已记录的手足长幼关系推算：" + family.term(focus, link) + "。" : "");
        el("unlink").hidden = !link?.edge || common.length > 0;
        el("role").value = link?.role || role || "parent";
        const connected = new Set(adding ? relatedIds(focus, role) : []);
        const candidates = data.people.filter(p => p.id !== focus && !connected.has(p.id));
        existingPicker.reset(candidates, link?.id);
        el("existing").required = adding;
        renderSharedFamily();
        message("form-error");
        el("editor").showModal();
        if (!relative) el("person-name").focus();
        else if (!link) el("existing").focus();
        else if (!el("role").disabled) el("role").focus();
    }
    el("person-form").addEventListener("submit", event => {
        event.preventDefault();
        const next = { ...data };
        const relative = editorMode === "relative";
        try {
            const id = relative ? existingPicker.value : crypto.randomUUID();
            if (relative) {
                if (!id) throw Error("请选择要关联的人物。");
                const shared = Array.from(el("shared-options").querySelectorAll("input:checked"), input => input.value);
                recordRelation(next, focus, id, el("role").value, shared, editedLink);
            } else {
                next.people = data.people.concat(readPerson(el("fields"), { id }));
                const selected = new Set();
                for (const { role, picker } of draftLinks.values()) {
                    const other = picker.value;
                    if (!other) continue;
                    if (selected.has(other)) throw Error(names.get(other) + "已在直接关系列表中，请核对重复的条目。");
                    selected.add(other);
                    recordRelation(next, id, other, role.value);
                }
            }
            persist(next);
            el("editor").close();
            if (editorMode === "new") showPerson(id);
            else render();
        } catch (e) { message("form-error", e.message); }
    });
    el("unlink").onclick = () => {
        if (!editedLink?.edge || !confirm("解除与“" + names.get(editedLink.id) + "”的关系？")) return;
        try {
            persist({ ...data, relations: data.relations.filter(edge => edge !== editedLink.edge) });
            el("editor").close();
            render();
        } catch (e) { message("form-error", e.message); }
    };
    profileForm.oninput = event => {
        const { name, value } = event.target;
        const changes = profileDrafts.get(focus) || {};
        if (value === (family.people.get(focus)[name] || "")) delete changes[name];
        else changes[name] = value;
        if (Object.keys(changes).length) profileDrafts.set(focus, changes);
        else profileDrafts.delete(focus);
        el("save-profile").disabled = !profileDrafts.has(focus);
        message("profile-error");
    };
    profileForm.onsubmit = event => {
        event.preventDefault();
        try {
            const updated = readPerson(profileForm, family.people.get(focus));
            persist({ ...data, people: data.people.map(p => p.id === focus ? updated : p) });
            profileDrafts.delete(focus);
            render();
        } catch (e) { message("profile-error", e.message); }
    };
    el("edit-orders").onclick = () => {
        const ids = family.siblingGroup(focus);
        ids.sort((a, b) => orderPosition(a) - orderPosition(b));
        const rows = ids.map(id => {
            const label = element("label", names.get(id), "field");
            const input = personFields.querySelector("[name=birthOrder]").cloneNode();
            input.removeAttribute("id");
            input.removeAttribute("name");
            input.dataset.person = id;
            input.value = family.people.get(id).birthOrder || "";
            label.append(input);
            return label;
        });
        el("order-list").replaceChildren(...rows);
        message("order-error");
        el("order-dialog").showModal();
    };
    el("close-orders").onclick = () => el("order-dialog").close();
    el("order-form").onsubmit = event => {
        event.preventDefault();
        const orders = new Map(Array.from(el("order-list").querySelectorAll("input"), input => [input.dataset.person, input.value.trim()]));
        try {
            persist({ ...data, people: data.people.map(p => orders.has(p.id) ? { ...p, birthOrder: orders.get(p.id) } : p) });
            for (const id of orders.keys()) {
                const draft = profileDrafts.get(id);
                if (!draft) continue;
                delete draft.birthOrder;
                if (!Object.keys(draft).length) profileDrafts.delete(id);
            }
            el("order-dialog").close();
            render();
        } catch (e) { message("order-error", e.message); }
    };
    el("delete").onclick = () => {
        if (!confirm("删除“" + names.get(focus) + "”及其直接关系？其他人物会保留。")) return;
        try {
            persist({ ...data, people: data.people.filter(p => p.id !== focus),
                relations: data.relations.filter(e => e.from !== focus && e.to !== focus) });
            profileDrafts.delete(focus);
            showPerson(null);
        } catch (e) { message("profile-error", e.message); }
    };

    el("cancel").onclick = () => el("editor").close();
    const existingPicker = memberPicker("existing", renderSharedFamily, { inline: () => el("editor").classList.contains("link-picker") });
    el("role").onchange = renderSharedFamily;
    const parentPicker = memberPicker("other-parent", id => {
        el("shared-options").append(personCheckbox(id, true));
        setParentCandidates(parentCandidates.filter(p => p.id !== id));
    });
    el("first-person").onclick = el("add-person").onclick = () => openEditor("new");
    function openParents(selectSiblings) {
        const siblings = family.siblingGroup(focus).sort((a, b) => orderPosition(a) - orderPosition(b));
        const knownParents = siblings.flatMap(id => relatedIds(id, "parent"));
        const roster = data.people.map(p => p.id);
        for (const [group, suggested] of [["children", siblings], ["parents", knownParents]]) {
            const suggestions = new Set(suggested);
            const choices = Array.from(new Set([...suggested, ...roster]), id => {
                const checked = group === "children" && (id === focus || (selectSiblings && suggestions.has(id)));
                const label = personCheckbox(id, checked);
                if (suggestions.has(id)) label.dataset.suggested = "";
                return label;
            });
            choices.push(element("span", "没有匹配的成员", "hint"));
            el(group + "-choices").replaceChildren(...choices);
            el(group + "-search").value = "";
        }
        el("new-parents").replaceChildren();
        el("parents-title").textContent = selectSiblings ? "添加共同父母" : "关联父母";
        updateParentSelection();
        el("parents-dialog").showModal();
    }
    function selectedIds(group) {
        return Array.from(el(group + "-choices").querySelectorAll("input:checked"), input => input.value);
    }
    function parentSelection() {
        const children = selectedIds("children");
        const parents = selectedIds("parents").concat(Array.from(el("new-parents").children, row => row.dataset.id));
        return { children, parents, missing: missingParentLinks(data.relations, children, parents) };
    }
    function updateParentSelection() {
        const { children, parents, missing } = parentSelection();
        for (const [group, excluded] of [["parents", children], ["children", parents]]) {
            const blocked = new Set(excluded);
            const query = el(group + "-search").value.trim();
            const matches = nameFilter(query);
            const choices = el(group + "-choices");
            let shown = 0;
            for (const input of choices.querySelectorAll("input")) {
                const label = input.parentElement;
                const match = query ? matches(input.value) : label.hasAttribute("data-suggested");
                label.hidden = blocked.has(input.value) || (!input.checked && !match);
                if (!label.hidden) shown++;
            }
            choices.lastElementChild.hidden = shown > 0 || !query;
        }
        el("parents-preview").textContent = "已选 " + children.length + " 位子女、" + parents.length + " 位父母" +
            (children.length && parents.length ? (missing.length ? "，将补充 " + missing.length + " 条亲子关系。" : "，亲子关系均已记录。") : "。");
        el("save-parents").disabled = !missing.length;
        message("parents-error");
    }
    el("shared-parents").onclick = () => openParents(true);
    el("manage-parents").onclick = () => {
        el("editor").close();
        openParents(false);
    };
    el("close-parents").onclick = () => el("parents-dialog").close();
    el("parents-form").oninput = updateParentSelection;
    el("new-parent").onclick = () => {
        const row = element("div", undefined, "draft-relation");
        row.dataset.id = crypto.randomUUID();
        for (const name of ["name", "gender"]) {
            const label = personFields.querySelector('[name="' + name + '"]').parentElement.cloneNode(true);
            label.querySelector("[name]").removeAttribute("id");
            row.append(label);
        }
        row.append(button("移除", () => {
            row.remove();
            updateParentSelection();
            el("new-parent").focus();
        }));
        el("new-parents").append(row);
        updateParentSelection();
        row.querySelector("input").focus();
    };
    el("parents-form").onsubmit = event => {
        event.preventDefault();
        const { missing } = parentSelection();
        if (!missing.length) return;
        try {
            const people = Array.from(el("new-parents").children, row => readPerson(row, { id: row.dataset.id, note: "" }));
            persist({ ...data, people: data.people.concat(people), relations: data.relations.concat(missing) });
            el("parents-dialog").close();
            render();
        } catch (e) { message("parents-error", e.message); }
    };
    el("show-tree").onclick = () => switchMode("tree");
    el("show-query").onclick = () => switchMode("query");
    const viewpointPicker = memberPicker("viewpoint", showPerson, { restoreOnBlur: true });
    rangeInput.oninput = () => {
        if (!rangeInput.validity.valid || rangeInput.valueAsNumber === treeRange) return;
        treeRange = rangeInput.valueAsNumber;
        try { localStorage.setItem(rangeKey, String(treeRange)); } catch { /* Keep the range for this visit. */ }
        if (focus && mode === "tree") treeView.renderTree(family, names, focus, treeRange);
    };
    rangeInput.onblur = () => { rangeInput.value = String(treeRange); };
    el("search").oninput = () => {
        renderRoster();
        rememberNavigation();
    };
    function selectRouteMember() {
        treeView.renderRoute(family, names, originPicker.value, destinationPicker.value);
        rememberNavigation();
    }
    const originPicker = memberPicker("origin", selectRouteMember, { restoreOnBlur: true });
    const destinationPicker = memberPicker("destination", selectRouteMember, { restoreOnBlur: true });

    el("export").onclick = () => {
        const file = new Blob([damaged ? saved : JSON.stringify(data, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(file);
        const link = document.createElement("a");
        link.download = "亲属关系簿-" + new Date().toISOString().slice(0, 10) + ".json";
        link.href = url;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    el("import").onclick = () => el("backup-file").click();
    el("backup-file").onchange = async event => {
        const file = event.target.files[0];
        if (!file) return;
        try {
            const imported = validate(JSON.parse(await file.text()));
            if (!confirm("用备份中的 " + imported.people.length + " 人和 " + imported.relations.length +
                " 条关系替换当前家谱？如需保留当前记录，请先取消并导出。")) return;
            persist(imported, true);
            profileDrafts.clear();
            el("search").value = "";
            originPicker.reset([]);
            destinationPicker.reset([]);
            showPerson(null);
        } catch (e) {
            message("notice", "导入失败。 " + (e instanceof SyntaxError ? "文件不是有效的 JSON。" : e.message));
        } finally { event.target.value = ""; }
    };
    if (data.people.length && typeof navigation.search === "string") el("search").value = navigation.search;
    if (family.people.has(navigation.origin)) originPicker.reset(data.people, navigation.origin);
    if (family.people.has(navigation.destination)) destinationPicker.reset(data.people, navigation.destination);
    switchMode(navigation.mode === "query" && data.people.length ? "query" : "tree");
})();
