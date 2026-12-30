"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const core = require("../../tools/offer-compare/js/core.js");
const { stateWithSchedule, normalizedState, normalizedSchedule, issueCodes } = require("../helpers/offer-compare.js");

test("enforces offer count limits without silent export truncation", () => {
    assert.strictEqual(core.MAX_OFFERS, 100, "应由核心模块导出统一的 Offer 数量上限");

    const offer = stateWithSchedule(1, []).offers[0];
    const offers = Array.from({ length: core.MAX_OFFERS }, (_, i) => ({ ...offer, id: "limit-" + i }));
    const state = { version: core.VERSION, offers };
    assert.deepEqual(core.parseState(state).validation.errors, []);

    offers.push(offer);
    const result = core.calculateAll(state);
    assert.ok(issueCodes(result.validation.errors).includes("too_many_offers"));
    assert.equal(result.state.offers.length, core.MAX_OFFERS);
    assert.equal(result.results.length, core.MAX_OFFERS);
    for (const method of ["stringifyState", "createDefaultState"]) {
        assert.throws(() => core[method](state), { code: "too_many_offers" });
    }
});

test("reports invalid raw numbers, fractional steps and rates before normalization", () => {
    var rawNumericConstraintState = stateWithSchedule(1, [
        { week: 1, weekday: 1, start: "09:00", end: "17:00" }
    ]);
    rawNumericConstraintState.settings = {
        year: 2026,
        socialInsuranceRate: 1.01,
        specialAdditionalDeduction: -100
    };
    rawNumericConstraintState.offers[0].pay.salaryMonths = 11.9;
    rawNumericConstraintState.offers[0].housingFundRate = 1.01;
    rawNumericConstraintState.offers[0].overtime = {
        shiftsPerYear: 1.5,
        start: "09:00",
        end: "18:00",
        paidHours: 8,
        payMultiplier: 0
    };
    var rawNumericConstraintCodes = issueCodes(
        core.calculateAll(rawNumericConstraintState).validation.errors
    );
    [
        "invalid_social_insurance_rate",
        "invalid_special_additional_deduction",
        "invalid_salary_months",
        "invalid_housing_fund_rate",
        "invalid_overtime_shifts"
    ].forEach(function (code) {
        assert.ok(
            rawNumericConstraintCodes.indexOf(code) >= 0,
            "核心应保留并拒绝会被 normalization 隐藏的原始数值错误：" + code
        );
    });

    var rawStepMismatchState = stateWithSchedule(1, [
        { week: 1, weekday: 1, start: "09:00", end: "17:00" }
    ]);
    rawStepMismatchState.settings = {
        year: 2026,
        socialInsuranceRate: 0.1055
    };
    rawStepMismatchState.offers[0].pay.salaryMonths = 12.05;
    var rawStepMismatchCodes = issueCodes(
        core.calculateAll(rawStepMismatchState).validation.errors
    );
    assert.ok(
        rawStepMismatchCodes.indexOf("invalid_social_insurance_rate") >= 0,
        "核心应拒绝默认社保比例的 HTML stepMismatch"
    );
    assert.ok(
        rawStepMismatchCodes.indexOf("invalid_salary_months") >= 0,
        "核心应拒绝总薪数的 HTML stepMismatch"
    );

    var nonCanonicalRateState = stateWithSchedule(1, [
        { week: 1, weekday: 1, start: "09:00", end: "17:00" }
    ]);
    nonCanonicalRateState.settings = {
        year: 2026,
        socialInsuranceRate: "12%"
    };
    nonCanonicalRateState.offers[0].socialInsuranceRate = "0.2";
    nonCanonicalRateState.offers[0].housingFundRate = 12;
    var nonCanonicalRateCalculation = core.calculateAll(nonCanonicalRateState);
    [
        "invalid_social_insurance_rate",
        "invalid_offer_social_insurance_rate",
        "invalid_housing_fund_rate"
    ].forEach(function (code) {
        assert.ok(
            issueCodes(nonCanonicalRateCalculation.validation.errors)
                .indexOf(code) >= 0,
            "比例字段应只接受 0～1 的数值：" + code
        );
    });
    assert.strictEqual(
        nonCanonicalRateCalculation.state.offers[0].socialInsuranceRate,
        null,
        "比例字符串不应再被自动转换"
    );
    assert.strictEqual(
        nonCanonicalRateCalculation.state.offers[0].housingFundRate,
        1,
        "大于 1 的数值只做安全钳制，不应再被除以 100"
    );
});

test("preserves warnings, special IDs and empty schedules", () => {
    var rawWarningState = {
        version: core.VERSION,
        offers: [
            {
                id: "raw-warning",
                company: "Raw warning",
                department: "Platform",
                pay: {
                    monthlySalary: 10000,
                    salaryMonths: 12
                }
            }
        ]
    };
    var parsedWarningState = core.parseState(rawWarningState);
    var rawWarningCodes = issueCodes(parsedWarningState.validation.warnings);
    assert.ok(rawWarningCodes.indexOf("default_schedule") >= 0, "parseState should retain raw default warnings");
    assert.ok(rawWarningCodes.indexOf("default_housing_fund") >= 0, "parseState should retain missing-field warnings");
    assert.deepStrictEqual(
        core.calculateAll(rawWarningState).validation,
        parsedWarningState.validation,
        "calculateAll should use the same raw-aware parse and validation result"
    );

    function offerWithId(id) {
        return {
            id: id,
            company: id,
            city: "Test",
            department: "Test",
            pay: {
                monthlySalary: 10000,
                salaryMonths: 12
            },
            housingFundRate: 0,
            schedule: {
                cycleWeeks: 1,
                days: [
                    { week: 1, weekday: 1, start: "09:00", end: "17:00" }
                ]
            }
        };
    }

    var specialIdState = {
        version: core.VERSION,
        offers: [
            offerWithId("__proto__"),
            offerWithId("constructor"),
            offerWithId("toString")
        ]
    };
    assert.strictEqual(
        issueCodes(core.validateState(specialIdState).errors).indexOf("duplicate_id"),
        -1,
        "object-prototype property names should be valid unique offer ids"
    );
    specialIdState.offers.push(offerWithId("__proto__"));
    assert.ok(
        issueCodes(core.validateState(specialIdState).errors).indexOf("duplicate_id") >= 0,
        "duplicate special ids should still be detected"
    );

    var emptySchedule = normalizedSchedule(3, []);
    assert.strictEqual(emptySchedule.cycleWeeks, 3, "空排班也应保留声明周期");
    assert.deepStrictEqual(emptySchedule.days, [], "显式清空全部工作日后不应恢复标准排班");
    assert.strictEqual(
        core.calculateAll(stateWithSchedule(3, [])).results[0].work.averageWeeklyPresenceHours,
        0,
        "空排班的平均周在岗时长应为 0"
    );
});

test("checks stored schema versions and preserves version 2 fields", () => {
    const current = stateWithSchedule(1, [{ week: 1, weekday: 1, start: "09:00", end: "17:00" }]);
    assert.deepEqual(core.parseState(current).validation.errors, []);
    for (const [version, code] of [
        [undefined, "missing_schema_version"],
        [core.VERSION - 1, "unsupported_schema_version"],
        [String(core.VERSION), "invalid_schema_version"],
        [core.VERSION + 1, "unsupported_future_version"]
    ]) {
        const state = { ...current, version };
        if (version === undefined) delete state.version;
        assert.equal(core.parseState(state).validation.errors[0].code, code);
        assert.equal(core.validateState(state).errors[0].code, code);
        for (const method of ["stringifyState", "createDefaultState", "calculateAll"]) {
            assert.throws(() => core[method](state), { code });
        }
    }

    var preservedV2 = normalizedState({
        version: 2,
        settings: {
            lunchBreakHours: 1,
            weeksPerYear: 53,
            primaryHoursBasis: "net"
        },
        offers: []
    });
    assert.strictEqual(preservedV2.settings.lunchBreakHours, 2, "默认午休应固定为 2 小时");
    assert.strictEqual(preservedV2.settings.weeksPerYear, 52, "年度折算应固定为 52 周");
    assert.strictEqual(preservedV2.settings.primaryHoursBasis, "net", "合法的工时口径应保留");
    assert.strictEqual(core.createDefaultState().settings.lunchBreakHours, 2, "新状态应默认午休 2 小时");
    assert.strictEqual(
        core.createDefaultState().settings.year,
        new Date().getFullYear(),
        "新状态应默认使用系统当前年份"
    );
});

test("distinguishes inherited, overridden and zero-valued fields", () => {
    var perOfferState = stateWithSchedule(1, [
        { week: 1, weekday: 1, start: "09:00", end: "20:00" }
    ]);
    perOfferState.settings = {
        socialInsuranceRate: 0.1,
        primaryHoursBasis: "net"
    };
    perOfferState.offers[0].socialInsuranceRate = 0.2;
    perOfferState.offers[0].schedule.lunchBreakHours = 1;
    perOfferState.offers[0].schedule.dinnerBreakHours = 0.5;
    var perOfferResult = core.calculateAll(perOfferState).results[0];
    assert.strictEqual(
        perOfferResult.tax.inputs.socialInsuranceRate,
        0.2,
        "Offer 社保比例应覆盖全局默认"
    );
    assert.strictEqual(
        perOfferResult.tax.inputs.employeeSocialInsurance,
        24000,
        "个人社保应使用 Offer 覆盖比例"
    );
    assert.strictEqual(
        perOfferResult.work.averageWeeklyPresenceHours,
        11,
        "休息覆盖不应改变在岗时长"
    );
    assert.strictEqual(
        perOfferResult.work.averageWeeklyNetHours,
        9.5,
        "净工时应使用 Offer 的午休和晚休覆盖"
    );

    perOfferState.offers[0].socialInsuranceRate = 0;
    perOfferState.offers[0].schedule.lunchBreakHours = 0;
    perOfferState.offers[0].schedule.dinnerBreakHours = 0;
    var explicitZeroResult = core.calculateAll(perOfferState).results[0];
    assert.strictEqual(
        explicitZeroResult.tax.inputs.employeeSocialInsurance,
        0,
        "显式 0% 社保不应被当作继承默认"
    );
    assert.strictEqual(
        explicitZeroResult.work.averageWeeklyNetHours,
        11,
        "显式 0 小时休息不应被当作继承默认"
    );

    perOfferState.offers[0].socialInsuranceRate = null;
    perOfferState.offers[0].schedule.lunchBreakHours = null;
    perOfferState.offers[0].schedule.dinnerBreakHours = null;
    var inheritedResult = core.calculateAll(perOfferState).results[0];
    assert.strictEqual(
        inheritedResult.tax.inputs.socialInsuranceRate,
        0.1,
        "空社保比例应继承全局默认"
    );
    assert.strictEqual(
        inheritedResult.work.averageWeeklyNetHours,
        8,
        "空休息字段应继承 2 小时午休和 1 小时晚休"
    );

    var nullableInputState = stateWithSchedule(1, [
        { week: 1, weekday: 1, start: "09:00", end: "20:00" }
    ]);
    nullableInputState.offers[0].socialInsuranceRate = " ";
    nullableInputState.offers[0].schedule.lunchBreakHours = " ";
    nullableInputState.offers[0].schedule.dinnerBreakHours = "not-a-number";
    var normalizedNullableInput = normalizedState(nullableInputState).offers[0];
    assert.strictEqual(
        normalizedNullableInput.socialInsuranceRate,
        null,
        "空白社保比例应规范化为继承默认"
    );
    assert.strictEqual(
        normalizedNullableInput.schedule.lunchBreakHours,
        null,
        "空白午休时长应规范化为继承默认"
    );
    assert.strictEqual(
        normalizedNullableInput.schedule.dinnerBreakHours,
        null,
        "非法晚休时长不应静默变成显式 0"
    );
    nullableInputState.offers[0].socialInsuranceRate = "0";
    nullableInputState.offers[0].schedule.lunchBreakHours = "0";
    nullableInputState.offers[0].schedule.dinnerBreakHours = "0";
    normalizedNullableInput = normalizedState(nullableInputState).offers[0];
    assert.strictEqual(normalizedNullableInput.socialInsuranceRate, null, "比例字符串不应再兼容为数值");
    assert.strictEqual(normalizedNullableInput.schedule.lunchBreakHours, null, "字符串 0 午休不应再兼容为数值");
    assert.strictEqual(normalizedNullableInput.schedule.dinnerBreakHours, null, "字符串 0 晚休不应再兼容为数值");
    [
        "invalid_offer_social_insurance_rate",
        "invalid_lunch_break_hours",
        "invalid_dinner_break_hours"
    ].forEach(function (code) {
        assert.ok(
            issueCodes(core.calculateAll(nullableInputState).validation.errors)
                .indexOf(code) >= 0,
            "v2 数值字段应拒绝字符串格式：" + code
        );
    });
});
