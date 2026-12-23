"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const core = require("../../tools/offer-compare/js/core.js");
const taxPolicy = require("../../tools/offer-compare/js/tax-policy.js");
const { stateWithSchedule, normalizedSchedule, issueCodes } = require("../helpers/offer-compare.js");

test("resolves schedule length, week limits and average hours", () => {
    assert.strictEqual(core.MAX_CYCLE_WEEKS, 52, "应导出 52 周的周期上限");
    var declaredLonger = normalizedSchedule(3, [
        { week: 1, weekday: 1, start: "09:00", end: "17:00" }
    ]);
    assert.strictEqual(declaredLonger.cycleWeeks, 3, "应保留较大的声明周期");

    var inferredLonger = normalizedSchedule(1, [
        { week: 9, weekday: 1, start: "09:00", end: "17:00" }
    ]);
    assert.strictEqual(inferredLonger.cycleWeeks, 9, "应从班次推断较大的周期");
    assert.strictEqual(inferredLonger.days[0].week, 9, "不应把合法的高周次压回声明周期");

    var maximum = normalizedSchedule(52, [
        { week: 52, weekday: 1, start: "09:00", end: "17:00" }
    ]);
    assert.strictEqual(maximum.cycleWeeks, 52, "应支持 52 周周期");
    assert.strictEqual(maximum.days[0].week, 52, "应保留第 52 周班次");

    var capped = normalizedSchedule(99, [
        { week: 99, weekday: 1, start: "09:00", end: "17:00" }
    ]);
    assert.strictEqual(capped.cycleWeeks, 52, "超长声明周期应限制为 52 周");
    assert.strictEqual(capped.days[0].week, 52, "超长班次周次应限制为第 52 周");

    var calculated = core.calculateAll(stateWithSchedule(3, [
        { week: 3, weekday: 1, start: "09:00", end: "17:00" }
    ]));
    assert.strictEqual(
        calculated.results[0].work.averageWeeklyPresenceHours,
        8 / 3,
        "周期总工时应除以声明的周期周数"
    );
});

test("calculates comparable hourly metrics and resolves policy once per batch", () => {
    var batchState = stateWithSchedule(1, [
        { week: 1, weekday: 1, start: "09:00", end: "17:00" }
    ]);
    var combinedHourlyState = stateWithSchedule(2, [
        { week: 1, weekday: 1, start: "09:00", end: "17:00" },
        { week: 2, weekday: 1, start: "09:00", end: "19:00" }
    ]);
    combinedHourlyState.settings = { year: 2026, dinnerThreshold: "18:00" };
    combinedHourlyState.offers[0].housingFundRate = 0.05;
    combinedHourlyState.offers[0].overtime = {
        shiftsPerYear: 12, start: "09:00", end: "17:00", payMultiplier: 0
    };
    [
        { basis: "presence", annualHours: 564 },
        { basis: "net", annualHours: 410 }
    ].forEach(function (scenario) {
        combinedHourlyState.settings.primaryHoursBasis = scenario.basis;
        var metrics = core.calculateAll(combinedHourlyState).results[0].metrics;
        assert.strictEqual(
            metrics.combinedHourly,
            (metrics.annualTakeHomeCash + 12000) / scenario.annualHours,
            "综合时薪应包含个人和单位公积金，并按周期排班、额外班次及所选工时口径计算"
        );
    });
    combinedHourlyState.offers[0].housingFundRate = 0;
    var noHousingFundMetrics = core.calculateAll(combinedHourlyState).results[0].metrics;
    assert.strictEqual(
        noHousingFundMetrics.combinedHourly,
        noHousingFundMetrics.afterTaxHourly,
        "不缴公积金时，综合时薪应等于税后时薪"
    );
    combinedHourlyState.offers[0].schedule.days = [];
    combinedHourlyState.offers[0].overtime.shiftsPerYear = 0;
    ["presence", "net"].forEach(function (basis) {
        combinedHourlyState.settings.primaryHoursBasis = basis;
        assert.strictEqual(
            core.calculateAll(combinedHourlyState).results[0].metrics.combinedHourly,
            0,
            "零工时应沿用现有时薪的零值处理，避免 Infinity 或 NaN"
        );
    });
    batchState.offers = ["a", "b", "c"].map(function (id) {
        var offer = structuredClone(batchState.offers[0]);
        offer.id = id;
        return offer;
    });
    var originalPolicyResolve = taxPolicy.resolve;
    var policyResolveCount = 0;
    var batchCalculation;
    taxPolicy.resolve = function () {
        policyResolveCount += 1;
        return originalPolicyResolve.apply(taxPolicy, arguments);
    };
    try {
        batchCalculation = core.calculateAll(batchState);
    } finally {
        taxPolicy.resolve = originalPolicyResolve;
    }
    assert.strictEqual(
        policyResolveCount,
        1,
        "一次批量计算应只解析一次税收政策"
    );
    [
        "id",
        "company",
        "department",
        "city",
        "name",
        "offer",
        "settings",
        "payBreakdown",
        "assumptions",
        "defaultAssumptionCount",
        "contributions",
        "annualPretaxCash",
        "annualTakeHomeCash",
        "averageWeeklyPresenceHours",
        "averageWeeklyNetHours",
        "pretaxHourly",
        "afterTaxHourly"
    ].forEach(function (field) {
        assert.strictEqual(
            Object.prototype.hasOwnProperty.call(
                batchCalculation.results[0],
                field
            ),
            false,
            "单 Offer 结果不应保留重复镜像字段：" + field
        );
    });
    ["summary", "defaultAssumptionCount"].forEach(function (field) {
        assert.strictEqual(
            Object.prototype.hasOwnProperty.call(batchCalculation, field),
            false,
            "批量结果不应保留重复聚合字段：" + field
        );
    });
    [
        "annualBaseSalary",
        "annualBonus",
        "annualOvertimePay",
        "annualOtherCash",
        "employeeSocialInsurance",
        "employeeHousingFund",
        "employerHousingFund",
        "monthlyEquivalentTakeHome",
        "averageWeeklyPresenceHours",
        "averageWeeklyNetHours",
        "annualPresenceHours",
        "annualNetHours",
        "pretaxHourlyPresence",
        "afterTaxHourlyPresence",
        "pretaxHourlyNet",
        "afterTaxHourlyNet"
    ].forEach(function (field) {
        assert.strictEqual(
            Object.prototype.hasOwnProperty.call(
                batchCalculation.results[0].metrics,
                field
            ),
            false,
            "metrics 不应镜像 work 或保留无人消费的小时指标：" + field
        );
    });
    [
        "cycleWeeks",
        "regularDaysPerCycle",
        "averageRegularDaysPerWeek",
        "annualScheduledDays",
        "cyclePresenceHours",
        "cycleNetHours",
        "annualRegularPresenceHours",
        "annualRegularNetHours",
        "annualOvertimePresenceHours",
        "annualOvertimeNetHours",
        "annualPresenceHours",
        "annualNetHours",
        "overtimeShiftPresenceHours",
        "overtimeShiftNetHours",
        "lunchBreakHours",
        "dinnerBreakHours",
        "dinnerThreshold"
    ].forEach(function (field) {
        assert.strictEqual(
            Object.prototype.hasOwnProperty.call(
                batchCalculation.results[0].work,
                field
            ),
            false,
            "work 只应保留页面实际使用的周均工时：" + field
        );
    });
    assert.strictEqual(
        Object.prototype.hasOwnProperty.call(core, "calculateOffer"),
        false,
        "无消费者的单 Offer 重复预处理入口不应继续暴露"
    );
});

test("handles invalid, overnight and overtime shifts", () => {
    var badRawTimeState = stateWithSchedule(1, [
        { week: 1, weekday: 1, start: "bad-time", end: "17:00" }
    ]);
    var badRawTimeCalculation = core.calculateAll(badRawTimeState);
    assert.strictEqual(
        badRawTimeCalculation.state.offers[0].schedule.days[0].start,
        "09:00",
        "normalization should retain its documented fallback for invalid times"
    );
    assert.ok(
        issueCodes(badRawTimeCalculation.validation.errors).indexOf("invalid_shift") >= 0,
        "calculateAll should validate the raw time before its normalized fallback hides the error"
    );

    var sameTimeCalculation = core.calculateAll(stateWithSchedule(1, [
        { week: 1, weekday: 1, start: "09:00", end: "09:00" }
    ]));
    assert.ok(
        issueCodes(sameTimeCalculation.validation.errors).indexOf("invalid_shift") >= 0,
        "equal shift start and end times should be invalid instead of meaning 24 hours"
    );
    assert.strictEqual(
        sameTimeCalculation.results[0].work.averageWeeklyPresenceHours,
        0,
        "equal shift times should never add 24 hours to the calculation"
    );

    var overnightCalculation = core.calculateAll(stateWithSchedule(1, [
        { week: 1, weekday: 1, start: "22:00", end: "06:00" }
    ]));
    assert.strictEqual(
        issueCodes(overnightCalculation.validation.errors).indexOf("invalid_shift"),
        -1,
        "an end time earlier than the start time should remain a valid overnight shift"
    );
    assert.strictEqual(
        overnightCalculation.results[0].work.averageWeeklyPresenceHours,
        8,
        "overnight shift duration should cross midnight"
    );

    assert.strictEqual(
        overnightCalculation.results[0].work.averageWeeklyNetHours, 5,
        "22:00–06:00 should deduct both breaks from the eight-hour shift"
    );

    for (const [end, netHours] of [["19:00", 8], ["19:15", 7.25], ["00:00", 12]]) {
        const shift = stateWithSchedule(1, [{ week: 1, weekday: 1, start: "09:00", end }]);
        assert.strictEqual(core.calculateAll(shift).results[0].work.averageWeeklyNetHours, netHours,
            "09:00–" + end + " should deduct dinner only after the cutoff");
    }

    var badOvertimeState = stateWithSchedule(1, [
        { week: 1, weekday: 1, start: "09:00", end: "17:00" }
    ]);
    badOvertimeState.offers[0].overtime = {
        shiftsPerYear: 1,
        start: "not-a-time",
        end: "06:00",
        paidHours: 8,
        payMultiplier: 1
    };
    assert.ok(
        issueCodes(core.calculateAll(badOvertimeState).validation.errors)
            .indexOf("invalid_overtime_shift") >= 0,
        "active extra shifts should validate their raw start and end times"
    );

    badOvertimeState.offers[0].overtime.start = "22:00";
    badOvertimeState.offers[0].overtime.end = "22:00";
    assert.ok(
        issueCodes(core.calculateAll(badOvertimeState).validation.errors)
            .indexOf("invalid_overtime_shift") >= 0,
        "equal extra-shift start and end times should be invalid"
    );

    badOvertimeState.offers[0].overtime.end = "06:00";
    var overnightOvertime = core.calculateAll(badOvertimeState);
    assert.strictEqual(
        issueCodes(overnightOvertime.validation.errors).indexOf("invalid_overtime_shift"),
        -1,
        "overnight extra shifts should remain valid"
    );
    assert.strictEqual(overnightOvertime.results[0].work.averageWeeklyNetHours, (6 * 52 + 5) / 52,
        "one overnight extra shift should add five net hours to the year");
});

test("keeps default assumptions stable across offers and reflects global settings", () => {
    var expectedDefaultAssumptionKeys = [
        "resident-full-year",
        "basic-deduction",
        "global-tax-inputs",
        "bonus-tax-default",
        "salary-defaults",
        "unlisted-benefits",
        "overtime-defaults",
        "social-insurance-default",
        "housing-fund-default",
        "schedule-and-year-defaults",
        "break-defaults"
    ];
    var emptyOfferAssumptions = core.calculateAll({
        version: core.VERSION,
        offers: []
    });
    assert.deepStrictEqual(
        emptyOfferAssumptions.assumptions.map(function (assumption) {
            return assumption.key;
        }),
        expectedDefaultAssumptionKeys,
        "全局默认假设应按固定类别顺序返回 11 项"
    );
    assert.strictEqual(
        emptyOfferAssumptions.assumptions.length,
        expectedDefaultAssumptionKeys.length,
        "没有 Offer 时仍应返回完整的全局默认假设数量"
    );

    var assumptionInvariantState = stateWithSchedule(1, [
        { week: 1, weekday: 1, start: "09:00", end: "20:00" }
    ]);
    var assumptionVariantA = assumptionInvariantState.offers[0];
    var assumptionVariantB = structuredClone(assumptionVariantA);
    assumptionVariantA.id = "assumption-a";
    assumptionVariantA.city = "A市";
    assumptionVariantA.socialInsuranceRate = 0.2;
    assumptionVariantA.pay.bonusTaxMode = "merged";
    assumptionVariantA.schedule.lunchBreakHours = 1;
    assumptionVariantA.schedule.dinnerBreakHours = 0.5;
    assumptionVariantA.overtime = {
        shiftsPerYear: 0,
        start: "09:00",
        end: "18:00",
        paidHours: 8,
        payMultiplier: 0,
        payBaseMonthly: null
    };
    assumptionVariantB.id = "assumption-b";
    assumptionVariantB.city = "B市";
    assumptionVariantB.socialInsuranceRate = 0;
    assumptionVariantB.pay.bonusTaxMode = "separate";
    assumptionVariantB.schedule.lunchBreakHours = 0;
    assumptionVariantB.schedule.dinnerBreakHours = 0;
    assumptionVariantB.overtime = {
        shiftsPerYear: 12,
        start: "09:00",
        end: "21:00",
        paidHours: 8,
        payMultiplier: 2,
        payBaseMonthly: 8000
    };
    assumptionInvariantState.offers = [assumptionVariantA, assumptionVariantB];
    var forwardAssumptions = core.calculateAll(assumptionInvariantState);
    var reversedAssumptionState = structuredClone(assumptionInvariantState);
    reversedAssumptionState.offers.reverse();
    var reversedAssumptions = core.calculateAll(reversedAssumptionState);
    assert.deepStrictEqual(
        forwardAssumptions.assumptions,
        emptyOfferAssumptions.assumptions,
        "Offer 的城市、社保、休息、奖金和加班差异不应进入全局默认假设"
    );
    assert.deepStrictEqual(
        reversedAssumptions.assumptions,
        emptyOfferAssumptions.assumptions,
        "调整 Offer 顺序不应改变全局默认假设"
    );
    assert.strictEqual(
        forwardAssumptions.assumptions.length,
        expectedDefaultAssumptionKeys.length,
        "不同 Offer 不应改变全局默认假设数量"
    );
    assert.strictEqual(
        reversedAssumptions.assumptions.length,
        expectedDefaultAssumptionKeys.length,
        "调整 Offer 顺序不应改变全局默认假设数量"
    );

    var customizedAssumptions = core.calculateAll({
        version: core.VERSION,
        settings: {
            year: 2030,
            basicDeduction: 72000,
            specialAdditionalDeduction: 18000,
            otherDeductions: 2400,
            otherComprehensiveIncome: 3600,
            socialInsuranceRate: 0.123,
            socialInsuranceMonths: 11,
            housingFundMonths: 10,
            dinnerBreakHours: 0.75,
            dinnerThreshold: "18:30",
            standardWorkDaysPerMonth: 20.83,
            standardPaidHoursPerDay: 7.5,
            bonusTaxMode: "merged"
        },
        offers: []
    });
    function defaultAssumptionValue(calculation, key) {
        var assumption = calculation.assumptions.find(function (candidate) {
            return candidate.key === key;
        });

        assert.ok(assumption, "应存在全局默认假设 " + key);
        return assumption.value;
    }
    assert.match(
        defaultAssumptionValue(customizedAssumptions, "basic-deduction"),
        /2030 年税务口径；基本减除费用每年 72000 元/,
        "税务年份和基本减除变化应反映到默认假设"
    );
    assert.match(
        defaultAssumptionValue(customizedAssumptions, "global-tax-inputs"),
        /专项附加扣除 18000 元；其他依法扣除 2400 元；其他综合所得 3600 元/,
        "全局收入与扣除变化应反映到默认假设"
    );
    assert.match(
        defaultAssumptionValue(customizedAssumptions, "bonus-tax-default"),
        /Offer 未指定时并入综合所得计税/,
        "全局奖金计税方式应反映到默认假设"
    );
    assert.match(
        defaultAssumptionValue(customizedAssumptions, "overtime-defaults"),
        /每月 20\.83 个计薪日、每天 7\.5 个计薪小时/,
        "全局加班折算参数应反映到默认假设"
    );
    assert.match(
        defaultAssumptionValue(customizedAssumptions, "social-insurance-default"),
        /12\.3% 缴纳 11 个月/,
        "全局社保比例和缴纳月数应反映到默认假设"
    );
    assert.match(
        defaultAssumptionValue(customizedAssumptions, "housing-fund-default"),
        /缴纳 10 个月/,
        "全局公积金缴纳月数应反映到默认假设"
    );
    assert.match(
        defaultAssumptionValue(customizedAssumptions, "break-defaults"),
        /午休 2 小时；晚于 18:30 下班再扣除晚休 0\.75 小时/,
        "全局休息规则变化应反映到默认假设"
    );
    assert.deepStrictEqual(
        customizedAssumptions.assumptions.map(function (assumption) {
            return assumption.key;
        }),
        expectedDefaultAssumptionKeys,
        "修改全局设置不应改变默认假设的固定顺序"
    );
});
