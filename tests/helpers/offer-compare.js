"use strict";

const core = require("../../tools/offer-compare/js/core.js");

function stateWithSchedule(cycleWeeks, days) {
    return {
        version: core.VERSION,
        offers: [
            {
                id: "example",
                company: "示例公司",
                pay: {
                    monthlySalary: 10000,
                    salaryMonths: 12
                },
                schedule: {
                    cycleWeeks: cycleWeeks,
                    days: days
                }
            }
        ]
    };
}

function normalizedSchedule(cycleWeeks, days) {
    return normalizedState(stateWithSchedule(cycleWeeks, days))
        .offers[0].schedule;
}

function normalizedState(rawState) {
    return core.parseState(rawState).state;
}

function issueCodes(issues) {
    return issues.map(function (candidate) {
        return candidate.code;
    });
}

module.exports = { stateWithSchedule, normalizedState, normalizedSchedule, issueCodes };
