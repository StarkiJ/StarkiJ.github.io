(function (root) {
    "use strict";

    function create() {
        var ui = root.OfferCompareUi;
        var summary = document.getElementById("settingsSummaryMeta");
        var assumptionSummary = document.getElementById("assumptionSummary");
        var assumptionList = document.getElementById("assumptionList");
        var presetTitle = document.getElementById("housingFundPresetsTitle");
        var presetRows = document.getElementById("housingFundPresetRows");
        var moreRows = document.getElementById("housingFundPresetMoreRows");
        var toggleMore = document.getElementById("toggleHousingFundPresets");
        var empty = document.getElementById("housingFundPresetEmpty");
        var displayedYear;
        var previewCount = 10;

        function setMoreExpanded(expanded) {
            moreRows.hidden = !expanded;
            toggleMore.setAttribute("aria-expanded", String(expanded));
            toggleMore.textContent = expanded ? "收起更多城市" : "显示其余 " + moreRows.rows.length + " 座城市";
        }

        toggleMore.addEventListener("click", function () {
            setMoreExpanded(moreRows.hidden);
        });

        function renderPresets(year) {
            if (year === displayedYear) { return; }
            var rules = root.OfferCompareHousingFundPolicy.rulesForYear(year);
            presetTitle.textContent = year + " 年度各城市公积金缴存标准";
            var rows = rules.map(function (rule) {
                var row = document.createElement("tr");
                var city = ui.createElement("th", "", rule.city);
                city.scope = "row";
                row.append(city,
                    ui.createElement("td", "", ui.numberFormatter.format(rule.cap)),
                    ui.createElement("td", "", ui.housingFundPeriod(rule)));
                return row;
            });
            presetRows.replaceChildren(...rows.slice(0, previewCount));
            moreRows.replaceChildren(...rows.slice(previewCount));
            toggleMore.hidden = rows.length <= previewCount;
            setMoreExpanded(false);
            presetRows.closest("table").hidden = rules.length === 0;
            empty.hidden = rules.length > 0;
            displayedYear = year;
        }

        function render(calculation) {
            var settings = calculation.state.settings;
            summary.textContent = settings.year + " · 默认社保 " + ui.formatRate(settings.socialInsuranceRate);
            assumptionSummary.textContent = "查看 " + calculation.assumptions.length + " 项全局默认假设";
            assumptionList.replaceChildren(...calculation.assumptions.map(function (assumption) {
                var item = document.createElement("li");
                item.append(ui.createElement("strong", "", assumption.category + " · " + assumption.label + "："),
                    assumption.value);
                return item;
            }));
            renderPresets(settings.year);
        }

        return { render: render };
    }

    root.OfferCompareSettingsView = { create: create };
}(window));
