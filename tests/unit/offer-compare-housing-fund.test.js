"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const policy = require("../../tools/offer-compare/js/housing-fund-policy.js");
const core = require("../../tools/offer-compare/js/core.js");
const { stateWithSchedule, issueCodes } = require("../helpers/offer-compare.js");

test("normalizes documented housing fund bases, caps and rounding", () => {
    var housingFundState = stateWithSchedule(1, [
        { week: 1, weekday: 1, start: "09:00", end: "17:00" }
    ]);
    housingFundState.offers[0].pay.otherAnnualCash = null;
    var emptyOtherAnnualCash = core.calculateAll(housingFundState);
    assert.deepStrictEqual(emptyOtherAnnualCash.validation.errors, []);
    assert.strictEqual(emptyOtherAnnualCash.state.offers[0].pay.otherAnnualCash, 0);
    housingFundState.settings = { year: 2026, socialInsuranceRate: 0 };
    housingFundState.offers[0].pay.monthlySalary = 25000;
    housingFundState.offers[0].housingFundRate = 0.12;
    var defaultHousingFund = core.calculateAll(housingFundState);
    assert.strictEqual(defaultHousingFund.state.offers[0].housingFundBaseMonthly, null);
    assert.strictEqual(defaultHousingFund.results[0].metrics.housingFundEquity, 72000);
    housingFundState.offers[0].housingFundBaseMonthly = 20000;
    var customHousingFund = core.calculateAll(housingFundState);
    assert.deepStrictEqual(customHousingFund.validation.errors, []);
    assert.strictEqual(customHousingFund.results[0].metrics.annualPretaxCash, 300000);
    assert.strictEqual(customHousingFund.results[0].metrics.housingFundEquity, 57600);
    assert.strictEqual(customHousingFund.results[0].tax.inputs.housingFundBaseMonthly, 20000);
    assert.strictEqual(customHousingFund.results[0].tax.inputs.employeeHousingFund, 28800);
    assert.strictEqual(
        core.parseState(JSON.parse(core.stringifyState(housingFundState)))
            .state.offers[0].housingFundBaseMonthly,
        20000,
        "自定义公积金基数应在导出和导入后保留"
    );
    housingFundState.offers[0].housingFundBaseMonthly = -100;
    assert.ok(issueCodes(core.calculateAll(housingFundState).validation.errors)
        .includes("invalid_housing_fund_base_monthly"));

    function calculateFund(city, salary, base, year) {
        var raw = stateWithSchedule(1, []);
        raw.settings = { year: year, socialInsuranceRate: 0 };
        Object.assign(raw.offers[0], { city: city, housingFundRate: 0.12, housingFundBaseMonthly: base });
        raw.offers[0].pay.monthlySalary = salary;
        return core.calculateAll(raw);
    }

    for (var [city, salary, base, year, expectedBase, source] of [
        ["北京市", 50000, undefined, 2026, 36348, "cap"],
        ["上海", 50000, null, 2026, 37731, "cap"],
        ["北京", 25000, null, 2026, 25000, "salary"],
        ["北京", 50000, 41231, 2026, 41231, "manual"],
        ["北京", 50000, 0, 2026, 0, "manual"],
        ["北京", 50000, null, 2025, 50000, "salary"],
        ["通用", 50000, null, 2026, 50000, "salary"]
    ]) {
        var calculated = calculateFund(city, salary, base, year);
        var fundInputs = calculated.results[0].tax.inputs;
        assert.deepStrictEqual(calculated.validation.errors, []);
        assert.strictEqual(fundInputs.housingFundBaseMonthly, expectedBase);
        assert.strictEqual(fundInputs.housingFundBaseSource, source);
    }
    var cappedFund = calculateFund("北京", 50000, null, 2026).results[0];
    var expectedCityCaps = {
        北京: 36348, 上海: 37731, 广州: 41697, 深圳: 48471, 成都: 32969, 杭州: 42151,
        重庆: 31393, 武汉: 36072.25, 苏州: 40600, 西安: 32726, 南京: 42400,
        长沙: 32744, 郑州: 28849, 天津: 28917, 合肥: 31564, 青岛: 34342.75,
        东莞: 27700, 宁波: 38907, 佛山: 31395
    };
    assert.deepStrictEqual(core.housingFundCities(2026).sort(), Object.keys(expectedCityCaps).sort());
    assert.deepStrictEqual(core.housingFundCities(2027), []);
    Object.entries(expectedCityCaps).forEach(function ([city, cap]) {
        var inputs = calculateFund(city + "市", 60000, null, 2026).results[0].tax.inputs;
        assert.strictEqual(inputs.housingFundBaseMonthly, cap, city);
        assert.strictEqual(inputs.housingFundBaseSource, "cap", city);
        assert.strictEqual(inputs.housingFundRule.year, 2026, city);
    });
    var wuhanFund = calculateFund("武汉", 60000, 36072.25, 2026);
    assert.deepStrictEqual(wuhanFund.validation.errors, []);
    assert.strictEqual(wuhanFund.results[0].tax.inputs.housingFundBaseSource, "manual");
    assert.strictEqual(wuhanFund.results[0].tax.inputs.housingFundMonthlyContribution, 4328.67);
    assert.strictEqual(wuhanFund.results[0].tax.inputs.housingFundRule.startMonth, 1);
    assert.strictEqual(calculateFund("成都", 60000, null, 2026).results[0].tax.inputs.housingFundMonthlyContribution, 3957);
    assert.strictEqual(calculateFund("宁波", 60000, null, 2026).results[0].tax.inputs.housingFundRule.provisional, true);
    assert.strictEqual(cappedFund.tax.inputs.employeeHousingFund, 4362 * 12);
    assert.strictEqual(cappedFund.metrics.housingFundEquity, 4362 * 24);
    assert.deepStrictEqual(cappedFund.metrics, calculateFund("北京", 50000, 36348, 2026).results[0].metrics);
});

test("the documented 2026 city caps match the application presets", () => {
    const readme = fs.readFileSync(require.resolve("../../tools/offer-compare/data/README.md"), "utf8");
    const rows = [...readme.matchAll(/^\| ([^|]+?) \| 2026[^|]+\| ([\d,.]+) 元/gm)];
    const rules = policy.rulesForYear(2026);
    assert.equal(rows.length, rules.length);
    assert.deepEqual(
        Object.fromEntries(rows.map(([, city, cap]) => [city, Number(cap.replaceAll(",", ""))])),
        Object.fromEntries(rules.map(({ city, cap }) => [city, cap]))
    );
});
