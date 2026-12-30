import assert from 'node:assert/strict';
import policy from '../../tools/offer-compare/js/tax-policy.js';

export async function checkTaxDialog({ read, click, set, stored, key, saveSetting, saveExample, reset, checkWidths }) {
    const trigger = id => `.tax-cell[data-offer-id=${JSON.stringify(id)}] .tax-cell__trigger`;
    const expected = id => read(`(() => {
        const calculation = window.OfferCompareCore.calculateAll(JSON.parse(localStorage.getItem('starki.offerCompare.v2')));
        const index = calculation.state.offers.findIndex(offer => offer.id === ${JSON.stringify(id)});
        return { amount: window.OfferCompareUi.formatPreciseMoney(calculation.results[index].metrics.annualIncomeTax),
            company: calculation.state.offers[index].company };
    })()`);

    assert.equal(await read(`document.querySelector('#taxDetailBody').childElementCount`), 0);
    const baseline = await saveExample();
    const { offers, settings } = JSON.parse(baseline);
    const firstId = offers[0].id;
    const sortBefore = await read(`localStorage.getItem('starki.offerCompare.v2.view')`);
    for (const [index, close] of ['closeTaxDetail', 'escape', 'dismissTaxDetail'].entries()) {
        const id = offers[index % offers.length].id;
        const calculation = await expected(id);
        await read(`(() => {
            const target = document.querySelector(${JSON.stringify(trigger(id))});
            target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
            target.focus({ preventScroll: true });
        })()`);
        const position = await read(`[window.scrollY, document.querySelector('.comparison-table-wrap').scrollLeft]`);
        await click(trigger(id));
        const dialog = await read(`(() => {
            const modal = document.querySelector('#taxDetailDialog');
            const titleFocused = document.activeElement.id === 'taxDetailTitle';
            document.querySelector('#addOfferButton').focus();
            return { open: modal.matches(':modal'), id: modal.dataset.offerId,
                titleFocused, focusTrapped: modal.contains(document.activeElement),
                identity: document.querySelector('#taxDetailIdentity').textContent,
                amount: document.querySelector('.tax-detail-amount').textContent,
                body: document.querySelector('#taxDetailBody').textContent,
                readonly: modal.querySelectorAll('input, select, textarea, form').length === 0,
                bodies: modal.querySelectorAll('.tax-explanation__body').length };
        })()`);
        assert.equal(dialog.open, true);
        assert.equal(dialog.id, id);
        assert.equal(dialog.titleFocused && dialog.focusTrapped && dialog.readonly, true);
        assert.equal(dialog.bodies, 1);
        assert.ok(dialog.identity.includes(calculation.company));
        assert.equal(dialog.amount, calculation.amount);
        for (const text of ['收入来源', '固定工资', '扣除来源', '基本减除费用', '应纳税所得额', '基线税额', 'Offer 增量税方案']) {
            assert.ok(dialog.body.includes(text), `Missing tax detail: ${text}`);
        }
        assert.equal(await stored(), baseline);
        if (close === 'escape') { await key("Escape"); } else { await click('#' + close); }
        assert.equal(await read(`document.querySelector('#taxDetailDialog').open`), false);
        assert.equal(await read(`document.querySelector('#taxDetailBody').childElementCount`), 0);
        assert.equal(await read(`document.documentElement.classList.contains('tax-detail-open')`), false);
        assert.equal(await read(`document.activeElement.dataset.offerId`), id);
        assert.deepStrictEqual(await read(`[window.scrollY, document.querySelector('.comparison-table-wrap').scrollLeft]`), position);
    }
    assert.equal(await read(`localStorage.getItem('starki.offerCompare.v2.view')`), sortBefore);

    // Open after a year or Offer edit: show the current calculation, not a cached explanation.
    const afterPolicy = policy.resolve(settings.year).annualBonusSeparate.effectiveRange.through + 1;
    await saveSetting("#taxYear", String(afterPolicy), "year", afterPolicy);
    const laterYear = await expected(firstId);
    await click(trigger(firstId));
    assert.equal(await read(`document.querySelector('.tax-detail-amount').textContent`), laterYear.amount);
    assert.match(await read(`document.querySelector('.tax-detail-method').textContent`), new RegExp(afterPolicy + '.*奖金并入综合所得'));
    assert.match(await read(`document.querySelector('.tax-explanation__comparison').textContent`), /不使用全年一次性奖金单独计税/);
    await click('#dismissTaxDetail');
    await set('#taxYear', String(settings.year));
    await click(`.comparison-offer-link[data-offer-id=${JSON.stringify(firstId)}]`);
    await set('#offerEditFields [data-path="company"]', '用于验证详情窗口的长公司名称'.repeat(5));
    await set('#offerEditFields [data-path="pay.monthlySalary"]', '1000');
    await click('#saveOfferEdit');
    assert.equal(await read(`document.querySelector('#offerEditDialog').open`), false,
        await read(`document.querySelector('#offerEditStatus').textContent`));
    const updated = await expected(firstId);
    await checkWidths(async width => {
        await click(trigger(firstId));
        const layout = await read(`(() => {
            const modal = document.querySelector('#taxDetailDialog');
            const body = document.querySelector('#taxDetailBody');
            const rect = modal.getBoundingClientRect();
            body.scrollTop = body.scrollHeight;
            return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
                overflow: modal.scrollWidth - modal.clientWidth,
                bodyOverflow: body.scrollWidth - body.clientWidth,
                scroll: body.scrollTop, closeBottom: document.querySelector('#dismissTaxDetail').getBoundingClientRect().bottom,
                amount: document.querySelector('.tax-detail-amount').textContent };
        })()`);
        assert.equal(layout.amount, updated.amount);
        assert.ok(layout.left >= -1 && layout.right <= width + 1 && layout.top >= -1 && layout.bottom <= 845, `Tax window out of bounds at ${width}px`);
        assert.ok(layout.overflow <= 1 && layout.bodyOverflow <= 1, `Tax window overflows at ${width}px`);
        assert.ok(layout.scroll > 0 && layout.closeBottom <= 844, 'Long details must scroll with Close accessible');
        await click('#dismissTaxDetail');
    });
    await reset();
}
