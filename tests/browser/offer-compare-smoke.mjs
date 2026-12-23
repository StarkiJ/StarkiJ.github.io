import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { startSiteBrowser, waitFor } from "./helpers/harness.mjs";
import { offerPage } from "./helpers/offer-page.mjs";
import { captureDownload, importOffers } from "./helpers/probes.mjs";
import { checkEditorFlow, checkComparisonAndLayout } from "./offer-editor-flow.mjs";
import { checkOfferActions } from "./offer-actions-flow.mjs";
import { checkTaxDialog } from "./tax-dialog-flow.mjs";
import { checkCachedAssetUpgrade } from "./offer-cache-flow.mjs";

async function run() {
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
        try {
            await waitFor(
                client,
                `document.readyState === 'complete' &&
                    document.querySelectorAll('#comparisonTableBody tr[data-offer-id]').length === 4 &&
                    document.querySelector('#offerComparator').getAttribute('aria-busy') === 'false'`,
                "The public example Offers did not render"
            );
        } catch (error) {
            const initializationState = await read(`({
                ariaBusy: document.querySelector('#offerComparator')
                    ?.getAttribute('aria-busy'),
                offerCount: document.querySelectorAll('#comparisonTableBody tr[data-offer-id]').length,
                saveStatus: document.querySelector('#saveStatus')?.textContent.trim(),
                dataSource: document.querySelector('#dataSourceLabel')?.textContent.trim()
            })`);
            error.message += "\nInitialization state: " +
                JSON.stringify(initializationState);
            throw error;
        }
        await checkState(false, 4);
        assert.equal(await read("document.querySelector('#taxYear').value"), "2026");
        assert.equal(await read(`document.querySelector('#housingFundPresetsTitle').parentElement.open`), true);
        assert.equal(await read(`document.querySelector('#housingFundPresetRows').rows.length`), 10);
        assert.equal(await read(`document.querySelector('#housingFundPresetMoreRows').rows.length`), 9);
        assert.equal(await read(`document.querySelector('#housingFundPresetMoreRows').hidden`), true);
        assert.match(await read(`document.querySelector('#housingFundPresetRows').textContent`), /上海37,7312026\.07 – 2027\.06/);
        assert.deepStrictEqual(await read(`[
            document.querySelector('#sortMetric').value,
            document.querySelector('#sortDirection').value
        ]`), ['companyDepartment', 'asc']);

        await checkEditorFlow(page);
        await checkOfferActions(page);
        await checkComparisonAndLayout(page);
        await checkTaxDialog(page);

        // After resetting, the full export should match the canonical public fixture.
        const exported = await read(`(${captureDownload})('#exportOffersButton')`);
        const example = new URL("../../tools/offer-compare/data/examples.json", import.meta.url);
        assert.equal(exported.name, "private.json");
        assert.match(exported.type, /^application\/json/);
        assert.equal(exported.attached, false);
        assert.equal(exported.text, (await readFile(example, "utf8")).replaceAll("\r\n", "\n"));

        const beforeIds = await page.order();
        const invalidStatus = await read(`(${importOffers})({
            version: 2,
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

        await read(`(() => {
            localStorage.setItem('starki.offerCompare.v2', '{"broken":true}');
        })()`);
        await client.send("Page.reload");
        await waitFor(
            client,
            `document.querySelector('#dataSourceLabel').textContent.trim() === '脱敏示例' &&
                document.querySelector('#saveStatus').textContent.includes('保存不可用或版本不兼容')`,
            "A corrupt browser save did not report the real recovery warning"
        );
        const recovered = await read(`({
            source: document.querySelector('#dataSourceLabel').textContent.trim(),
            status: document.querySelector('#saveStatus').textContent.trim(),
            offerCount: document.querySelectorAll('#comparisonTableBody tr[data-offer-id]').length,
            hoursBasisValues: [...document.querySelectorAll(
                '[data-hours-basis-control]'
            )].map((control) => control.value),
            cardsDefaultCollapsed: [...document.querySelectorAll('#comparisonTableBody tr[data-offer-id]')].every(
                (card) => !card.querySelector('input, select')
            )
        })`);
        assert.equal(recovered.source, "脱敏示例");
        assert.match(recovered.status, /保存不可用或版本不兼容/);
        assert.equal(recovered.offerCount, 4);
        assert.deepStrictEqual(recovered.hoursBasisValues, ["presence", "presence"]);
        assert.equal(recovered.cardsDefaultCollapsed, true);

        const scaleLimit = await read(`(async () => {
            const load = ${importOffers};
            const { createOffer, resizeScheduleCycle } = window.OfferCompareModel;
            const offers = Array.from({ length: 100 }, (_, index) => {
                const offer = createOffer('scale-' + (index + 1));
                offer.company = '规模公司 ' + (index + 1);
                return resizeScheduleCycle(offer, 52, 52);
            });
            const state = { version: 2, settings: { year: 2026 }, offers };
            const count = selector => document.querySelectorAll(selector).length;
            const offerCount = () => count('#comparisonTableBody tr[data-offer-id]');
            const mounted = () => ({
                mountedOfferControls: count('#offerEditFields input, #offerEditFields select'),
                scheduleMatrices: count('#offerEditFields .schedule-matrix')
            });
            const atLimit = selector => {
                document.querySelector(selector).click();
                return { offerCount: offerCount(), status: document.querySelector('#saveStatus').textContent.trim() };
            };

            await load(state, 'scale-limit.json');
            const initial = {
                ...mounted(), offerCount: offerCount(), taxDialogCount: count('#taxDetailDialog'),
                taxBodyCount: count('#taxDetailBody .tax-explanation__body'), totalDomNodes: count('*')
            };
            document.querySelector('#comparisonTableBody tr[data-offer-id] [data-action="jump-to-offer"]').click();
            const expanded = {
                ...mounted(), scheduleWeeks: document.querySelector('#offerEditFields .schedule-matrix').tBodies.length
            };
            document.querySelector('#cancelOfferEdit').click();
            const collapsedAgain = mounted();
            const addAtLimit = atLimit('#addOfferButton');
            const duplicateAtLimit = atLimit('#copyOfferButton');
            offers.push(createOffer('scale-overflow'));
            const status = await load(state, 'scale-overflow.json');
            const oversizedImport = { offerCount: offerCount(), status };
            return { initial, expanded, collapsedAgain, addAtLimit, duplicateAtLimit, oversizedImport };
        })()`);
        assert.equal(scaleLimit.initial.offerCount, 100);
        assert.equal(scaleLimit.initial.mountedOfferControls, 0);
        assert.equal(scaleLimit.initial.scheduleMatrices, 0);
        assert.equal(scaleLimit.initial.taxDialogCount, 1);
        assert.equal(scaleLimit.initial.taxBodyCount, 0);
        assert.ok(scaleLimit.initial.totalDomNodes < 6500);
        assert.equal(scaleLimit.expanded.scheduleWeeks, 52);
        assert.ok(scaleLimit.expanded.mountedOfferControls > 1000);
        assert.equal(scaleLimit.collapsedAgain.mountedOfferControls, 0);
        assert.equal(scaleLimit.collapsedAgain.scheduleMatrices, 0);
        assert.equal(scaleLimit.addAtLimit.offerCount, 100);
        assert.match(scaleLimit.addAtLimit.status, /最多支持 100 个 Offer.*无法继续添加/);
        assert.equal(scaleLimit.duplicateAtLimit.offerCount, 100);
        assert.match(
            scaleLimit.duplicateAtLimit.status,
            /最多支持 100 个 Offer.*无法继续复制/
        );
        assert.equal(scaleLimit.oversizedImport.offerCount, 100);
        assert.match(
            scaleLimit.oversizedImport.status,
            /^导入失败：最多支持 100 个 Offer/
        );
        await page.reset();
        await waitFor(
            client,
            "document.querySelectorAll('#comparisonTableBody tr[data-offer-id]').length === 4",
            "The scale-limit fixture did not reset to the example state"
        );

        await click("#addOfferButton");
        await click("#saveOfferEdit");
        await waitFor(client, "JSON.parse(localStorage.getItem('starki.offerCompare.v2'))?.offers.length === 5",
            "Added Offer was not saved before reload");
        server.setSeedFilesUnavailable(true);
        await client.send("Page.reload");
        await waitFor(
            client,
            `document.querySelectorAll('#comparisonTableBody tr[data-offer-id]').length === 5 &&
                document.querySelector('#resetOffersButton').textContent.trim() === '清空数据'`,
            "The empty-source reset state did not render"
        );
        const confirmMessage = await page.reset();
        const emptySourceReset = await read(`({
            offerCount: document.querySelectorAll('#comparisonTableBody tr[data-offer-id]').length,
            source: document.querySelector('#dataSourceLabel').textContent.trim(),
            resetText: document.querySelector('#resetOffersButton').textContent.trim(),
            saveStatus: document.querySelector('#saveStatus').textContent.trim(),
            defaultRate: document.querySelector('#socialSecurityRate').value,
            currentStorage: localStorage.getItem('starki.offerCompare.v2')
        })`);
        assert.equal(
            confirmMessage,
            "这会删除当前浏览器保存的全部 Offer 和计算设置。当前没有可恢复的 JSON 来源；操作后 Offer 列表为空，计算设置恢复默认值。确定清空吗？"
        );
        assert.equal(emptySourceReset.offerCount, 0);
        assert.equal(emptySourceReset.source, "空白数据");
        assert.equal(emptySourceReset.resetText, "清空数据");
        assert.equal(
            emptySourceReset.saveStatus,
            "当前页面已清空 Offer，计算设置已恢复默认值；后续更改仍只会保存在当前浏览器。"
        );
        assert.equal(emptySourceReset.defaultRate, "10.5");
        assert.equal(emptySourceReset.currentStorage, null);
        server.setSeedFilesUnavailable(false);

        const forcedFailureScript = await client.send(
            "Page.addScriptToEvaluateOnNewDocument",
            {
                source: `(() => {
                    let dataLoader;
                    Object.defineProperty(window, 'OfferCompareData', {
                        configurable: true,
                        get() {
                            return dataLoader;
                        },
                        set(value) {
                            dataLoader = value;
                            if (value && typeof value.loadSeedState === 'function') {
                                value.loadSeedState = async () => {
                                    throw new Error('Forced initialization failure');
                                };
                            }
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
