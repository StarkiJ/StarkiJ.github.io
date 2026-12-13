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
    // Endpoints are in visual order. A single visible child still belongs
    // underneath the midpoint of the couple, regardless of its width.
    function visitParentBounds(forks, visit) {
        for (const { top, bottom } of forks) {
            if (bottom.length < 2) continue;
            visit(bottom[0], top[0]);
            visit(top.at(-1), bottom[1]);
        }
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
        // If several generations cannot all be centered, finish with just
        // the child bounds and card spacing. Neither may be traded for symmetry.
        const centerPasses = 300;
        for (let pass = 0; pass < 2 * centerPasses; pass++) {
            let error = pass < centerPasses ? centerForks(forks, slots) : 0;
            visitParentBounds(forks, (left, right) => {
                const overflow = slots.get(left) - slots.get(right);
                if (overflow <= 0) return;
                error = Math.max(error, overflow);
                const x = (slots.get(left) + slots.get(right)) / 2;
                slots.set(left, x);
                slots.set(right, x);
            });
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
        const layout = {
            rows: ordered, slots, forks, bands, stems,
            gap: (left, right) => slots.get(right) - slots.get(left) - 2,
            married: partnerships.married
        };
        if (partners.length) compactMarriages(layout, partners);
        for (const sides of householdSides) {
            fitSiblingHouseholds(layout, levels.get(sides[0].id), sides);
        }
        // Fitting marriages can leave the excess space between households.
        tightenHouseholdGaps(layout, areSiblings, partnerships.spouses);
        // Snap shared edges exactly after the tolerance-based passes. Work
        // downwards because a child can be a parent in the next generation.
        function snap(child, parent, direction) {
            const delta = direction * (slots.get(parent) - slots.get(child));
            if (delta > 0 && delta <= 2 * layoutTolerance) slots.set(child, slots.get(parent));
        }
        for (const band of bands) {
            for (const { top, bottom } of band) {
                if (bottom.length < 2) continue;
                snap(bottom[0], top[0], -1);
                snap(bottom[1], top.at(-1), 1);
            }
        }
    }
    function extendBranchShifts({ rows, bands }, level, shift, fixedParents) {
        function moveRow(row, band, upward) {
            for (const fork of band) {
                const delta = fork === fixedParents ? 0 : midpoint(upward ? fork.bottom : fork.top, shift);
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
    function tightenHouseholdGaps(layout, areSiblings, spouses) {
        const { rows, slots, forks, bands, gap, married } = layout;
        function closeGap(level, cut, leftShift, rightShift, fixedParents) {
            // Translate households together with their descendants. A couple
            // pinned by the row above may stay off-center within its children.
            const shift = new Map(rows[level].map((id, i) => [id, i < cut ? leftShift : rightShift]));
            extendBranchShifts(layout, level, shift, fixedParents);
            for (const fork of forks) {
                if (fork === fixedParents) continue;
                const { top, bottom } = fork;
                if (Math.abs(midpoint(top, shift) - midpoint(bottom, shift)) > layoutTolerance) return;
            }

            applyShift(layout, shift, true);
        }
        const origin = new Map();
        const attached = new Set(spouses.keys());
        for (const fork of forks) {
            for (const parent of fork.parents) attached.add(parent);
            if (fork.bottom.length === 2) {
                for (const child of fork.children) origin.set(child, fork);
            }
        }
        function moveCard(id, delta) {
            if (Math.abs(delta) <= layoutTolerance) return;
            const shift = new Map(Array.from(slots.keys(), member => [member, 0]));
            shift.set(id, delta);
            applyShift(layout, shift);
        }
        for (const [level, row] of rows.entries()) {
            function roomToParent(family, fromRight) {
                const side = fromRight ? 1 : 0;
                const child = family.bottom[side];
                const neighbor = row[row.indexOf(child) + (fromRight ? -1 : 1)];
                const inside = married(child, neighbor) ? neighbor : child;
                const distance = slots.get(inside) - slots.get(family.top[side]);
                return fromRight ? distance : -distance;
            }
            for (let i = 1; i < row.length; i++) {
                const a = row[i - 1], b = row[i];
                const spare = () => gap(a, b);
                if (spare() <= layoutTolerance) continue;
                if (married(a, b)) {
                    // A parent with no other links can move toward their spouse
                    // without displacing the children or another generation.
                    const shared = bands[level].find(f => f.bottom.length === 2 && f.top[0] === a && f.top[1] === b);
                    if (!shared) continue;
                    for (const id of [a, b]) {
                        if (forks.some(f => f !== shared && (f.parents.includes(id) || f.children.includes(id)))) continue;
                        if (spouses.get(id).size !== 1) continue;
                        moveCard(id, id === a ? spare() : -spare());
                        break;
                    }
                    continue;
                }
                // The two cards next to the gap can be the siblings' spouses.
                const left = married(row[i - 2], a) ? [row[i - 2], a] : [a];
                const right = married(b, row[i + 1]) ? [b, row[i + 1]] : [b];
                const family = origin.get(a) === origin.get(b) && origin.has(a) ? origin.get(a)
                    : left.map(id => origin.get(id)).find(f => f?.top.length === 2 && right.some(id => origin.get(id) === f));
                if (!family && !areSiblings?.(a, b)) continue;
                closeGap(level, i, spare() / 2, -spare() / 2);
                // Keep centering for subpixel gaps left by the fitting passes.
                if (!family || spare() <= 0.001) continue;
                // With one visible parent, moving the entire row can be
                // blocked by a different branch. An unattached outer child
                // can use the gap without disturbing anyone below.
                if (family.top.length === 1) {
                    if (a === family.bottom[0] && !attached.has(a)) moveCard(a, spare());
                    if (b === family.bottom[1] && !attached.has(b)) moveCard(b, -spare());
                    continue;
                }
                // Close from the outside first, stopping at the parent bounds
                // or the first card or connector that needs the space.
                const fromRight = slots.get(a) + slots.get(b) >= 2 * midpoint(family.top, slots);
                for (const moveRightHousehold of [fromRight, !fromRight]) {
                    const amount = Math.min(spare(), roomToParent(family, moveRightHousehold));
                    if (amount <= 0.001) continue;
                    closeGap(level, i, moveRightHousehold ? 0 : amount, moveRightHousehold ? -amount : 0, family);
                }
            }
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
    function applyShift(layout, shift, onlyTighten = false) {
        const { slots } = layout;
        const reach = Math.max(...shift.values()) - Math.min(...shift.values());
        let fraction = 1;
        visitClearances(layout, reach, (room, a, b, cardGap) => {
            const closing = midpoint(a, shift) - midpoint(b, shift);
            if (onlyTighten && cardGap && closing < -layoutTolerance) fraction = 0;
            if (closing > layoutTolerance) fraction = Math.min(fraction, room / closing);
        });
        if (fraction <= layoutTolerance) return;
        if (onlyTighten) {
            const width = Math.max(...slots.values()) - Math.min(...slots.values());
            const moved = Array.from(slots, ([id, x]) => x + fraction * shift.get(id));
            if (Math.max(...moved) - Math.min(...moved) > width + layoutTolerance) return;
        }
        for (const [id, delta] of shift) {
            if (delta) slots.set(id, slots.get(id) + fraction * delta);
        }
    }
    function visitClearances({ rows, gap, forks, stems, slots }, reach, visit) {
        if (reach <= layoutTolerance) return;
        for (const row of rows) {
            for (let i = 1; i < row.length; i++) {
                const left = row[i - 1], right = row[i];
                visit(Math.max(0, gap(left, right)), [left], [right], true);
            }
        }
        // Closing gaps can widen a marriage or move its children inward.
        visitParentBounds(forks, (left, right) => {
            visit(Math.max(0, slots.get(right) - slots.get(left)), [left], [right]);
        });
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
