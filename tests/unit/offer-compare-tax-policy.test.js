"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
var policy = require("../../tools/offer-compare/js/tax-policy.js");

function assertBracketBoundaries(rule, label) {
    rule.brackets.slice(0, -1).forEach(function (bracket, index) {
        var atBoundary = policy.bracketFor(bracket.limit, rule.brackets);
        var aboveBoundary = policy.bracketFor(bracket.limit + 0.01, rule.brackets);

        assert.strictEqual(
            atBoundary.rate,
            bracket.rate,
            label + " should include the upper boundary in its current bracket"
        );
        assert.strictEqual(
            atBoundary.quickDeduction,
            bracket.quickDeduction,
            label + " should use the current quick deduction at the boundary"
        );
        assert.strictEqual(
            aboveBoundary.rate,
            rule.brackets[index + 1].rate,
            label + " should move to the next bracket immediately above the boundary"
        );
        assert.strictEqual(
            aboveBoundary.quickDeduction,
            rule.brackets[index + 1].quickDeduction,
            label + " should move to the next quick deduction above the boundary"
        );
    });
}

test("resolves verified years and applicable policies", () => {
    const rules = policy.resolve(2026);
    assert.equal(rules.version, 1);
    assert.deepEqual(rules.verificationRange, { from: 2020, through: 2027 });
    assert.deepEqual(rules.annualBonusSeparate.effectiveRange, { from: 2019, through: 2027 });

    const { from, through } = rules.verificationRange;
    for (const year of [from, through]) {
        const rule = policy.resolve(year);
        assert.equal(rule.verified, true);
        assert.equal(rule.appliedYear, year);
        assert.deepEqual(rule.warnings, []);
    }
    for (const [year, nearest] of [[from - 1, from], [through + 1, through]]) {
        const rule = policy.resolve(year);
        assert.equal(rule.verified, false);
        assert.equal(rule.estimated, true);
        assert.equal(rule.appliedYear, nearest);
        assert.equal(rule.warnings[0].code, "tax_policy_year_unverified");
        assert.match(rule.warnings[0].message, new RegExp(year + ".*" + nearest));
    }

    const bonus = rules.annualBonusSeparate.effectiveRange;
    for (const year of [bonus.from - 1, bonus.from, bonus.through, bonus.through + 1]) {
        const expected = year === bonus.from || year === bonus.through;
        const actual = policy.resolve(year).annualBonusSeparate;
        assert.equal(actual.available, expected);
        assert.equal(actual.effectiveForRequestedYear, expected);
    }
});

test("keeps invalid tax years explicit", () => {
    [undefined, null, "", "not-a-year", NaN, Infinity].forEach(function (invalidYear) {
        var invalid = policy.resolve(invalidYear);

        assert.strictEqual(invalid.verified, false, "invalid years should never be verified");
        assert.strictEqual(invalid.requestedYear, null, "invalid years should remain explicit");
        assert.strictEqual(
            invalid.warnings[0].code,
            "tax_policy_year_invalid",
            "invalid years should carry a stable warning code"
        );
        assert.strictEqual(
            invalid.annualBonusSeparate.available,
            false,
            "invalid years should not enable separate annual-bonus taxation"
        );
    });
});

test("selects tax brackets at each boundary", () => {
    const verifiedFirst = policy.resolve(2020);
    assertBracketBoundaries(
        verifiedFirst.comprehensive,
        "annual comprehensive income"
    );
    assertBracketBoundaries(
        verifiedFirst.annualBonusSeparate,
        "annual bonus monthly equivalent"
    );
});

test("isolates resolved tax policies", () => {
    var mutated = policy.resolve(2026);
    mutated.comprehensive.brackets[0].rate = 1;
    assert.strictEqual(
        policy.resolve(2026).comprehensive.brackets[0].rate,
        0.03,
        "resolved policy data should not mutate module-level rules"
    );
});
