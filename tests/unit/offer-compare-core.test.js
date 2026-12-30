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

    const limit = core.MAX_CYCLE_WEEKS;
    for (const week of [limit, limit + 1]) {
        const schedule = normalizedSchedule(week, [{ week, weekday: 1, start: "09:00", end: "17:00" }]);
        assert.equal(schedule.cycleWeeks, limit);
        assert.equal(schedule.days[0].week, limit);
    }

    var calculated = core.calculateAll(stateWithSchedule(3, [
        { week: 3, weekday: 1, start: "09:00", end: "17:00" }
    ]));
    assert.strictEqual(
        calculated.results[0].work.averageWeeklyPresenceHours,
        8 / 3,
        "周期总工时应除以声明的周期周数"
    );
});

test("calculates comparable hourly metrics and resolves policy once per batch", t => {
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
    const resolve = t.mock.method(taxPolicy, "resolve");
    core.calculateAll(batchState);
    assert.equal(resolve.mock.callCount(), 1);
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
    const weeks = overnightOvertime.state.settings.weeksPerYear;
    assert.strictEqual(overnightOvertime.results[0].work.averageWeeklyNetHours, (6 * weeks + 5) / weeks,
        "one overnight extra shift should add five net hours to the year");
});

test("keeps default assumptions stable across offers and reflects global settings", () => {
    const defaults = core.calculateAll({ version: core.VERSION, offers: [] }).assumptions;
    const base = stateWithSchedule(1, [{ week: 1, weekday: 1, start: "09:00", end: "20:00" }]).offers[0];
    const first = {
        ...base, id: "a", city: "A市", socialInsuranceRate: 0.2,
        pay: { ...base.pay, bonusTaxMode: "merged" },
        schedule: { ...base.schedule, lunchBreakHours: 1, dinnerBreakHours: 0.5 }
    };
    const second = {
        ...base, id: "b", city: "B市", socialInsuranceRate: 0,
        pay: { ...base.pay, bonusTaxMode: "separate" },
        schedule: { ...base.schedule, lunchBreakHours: 0, dinnerBreakHours: 0 },
        overtime: { shiftsPerYear: 12, start: "09:00", end: "21:00", paidHours: 8, payMultiplier: 2, payBaseMonthly: 8000 }
    };
    for (const offers of [[first, second], [second, first]]) {
        assert.deepEqual(core.calculateAll({ version: core.VERSION, offers }).assumptions, defaults);
    }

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
    const values = Object.fromEntries(customizedAssumptions.assumptions.map(item => [item.key, item.value]));
    assert.deepEqual(Object.keys(values), defaults.map(item => item.key));
    assert.match(values["basic-deduction"], /2030.*72000/);
    assert.match(values["global-tax-inputs"], /18000.*2400.*3600/);
    assert.match(values["bonus-tax-default"], /并入综合所得/);
    assert.match(values["overtime-defaults"], /20\.83.*7\.5/);
    assert.match(values["social-insurance-default"], /12\.3%.*11/);
    assert.match(values["housing-fund-default"], /10 个月/);
    assert.match(values["break-defaults"], /午休 2.*18:30.*0\.75/);
});
