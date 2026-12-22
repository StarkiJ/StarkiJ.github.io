(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.FamilyAtlasOrder = api;
}(globalThis, function () {
    "use strict";

    const midpoint = (ends, positions) => (positions.get(ends[0]) + positions.get(ends.at(-1))) / 2;

    function indexPartners(edges) {
        const spouses = new Map();
        function add(id, other, edge) {
            if (!spouses.has(id)) spouses.set(id, new Map());
            spouses.get(id).set(other, edge);
        }
        for (const edge of edges) {
            if (edge.type !== "partner") continue;
            add(edge.from, edge.to, edge);
            add(edge.to, edge.from, edge);
        }
        const married = (a, b) => spouses.get(a)?.has(b);
        // A marriage line carries only shared children. Co-parents without
        // a recorded marriage keep separate connectors, even in one block.
        function parentPins(parents) {
            const pins = [], individual = new Set(parents);
            for (const id of parents) {
                for (const edge of spouses.get(id)?.values() || []) {
                    if (edge.from !== id || !parents.includes(edge.to)) continue;
                    pins.push([id, edge.to]);
                    individual.delete(id);
                    individual.delete(edge.to);
                }
            }
            for (const id of individual) pins.push([id]);
            return pins;
        }
        return { spouses, married, parentPins };
    }

    function createTreeOrder({
        relations, people, links, parentsOf, distances,
        neighbors, siblingGroup, orderedSiblings, genderOf, siblingOrder
    }) {
        const partnerships = indexPartners(relations);
        const { spouses, married, parentPins } = partnerships;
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
                while (spouses.has(id)) {
                    const next = [...spouses.get(id).keys()].find(other => remaining.has(other));
                    if (next === undefined) break;
                    remaining.delete(next);
                    chain.push(next);
                    id = next;
                }
                return chain;
            }
            for (const id of ids) {
                if (!remaining.delete(id)) continue;
                const right = takeSpouses(id);
                const block = [...takeSpouses(id).reverse(), id, ...right];
                // Two recorded parents can share a layout block without creating a marriage edge.
                if (block.length === 1 && people.has(id) && !spouses.has(id)) {
                    for (const other of coParents.get(id)) {
                        if (!remaining.has(other) || spouses.has(other)) continue;
                        block.push(other);
                        remaining.delete(other);
                        break;
                    }
                }
                if (block.length === 2) {
                    const [first, second] = block;
                    const leftGender = genderOf(first), rightGender = genderOf(second);
                    const marriage = spouses.get(first)?.get(second);
                    // For missing or conflicting genders, keep the recorded order across viewpoints.
                    const swap = leftGender === rightGender ? (marriage ? marriage.from !== first : first > second)
                        : leftGender === "female" || rightGender === "male";
                    if (swap) block.reverse();
                }
                blocks.push(block);
            }
            // Reorder only slots occupied by members of the same sibling group.
            // Their spouses travel with them; unrelated families keep their own slots.
            const positioned = new Set(), unranked = new Set();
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
                // A failed comparison applies only to this exact group.
                // Half-siblings can have overlapping but different groups.
                const key = JSON.stringify(members);
                if (unranked.has(key)) continue;
                const ordered = orderedSiblings(members);
                if (!ordered) {
                    unranked.add(key);
                    continue;
                }
                ordered.forEach((id, i) => {
                    const block = households.get(id);
                    blocks[slots[i]] = block;
                    for (const member of block) positioned.add(member);
                });
            }
            return blocks;
        }
        // Only move households with a visible link. Unconnected households
        // keep their slots until the other generation has been placed.
        function orderByCenter(items, centerOf) {
            const linked = [];
            items.forEach((item, index) => {
                const x = centerOf(item);
                if (x !== undefined) linked.push({ index, item, x });
            });
            const ordered = linked.slice().sort((a, b) => a.x - b.x);
            const result = items.slice();
            linked.forEach(({ index }, i) => { result[index] = ordered[i].item; });
            return result;
        }
        // Determine local family order before placing any cards. A couple
        // starts a new left/right split, even deep inside an in-law branch.
        function planBranches(couples, families, visible, { focus, focusRow, centerLevel }) {
            const distance = distances(focus, visible);
            const origin = new Map(), children = new Map(), household = new Map(), levels = new Map();
            const rules = couples.map(() => []);
            for (const [level, row] of couples.entries()) {
                for (const block of row) {
                    levels.set(block, level);
                    for (const id of block) household.set(id, block);
                }
            }
            for (const family of families) {
                for (const child of family.children) origin.set(child, family);
                for (const parent of family.parents) {
                    if (!children.has(parent)) children.set(parent, []);
                    children.get(parent).push(...family.children);
                }
            }
            // The children of a couple may connect two pedigrees. Follow
            // both sets of parents below the fork so that an outside branch
            // cannot be wedged between a spouse and their siblings.
            function descend(level, order, anchor) {
                const rank = new Map(order.map((id, i) => [household.get(id), i]));
                if (rank.size !== order.length) return;
                rules[level].push({ rank, anchor });
                const branches = order.filter(id => children.has(id));
                if (branches.length < 2) return;
                // A leaf has no links below it to cross. Only pull in the
                // spouses' families when two lines continue or the children
                // themselves share the central household's generation.
                const continues = id => children.get(id).some(child => household.get(child).some(k => children.has(k)));
                const followInLaws = level + 1 === centerLevel || branches.filter(continues).length > 1;
                const byLevel = new Map(), inLaws = new Set();
                const queue = [...rank];
                for (const [block, index] of queue) {
                    for (const id of block) {
                        const parents = followInLaws ? origin.get(id)?.parents || [] : [];
                        for (const relative of [...parents, ...(children.get(id) || [])]) {
                            const next = household.get(relative), depth = levels.get(next);
                            if (depth <= level) continue;
                            if (!byLevel.has(depth)) byLevel.set(depth, new Map());
                            const inherited = byLevel.get(depth);
                            if (inherited.has(next)) {
                                // Two branches meet. Keep the sibling order,
                                // but do not impose conflicting ranks below it.
                                if (inherited.get(next) !== index) return;
                                continue;
                            }
                            if (parents.includes(relative) || inLaws.has(block)) inLaws.add(next);
                            inherited.set(next, index);
                            queue.push([next, index]);
                        }
                    }
                }
                for (const [depth, inherited] of byLevel) {
                    if (new Set(inherited.values()).size > 1) rules[depth].push({ rank: inherited, anchor, inLaws });
                }
            }
            function partnerHasBranch(id) {
                return household.get(id).some(partner => partner !== id && (origin.has(partner) ||
                    siblingGroup(partner).some(other => other !== partner && visible.has(other))));
            }
            const side = new Map();
            for (let level = couples.length - 1; level >= 0; level--) {
                const row = couples[level], inward = new Set();
                for (const block of row) {
                    if (block.length === 2) {
                        side.set(block[0], -1);
                        side.set(block[1], 1);
                    }
                    for (const id of block) {
                        const nearer = children.get(id)?.filter(child => distance.get(child) < distance.get(id));
                        if (!nearer?.length) continue;
                        inward.add(id);
                        if (block.length === 1 && nearer.every(child => side.get(child) === side.get(nearer[0]))) {
                            side.set(id, side.get(nearer[0]));
                        }
                    }
                }
                if (level >= focusRow) continue;
                const seen = new Set();
                for (const id of row.flat()) {
                    if (seen.has(id)) continue;
                    const kin = origin.get(id)?.children || siblingGroup(id).filter(k => visible.has(k) && !origin.has(k));
                    if (kin.length < 2 || kin.some(partnerHasBranch)) continue;
                    for (const k of kin) seen.add(k);
                    const anchors = kin.filter(k => inward.has(k));
                    if (anchors.length > 1) continue;
                    const anchor = anchors[0], direction = side.get(anchor);
                    const ranked = orderedSiblings(kin);
                    const branched = kin.filter(k => children.has(k));
                    if (branched.length > 1) {
                        if (!direction) continue;
                        const others = (ranked || kin).filter(k => k !== anchor);
                        const order = direction < 0 ? [...others, anchor] : [anchor, ...others];
                        descend(level, order, order.indexOf(anchor));
                    } else if (ranked) {
                        descend(level, ranked, ranked.indexOf(anchor));
                    }
                }
            }

            function priority(block, rank) {
                for (const id of block) {
                    const value = rank.get(household.get(id));
                    if (value !== undefined) return value;
                }
            }
            function arrange(level, blocks, internal = false) {
                let row = blocks;
                for (const { rank, anchor, inLaws } of rules[level]) {
                    const linked = row.filter(b => priority(b, rank) !== undefined);
                    if (linked.length < 2) continue;
                    // Start with direct descendants nearest the other branch.
                    // This is only a tie-break between separate households.
                    const outer = block => inLaws?.has(household.get(block[0])) ? 1 : 0;
                    const ordered = linked.slice().sort((a, b) => {
                        const diff = priority(a, rank) - priority(b, rank);
                        if (diff || internal) return diff;
                        return anchor === 0 ? outer(b) - outer(a) : outer(a) - outer(b);
                    });
                    if (ordered.every((block, i) => block === linked[i])) continue;
                    // Keep the connecting household in place relative to
                    // unrelated branches. Collateral branches can change sides.
                    const pivot = linked.find(b => priority(b, rank) === anchor) || linked[0];
                    const next = [];
                    for (const block of row) {
                        if (block === pivot) next.push(...ordered);
                        if (priority(block, rank) === undefined) next.push(block);
                    }
                    row = next;
                }
                return row;
            }
            function within(level, members) {
                const blocks = [...new Set(members.map(id => household.get(id)))];
                return arrange(level, blocks, true).flat();
            }
            function constrained(level, left, right) {
                return rules[level].some(({ rank }) => {
                    const a = priority(left, rank), b = priority(right, rank);
                    return a !== undefined && b !== undefined && a !== b;
                });
            }
            return { arrange, within, constrained };
        }
        function familyRow(blocks, center, sides, parentCenters) {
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
            function arrange(branches) {
                const households = new Map();
                const others = [];
                for (const { relative, members } of branches) {
                    if (relative === undefined) others.push(members);
                    else households.set(relative, members);
                }
                const outer = parentCenters ? orderByCenter(others, members => {
                    const xs = members.filter(id => parentCenters.has(id)).map(id => parentCenters.get(id));
                    if (xs.length) return xs.reduce((a, b) => a + b, 0) / xs.length;
                }) : others;
                const relatives = [...households.keys()];
                const siblings = (orderedSiblings(relatives) || relatives).flatMap(id => households.get(id));
                return { outer, siblings };
            }
            // Only the close family forms an anchor. More distant households
            // on this generation can follow their parents across the anchor.
            const a = arrange(left), b = arrange(right);
            const core = [...a.siblings, ...middle, ...b.siblings];
            return [...a.outer, core, ...b.outer, ...neutral.map(branch => branch.members)];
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
        // Follow parent and child links outward from the selected household.
        // The anchor may also include a married sibling of a lone parent.
        function lineageHouseholds(couples, focusRow, focus, sides, anchorLevel, anchor) {
            const groups = new Map(), ancestorPairs = new Map();
            const center = couples[focusRow].find(block => block.includes(focus));
            for (const direction of [-1, 1]) {
                let lineage = new Set(center);
                for (let level = focusRow + direction; level >= 0 && level < couples.length; level += direction) {
                    const relatives = new Set();
                    if (direction < 0) {
                        const parents = [...lineage].map(id => parentsOf.get(id));
                        for (const ids of parents) for (const id of ids) relatives.add(id);
                        const pairs = couples[level].filter(pair => pair.length === 2 &&
                            parents.some(ids => pair.every(id => ids.includes(id))));
                        if (pairs.length) ancestorPairs.set(level, pairs);
                    } else {
                        for (const id of lineage) {
                            for (const step of links.get(id)) if (step.role === "child") relatives.add(step.id);
                        }
                    }
                    lineage = new Set(couples[level].flat().filter(id => relatives.has(id)));
                    if (!lineage.size) break;
                    if (level === anchorLevel) {
                        for (const id of anchor) lineage.add(id);
                        continue;
                    }
                    const branches = householdBranches(couples[level], lineage,
                        id => sides.get(id) || (genderOf(id) === "male" ? -1 : 1));
                    groups.set(level, branches.map(branch => branch.members));
                }
            }
            return { groups, ancestorPairs };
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
        function reduceBranchCrossings(blocks, slots, families, focusRow, fixedRows, sideOf, constrained) {
            const rows = blocks.map(row => row.slice().sort((a, b) => slots.get(a[0]) - slots.get(b[0])));
            const byMember = new Map();
            rows.forEach((row, level) => {
                for (const block of row) {
                    const links = { level, above: [], below: [], origins: new Set() };
                    for (const id of block) byMember.set(id, links);
                }
            });
            for (const family of families) {
                const pins = parentPins(family.parents);
                for (const child of family.children) {
                    const c = byMember.get(child);
                    for (const pin of pins) {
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
            const position = pin => midpoint(pin, slots);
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
                        if (sideOf(left) < sideOf(right) || constrained?.(level, left, right)) break;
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
        return {
            partnerships, coupleBlocks, householdBranches, familySides, familyRow, lineageHouseholds,
            reduceBranchCrossings, planBranches
        };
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
    function treeBranches(edges, visible, { parentPins } = indexPartners(edges)) {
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
        return { families: [...groups.values()], siblings, partners, parentPins };
    }
    return { createTreeOrder, indexPartners, midpoint, treeBranches, orderBranchLanes };
}));
