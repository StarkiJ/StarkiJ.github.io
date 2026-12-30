import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { startSiteBrowser, waitFor } from "./helpers/harness.mjs";
import { offerPage } from "./helpers/offer-page.mjs";
import { downloadJson, importOffers } from "./helpers/probes.mjs";
import { checkEditorFlow, checkComparisonAndLayout } from "./offer-editor-flow.mjs";
import { checkOfferActions } from "./offer-actions-flow.mjs";
import { checkTaxDialog } from "./tax-dialog-flow.mjs";
import { checkCachedAssetUpgrade } from "./offer-cache-flow.mjs";
import core from "../../tools/offer-compare/js/core.js";
import housingFund from "../../tools/offer-compare/js/housing-fund-policy.js";

async function run() {
    const file = new URL("../../tools/offer-compare/data/examples.json", import.meta.url);
    const example = (await readFile(file, "utf8")).replaceAll("\r\n", "\n");
    const { offers, settings } = JSON.parse(example);
    const rules = housingFund.rulesForYear(settings.year);
    const browser = await startSiteBrowser();
    const { client, server, pageUrl, runtimeErrors } = browser;
    const page = offerPage(client);
    const { read, click } = page;

    async function checkState(busy, offerCount) {
        const state = await read(`(() => {
            const app = document.querySelector('#offerComparator');
            return {
                ariaBusy: app.getAttribute('aria-busy'),
                hasInertAttribute: app.hasAttribute('inert'),
                inert: app.inert,
                offerCount: document.querySelectorAll('#comparisonTableBody tr[data-offer-id]').length
            };
        })()`);
        assert.deepEqual(state, { ariaBusy: String(busy), hasInertAttribute: busy, inert: busy, offerCount });
    }

    try {
        await checkCachedAssetUpgrade(browser);
        const releaseExamples = server.holdExamples();
        await client.send("Page.navigate", { url: pageUrl });
        await waitFor(
            client,
            `document.readyState === 'complete' &&
                document.querySelector('#offerComparator')?.getAttribute('aria-busy') === 'true'`,
            "The Offer comparator did not expose its initializing state"
        );
        const blocked = await read(`(() => {
            const add = document.querySelector('#addOfferButton');
            const year = document.querySelector('#taxYear');
            const options = { bubbles: true, cancelable: true };
            add.focus();
            const focus = document.activeElement !== add;
            year.value = '2099';
            return {
                focus,
                input: !year.dispatchEvent(new Event('input', options)),
                click: !add.dispatchEvent(new MouseEvent('click', options))
            };
        })()`);
        assert.deepEqual(blocked, { focus: true, input: true, click: true });
        await checkState(true, 0);
        releaseExamples();
        await waitFor(client, `document.querySelector('#offerComparator').getAttribute('aria-busy') === 'false'`,
            "The public example did not load");
        await checkState(false, offers.length);
        assert.equal(await read("document.querySelector('#taxYear').value"), String(settings.year));
        assert.equal(await read("document.querySelector('#housingFundPresetsTitle').parentElement.open"), true);
        assert.equal(await read("document.querySelector('#housingFundPresetMoreRows').hidden"), true);
        const rows = await read(`[...document.querySelectorAll('#housingFundPresetRows tr, #housingFundPresetMoreRows tr')]
            .map(row => [row.cells[0].textContent, row.cells[1].textContent, row.cells[2].textContent.slice(0, 7)])`);
        assert.deepEqual(rows, rules.map(({ city, cap, year, startMonth }) =>
            [city, cap.toLocaleString("zh-CN"), year + "." + String(startMonth).padStart(2, "0")]));
        assert.deepStrictEqual(await read(`[
            document.querySelector('#sortMetric').value,
            document.querySelector('#sortDirection').value
        ]`), ['companyDepartment', 'asc']);

        await checkEditorFlow(page, rules);
        await checkOfferActions(page);
        await checkComparisonAndLayout(page, settings.weeksPerYear);
        await checkTaxDialog(page);

        // After resetting, the full export should match the canonical public fixture.
        assert.equal(await downloadJson(client, "Offer信息", "#exportOffersButton"), example);

        const beforeIds = await page.order();
        const invalidStatus = await read(`(${importOffers})({
            version: OfferCompareCore.VERSION,
            offers: [{
                id: 'invalid-time', company: '非法时间示例', department: '测试', city: '上海',
                pay: { monthlySalary: 10000, salaryMonths: 12 },
                housingFundRate: 0,
                schedule: { cycleWeeks: 1, days: [{ week: 1, weekday: 1, start: 'bad-time', end: '18:00' }] }
            }]
        }, 'invalid-offer.json')`);
        assert.match(invalidStatus, /^导入失败：/);
        assert.match(invalidStatus, /上下班时间无效/);
        assert.deepStrictEqual(await page.order(), beforeIds);

        await read(`localStorage.setItem('starki.offerCompare.v2', '{"broken":true}')`);
        await client.send("Page.reload");
        await waitFor(client, `document.querySelector('#saveStatus')?.textContent.includes('保存不可用')`,
            "A corrupt browser save did not report the recovery warning");
        assert.equal(await read("document.querySelector('#dataSourceLabel').dataset.source"), "example");
        await checkState(false, offers.length);
        assert.deepEqual(await read(`[...document.querySelectorAll('[data-hours-basis-control]')].map(c => c.value)`),
            [settings.primaryHoursBasis, settings.primaryHoursBasis]);

        const scaleLimit = await read(`(async () => {
            const load = ${importOffers};
            const { createOffer, resizeScheduleCycle } = window.OfferCompareModel;
            const { MAX_OFFERS, MAX_CYCLE_WEEKS, VERSION } = window.OfferCompareCore;
            const offers = Array.from({ length: MAX_OFFERS }, (_, index) => {
                const offer = createOffer('scale-' + (index + 1));
                offer.company = '规模公司 ' + (index + 1);
                return resizeScheduleCycle(offer, MAX_CYCLE_WEEKS);
            });
            const state = { version: VERSION, offers };
            const count = selector => document.querySelectorAll(selector).length;
            const offerCount = () => count('#comparisonTableBody tr[data-offer-id]');
            const mounted = () => count('#offerEditFields input, #offerEditFields select, #offerEditFields .schedule-matrix');
            const atLimit = selector => {
                document.querySelector(selector).click();
                return { offerCount: offerCount(), status: document.querySelector('#saveStatus').textContent.trim() };
            };

            await load(state, 'scale-limit.json');
            const initial = { count: offerCount(), controls: mounted(), dialogs: count('#taxDetailDialog'),
                taxBodies: count('#taxDetailBody .tax-explanation__body') };
            document.querySelector('#comparisonTableBody .comparison-offer-link').click();
            const weeks = document.querySelector('#offerEditFields .schedule-matrix').tBodies.length;
            document.querySelector('#cancelOfferEdit').click();
            const collapsedAgain = mounted();
            const addAtLimit = atLimit('#addOfferButton');
            const duplicateAtLimit = atLimit('#copyOfferButton');
            offers.push(createOffer('scale-overflow'));
            const status = await load(state, 'scale-overflow.json');
            const oversizedImport = { offerCount: offerCount(), status };
            return { initial, weeks, collapsedAgain, addAtLimit, duplicateAtLimit, oversizedImport };
        })()`);
        assert.deepEqual(scaleLimit.initial, { count: core.MAX_OFFERS, controls: 0, dialogs: 1, taxBodies: 0 });
        assert.equal(scaleLimit.weeks, core.MAX_CYCLE_WEEKS);
        assert.equal(scaleLimit.collapsedAgain, 0);
        for (const result of [scaleLimit.addAtLimit, scaleLimit.duplicateAtLimit, scaleLimit.oversizedImport]) {
            assert.equal(result.offerCount, core.MAX_OFFERS);
            assert.ok(result.status.includes(String(core.MAX_OFFERS)));
        }
        assert.match(scaleLimit.addAtLimit.status, /无法继续添加/);
        assert.match(scaleLimit.duplicateAtLimit.status, /无法继续复制/);
        assert.match(scaleLimit.oversizedImport.status, /^导入失败/);
        await page.reset();
        await checkState(false, offers.length);

        await click("#addOfferButton");
        await click("#saveOfferEdit");
        assert.equal(JSON.parse(await page.stored()).offers.length, offers.length + 1);
        server.setExamplesUnavailable(true);
        await client.send("Page.reload");
        await waitFor(
            client,
            `document.querySelectorAll('#comparisonTableBody tr[data-offer-id]').length === ${offers.length + 1} &&
                document.querySelector('#resetOffersButton').textContent.trim() === '清空数据'`,
            "The empty-source reset state did not render"
        );
        assert.match(await page.reset(), /删除.*Offer.*清空/);
        await checkState(false, 0);
        assert.equal(await read("document.querySelector('#dataSourceLabel').dataset.source"), "empty");
        assert.match(await read("document.querySelector('#saveStatus').textContent"), /已清空/);
        assert.equal(await read("document.querySelector('#socialSecurityRate').valueAsNumber"),
            core.createDefaultState().settings.socialInsuranceRate * 100);
        assert.equal(await page.stored(), null);
        server.setExamplesUnavailable(false);

        const forcedFailureScript = await client.send(
            "Page.addScriptToEvaluateOnNewDocument",
            {
                source: `(() => {
                    Object.defineProperty(window, 'OfferCompareData', {
                        configurable: true,
                        set(value) {
                            value.loadSeedState = async () => { throw new Error('Forced initialization failure'); };
                            Object.defineProperty(window, 'OfferCompareData', { value });
                        }
                    });
                })();`
            }
        );
        await client.send("Page.reload");
        await waitFor(
            client,
            `document.querySelector('#offerComparator')
                    ?.getAttribute('aria-busy') === 'false' &&
                document.querySelector('#saveStatus')
                    ?.textContent.includes('Forced initialization failure')`,
            "The Offer comparator did not recover from an initialization failure"
        );
        assert.match(await read("document.querySelector('#saveStatus').textContent"), /初始化失败：Forced initialization failure/);
        await checkState(false, 0);
        await click("#addOfferButton");
        await click("#saveOfferEdit");
        await checkState(false, 1);
        await client.send(
            "Page.removeScriptToEvaluateOnNewDocument",
            { identifier: forcedFailureScript.identifier }
        );
        assert.deepStrictEqual(runtimeErrors, []);

        console.log("offer-compare browser smoke tests passed");
    } catch (error) {
        const diagnostics = browser.browserDiagnostics();
        if (runtimeErrors.length) {
            error.message += "\nBrowser runtime errors:\n" +
                runtimeErrors.join("\n");
        }
        if (diagnostics) {
            error.message += `\nEdge diagnostics:\n${diagnostics}`;
        }
        throw error;
    } finally {
        await browser.close();
    }
}

await run();
