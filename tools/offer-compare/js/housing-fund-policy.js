(function (root, factory) {
    "use strict";
    var api = factory();
    if (typeof module === "object" && module.exports) { module.exports = api; }
    if (root) { root.OfferCompareHousingFundPolicy = api; }
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    // The comparison annualizes the contribution year beginning in the selected year.
    // Official notices for each entry are listed in data/README.md.
    var housingFundCaps = [
        { city: "北京", year: 2026, cap: 36348, startMonth: 7, rounding: "round" },
        { city: "上海", year: 2026, cap: 37731, startMonth: 7, rounding: "round" },
        { city: "广州", year: 2026, cap: 41697, startMonth: 7, rounding: "round" },
        { city: "深圳", year: 2026, cap: 48471, startMonth: 7, rounding: "cent" },
        { city: "成都", year: 2026, cap: 32969, startMonth: 1, rounding: "ceil" },
        { city: "杭州", year: 2026, cap: 42151, startMonth: 7, rounding: "round" },
        { city: "重庆", year: 2026, cap: 31393, startMonth: 1, rounding: "cent" },
        { city: "武汉", year: 2026, cap: 36072.25, startMonth: 1, rounding: "cent" },
        { city: "苏州", year: 2026, cap: 40600, startMonth: 7, rounding: "ceil" },
        { city: "西安", year: 2026, cap: 32726, startMonth: 7, rounding: "round" },
        { city: "南京", year: 2026, cap: 42400, startMonth: 7, rounding: "round" },
        { city: "长沙", year: 2026, cap: 32744, startMonth: 7, rounding: "round" },
        { city: "郑州", year: 2026, cap: 28849, startMonth: 7, rounding: "round" },
        { city: "天津", year: 2026, cap: 28917, startMonth: 7, rounding: "round" },
        { city: "合肥", year: 2026, cap: 31564, startMonth: 1, rounding: "round" },
        { city: "青岛", year: 2026, cap: 34342.75, startMonth: 7, rounding: "round" },
        { city: "东莞", year: 2026, cap: 27700, startMonth: 7, rounding: "cent", openEnded: true },
        { city: "宁波", year: 2026, cap: 38907, startMonth: 7, rounding: "round", provisional: true },
        { city: "佛山", year: 2026, cap: 31395, startMonth: 7, rounding: "round" }
    ];

    function rulesForYear(year) {
        return housingFundCaps.filter(function (rule) { return rule.year === year; })
            .map(function (rule) { return Object.assign({}, rule); });
    }

    function monthlyContribution(base, rate, rule) {
        if (!rule) { return base * rate; }

        // Integer cents and a rate in thousandths keep rounding boundaries exact.
        var product = Math.round(base * 100) * Math.round(rate * 1000);
        if (rule.rounding === "cent") { return Math.round(product / 1000) / 100; }
        if (rule.rounding === "ceil") { return Math.ceil(product / 100000); }
        return Math.round(product / 100000);
    }

    function calculate(offer, year) {
        var city = offer.city.trim().replace(/市$/, "");
        var rule = housingFundCaps.find(function (entry) {
            return entry.city === city && entry.year === year;
        });
        var salary = offer.pay.monthlySalary;
        var base = offer.housingFundBaseMonthly;
        var source = "manual";
        if (base === null) {
            base = rule ? Math.min(salary, rule.cap) : salary;
            source = base < salary ? "cap" : "salary";
        }
        return {
            base: base,
            source: source,
            rule: rule ? Object.assign({}, rule) : null,
            monthlyContribution: monthlyContribution(base, offer.housingFundRate, rule)
        };
    }

    return { rulesForYear: rulesForYear, calculate: calculate };
}));
