(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory(require("./tree-order.js"));
    else root.FamilyAtlasSpacing = factory(root.FamilyAtlasOrder);
}(globalThis, function (order) {
    "use strict";
    const { indexPartners, midpoint } = order;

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

    // A card pitch is two slots. With multiple visible children the parent
    // center stays one slot inside each endpoint. For two adjacent children
    // those bounds coincide, so the whole family still moves together.
    const childInset = 1;
    function canShiftCenter({ bottom }, slots) {
        return bottom.length === 2 && slots.get(bottom[1]) - slots.get(bottom[0]) > 2 * childInset + layoutTolerance;
    }
    function centerForks(forks, positions, relax = false) {
        let largest = 0;
        for (const { top, bottom, weight } of forks) {
            const center = midpoint(top, positions);
            let error = midpoint(bottom, positions) - center;
            if (relax && bottom.length === 2) {
                const left = positions.get(bottom[0]) + childInset;
                const right = positions.get(bottom[1]) - childInset;
                error = Math.max(left, Math.min(right, center)) - center;
            }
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
    function centerFamilyBranches(rows, families, slots, partners = [], {
        partnerships = indexPartners(partners), householdSides = [], areSiblings
    } = {}) {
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
        // Prefer symmetry, then use the inset if several generations
        // cannot all be centered. Always finish with card spacing.
        const centerPasses = 500;
        for (let pass = 0; pass < 2 * centerPasses; pass++) {
            const error = centerForks(forks, slots, pass >= centerPasses);
            for (const row of ordered) {
                enforceOrder(row, (id, i) => slots.get(id) - 2 * i,
                    (id, i, offset) => slots.set(id, offset + 2 * i));
            }
            if (error <= layoutTolerance) break;
        }

        if (forks.length !== families.length || forks.some((fork, i) => fork.children.length !== families[i].children.length)) return;
        if (partners.some(({ from, to }) => levels.get(from) !== levels.get(to))) return;
        const bands = rows.map(() => []);
        const stems = rows.map(() => []);
        for (const fork of forks) {
            const band = stems[fork.level];
            for (const ends of partnerships.parentPins(fork.parents)) band.push({ fork, ends });
            for (const child of fork.children) band.push({ fork, ends: [child] });
            bands[fork.level].push(fork);
        }
        // Rebuild households in their final visual order. Co-parents with
        // no recorded marriage keep independent positions.
        const households = ordered.map(row => {
            const blocks = [];
            for (const [i, id] of row.entries()) {
                if (i && partnerships.married(row[i - 1], id)) blocks.at(-1).push(id);
                else blocks.push([id]);
            }
            return blocks;
        });
        const layout = {
            rows: ordered, slots, levels, forks, bands, stems, households, partners,
            gap: (left, right) => slots.get(right) - slots.get(left) - 2,
            married: partnerships.married
        };
        if (partners.length) compactMarriages(layout, partners);
        for (const sides of householdSides) {
            fitSiblingHouseholds(layout, levels.get(sides[0].id), sides);
        }
        // Fitting marriages can leave the excess space between households.
        tightenHouseholdGaps(layout, areSiblings, partnerships.spouses);
    }
    function extendBranchShifts({ rows, bands, households, slots }, level, shift, {
        fixedParents, relax = false, attached
    } = {}) {
        function moveRow(index, band, upward) {
            const row = rows[index];
            const floating = [];
            for (const fork of band) {
                // A collateral branch ending in free leaves can travel with
                // its parents instead of pinning the whole row above it.
                if (attached && upward && index === level - 1 &&
                    fork.children.every(id => !attached.has(id) && shift.get(id) === 0)) {
                    floating.push(fork);
                    continue;
                }
                if (relax && fork !== fixedParents && canShiftCenter(fork, slots)) continue;
                const delta = fork === fixedParents ? 0 : midpoint(upward ? fork.bottom : fork.top, shift);
                for (const id of upward ? fork.parents : fork.children) shift.set(id, delta);
            }
            // An unanchored spouse follows their own household, including
            // when the only child linked to the previous row is on the right.
            for (const block of households[index]) {
                if (block.length < 2) continue;
                const anchor = block.find(id => shift.has(id));
                if (anchor === undefined) continue;
                const delta = shift.get(anchor);
                if (block.some(id => shift.has(id) && shift.get(id) !== delta)) continue;
                for (const id of block) shift.set(id, delta);
            }
            // Carry each anchored branch through the following unconnected
            // cards. Leading cards travel with the first branch in the row.
            let delta = shift.get(row.find(id => shift.has(id))) ?? 0;
            for (const id of row) {
                delta = shift.get(id) ?? delta;
                shift.set(id, delta);
            }
            for (const { top, children } of floating) {
                const change = midpoint(top, shift);
                for (const child of children) shift.set(child, change);
            }
        }
        for (let i = level - 1; i >= 0; i--) moveRow(i, bands[i], true);
        for (let i = level + 1; i < rows.length; i++) moveRow(i, bands[i - 1], false);
    }
    function siblingBoundaries(households, origin, areSiblings) {
        // The cards on either side of the gap may be the siblings' spouses.
        return households.map(blocks => {
            const siblings = [];
            let cut = 0;
            for (let i = 1; i < blocks.length; i++) {
                const left = blocks[i - 1], right = blocks[i];
                cut += left.length;
                const family = left.map(id => origin.get(id)).find(f => f && right.some(id => origin.get(id) === f));
                if (!family && !left.some(a => right.some(b => areSiblings?.(a, b)))) continue;
                siblings.push({ cut, left, right, family });
            }
            return siblings;
        });
    }
    function tightenHouseholdGaps(layout, areSiblings, spouses) {
        const { rows, slots, forks, bands, gap, married, households } = layout;
        const origin = new Map();
        const attached = new Set(spouses.keys());
        for (const fork of forks) {
            for (const parent of fork.parents) attached.add(parent);
            if (fork.bottom.length === 2) {
                for (const child of fork.children) origin.set(child, fork);
            }
        }
        const boundaries = siblingBoundaries(households, origin, areSiblings);
        // Moving one household may widen unrelated gaps. Protect every
        // marriage, including those spanning another spouse's card.
        const marriages = layout.partners.map(({ from, to }) =>
            slots.get(from) < slots.get(to) ? [from, to] : [to, from]);
        const siblingGaps = boundaries.flat().map(({ left, right }) => [left.at(-1), right[0]]);
        const familyGaps = marriages.concat(siblingGaps);
        const allGaps = [];
        function moveSpouse(level, id, delta, partner) {
            const shift = new Map(rows[level].map(member => [member, 0]));
            shift.set(id, delta);
            if (partner !== undefined) shift.set(partner, -delta);
            extendBranchShifts(layout, level, shift, { relax: true });
            // Closing a marriage takes precedence over minimizing row width.
            applyShift(layout, shift, marriages, { allowWider: true });
        }
        for (const [level, row] of rows.entries()) {
            for (let i = 1; i < row.length; i++) {
                const a = row[i - 1], b = row[i];
                allGaps.push([a, b]);
                if (!married(a, b) || gap(a, b) <= layoutTolerance) continue;
                // When both spouses have siblings on their outer sides,
                // use slack on both sides to keep their children centered.
                if (origin.get(a)?.bottom[1] === a && origin.get(b)?.bottom[0] === b &&
                    spouses.get(a).size === 1 && spouses.get(b).size === 1 &&
                    !bands[level].some(f => f.parents.includes(a) !== f.parents.includes(b))) {
                    const amount = Math.min(gap(a, b) / 2, gap(row[i - 2], a), gap(b, row[i + 1]));
                    if (amount > 0.001) moveSpouse(level, a, amount, b);
                    continue;
                }
                // An unanchored parent can move alone within their children.
                const shared = bands[level].find(f => f.bottom.length === 2 && f.top[0] === a && f.top[1] === b);
                if (!shared) continue;
                for (const id of [a, b]) {
                    if (forks.some(f => f !== shared && (f.parents.includes(id) || f.children.includes(id)))) continue;
                    if (spouses.get(id).size !== 1) continue;
                    moveSpouse(level, id, id === a ? gap(a, b) : -gap(a, b));
                    break;
                }
            }
        }
        function moveBranch(level, shift, { fixedParents, local, relax, keepGaps = allGaps } = {}) {
            extendBranchShifts(layout, level, shift, { fixedParents, relax, attached: local && attached });
            for (const fork of forks) {
                if (fork === fixedParents || (relax && canShiftCenter(fork, slots))) continue;
                const { top, bottom } = fork;
                if (Math.abs(midpoint(top, shift) - midpoint(bottom, shift)) > layoutTolerance) return;
            }
            // A parent following two children can use a gap already open
            // between siblings in another row. Keep tight families together.
            if (local) {
                keepGaps = marriages.concat(siblingGaps.filter(([a, b]) =>
                    layout.levels.get(a) === level || gap(a, b) <= 0.001));
            }
            applyShift(layout, shift, keepGaps);
        }
        // Pack descendants first so their remaining clearance limits the
        // approach of their parents. Keep the visual order fixed throughout.
        for (let level = rows.length - 1; level >= 0; level--) {
            const row = rows[level];
            for (const { cut, left, right, family } of boundaries[level]) {
                const a = left.at(-1), b = right[0];
                const spare = () => gap(a, b);
                if (spare() <= layoutTolerance) continue;
                function closeGap(leftShift, rightShift, options) {
                    const shift = new Map(row.map((id, i) => [id, i < cut ? leftShift : rightShift]));
                    moveBranch(level, shift, options);
                }
                closeGap(spare() / 2, -spare() / 2);
                if (spare() <= 0.001) continue;
                // A packed branch on the far side can pin an entire row.
                // Move just one household, leaving slack between unrelated families.
                for (const block of [left, right]) {
                    if (spare() <= 0.001) break;
                    const delta = block === left ? spare() : -spare();
                    const shift = new Map(row.map(id => [id, block.includes(id) ? delta : 0]));
                    moveBranch(level, shift, { local: true });
                }
                if (!family || spare() <= 0.001) continue;
                // Use a free outer child before shifting an entire branch.
                for (const child of [a, b]) {
                    if (!family.bottom.includes(child) || attached.has(child)) continue;
                    const shift = new Map(Array.from(slots.keys(), member => [member, 0]));
                    shift.set(child, child === a ? spare() : -spare());
                    applyShift(layout, shift, familyGaps);
                }
                if (spare() > 0.001) closeGap(spare() / 2, -spare() / 2, { relax: true });
                // Keep the parents in place and close from the outside first.
                const fromRight = slots.get(a) + slots.get(b) >= 2 * midpoint(family.top, slots);
                for (const onRight of [fromRight, !fromRight]) {
                    const amount = spare();
                    if (amount <= 0.001) continue;
                    closeGap(onRight ? 0 : amount, onRight ? -amount : 0, { fixedParents: family });
                }
            }
        }
        // Ranked siblings can have in-laws between them, so a gap inside
        // their span need not be a direct sibling boundary. Use the remaining
        // room inside the endpoints without widening any other gap.
        for (const fork of forks) {
            const { level, bottom, top } = fork;
            if (bottom.length < 2) continue;
            const row = rows[level + 1], end = row.indexOf(bottom[1]);
            for (let cut = row.indexOf(bottom[0]) + 1; cut <= end; cut++) {
                const room = gap(row[cut - 1], row[cut]);
                if (room <= layoutTolerance) continue;
                const fromRight = slots.get(row[cut - 1]) + slots.get(row[cut]) >= 2 * midpoint(top, slots);
                const shift = new Map(row.map((id, i) => [id, (i < cut ? room : 0) - (fromRight ? room : 0)]));
                moveBranch(level + 1, shift, { relax: true, fixedParents: fork });
            }
        }
        // Try to restore symmetry without reopening marriages or sibling
        // gaps. Keep the children fixed and carry the correction upwards.
        for (let level = bands.length - 2; level >= 0; level--) {
            for (const fork of bands[level]) {
                if (fork.bottom.length < 2) continue;
                const delta = midpoint(fork.bottom, slots) - midpoint(fork.top, slots);
                if (Math.abs(delta) <= layoutTolerance) continue;
                const shift = new Map(rows[level].map(id => [id, fork.parents.includes(id) ? delta : 0]));
                moveBranch(level, shift, { fixedParents: fork, keepGaps: familyGaps });
            }
        }
        coordinateHouseholds(layout, familyGaps);
    }

    // The local moves above can stop at a packed family in another row.
    // Move that family together, preserving every other couple and sibling
    // gap. A changed midpoint carries half of each endpoint's motion.
    function coordinateHouseholds(layout, familyGaps) {
        const { slots, forks, gap } = layout;
        const flexible = forks.filter(f => f.bottom.length === 2);
        const offset = (fork, xs) => midpoint(fork.bottom, xs) - midpoint(fork.top, xs);
        const links = new Map(Array.from(slots.keys(), id => [id, []]));
        for (const pair of familyGaps) {
            for (const id of pair) links.get(id).push(pair);
        }
        // One unit of relative motion. The same weights work for moving
        // either side alone or splitting the adjustment between them.
        function motionWeights(left, right, target, relax) {
            const weights = new Map();
            function carry(ids, weight) {
                const queue = ids.slice();
                for (const id of queue) {
                    if (weights.has(id)) continue;
                    weights.set(id, weight);
                    for (const pair of links.get(id)) {
                        if (pair !== target) queue.push(pair[0] === id ? pair[1] : pair[0]);
                    }
                }
            }
            carry(left, 1);
            carry(right, 0);
            // Spread through visible parent-child links in both directions.
            // Keep propagating through families with no room to shift.
            let size;
            do {
                size = weights.size;
                for (const fork of forks) {
                    if (fork === target || (relax && canShiftCenter(fork, slots))) continue;
                    const { top, bottom } = fork;
                    const upper = top.every(id => weights.has(id)), lower = bottom.every(id => weights.has(id));
                    if (upper && !lower) carry(bottom, midpoint(top, weights));
                    if (lower && !upper) carry(top, midpoint(bottom, weights));
                }
            } while (weights.size > size);
            return weights;
        }
        // All family gaps except the target stay fixed. Minimize its span,
        // then total asymmetry, then the width of the whole tree.
        function cost(xs, target) {
            const distance = Array.isArray(target) ? xs.get(target[1]) - xs.get(target[0]) : 0;
            const error = flexible.reduce((sum, f) => sum + Math.abs(offset(f, xs)), 0);
            return [distance, error, Math.max(...xs.values()) - Math.min(...xs.values())];
        }
        function improve(left, right, amount, target) {
            let best = slots, bestCost = cost(slots, target);
            for (const relax of [false, true]) {
                const weights = motionWeights(left, right, target, relax);
                // If everyone moves, the three choices differ only by translation.
                for (const pivot of weights.size === slots.size ? [0.5] : [0.5, 0, 1]) {
                    const shift = new Map();
                    for (const id of slots.keys()) shift.set(id, amount * ((weights.get(id) ?? pivot) - pivot));
                    const fraction = shiftFraction(layout, shift);
                    if (fraction <= layoutTolerance) continue;
                    const next = new Map();
                    for (const [id, x] of slots) next.set(id, x + fraction * shift.get(id));
                    const score = cost(next, target);
                    const i = score.findIndex((value, index) => Math.abs(value - bestCost[index]) > layoutTolerance);
                    if (i >= 0 && score[i] < bestCost[i]) {
                        best = next;
                        bestCost = score;
                    }
                }
            }
            if (best === slots) return false;
            for (const [id, x] of best) slots.set(id, x);
            return true;
        }
        // Closing one gap can free another. Bound the work on deep trees.
        for (let pass = 0; pass < 3; pass++) {
            let changed = false;
            for (const pair of familyGaps) {
                const room = gap(...pair);
                if (room > layoutTolerance && improve([pair[0]], [pair[1]], room, pair)) changed = true;
            }
            for (const fork of flexible) {
                const delta = offset(fork, slots);
                if (Math.abs(delta) > layoutTolerance && improve(fork.top, fork.children, delta, fork)) changed = true;
            }
            if (!changed) break;
        }
    }
    function fitSiblingHouseholds(layout, level, sides) {
        const { rows, gap, married } = layout;
        const row = rows[level], [leftParent, rightParent] = sides;
        const left = row.indexOf(leftParent.id), right = left + 1;
        if (row[right] !== rightParent.id) return;
        // A cut is the gap before the card at this index. Protect the two
        // inner gaps while closing marriages in the sibling households.
        const besideParents = [];
        if (leftParent.relatives.has(row[left - 1])) besideParents.push(left);
        if (rightParent.relatives.has(row[right + 1])) besideParents.push(right + 1);

        const marriages = [];
        for (let i = 1; i < row.length; i++) {
            const a = row[i - 1], b = row[i];
            if (left <= i && i <= right + 1) continue;
            const side = i < left ? leftParent : rightParent;
            if (!side.relatives.has(a) || !side.relatives.has(b)) continue;
            if (married(a, b)) marriages.push(i);
        }
        if (fit(marriages) < 1) {
            for (const cut of marriages) {
                if (marriages.length > 1) fit([cut]);
                const extra = gap(row[cut - 1], row[cut]);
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
                redistributeGaps(layout, level, close, spread, extra, keepGaps);
            }
        }

        function fit(cuts) {
            const gaps = new Map();
            for (const cut of cuts) {
                const extra = gap(row[cut - 1], row[cut]);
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
            return redistributeGaps(layout, level, close, spread, limit);
        }
    }
    function redistributeGaps(layout, level, close, spread, limit, keepGaps = []) {
        // Carry both motions through the same forks, then use the smallest
        // outward adjustment that permits the requested closure.
        extendBranchShifts(layout, level, close);
        extendBranchShifts(layout, level, spread);

        // Every clearance is linear: room + fraction * closing + widening * outward >= 0.
        const constraints = [];
        function clearance(room, a, b) {
            constraints.push([room, midpoint(b, close) - midpoint(a, close), midpoint(b, spread) - midpoint(a, spread)]);
        }
        for (const { top, bottom } of layout.forks) {
            clearance(0, top, bottom);
            clearance(0, bottom, top);
        }
        for (const [left, right] of keepGaps) clearance(0, [right], [left]);
        visitClearances(layout, 2 * limit, clearance);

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
        const { slots } = layout;
        for (const [id, delta] of close) slots.set(id, slots.get(id) + fraction * delta + widening * spread.get(id));
        return fraction;
    }
    function compactMarriages(layout, partners) {
        const { rows, slots, forks, gap } = layout;
        // Start with the spare space in each marriage, then project those
        // proposed moves onto the existing forks and each row's available room.
        const previous = new Map();
        for (const row of rows) row.slice(1).forEach((id, i) => previous.set(id, row[i]));
        const spareGaps = new Map(), married = new Set();
        for (const { from, to } of partners) {
            const [left, right] = slots.get(from) < slots.get(to) ? [from, to] : [to, from];
            if (previous.get(right) !== left) continue;
            married.add(right);
            const spare = gap(left, right);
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
                    total += Math.min(allowance, Math.max(0, largestSpare - gap(previous.get(id), id)));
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

        applyShift(layout, shift);
    }
    // Limit a proposed move by the same card, parent and connector
    // clearances used when redistributing space across several gaps.
    function applyShift(layout, shift, keepGaps, { allowWider = false } = {}) {
        const { slots } = layout;
        if (keepGaps?.some(([a, b]) => shift.get(b) - shift.get(a) > layoutTolerance)) return;
        const fraction = shiftFraction(layout, shift);
        if (fraction <= layoutTolerance) return;
        if (keepGaps && !allowWider) {
            const width = Math.max(...slots.values()) - Math.min(...slots.values());
            const moved = Array.from(slots, ([id, x]) => x + fraction * shift.get(id));
            if (Math.max(...moved) - Math.min(...moved) > width + layoutTolerance) return;
        }
        for (const [id, delta] of shift) {
            if (delta) slots.set(id, slots.get(id) + fraction * delta);
        }
    }
    function shiftFraction(layout, shift) {
        const reach = Math.max(...shift.values()) - Math.min(...shift.values());
        let fraction = 1;
        visitClearances(layout, reach, (room, a, b) => {
            const closing = midpoint(a, shift) - midpoint(b, shift);
            if (closing > layoutTolerance) fraction = Math.min(fraction, room / closing);
        });
        return fraction;
    }
    function visitClearances({ rows, gap, forks, stems, slots }, reach, visit) {
        if (reach <= layoutTolerance) return;
        for (const row of rows) {
            for (let i = 1; i < row.length; i++) {
                const left = row[i - 1], right = row[i];
                visit(Math.max(0, gap(left, right)), [left], [right]);
            }
        }
        // Keep an only child centered. For multiple children, limit each
        // endpoint independently so even a one-sided move respects the inset.
        for (const { top, bottom } of forks) {
            if (bottom.length === 1) {
                visit(0, top, bottom);
                visit(0, bottom, top);
            } else {
                const center = midpoint(top, slots);
                visit(Math.max(0, center - slots.get(bottom[0]) - childInset), [bottom[0]], top);
                visit(Math.max(0, slots.get(bottom[1]) - center - childInset), top, [bottom[1]]);
            }
        }
        // Only stems belonging to different forks can introduce a crossing.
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

    return { alignChildren, centerFamilyBranches, layoutTolerance };
}));
