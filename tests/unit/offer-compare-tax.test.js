"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const core = require("../../tools/offer-compare/js/core.js");
const taxPolicy = require("../../tools/offer-compare/js/tax-policy.js");
const { stateWithSchedule, issueCodes } = require("../helpers/offer-compare.js");

function taxModeState(mode, year, monthlySalary, salaryMonths) {
    var candidate = stateWithSchedule(1, [
        { week: 1, weekday: 1, start: "09:00", end: "17:00" }
    ]);

    candidate.settings = {
        year: year,
        basicDeduction: 0,
        specialAdditionalDeduction: 0,
        otherDeductions: 0,
        otherComprehensiveIncome: 0,
        socialInsuranceRate: 0,
        bonusTaxMode: "auto"
    };
    candidate.offers[0].city = "Test";
    candidate.offers[0].department = "Tax";
    candidate.offers[0].socialInsuranceRate = 0;
    candidate.offers[0].housingFundRate = 0;
    candidate.offers[0].pay.monthlySalary = monthlySalary;
    candidate.offers[0].pay.salaryMonths = salaryMonths;
    candidate.offers[0].pay.bonusTaxMode = mode;
    return candidate;
}

test("excludes unrelated baseline income when attributing taxes", () => {
    var externalIncomeState = stateWithSchedule(1, [
        { week: 1, weekday: 1, start: "09:00", end: "17:00" }
    ]);
    externalIncomeState.settings = { otherComprehensiveIncome: 1000000 };
    var externalIncomeCalculation = core.calculateAll(externalIncomeState);
    var externalIncomeResult = externalIncomeCalculation.results[0];
    assert.strictEqual(
        externalIncomeResult.metrics.annualIncomeTax,
        externalIncomeResult.tax.selectedScenario.totalTax -
            externalIncomeCalculation.taxBaseline.totalTax,
        "Offer 个税应只扣除相对其他收入基线新增的税额"
    );
    assert.ok(
        externalIncomeResult.metrics.annualTakeHomeCash > 0,
        "其他综合所得不应让正常 Offer 的到手现金错误变成负数"
    );
});

test("uses the correct comprehensive and bonus brackets at boundaries", () => {
    var comprehensiveBoundary = core.calculateAll(
        taxModeState("merged", 2026, 3000, 12)
    ).results[0];
    var comprehensiveAboveBoundary = core.calculateAll(
        taxModeState("merged", 2026, 3000.001, 12)
    ).results[0];
    assert.strictEqual(
        comprehensiveBoundary.tax.selectedScenario.taxableComprehensiveIncome,
        36000,
        "the comprehensive tax boundary fixture should be exact"
    );
    assert.strictEqual(
        comprehensiveBoundary.tax.selectedScenario.comprehensiveRate,
        0.03,
        "36000 yuan of annual taxable income should remain in the first bracket"
    );
    assert.strictEqual(
        comprehensiveAboveBoundary.tax.selectedScenario.comprehensiveRate,
        0.1,
        "taxable income immediately above 36000 yuan should use the second bracket"
    );

    var bonusBoundary = core.calculateAll(
        taxModeState("separate", 2026, 3000, 24)
    ).results[0];
    var bonusAboveBoundary = core.calculateAll(
        taxModeState("separate", 2026, 3000.001, 24)
    ).results[0];
    assert.strictEqual(
        bonusBoundary.tax.selectedScenario.bonusMonthlyEquivalent,
        3000,
        "the annual-bonus boundary fixture should be exact after dividing by 12"
    );
    assert.strictEqual(
        bonusBoundary.tax.selectedScenario.bonusRate,
        0.03,
        "a 3000 yuan monthly-equivalent bonus should remain in the first bracket"
    );
    assert.strictEqual(
        bonusAboveBoundary.tax.selectedScenario.bonusRate,
        0.1,
        "a monthly-equivalent bonus immediately above 3000 yuan should use the second bracket"
    );
});

test("chooses between available bonus tax modes", () => {
    var automaticBonusCalculation = core.calculateAll(
        taxModeState("auto", 2026, 10000, 13)
    );
    var automaticBonusResult = automaticBonusCalculation.results[0];
    var mergedBonusResult = core.calculateAll(
        taxModeState("merged", 2026, 10000, 13)
    ).results[0];
    var separateBonusResult = core.calculateAll(
        taxModeState("separate", 2026, 10000, 13)
    ).results[0];
    assert.strictEqual(
        automaticBonusResult.tax.selectedMode,
        "separate",
        "automatic bonus taxation should choose the lower available scenario"
    );
    assert.strictEqual(
        mergedBonusResult.tax.selectedMode,
        "merged",
        "an explicit merged mode should be retained"
    );
    assert.strictEqual(
        separateBonusResult.tax.selectedMode,
        "separate",
        "an explicit separate mode should be retained while the policy is available"
    );
    assert.strictEqual(
        automaticBonusResult.tax.selectedScenario.totalTax,
        9780,
        "所选场景应保留自动模式采用的较低税额"
    );
    assert.strictEqual(
        automaticBonusCalculation.taxPolicy.verified,
        true,
        "计算结果应包含已验证的政策元数据"
    );
    assert.strictEqual(
        Object.prototype.hasOwnProperty.call(
            automaticBonusCalculation.taxPolicy.comprehensive,
            "brackets"
        ),
        false,
        "per-offer policy metadata should not duplicate tax bracket tables"
    );
    assert.strictEqual(
        Object.prototype.hasOwnProperty.call(automaticBonusResult.tax, "policy"),
        false,
        "全局税务政策不应复制到每个 Offer"
    );
    assert.strictEqual(
        automaticBonusResult.tax.inputs.regularIncome,
        120000,
        "tax inputs should expose the regular-income operand used by the scenarios"
    );
    [
        "baseline",
        "merged",
        "separate",
        "trace",
        "policyYear",
        "selectedTax",
        "selectedTotalTax",
        "difference",
        "savingsFromSelected"
    ].forEach(function (field) {
        assert.strictEqual(
            Object.prototype.hasOwnProperty.call(automaticBonusResult.tax, field),
            false,
            "税务结果不应保留无消费者或可推导字段：" + field
        );
    });
    assert.strictEqual(
        automaticBonusResult.tax.selectedScenario.totalTax -
            automaticBonusCalculation.taxBaseline.totalTax,
        automaticBonusResult.metrics.annualIncomeTax,
        "现有税务字段应能直接核对 Offer 增量税"
    );
    assert.strictEqual(
        automaticBonusResult.tax.comparison.mergedIncrementalTax,
        10480,
        "comparison data should expose the merged Offer tax"
    );
    assert.strictEqual(
        automaticBonusResult.tax.comparison.separateIncrementalTax,
        9780,
        "comparison data should expose the separate Offer tax"
    );
    assert.strictEqual(
        automaticBonusResult.tax.comparison.absoluteDifference,
        700,
        "comparison data should expose the absolute scenario difference"
    );
});

test("handles unavailable bonus policies and invalid years", () => {
    var expiredBonusCalculation = core.calculateAll(
        taxModeState("separate", 2028, 10000, 13)
    );
    var expiredBonusResult = expiredBonusCalculation.results[0];
    var expiredWarningCodes = issueCodes(expiredBonusCalculation.validation.warnings);
    assert.strictEqual(
        expiredBonusCalculation.taxPolicy.appliedYear,
        2027,
        "an unverified future year should use the nearest verified policy metadata"
    );
    assert.strictEqual(
        expiredBonusCalculation.taxPolicy.estimated,
        true,
        "an unverified future year should be marked as an estimate"
    );
    assert.strictEqual(
        expiredBonusResult.tax.separateAvailable,
        false,
        "the separate bonus scenario should be unavailable after 2027"
    );
    assert.strictEqual(
        expiredBonusResult.tax.selectedMode,
        "merged",
        "an expired separate-mode request should fall back to merged taxation"
    );
    assert.strictEqual(
        expiredBonusResult.tax.requestedMode,
        "separate",
        "结果应保留无法执行的原始手动请求"
    );
    assert.strictEqual(
        expiredBonusResult.tax.selectedMode,
        "merged",
        "不可用的手动请求应回退到实际可用方案"
    );
    assert.strictEqual(
        expiredBonusResult.tax.comparison.lowerMode,
        null,
        "a single available scenario should not claim to be the lower of two modes"
    );
    assert.ok(
        expiredWarningCodes.indexOf("tax_policy_year_unverified") >= 0,
        "calculation validation should warn when the tax year is outside the verified range"
    );
    assert.ok(
        expiredWarningCodes.indexOf("separate_bonus_expired") >= 0,
        "calculation validation should separately warn that bonus taxation has expired"
    );
    assert.strictEqual(
        issueCodes(core.calculateAll(
            taxModeState("auto", 2027, 10000, 13)
        ).validation.warnings).indexOf("tax_policy_year_unverified"),
        -1,
        "the last verified year should not produce an unverified-policy warning"
    );

    var unavailableAutoResult = core.calculateAll(
        taxModeState("auto", 2028, 10000, 13)
    ).results[0];
    var unavailableMergedResult = core.calculateAll(
        taxModeState("merged", 2028, 10000, 13)
    ).results[0];
    assert.strictEqual(
        unavailableAutoResult.tax.requestedMode,
        "auto",
        "自动模式直接由顶层 requestedMode 表达"
    );
    assert.strictEqual(
        unavailableMergedResult.tax.selectedMode,
        unavailableMergedResult.tax.requestedMode,
        "显式且可用的方案应直接反映在 requestedMode 与 selectedMode 中"
    );

    var beforePolicyCalculation = core.calculateAll(
        taxModeState("separate", 2018, 10000, 13)
    );
    assert.strictEqual(
        beforePolicyCalculation.results[0].tax.selectedMode,
        "merged",
        "a year before the policy range should fall back to merged taxation"
    );
    assert.ok(
        issueCodes(beforePolicyCalculation.validation.warnings).indexOf(
            "separate_bonus_not_effective"
        ) >= 0,
        "a year before the policy range should carry a specific warning"
    );
    assert.strictEqual(
        core.calculateAll(taxModeState("separate", 2019, 10000, 13))
            .results[0].tax.selectedMode,
        "separate",
        "the first effective policy year should permit separate taxation"
    );

    ["bad-year", 2026.5, 1969, 2101].forEach(function (invalidYear) {
        var invalidYearState = taxModeState("auto", invalidYear, 10000, 13);
        var invalidYearErrors = issueCodes(
            core.calculateAll(invalidYearState).validation.errors
        );

        assert.ok(
            invalidYearErrors.indexOf("invalid_tax_year") >= 0,
            "invalid raw tax years should not be hidden by normalization"
        );
    });
});
