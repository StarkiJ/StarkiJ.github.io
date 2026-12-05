(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.FamilyAtlasLayout = api;
}(globalThis, function () {
    "use strict";

    function createTreeLayout({
        relations, people, links, parentsOf, generations, distances,
        neighbors, siblingGroup, orderedSiblings, genderOf, siblingOrder
    }) {
        const coParents = new Map(Array.from(people.keys(), id => [id, new Set()]));
        for (const parents of parentsOf.values()) {
            if (parents.length !== 2) continue;
            const [a, b] = parents;
            coParents.get(a).add(b);
            coParents.get(b).add(a);
        }
        function coupleBlocks(ids) {
            const remaining = new Set(ids);
            const blocks = [];
            function takeSpouses(id) {
                const chain = [];
                let spouse;
                while ((spouse = links.get(id)?.find(n => n.role === "partner" && remaining.has(n.id)))) {
                    id = spouse.id;
                    remaining.delete(id);
                    chain.push(id);
                }
                return chain;
            }
            for (const id of ids) {
                if (!remaining.delete(id)) continue;
                const right = takeSpouses(id);
                const block = [...takeSpouses(id).reverse(), id, ...right];
                // Two recorded parents can share a layout block without creating a marriage edge.
                if (block.length === 1 && people.has(id) && !links.get(id).some(n => n.role === "partner")) {
                    for (const other of coParents.get(id)) {
                        if (!remaining.has(other) || links.get(other).some(n => n.role === "partner")) continue;
                        block.push(other);
                        remaining.delete(other);
                        break;
                    }
                }
                if (block.length === 2) {
                    const [first, second] = block;
                    const leftGender = genderOf(first), rightGender = genderOf(second);
                    const marriage = links.get(first).find(n => n.role === "partner" && n.id === second)?.edge;
                    // For missing or conflicting genders, keep the recorded order across viewpoints.
                    const swap = leftGender === rightGender ? (marriage ? marriage.from !== first : first > second)
                        : leftGender === "female" || rightGender === "male";
                    if (swap) block.reverse();
                }
                blocks.push(block);
            }
            // Reorder only slots occupied by members of the same sibling group.
            // Their spouses travel with them; unrelated families keep their own slots.
            const positioned = new Set();
            for (const id of ids) {
                if (!people.has(id) || positioned.has(id)) continue;
                const kin = new Set(siblingGroup(id));
                if (kin.size < 2) continue;
                const slots = [], households = new Map();
                blocks.forEach((block, index) => {
                    if (block.some(member => positioned.has(member))) return;
                    const member = block.find(member => kin.has(member));
                    if (member !== undefined) {
                        households.set(member, block);
                        slots.push(index);
                    }
                });
                if (slots.length < 2) continue;
                const members = [...households.keys()];
                const ordered = orderedSiblings(members);
                if (!ordered) continue;
                ordered.forEach((id, i) => {
                    const block = households.get(id);
                    blocks[slots[i]] = block;
                    for (const member of block) positioned.add(member);
                });
            }
            return blocks;
        }
        function familyRow(blocks, center, visible, sides = familySides(center.length === 2 ? center : null, visible)) {
            const kin = center.map(id => new Set(siblingGroup(id)));
            const anchorIds = new Set(kin.flatMap(group => [...group]));
            const left = [], right = [], neutral = [];
            let middle;
            for (const branch of householdBranches(blocks, anchorIds)) {
                if (branch.anchor === center) { middle = branch.members; continue; }
                let side = genderOf(center[0]) === "male" ? -1 : 1;
                if (center.length === 2) {
                    const leftKin = branch.anchor.some(id => kin[0].has(id));
                    const rightKin = branch.anchor.some(id => kin[1].has(id));
                    side = leftKin === rightKin ? Math.sign(branch.anchor.reduce((sum, id) => sum + (sides.get(id) || 0), 0))
                        : (leftKin ? -1 : 1);
                }
                const index = center.length === 1 || side < 0 ? 0 : 1;
                const relative = branch.anchor.find(id => kin[index].has(id));
                (side < 0 ? left : side > 0 ? right : neutral).push({ relative, members: branch.members });
            }
            function arrange(branches, outsideFirst) {
                const households = new Map();
                const others = [];
                for (const { relative, members } of branches) {
                    if (relative === undefined) others.push(...members);
                    else households.set(relative, members);
                }
                const relatives = [...households.keys()];
                const siblings = (orderedSiblings(relatives) || relatives).flatMap(id => households.get(id));
                return outsideFirst ? [...others, ...siblings] : [...siblings, ...others];
            }
            // Keep households outside the age-ordered run on either side.
            return [...arrange(left, true), ...middle, ...arrange(right, false), ...neutral.flatMap(b => b.members)];
        }
        // Attach collateral households to the member they are related to. Keep the
        // anchor households (for example, four sisters) in their existing rank order.
        function householdBranches(blocks, anchorIds, singleSide = () => 0) {
            const byMember = new Map();
            const nodes = blocks.map(block => {
                const node = { block, left: [], right: [] };
                for (const id of block) byMember.set(id, node);
                return node;
            });
            const roots = nodes.filter(n => n.block.some(id => anchorIds.has(id)));
            const queue = roots.slice(), assigned = new Set(roots);
            for (let i = 0; i < queue.length; i++) {
                const node = queue[i];
                for (const id of node.block) {
                    if (!people.has(id)) continue;
                    const relatives = siblingGroup(id).filter(other => byMember.has(other) && !assigned.has(byMember.get(other)));
                    for (const other of orderedSiblings(relatives) || relatives) {
                        const branch = byMember.get(other);
                        if (assigned.has(branch)) continue;
                        const onLeft = node.block.length > 1 ? id === node.block[0] : singleSide(id) < 0;
                        (onLeft ? node.left : node.right).push(branch);
                        assigned.add(branch);
                        queue.push(branch);
                    }
                }
            }
            function flatten(node) {
                return [...node.left.flatMap(flatten), ...node.block, ...node.right.flatMap(flatten)];
            }
            return nodes.filter(n => !assigned.has(n) || n.block.some(id => anchorIds.has(id)))
                .map(n => ({ anchor: n.block, members: flatten(n) }));
        }
        // Follow actual parent/child links outward. Siblings marry into the displayed
        // branches, but their parents and children do not become direct-line anchors.
        function lineageHouseholds(couples, focusRow, focus, sides, fixedRows) {
            const result = new Map();
            const center = couples[focusRow].find(block => block.includes(focus));
            for (const direction of [-1, 1]) {
                let lineage = new Set(center);
                for (let level = focusRow + direction; level >= 0 && level < couples.length; level += direction) {
                    const relatives = new Set();
                    for (const id of lineage) {
                        for (const step of links.get(id)) {
                            if (step.role === (direction < 0 ? "parent" : "child")) relatives.add(step.id);
                        }
                    }
                    lineage = new Set(couples[level].flat().filter(id => relatives.has(id)));
                    if (!lineage.size) break;
                    if (fixedRows.has(level)) continue;
                    const branches = householdBranches(couples[level], lineage,
                        id => sides.get(id) || (genderOf(id) === "male" ? -1 : 1));
                    result.set(level, branches.map(branch => branch.members));
                }
            }
            return result;
        }
        function familySides(couple, visible) {
            const sides = new Map();
            if (!couple) return sides;
            const left = distances(couple[0], visible), right = distances(couple[1], visible);
            for (const [id, steps] of left) {
                sides.set(id, Math.sign(steps - right.get(id)));
            }
            return sides;
        }
        function reduceBranchCrossings(blocks, slots, families, focusRow, fixedRows, sideOf) {
            const rows = blocks.map(row => row.slice().sort((a, b) => slots.get(a[0]) - slots.get(b[0])));
            const byMember = new Map();
            rows.forEach((row, level) => {
                for (const block of row) {
                    const links = { level, above: [], below: [], origins: new Set() };
                    for (const id of block) byMember.set(id, links);
                }
            });
            for (const family of families) {
                // A layout block can include in-laws and siblings. Only a visible
                // marriage joins two parent stems at their midpoint.
                const parentPins = [];
                const paired = new Set();
                for (const id of family.parents) {
                    for (const step of links.get(id)) {
                        if (step.role !== "partner" || step.edge.from !== id || !family.parents.includes(step.id)) continue;
                        parentPins.push([id, step.id]);
                        paired.add(id);
                        paired.add(step.id);
                    }
                }
                for (const id of family.parents) if (!paired.has(id)) parentPins.push([id]);
                for (const child of family.children) {
                    const c = byMember.get(child);
                    for (const pin of parentPins) {
                        const p = byMember.get(pin[0]);
                        if (c.level !== p.level + 1) continue;
                        p.below.push([child]);
                        c.above.push(pin);
                        c.origins.add(family);
                    }
                }
            }
            const rankedKin = new Map();
            function hasRankConstraint(left, right) {
                return left.some(id => {
                    if (!rankedKin.has(id)) {
                        const siblings = new Map(neighbors(id).filter(n => n.role === "sibling").map(n => [n.id, n]));
                        rankedKin.set(id, new Set(siblingGroup(id).filter(other =>
                            siblingOrder(id, siblings.get(other) || { id: other }) !== 0)));
                    }
                    return right.some(other => rankedKin.get(id).has(other));
                });
            }
            // Only the relative order of edges attached to these two households changes.
            // Coincident endpoints (a shared parent or child) contribute no crossing.
            const position = pin => (slots.get(pin[0]) + slots.get(pin.at(-1))) / 2;
            function savedCrossings(left, right, side) {
                let saved = 0;
                const first = byMember.get(left[0]), second = byMember.get(right[0]);
                for (const a of first[side]) {
                    for (const b of second[side]) saved += Math.sign(position(a) - position(b));
                }
                return saved;
            }
            let firstChange = rows.length;
            function sweep(level, priority, gains) {
                if (fixedRows.has(level)) return;
                const row = rows[level];
                for (let i = 1; i < row.length; i++) {
                    for (let j = i; j > 0; j--) {
                        const left = row[j - 1], right = row[j];
                        if (priority && priority.get(left) <= priority.get(right)) break;
                        if (sideOf(left) < sideOf(right)) break;
                        const above = savedCrossings(left, right, "above"), below = savedCrossings(left, right, "below");
                        if ((!priority && above + below <= 0) || hasRankConstraint(left, right)) break;
                        if (gains) {
                            if (level > 0) gains[level - 1] += above;
                            if (level < gains.length) gains[level] += below;
                        }
                        const start = slots.get(left[0]), end = slots.get(right.at(-1));
                        right.forEach((id, k) => slots.set(id, start + 2 * k));
                        left.forEach((id, k) => slots.set(id, end - 2 * (left.length - 1 - k)));
                        [row[j - 1], row[j]] = [right, left];
                        firstChange = Math.min(firstChange, level);
                    }
                }
            }
            // Start at the selected generation. Give households with the same visible
            // parents one position, including siblings with no inward link of their own.
            function orderFromInside(level) {
                const groups = new Map();
                const inward = level < focusRow ? "below" : "above";
                for (const block of rows[level]) {
                    const links = byMember.get(block[0]);
                    const key = links.origins.size === 1 ? links.origins.values().next().value : block;
                    if (!groups.has(key)) groups.set(key, { members: [], pins: [] });
                    const group = groups.get(key);
                    group.members.push(block);
                    group.pins.push(...links[inward]);
                }
                const inwardCenter = new Map();
                for (const group of groups.values()) {
                    const xs = group.pins.length ? group.pins.map(position) : group.members.map(position);
                    group.center = xs.reduce((sum, x) => sum + x, 0) / xs.length;
                    for (const block of group.members) {
                        const pins = byMember.get(block[0])[inward];
                        inwardCenter.set(block, pins.length ? pins.reduce((sum, pin) => sum + position(pin), 0) / pins.length : group.center);
                    }
                    group.members.sort((a, b) => inwardCenter.get(a) - inwardCenter.get(b));
                }
                const order = [...groups.values()].sort((a, b) => a.center - b.center).flatMap(g => g.members);
                return new Map(order.map((block, index) => [block, index]));
            }
            const outward = rows.map((_, level) => level).sort((a, b) => Math.abs(a - focusRow) - Math.abs(b - focusRow));
            const original = new Map(slots);
            const gains = Array(rows.length - 1).fill(0);
            for (const level of outward) {
                if (level !== focusRow && !fixedRows.has(level)) sweep(level, orderFromInside(level), gains);
            }
            // Judge the whole outward pass together. A branch can need both its
            // children and its parents moved before the crossing disappears.
            const net = gains.reduce((a, b) => a + b, 0);
            let nearestGain = 0;
            for (let depth = 0; !nearestGain && depth < gains.length; depth++) {
                nearestGain = (gains[focusRow - 1 - depth] || 0) + (gains[focusRow + depth] || 0);
            }
            if (firstChange < rows.length && (net < 0 || (net === 0 && nearestGain <= 0))) {
                for (const [id, x] of original) slots.set(id, x);
                for (const row of rows) row.sort((a, b) => slots.get(a[0]) - slots.get(b[0]));
                firstChange = rows.length;
            }
            for (const level of outward) sweep(level);
            for (const level of outward.reverse()) sweep(level);
            return firstChange;
        }
        function layoutTree(focus, maxSteps) {
            const { rows, focusRow, describe } = generations(focus, maxSteps);
            rows[focusRow].splice(Math.ceil(rows[focusRow].length / 2), 0, focus);
            const slots = new Map();
            const couples = rows.map(ids => coupleBlocks(ids));
            const parents = new Set(parentsOf.get(focus));
            const spouses = new Set(links.get(focus).filter(n => n.role === "partner").map(n => n.id));
            const parentCenter = couples[focusRow - 1].find(b => b.length === 2 && b.every(id => parents.has(id))) ||
                (parents.size === 1 && couples[focusRow - 1].find(b => b.some(id => parents.has(id))));
            const focalCouple = couples[focusRow].find(b => b.length === 2 && b.includes(focus) && b.some(id => spouses.has(id)));
            const pair = focalCouple || (parentCenter?.length === 2 ? parentCenter : null);
            const visibleIds = new Set(rows.flat());
            const sides = familySides(pair, visibleIds);
            const fixedRows = new Set();
            if (focalCouple) fixedRows.add(focusRow);
            else if (parentCenter) fixedRows.add(focusRow - 1);
            const lineage = lineageHouseholds(couples, focusRow, focus, sides, fixedRows);
            const blocks = couples.map((row, level) => lineage.get(level) || row);
            function sideOf(block) {
                return Math.sign(block.reduce((sum, id) => sum + (sides.get(id) || 0), 0));
            }
            const peers = focalCouple ? familyRow(blocks[focusRow], focalCouple, visibleIds, sides)
                : householdBranches(blocks[focusRow], new Set(siblingGroup(focus)))
                    .sort((a, b) => sideOf(a.anchor) - sideOf(b.anchor)).flatMap(b => b.members);
            const centerIndex = peers.indexOf(focus);
            peers.forEach((id, i) => slots.set(id, 2 * (i - centerIndex)));
            const middle = focalCouple ? (slots.get(focalCouple[0]) + slots.get(focalCouple[1])) / 2 : 0;
            // Establish the ancestral branches and the preferred family order around the focus.
            for (let level = focusRow - 1; level >= 0; level--) {
                if (!focalCouple && level === focusRow - 1 && parentCenter) {
                    const row = familyRow(blocks[level], parentCenter, visibleIds, sides);
                    const centerIndex = row.indexOf(parentCenter[0]);
                    row.forEach((id, i) => slots.set(id, 2 * (i - centerIndex) - (parentCenter.length - 1)));
                    continue;
                }
                const anchorRow = new Set(rows[level + 1]);
                function anchors(id) {
                    return links.get(id).filter(step => (step.role === "parent" || step.role === "child") && anchorRow.has(step.id))
                        .map(step => slots.get(step.id));
                }
                const groups = [new Map(), new Map(), new Map()];
                for (const block of blocks[level]) {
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
            const branches = treeBranches(relations, visibleIds);
            function alignRow(level, keepOrder) {
                const upper = new Set(rows[level - 1]);
                const centers = new Map();
                for (const child of rows[level]) {
                    const xs = parentsOf.get(child).filter(id => upper.has(id)).map(id => slots.get(id));
                    if (xs.length) centers.set(child, (Math.min(...xs) + Math.max(...xs)) / 2);
                }
                if (!centers.size) return;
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
            // A sibling's spouse can be the nearest card on either parent's side.
            function siblingHouseholds(pair, level) {
                return pair.map(id => {
                    const siblings = new Set(siblingGroup(id));
                    siblings.delete(id);
                    const households = couples[level].filter(block => block.some(member => siblings.has(member)));
                    return { id, relatives: new Set(households.flat()) };
                });
            }
            const parentSides = parentCenter?.length === 2 && parentCenter.every(id => parents.has(id))
                ? siblingHouseholds(parentCenter, focusRow - 1) : null;
            const focusSides = focalCouple && siblingHouseholds(focalCouple, focusRow);
            centerFamilyBranches(rows, branches.families, slots, branches.partners,
                (a, b) => siblingGroup(a).includes(b), parentSides, focusSides);
            for (const row of rows) row.sort((a, b) => slots.get(a) - slots.get(b));
            return { rows, focusRow, describe, slots, branches };
        }
        return { layoutTree, coupleBlocks, householdBranches, lineageHouseholds, familySides, familyRow, reduceBranchCrossings };
    }

    function alignChildren(households, parentCenters, slots, keepOrder) {
        const groups = households.map(members => {
            let sum = 0, targets = 0, parentSum = 0;
            members.forEach((id, i) => {
                if (!parentCenters.has(id)) return;
                const center = parentCenters.get(id);
                parentSum += center;
                sum += center - 2 * i;
                targets++;
            });
            const start = slots.get(members[0]);
            return { members, targets, start: targets ? sum / targets : start,
                center: targets ? parentSum / targets : start + members.length - 1 };
        });
        if (!keepOrder) groups.sort((a, b) => a.center - b.center);

        // Subtract packed widths so non-overlap is simply a nondecreasing start.
        // Pool colliding groups to share the displacement between their children.
        // Groups without visible parents can move freely to make room.
        let offset = 0;
        const targets = groups.map(group => {
            group.offset = offset;
            offset += 2 * group.members.length;
            return { position: group.start - group.offset, weight: group.targets };
        });
        orderedOffsets(targets).forEach((position, index) => {
            const group = groups[index];
            const start = Math.round(position) + group.offset;
            group.members.forEach((id, i) => slots.set(id, start + 2 * i));
        });
    }
    function orderedOffsets(targets) {
        const pools = [];
        for (const [index, { position, weight }] of targets.entries()) {
            const pool = { first: index, last: index, position, weight,
                weightedSum: position * weight, fallbackSum: position };
            while (pools.length && pools.at(-1).position > pool.position) {
                const left = pools.pop();
                pool.first = left.first;
                pool.weight += left.weight;
                pool.weightedSum += left.weightedSum;
                pool.fallbackSum += left.fallbackSum;
                pool.position = pool.weight ? pool.weightedSum / pool.weight
                    : pool.fallbackSum / (pool.last - pool.first + 1);
            }
            pools.push(pool);
        }
        const offsets = new Array(targets.length);
        for (const pool of pools) offsets.fill(pool.position, pool.first, pool.last + 1);
        return offsets;
    }
    const layoutTolerance = 0.00001;
    const midpoint = (ends, positions) => (positions.get(ends[0]) + positions.get(ends.at(-1))) / 2;

    // The same midpoint equations apply to the original positions and to
    // subsequent displacements that must leave the centered forks intact.
    function centerForks(forks, positions) {
        let largest = 0;
        for (const { top, bottom, weight } of forks) {
            const error = midpoint(bottom, positions) - midpoint(top, positions);
            largest = Math.max(largest, Math.abs(error));
            if (Math.abs(error) <= layoutTolerance) continue;
            for (const id of top) positions.set(id, positions.get(id) + error / (weight * top.length));
            for (const id of bottom) positions.set(id, positions.get(id) - error / (weight * bottom.length));
        }
        return largest;
    }
    function enforceOrder(row, value, apply) {
        if (!row.some((id, i) => i && value(id, i) < value(row[i - 1], i - 1))) return;
        const offsets = orderedOffsets(row.map((id, i) => ({ position: value(id, i), weight: 1 })));
        row.forEach((id, i) => apply(id, i, offsets[i]));
    }
    function centerFamilyBranches(rows, families, slots, partners = [], areSiblings, parentSides, focusSides) {
        const byPosition = (a, b) => slots.get(a) - slots.get(b);
        const ordered = rows.map(row => row.slice().sort(byPosition));
        const levels = new Map();
        ordered.forEach((row, level) => row.forEach(id => levels.set(id, level)));

        function endpoints(ids) {
            const sorted = ids.slice().sort(byPosition);
            return sorted.length === 1 ? sorted : [sorted[0], sorted.at(-1)];
        }
        const forks = [];
        for (const { parents, children } of families) {
            const level = levels.get(parents[0]);
            if (!parents.every(id => levels.get(id) === level)) continue;
            const shown = children.filter(id => levels.get(id) === level + 1);
            if (!shown.length) continue;
            const top = endpoints(parents), bottom = endpoints(shown);
            forks.push({ parents, children: shown, level, top, bottom, weight: 1 / top.length + 1 / bottom.length });
        }
        for (let pass = 0; pass < 300; pass++) {
            const error = centerForks(forks, slots);
            for (const row of ordered) {
                enforceOrder(row, (id, i) => slots.get(id) - 2 * i,
                    (id, i, offset) => slots.set(id, offset + 2 * i));
            }
            if (error <= layoutTolerance) break;
        }

        if (forks.length !== families.length || forks.some((fork, i) => fork.children.length !== families[i].children.length)) return;
        const spouses = new Map();
        for (const { from, to } of partners) {
            if (levels.get(from) !== levels.get(to)) return;
            if (!spouses.has(from)) spouses.set(from, []);
            spouses.get(from).push(to);
        }
        const bands = rows.map(() => []);
        const stems = rows.map(() => []);
        for (const fork of forks) {
            const parents = new Set(fork.parents);
            const band = stems[fork.level];
            // Shared children connect to the middle of a marriage line.
            for (const from of fork.parents) {
                for (const to of spouses.get(from) || []) {
                    if (!fork.parents.includes(to)) continue;
                    band.push({ fork, ends: [from, to] });
                    parents.delete(from);
                    parents.delete(to);
                }
            }
            for (const id of [...parents, ...fork.children]) band.push({ fork, ends: [id] });
            bands[fork.level].push(fork);
        }
        if (partners.length) compactMarriages(ordered, partners, slots, stems, forks);
        if (areSiblings) tightenSiblingGaps(ordered, slots, bands, stems, forks, areSiblings);
        for (const sides of [parentSides, focusSides]) {
            if (sides) fitSiblingHouseholds(ordered, levels.get(sides[0].id), sides, slots, bands, stems, forks, spouses);
        }
    }
    function extendBranchShifts(rows, level, bands, shift) {
        function moveRow(row, band, upward) {
            for (const fork of band) {
                const delta = midpoint(upward ? fork.bottom : fork.top, shift);
                for (const id of upward ? fork.parents : fork.children) shift.set(id, delta);
            }
            // Carry each anchored branch through the following unconnected
            // cards. Leading cards travel with the first branch in the row.
            let delta = shift.get(row.find(id => shift.has(id))) ?? 0;
            for (const id of row) {
                delta = shift.get(id) ?? delta;
                shift.set(id, delta);
            }
        }
        for (let i = level - 1; i >= 0; i--) moveRow(rows[i], bands[i], true);
        for (let i = level + 1; i < rows.length; i++) moveRow(rows[i], bands[i - 1], false);
    }
    function tightenSiblingGaps(rows, slots, bands, stems, forks, areSiblings) {
        function closeGap(level, cut, spare) {
            // Translate the two sides toward one another. Carry the displacement
            // down each child's branch, and up through the midpoint of each fork.
            const shift = new Map(rows[level].map((id, i) => [id, i < cut ? spare / 2 : -spare / 2]));
            extendBranchShifts(rows, level, bands, shift);
            for (const { top, bottom } of forks) {
                if (Math.abs(midpoint(top, shift) - midpoint(bottom, shift)) > layoutTolerance) return;
            }

            let fraction = 1;
            for (const row of rows) {
                for (let i = 1; i < row.length; i++) {
                    const left = row[i - 1], right = row[i];
                    const closing = shift.get(left) - shift.get(right);
                    if (closing < -layoutTolerance) return;
                    if (closing <= layoutTolerance) continue;
                    fraction = Math.min(fraction, (slots.get(right) - slots.get(left) - 2) / closing);
                    if (fraction <= layoutTolerance) return;
                }
            }
            fraction = Math.min(fraction, safeShiftFraction(stems, slots, shift));
            if (fraction <= layoutTolerance) return;
            const width = Math.max(...slots.values()) - Math.min(...slots.values());
            const moved = Array.from(slots, ([id, x]) => x + fraction * shift.get(id));
            if (Math.max(...moved) - Math.min(...moved) > width + layoutTolerance) return;
            for (const [id, delta] of shift) slots.set(id, slots.get(id) + fraction * delta);
        }
        for (const [level, row] of rows.entries()) {
            for (let i = 1; i < row.length; i++) {
                const spare = slots.get(row[i]) - slots.get(row[i - 1]) - 2;
                if (spare > layoutTolerance && areSiblings(row[i - 1], row[i])) closeGap(level, i, spare);
            }
        }
    }
    function fitSiblingHouseholds(rows, level, sides, slots, bands, stems, forks, spouses) {
        const row = rows[level], [leftParent, rightParent] = sides;
        const left = row.indexOf(leftParent.id), right = left + 1;
        if (row[right] !== rightParent.id) return;
        // A cut is the gap just before the card at this index. Close the two
        // gaps beside the parents first, then the marriages in sibling households.
        const besideParents = [];
        if (leftParent.relatives.has(row[left - 1])) besideParents.push(left);
        if (rightParent.relatives.has(row[right + 1])) besideParents.push(right + 1);
        fit(besideParents);

        const marriages = [];
        for (let i = 1; i < row.length; i++) {
            const a = row[i - 1], b = row[i];
            if (left <= i && i <= right + 1) continue;
            const side = i < left ? leftParent : rightParent;
            if (!side.relatives.has(a) || !side.relatives.has(b)) continue;
            if (spouses.get(a)?.includes(b) || spouses.get(b)?.includes(a)) marriages.push(i);
        }
        if (fit(marriages) < 1) {
            for (const cut of marriages) {
                if (marriages.length > 1) fit([cut]);
                const extra = slots.get(row[cut]) - slots.get(row[cut - 1]) - 2;
                if (extra <= layoutTolerance) continue;
                // When cousins already fill the row below, let the spouses
                // approach each other within their own household. Any necessary
                // clearance stays between households; keep both inner gaps.
                const onLeft = cut < left;
                const far = row[onLeft ? cut - 1 : cut];
                const close = new Map(row.map(id => [id, 0]));
                const spread = new Map(close);
                close.set(far, onLeft ? extra : -extra);
                for (const id of [row[cut - 1], row[cut]]) spread.set(id, onLeft ? -1 : 1);
                const keepGaps = besideParents.map(i => [row[i - 1], row[i]]);
                redistributeGaps(rows, level, slots, bands, stems, forks, close, spread, extra, keepGaps);
            }
        }

        function fit(cuts) {
            const gaps = new Map();
            for (const cut of cuts) {
                const extra = slots.get(row[cut]) - slots.get(row[cut - 1]) - 2;
                if (extra > layoutTolerance) gaps.set(cut, extra);
            }
            if (!gaps.size) return 1;
            const close = new Map(), spread = new Map();
            let offset = 0;
            for (let i = left; i >= 0; i--) {
                close.set(row[i], offset);
                spread.set(row[i], -1);
                offset += gaps.get(i) || 0;
            }
            const leftShift = offset;
            offset = 0;
            for (let i = right; i < row.length; i++) {
                offset -= gaps.get(i) || 0;
                close.set(row[i], offset);
                spread.set(row[i], 1);
            }
            const limit = Math.max(leftShift, -offset);
            return redistributeGaps(rows, level, slots, bands, stems, forks, close, spread, limit);
        }
    }
    function redistributeGaps(rows, level, slots, bands, stems, forks, close, spread, limit, keepGaps = []) {
        // Carry both motions through the same forks, then use the smallest
        // outward adjustment that permits the requested closure.
        extendBranchShifts(rows, level, bands, close);
        extendBranchShifts(rows, level, bands, spread);

        // Every clearance is linear: room + fraction * closing + widening * outward >= 0.
        const constraints = [];
        function clearance(room, a, b) {
            constraints.push([room, midpoint(b, close) - midpoint(a, close), midpoint(b, spread) - midpoint(a, spread)]);
        }
        for (const members of rows) {
            for (let i = 1; i < members.length; i++) {
                const left = members[i - 1], right = members[i];
                clearance(Math.max(0, slots.get(right) - slots.get(left) - 2), [left], [right]);
            }
        }
        for (const { top, bottom } of forks) {
            clearance(0, top, bottom);
            clearance(0, bottom, top);
        }
        for (const [left, right] of keepGaps) clearance(0, [right], [left]);
        visitStemClearances(stems, slots, 2 * limit, clearance);

        function minimumWidening(fraction) {
            let min = 0, max = fraction * limit;
            for (const [room, closing, outward] of constraints) {
                const remaining = room + fraction * closing;
                if (outward > layoutTolerance) min = Math.max(min, -remaining / outward);
                else if (outward < -layoutTolerance) max = Math.min(max, -remaining / outward);
                else if (remaining < -layoutTolerance) return null;
            }
            return min <= max + layoutTolerance ? min : null;
        }
        let fraction = 1, widening = minimumWidening(1);
        if (widening === null) {
            // Feasible fractions form an interval containing zero. Stop once
            // the remaining uncertainty is well below a rendered pixel.
            let low = 0, high = 1;
            while ((high - low) * limit > 0.001) {
                const mid = (low + high) / 2;
                if (minimumWidening(mid) === null) high = mid;
                else low = mid;
            }
            fraction = low;
            widening = minimumWidening(low);
        }
        for (const [id, delta] of close) slots.set(id, slots.get(id) + fraction * delta + widening * spread.get(id));
        return fraction;
    }
    function compactMarriages(rows, partners, slots, stems, forks) {
        // Start with the spare space in each marriage, then project those
        // proposed moves onto the existing forks and each row's available room.
        const previous = new Map();
        for (const row of rows) row.slice(1).forEach((id, i) => previous.set(id, row[i]));
        const spareGaps = new Map(), married = new Set();
        for (const { from, to } of partners) {
            const [left, right] = slots.get(from) < slots.get(to) ? [from, to] : [to, from];
            if (previous.get(right) !== left) continue;
            married.add(right);
            const spare = slots.get(right) - slots.get(left) - 2;
            if (spare > layoutTolerance) spareGaps.set(right, spare);
        }
        if (!spareGaps.size) return;
        // Nearby households may share a little slack, capped at about half
        // the normal gutter. An existing marriage gap can only get smaller.
        const largestSpare = Math.max(...spareGaps.values());
        const allowance = Math.min(0.09, largestSpare / 4);
        const shift = new Map();
        const budget = new Map();
        for (const row of rows) {
            let delta = row.reduce((sum, id) => sum + (spareGaps.get(id) || 0), 0) / 2;
            let total = 0;
            for (const id of row) {
                delta -= spareGaps.get(id) || 0;
                shift.set(id, delta);
                if (previous.has(id) && !married.has(id)) {
                    const gap = slots.get(id) - slots.get(previous.get(id));
                    total += Math.min(allowance, Math.max(0, 2 + largestSpare - gap));
                }
                budget.set(id, total);
            }
        }
        const x = id => slots.get(id) + shift.get(id);
        const leftEdge = Math.min(...slots.values());
        const rightEdge = Math.max(...slots.values());
        for (let pass = 0; pass < 300; pass++) {
            const error = centerForks(forks, shift);
            let adjustment = 0;
            function set(id, delta) {
                adjustment = Math.max(adjustment, Math.abs(shift.get(id) - delta));
                shift.set(id, delta);
            }
            for (const row of rows) {
                if (!row.length) continue;
                const first = row[0], last = row.at(-1);
                if (shift.get(last) > shift.get(first)) {
                    const mean = (shift.get(last) + shift.get(first)) / 2;
                    set(first, mean);
                    set(last, mean);
                }
                enforceOrder(row, id => budget.get(id) - shift.get(id),
                    (id, i, offset) => set(id, budget.get(id) - offset));
                enforceOrder(row, (id, i) => x(id) - 2 * i,
                    (id, i, offset) => set(id, offset + 2 * i - slots.get(id)));
                for (const id of row) {
                    if (x(id) < leftEdge) set(id, leftEdge - slots.get(id));
                    else if (x(id) > rightEdge) set(id, rightEdge - slots.get(id));
                }
            }
            if (error <= layoutTolerance && adjustment <= layoutTolerance) break;
        }
        // In a crowded pedigree the iteration budget can expire. In that
        // case the centered arrangement is already a valid result.
        if (forks.some(({ top, bottom }) => Math.abs(midpoint(top, shift) - midpoint(bottom, shift)) > 2 * layoutTolerance)) return;
        const saved = Math.max(...Array.from(spareGaps.keys(), id => shift.get(previous.get(id)) - shift.get(id)));
        if (saved <= layoutTolerance) return;
        for (const row of rows) {
            if (row.length && shift.get(row.at(-1)) - shift.get(row[0]) > 2 * layoutTolerance) return;
        }
        for (const [right, left] of previous) {
            const growthLimit = Math.min(saved / 2, budget.get(right) - budget.get(left));
            if (shift.get(right) - shift.get(left) > growthLimit + 2 * layoutTolerance) return;
            if (x(right) - x(left) < 2 - 2 * layoutTolerance) return;
        }

        const fraction = safeShiftFraction(stems, slots, shift);
        for (const [id, delta] of shift) slots.set(id, slots.get(id) + fraction * delta);
    }
    function safeShiftFraction(stems, slots, shift) {
        let fraction = 1;
        const reach = Math.max(...shift.values()) - Math.min(...shift.values());
        visitStemClearances(stems, slots, reach, (room, a, b) => {
            const closing = midpoint(a, shift) - midpoint(b, shift);
            if (closing > layoutTolerance) fraction = Math.min(fraction, room / closing);
        });
        return fraction;
    }
    function visitStemClearances(stems, slots, reach, visit) {
        // Only stems belonging to different forks can introduce a crossing.
        if (reach <= layoutTolerance) return;
        for (const band of stems) {
            const pins = band.map(pin => ({ ...pin, x: midpoint(pin.ends, slots) })).sort((a, b) => a.x - b.x);
            for (let i = 0; i < pins.length; i++) {
                const a = pins[i];
                for (let j = i + 1; j < pins.length; j++) {
                    const b = pins[j], gap = b.x - a.x;
                    if (gap > reach + 0.02) break;
                    if (a.fork === b.fork) continue;
                    visit(Math.max(0, gap - 0.02), a.ends, b.ends);
                    if (gap <= 2 * layoutTolerance) visit(0, b.ends, a.ends);
                }
            }
        }
    }
    function orderBranchLanes(groups) {
        const lanes = [];
        for (const group of groups.slice().sort((a, b) => a.left - b.left)) {
            let lane = lanes.find(row => row.at(-1).right + 4 < group.left);
            if (!lane) { lane = []; lanes.push(lane); }
            lane.push(group);
        }
        // A lower family's parent stems and an upper family's child stems pass
        // through the other family's horizontal line when their spans overlap.
        function intersections(upper, lower) {
            let count = 0;
            for (const a of upper) {
                for (const b of lower) {
                    if (a.right < b.left || b.right < a.left) continue;
                    for (const p of b.parents) if (a.left < p.x && p.x < a.right) count++;
                    for (const c of a.children) if (b.left < c.x && c.x < b.right) count++;
                }
            }
            return count;
        }
        for (let i = 1; i < lanes.length; i++) {
            for (let j = i; j > 0; j--) {
                const a = lanes[j - 1], b = lanes[j];
                if (intersections(a, b) <= intersections(b, a)) break;
                [lanes[j - 1], lanes[j]] = [b, a];
            }
        }
        return lanes;
    }
    function treeBranches(edges, visible) {
        const parentsOf = new Map();
        const childrenOf = new Map();
        const order = new Map(Array.from(visible, (id, index) => [id, index]));
        function add(map, key, value) {
            if (!map.has(key)) map.set(key, []);
            map.get(key).push(value);
        }
        for (const { from, to, type } of edges) {
            if (type !== "parent" || !order.has(to)) continue;
            add(parentsOf, to, from);
            add(childrenOf, from, to);
        }
        const groups = new Map();
        for (const [child, parents] of parentsOf) {
            const shown = parents.filter(id => order.has(id)).sort((a, b) => order.get(a) - order.get(b));
            if (!shown.length) continue;
            const key = shown.map(id => order.get(id)).join(",");
            if (!groups.has(key)) groups.set(key, { parents: shown, children: [] });
            groups.get(key).children.push(child);
        }
        const siblings = [];
        for (const [parent, children] of childrenOf) {
            if (order.has(parent) || children.length < 2) continue;
            const hasVisibleCommonParent = parentsOf.get(children[0]).some(id =>
                order.has(id) && children.every(child => parentsOf.get(child).includes(id)));
            if (!hasVisibleCommonParent) siblings.push({ children, label: "共同父辈未展开" });
        }
        const partners = [];
        for (const edge of edges) {
            if (!order.has(edge.from) || !order.has(edge.to)) continue;
            if (edge.type === "partner") partners.push(edge);
            if (edge.type !== "sibling") continue;
            const first = parentsOf.get(edge.from) || [];
            const second = parentsOf.get(edge.to) || [];
            if (!first.some(id => second.includes(id))) {
                siblings.push({ children: [edge.from, edge.to], label: "手足，共同父辈待补" });
            }
        }
        return { families: [...groups.values()], siblings, partners };
    }
    return { createTreeLayout, treeBranches, alignChildren, centerFamilyBranches, orderBranchLanes };
}));
