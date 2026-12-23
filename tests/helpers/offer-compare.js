"use strict";

const fs = require("node:fs");
const vm = require("node:vm");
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

function loadBrowserModule(file) {
    const window = { OfferCompareDomain: require("../../tools/offer-compare/js/domain.js") };
    const source = fs.readFileSync(require.resolve("../../tools/offer-compare/js/" + file), "utf8");
    vm.runInNewContext(source, { window }, { filename: file });
    return window;
}

module.exports = { stateWithSchedule, normalizedState, normalizedSchedule, issueCodes, loadBrowserModule };
