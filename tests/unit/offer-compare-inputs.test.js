"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const core = require("../../tools/offer-compare/js/core.js");
const { stateWithSchedule, normalizedState, normalizedSchedule, issueCodes } = require("../helpers/offer-compare.js");

test("enforces offer count limits without silent export truncation", () => {
    assert.strictEqual(core.MAX_OFFERS, 100, "应由核心模块导出统一的 Offer 数量上限");

    var maximumOfferState = {
        version: core.VERSION,
        offers: Array.from({ length: core.MAX_OFFERS }, function (_, index) {
            return {
                id: "limit-" + index,
                company: "上限示例 " + index,
                pay: {
                    monthlySalary: 10000,
                    salaryMonths: 12
                }
            };
        })
    };
    assert.strictEqual(
        issueCodes(core.parseState(maximumOfferState).validation.errors)
            .indexOf("too_many_offers"),
        -1,
        "恰好 100 个 Offer 应通过数量上限校验"
    );

    var oversizedOfferState = structuredClone(maximumOfferState);
    oversizedOfferState.offers.push({
        id: "limit-overflow",
        company: "超限示例",
        pay: {
            monthlySalary: 10000,
            salaryMonths: 12
        }
    });
    var oversizedOfferCalculation = core.calculateAll(oversizedOfferState);
    assert.ok(
        issueCodes(oversizedOfferCalculation.validation.errors)
            .indexOf("too_many_offers") >= 0,
        "101 个 Offer 应由核心校验统一拒绝"
    );
    assert.strictEqual(
        oversizedOfferCalculation.state.offers.length,
        core.MAX_OFFERS,
        "即使调用方忽略校验，核心也不应规范化或计算超过上限的 Offer"
    );
    assert.strictEqual(
        oversizedOfferCalculation.results.length,
        core.MAX_OFFERS,
        "超限状态的计算工作量应受核心上限保护"
    );
    ["stringifyState", "createDefaultState"].forEach(function (method) {
        assert.throws(
            function () {
                core[method](oversizedOfferState);
            },
            function (error) {
                return error && error.code === "too_many_offers";
            },
            method + " 不应静默截断超过统一上限的 Offer"
        );
    });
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
    var currentVersionState = stateWithSchedule(1, [
        { week: 1, weekday: 1, start: "09:00", end: "17:00" }
    ]);
    assert.strictEqual(
        issueCodes(core.parseState(currentVersionState).validation.errors)
            .filter(function (code) {
                return code.indexOf("schema_version") >= 0 ||
                    code === "unsupported_future_version";
            }).length,
        0,
        "当前 schema 版本应通过严格版本校验"
    );

    var missingVersionState = structuredClone(currentVersionState);
    delete missingVersionState.version;
    assert.strictEqual(
        issueCodes(core.parseState(missingVersionState).validation.errors)[0],
        "missing_schema_version",
        "未标版本不应再被推断为旧 schema"
    );

    var legacyVersionState = structuredClone(currentVersionState);
    legacyVersionState.version = core.VERSION - 1;
    assert.strictEqual(
        issueCodes(core.parseState(legacyVersionState).validation.errors)[0],
        "unsupported_schema_version",
        "旧 schema 应明确拒绝，而不是自动迁移"
    );

    var invalidVersionState = structuredClone(currentVersionState);
    invalidVersionState.version = "2";
    assert.strictEqual(
        issueCodes(core.parseState(invalidVersionState).validation.errors)[0],
        "invalid_schema_version",
        "非整数 schema 版本应明确拒绝"
    );

    var futureState = structuredClone(currentVersionState);
    futureState.version = core.VERSION + 1;
    assert.deepStrictEqual(
        issueCodes(core.validateState(futureState).errors).slice(0, 1),
        ["unsupported_future_version"],
        "未来 schema 应稳定拒绝"
    );

    [
        {
            state: missingVersionState,
            code: "missing_schema_version"
        },
        {
            state: legacyVersionState,
            code: "unsupported_schema_version"
        },
        {
            state: invalidVersionState,
            code: "invalid_schema_version"
        },
        {
            state: futureState,
            code: "unsupported_future_version"
        }
    ].forEach(function (candidate) {
        ["stringifyState", "createDefaultState", "calculateAll"].forEach(function (method) {
            assert.throws(
                function () {
                    core[method](candidate.state);
                },
                function (error) {
                    return error && error.code === candidate.code;
                },
                method + " 应与 parseState 使用相同的严格版本语义"
            );
        });
    });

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
