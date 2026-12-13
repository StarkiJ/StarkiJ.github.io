(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory(require("./tree-order.js"), require("./tree-spacing.js"));
    } else root.FamilyAtlasLayout = factory(root.FamilyAtlasOrder, root.FamilyAtlasSpacing);
}(globalThis, function (order, spacing) {
    "use strict";
    const { createTreeOrder, midpoint, treeBranches, orderBranchLanes } = order;
    const { alignChildren, centerFamilyBranches, layoutTolerance } = spacing;

    function layoutCost(rows, positions, partners) {
        // A wider ancestor row can mask a large gap in the children.
        // Count each row's span and the unused space inside couples.
        const width = Math.max(...positions.values()) - Math.min(...positions.values());
        const marriageGaps = partners.reduce((total, { from, to }) =>
            total + Math.abs(positions.get(from) - positions.get(to)) - 2, 0);
        return rows.reduce((total, row) => {
            if (row.length < 2) return total;
            const xs = row.map(id => positions.get(id));
            return total + Math.max(...xs) - Math.min(...xs);
        }, width + marriageGaps);
    }

    function createTreeLayout(context) {
        const { relations, generations, links, parentsOf, siblingGroup } = context;
        const {
            partnerships, coupleBlocks, householdBranches, familySides, familyRow, lineageHouseholds,
            reduceBranchCrossings, alignAncestorSiblings, rankOuterSiblings
        } = createTreeOrder(context);
        const { married } = partnerships;

        function selectCenter(couples, focusRow, focus) {
            const parents = new Set(parentsOf.get(focus));
            const parentCenter = couples[focusRow - 1].find(b => b.length === 2 && b.every(id => parents.has(id))) ||
                (parents.size === 1 && couples[focusRow - 1].find(b => b.some(id => parents.has(id))));
            const focalCouple = couples[focusRow].find(b => b.length === 2 && b.includes(focus) && married(b[0], b[1]));
            let center = focalCouple || parentCenter;
            // A lone parent has no marriage line to divide the row. A single
            // married sibling can anchor the in-laws on their own side.
            if (center?.length === 1) {
                const siblings = new Set(siblingGroup(center[0]));
                const pairs = couples[focusRow - 1].filter(pair => pair.length === 2 &&
                    pair.some(id => siblings.has(id)) && married(pair[0], pair[1]));
                if (pairs.length === 1) center = pairs[0];
            }
            return { center, focalCouple, parentCenter };
        }

        function placeAncestors(blocks, below, slots, middle, sideOf) {
            const anchorRow = new Set(below);
            function anchors(id) {
                return links.get(id).filter(step => (step.role === "parent" || step.role === "child") && anchorRow.has(step.id))
                    .map(step => slots.get(step.id));
            }
            const groups = [new Map(), new Map(), new Map()];
            for (const block of blocks) {
                const connected = block.flatMap(anchors);
                const side = sideOf(block);
                const anchor = connected.length ? Math.round(connected.reduce((a, b) => a + b, 0) / connected.length) : middle + side;
                const group = groups[side + 1];
                if (!group.has(anchor)) group.set(anchor, []);
                group.get(anchor).push(...block);
            }
            // Reserve the shared branches first, then fit each side outward from the couple.
            let leftLimit = middle - 1, rightLimit = middle + 1;
            for (const side of [0, -1, 1]) {
                const direction = side < 0 ? -1 : 1;
                let limit = side < 0 ? leftLimit : side > 0 ? rightLimit : -Infinity;
                for (const [anchor, group] of [...groups[side + 1]].sort(([a], [b]) => direction * (a - b))) {
                    const first = direction < 0 ? Math.min(anchor + group.length - 1, limit) - 2 * (group.length - 1)
                        : Math.max(anchor - group.length + 1, limit);
                    group.forEach((id, i) => slots.set(id, first + 2 * i));
                    const last = first + 2 * (group.length - 1);
                    limit = direction < 0 ? first - 2 : last + 2;
                    if (side === 0) {
                        leftLimit = Math.min(leftLimit, first - 2);
                        rightLimit = Math.max(rightLimit, last + 2);
                    }
                }
            }
        }

        function layoutTree(focus, maxSteps) {
            const { rows, focusRow, describe } = generations(focus, maxSteps);
            rows[focusRow].splice(Math.ceil(rows[focusRow].length / 2), 0, focus);
            let slots = new Map();
            const couples = rows.map(ids => coupleBlocks(ids));
            const { center, focalCouple, parentCenter } = selectCenter(couples, focusRow, focus);
            const centerLevel = focalCouple ? focusRow : focusRow - 1;
            const fixedRows = new Set(center ? [centerLevel] : []);
            const visibleIds = new Set(rows.flat());
            const sides = familySides(center?.length === 2 ? center : null, visibleIds);
            const { groups: lineage, ancestorPairs } = lineageHouseholds(couples, focusRow, focus, sides, fixedRows, center);
            const blocks = couples.map((row, level) => lineage.get(level) || row);
            function sideOf(block) {
                return Math.sign(block.reduce((sum, id) => sum + (sides.get(id) || 0), 0));
            }
            // The anchored row follows the same ordering rules whether the
            // selected person is a spouse or a child of this household.
            function placeCenter(parentCenters) {
                const order = familyRow(blocks[centerLevel], center, sides, parentCenters);
                const pivot = focalCouple ? order.indexOf(focus) : order.indexOf(center[0]) + (center.length - 1) / 2;
                order.forEach((id, i) => slots.set(id, 2 * (i - pivot)));
            }
            if (focalCouple) placeCenter();
            else {
                const peers = householdBranches(blocks[focusRow], new Set(siblingGroup(focus)))
                    .sort((a, b) => sideOf(a.anchor) - sideOf(b.anchor)).flatMap(b => b.members);
                const pivot = peers.indexOf(focus);
                peers.forEach((id, i) => slots.set(id, 2 * (i - pivot)));
            }
            const middle = focalCouple ? midpoint(focalCouple, slots) : 0;
            // Establish the ancestral branches and the preferred family order around the focus.
            for (let level = focusRow - 1; level >= 0; level--) {
                if (fixedRows.has(level)) {
                    placeCenter();
                    continue;
                }
                placeAncestors(blocks[level], rows[level + 1], slots, middle, sideOf);
            }
            const branches = treeBranches(relations, visibleIds, partnerships);
            function alignRow(level, keepOrder) {
                const upper = new Set(rows[level - 1]);
                const centers = new Map();
                for (const child of rows[level]) {
                    const xs = parentsOf.get(child).filter(id => upper.has(id)).map(id => slots.get(id));
                    if (xs.length) centers.set(child, (Math.min(...xs) + Math.max(...xs)) / 2);
                }
                if (!centers.size) return;
                if (fixedRows.has(level)) placeCenter(centers);
                const ordered = blocks[level].slice().sort((a, b) => slots.get(a[0]) - slots.get(b[0]));
                const households = keepOrder || lineage.has(level) ? ordered
                    : householdBranches(ordered, centers).map(b => b.members);
                alignChildren(households, centers, slots, keepOrder);
            }
            for (let level = 1; level < rows.length; level++) {
                if (level > focusRow) {
                    const members = blocks[level].flat();
                    members.forEach((id, i) => slots.set(id, 2 * i - (members.length - 1)));
                }
                // Keep the order established from below when several ancestral households
                // have visible children. A common ancestor above is no reason to reverse it.
                let keepOrder = fixedRows.has(level);
                if (level < focusRow) {
                    const parentsBelow = new Set(rows[level + 1].flatMap(id => parentsOf.get(id)));
                    const anchored = blocks[level].filter(block => block.some(id => parentsBelow.has(id)));
                    keepOrder ||= Boolean(focalCouple) || anchored.length > 1;
                }
                alignRow(level, keepOrder);
            }
            const firstChange = reduceBranchCrossings(blocks, slots, branches.families, focusRow, fixedRows, sideOf);
            for (let level = Math.max(1, firstChange); level < rows.length; level++) alignRow(level, true);
            alignAncestorSiblings(couples, branches.families, slots, focusRow, fixedRows);
            // A sibling's spouse can be the nearest card on either parent's side.
            function siblingHouseholds(pair, level) {
                return pair.map(id => {
                    const siblings = new Set(siblingGroup(id));
                    siblings.delete(id);
                    const households = couples[level].filter(block => block.some(member => siblings.has(member)));
                    return { id, relatives: new Set(households.flat()) };
                });
            }
            // Fit each generation of ancestors in visual order, even when
            // the focus is a child or grandchild of the central couple.
            const householdSides = [];
            for (const [level, pairs] of [...ancestorPairs].reverse()) {
                pairs.sort((a, b) => slots.get(a[0]) - slots.get(b[0]));
                for (const pair of pairs) householdSides.push(siblingHouseholds(pair, level));
            }
            if (center?.length === 2 && center !== parentCenter) householdSides.push(siblingHouseholds(center, centerLevel));
            function fit(positions) {
                centerFamilyBranches(rows, branches.families, positions, branches.partners, {
                    partnerships, householdSides, areSiblings: (a, b) => siblingGroup(a).includes(b)
                });
            }
            // Changing viewpoints can reverse which side has room. Keep the
            // original arrangement unless the alternative actually saves space.
            let alternative;
            for (const [level, groups] of lineage) {
                if (level >= focusRow || groups.length < 2) continue;
                const ordered = groups.slice().sort((a, b) => slots.get(a[0]) - slots.get(b[0]));
                for (const members of [ordered[0], ordered.at(-1)]) {
                    const ranked = rankOuterSiblings(members, members === ordered[0], visibleIds);
                    if (!ranked || ranked.every((id, i) => id === members[i])) continue;
                    alternative ??= new Map(slots);
                    ranked.forEach((id, i) => alternative.set(id, slots.get(members[i])));
                }
            }
            fit(slots);
            if (alternative) {
                fit(alternative);
                const cost = positions => layoutCost(rows, positions, branches.partners);
                if (cost(alternative) < cost(slots) - layoutTolerance) slots = alternative;
            }
            for (const row of rows) row.sort((a, b) => slots.get(a) - slots.get(b));
            return { rows, focusRow, describe, slots, branches };
        }
        return { layoutTree, coupleBlocks, householdBranches, familySides, reduceBranchCrossings };
    }
    return { createTreeLayout, treeBranches, centerFamilyBranches, orderBranchLanes };
}));
