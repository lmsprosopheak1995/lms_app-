// =====================================================================
// loan-preview.js — "មើលជាមុន" button in the loan form: shows the payment schedule that WOULD be created from
// what is typed in the form, WITHOUT saving anything. It uses the same buildSchedule() as the real loan, so the
// numbers are identical to what you get after "រក្សាទុក".
// Works for a new loan and for editing an existing one (it previews the values currently in the form).
// =====================================================================

const LOAN_PREVIEW_CALC_LABEL = {
    fixed: 'តារាងថេរ (Fixed)',
    dynamic: 'សមតុល្យថយចុះថាមវន្ត',
    actual365: 'ថ្ងៃពិត (Actual/365)',
    days: 'កម្ចីខ្លី (ការប្រាក់តាមថ្ងៃពិត)'
};
const LOAN_PREVIEW_UNIT_LABEL = { day: 'ថ្ងៃ', week: 'សប្តាហ៍', month: 'ខែ', year: 'ឆ្នាំ' };

function previewLoanEsc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Returns { loan, rows } or null (after showing why not)
function buildLoanPreview() {
    const customerId = (document.getElementById('customerSelect') || {}).value;
    if (!customerId) { showToast('សូមជ្រើសរើសអតិថិជនជាមុនសិន', 'error'); return null; }
    const d = createLoanDataFromForm();
    if (!(d.loanAmount > 0)) { showToast('សូមបញ្ចូលចំនួនប្រាក់កម្ចី', 'error'); return null; }
    if (!(d.loanTerm >= 1)) { showToast('សូមបញ្ចូលរយៈពេល / ចំនួនដំណាក់កាល (≥ 1)', 'error'); return null; }
    if (!d.loanDate) { showToast('សូមជ្រើសរើសកាលបរិច្ឆេទកម្ចី', 'error'); return null; }
    if (d.paymentDateType === 'every-x-days' && !(Number(document.getElementById('everyXDays').value) >= 1)) {
        showToast('សូមបញ្ចូលចំនួនថ្ងៃ "រៀងរាល់ (ថ្ងៃ)"', 'error'); return null;
    }

    const loan = { ...d, loanId: '__preview__', customerId, status: 'active' };
    let rows;
    try {
        rows = buildSchedule(loan, true) || [];
    } catch (e) {
        console.error('Loan preview failed:', e);
        showToast('មិនអាចគណនាតារាងបានទេ សូមពិនិត្យតម្លៃក្នុងទម្រង់', 'error');
        return null;
    } finally {
        if (typeof scheduleCache !== 'undefined') delete scheduleCache['__preview__'];
    }
    if (!rows.length) { showToast('គ្មានតារាងបង់ប្រាក់ សូមពិនិត្យតម្លៃក្នុងទម្រង់', 'error'); return null; }
    return { loan, rows };
}

function loanPreviewScheduleText(l) {
    if (l.paymentDateType === 'every-x-days') return `រាល់ ${Number(l.everyXDays) || 14} ថ្ងៃ`;
    if (l.paymentDateType === 'fixed-day') return `ថ្ងៃទី ${Number(l.fixedDayOfMonth) || 15} រៀងរាល់ខែ`;
    return 'រាល់ខែ (តាមថ្ងៃខ្ចី)';
}

function renderLoanPreviewHtml(loan, rows) {
    const cur = loan.currency;
    const customer = (typeof getCustomer === 'function' ? getCustomer(loan.customerId) : null) || {};
    const sum = k => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
    const showAdmin = rows.some(r => Number(r.adminFee) > 0);
    const showInsurance = rows.some(r => Number(r.insuranceFee) > 0);
    const rateText = loan.interestRateType === 'fixed'
        ? `${fmtMoney(loan.interestRate, cur)} / ${LOAN_PREVIEW_UNIT_LABEL[loan.interestUnit] || 'ខែ'} (ថេរ)`
        : `${loan.interestRate}% / ${LOAN_PREVIEW_UNIT_LABEL[loan.interestUnit] || 'ខែ'}`;

    const head = `<tr><th>ល.រ</th><th>ថ្ងៃបង់</th><th>ប្រាក់ដើម</th><th>ការប្រាក់</th><th>ថ្លៃសេវា</th>${showAdmin ? '<th>រដ្ឋបាល</th>' : ''}${showInsurance ? '<th>ធានារ៉ាប់រង</th>' : ''}<th>សរុបត្រូវបង់</th><th>ដើមនៅសល់</th></tr>`;
    const body = rows.map(r => `<tr>
        <td>${previewLoanEsc(r.index)}</td>
        <td>${formatDateDMY(r.date)}${r.isAdjusted ? ' <i class="fas fa-calendar-check" title="ថ្ងៃត្រូវបានរំកិល (ថ្ងៃឈប់សម្រាក/អាទិត្យ)"></i>' : ''}</td>
        <td class="right">${fmtMoney(r.principal, cur)}</td>
        <td class="right">${fmtMoney(r.interest, cur)}</td>
        <td class="right">${fmtMoney(r.serviceFee, cur)}</td>
        ${showAdmin ? `<td class="right">${fmtMoney(r.adminFee, cur)}</td>` : ''}
        ${showInsurance ? `<td class="right">${fmtMoney(r.insuranceFee, cur)}</td>` : ''}
        <td class="right"><b>${fmtMoney(r.total, cur)}</b></td>
        <td class="right">${fmtMoney(r.balance, cur)}</td>
    </tr>`).join('');
    const foot = `<tr style="font-weight:bold;">
        <td colspan="2" class="right">សរុប</td>
        <td class="right">${fmtMoney(sum('principal'), cur)}</td>
        <td class="right">${fmtMoney(sum('interest'), cur)}</td>
        <td class="right">${fmtMoney(sum('serviceFee'), cur)}</td>
        ${showAdmin ? `<td class="right">${fmtMoney(sum('adminFee'), cur)}</td>` : ''}
        ${showInsurance ? `<td class="right">${fmtMoney(sum('insuranceFee'), cur)}</td>` : ''}
        <td class="right">${fmtMoney(sum('total'), cur)}</td>
        <td></td></tr>`;

    return `
        <div class="summary-grid" style="margin-bottom:12px;">
            <div>អតិថិជន</div><div>${previewLoanEsc(customer.name || '-')}</div>
            <div>ទឹកប្រាក់កម្ចី</div><div><b>${fmtMoney(loan.loanAmount, cur)}</b></div>
            <div>ថ្ងៃខ្ចី</div><div>${formatDateDMY(loan.loanDate)}</div>
            <div>ប្រភេទការគណនា</div><div>${previewLoanEsc(LOAN_PREVIEW_CALC_LABEL[loan.calculationType] || loan.calculationType)}</div>
            <div>ការប្រាក់ / សេវា</div><div>${previewLoanEsc(rateText)}${Number(loan.serviceRate) > 0 ? ` · សេវា ${previewLoanEsc(loan.serviceRate)}%` : ''}</div>
            <div>ថ្ងៃបង់ / ចំនួនដំណាក់កាល</div><div>${previewLoanEsc(loanPreviewScheduleText(loan))} · ${rows.length} ដំណាក់កាល</div>
            <div>ការប្រាក់សរុប</div><div>${fmtMoney(sum('interest'), cur)}</div>
            <div>ត្រូវបង់សរុប</div><div><b>${fmtMoney(sum('total'), cur)}</b></div>
        </div>
        <div class="table-container" style="max-height:380px;"><table><thead>${head}</thead><tbody>${body}</tbody><tfoot>${foot}</tfoot></table></div>
        <p style="font-size:12px;opacity:.8;margin:8px 0 0;"><i class="fas fa-info-circle"></i> នេះគឺជាការមើលជាមុនតាមតម្លៃក្នុងទម្រង់ មិនទាន់ត្រូវបានរក្សាទុកទេ។</p>`;
}

let __loanPreviewLoan = null;      // the loan (built from the form) that the open preview shows

function previewLoanSchedule() {
    const built = buildLoanPreview();
    if (!built) return;
    __loanPreviewLoan = built.loan;
    document.getElementById('loanPreviewContent').innerHTML = renderLoanPreviewHtml(built.loan, built.rows);
    document.getElementById('loanPreviewModal').style.display = 'flex';
}

// ---------------------------------------------------------------------
// Print BEFORE saving: the same three printouts as a saved loan (standard schedule, bank format, contract),
// built by the existing functions in loans.js from the previewed values.
// ---------------------------------------------------------------------
const LOAN_PREVIEW_DRAFT_MARK = true;   // true = a red "ព្រាង — មិនទាន់រក្សាទុក" line is printed on top; set false for a clean paper

const LOAN_PREVIEW_PRINTERS = {
    standard: { fn: 'buildLoanScheduleHtml', call: l => buildLoanScheduleHtml(l, 'full', 'a4') },
    bank:     { fn: 'buildBankFormatScheduleHtml', call: l => buildBankFormatScheduleHtml(l) },
    contract: { fn: 'buildLoanContractHtml', call: l => buildLoanContractHtml(l) }
};

function printLoanPreview(kind) {
    const spec = LOAN_PREVIEW_PRINTERS[kind];
    const loan = __loanPreviewLoan;
    if (!spec || !loan) return;
    if (typeof window[spec.fn] !== 'function') { showToast('កំណែ loans.js នេះមិនមានទម្រង់បោះពុម្ពនេះទេ', 'error'); return; }

    // The number shown in the form (next number, or the real one when editing) replaces the temporary id on paper.
    const idField = document.getElementById('loanId');
    const shownId = idField && String(idField.value || '').trim() ? String(idField.value).trim() : 'ព្រាង';
    let built;
    try {
        if (typeof scheduleCache !== 'undefined') delete scheduleCache['__preview__'];
        built = spec.call(loan);
    } catch (e) {
        console.error('Preview print failed:', e);
        showToast('មិនអាចរៀបចំឯកសារបោះពុម្ពបានទេ', 'error');
        return;
    } finally {
        if (typeof scheduleCache !== 'undefined') delete scheduleCache['__preview__'];   // never leave a preview schedule in the cache
    }
    const swap = t => String(t == null ? '' : t).split('__preview__').join(shownId);
    const draft = LOAN_PREVIEW_DRAFT_MARK
        ? '<div style="text-align:center;color:#c00;font-weight:bold;border:1px dashed #c00;padding:4px;margin:0 0 8px;font-size:12px;">ព្រាង — មិនទាន់រក្សាទុកក្នុងប្រព័ន្ធ</div>' : '';

    // no 'noopener' (same reason as in loans.js: window.open would return null)
    const w = window.open('', '_blank');
    if (!w) { showToast('សូមអនុញ្ញាត Pop-up (Allow Pop-ups) សម្រាប់គេហទំព័រនេះ ដើម្បីអាច Print បាន', 'error'); return; }
    w.document.write(`<html><head><meta charset="utf-8"><title>${swap(built.titleText)}</title><style>${built.pageStyle}</style></head><body>${draft}${swap(built.bodyHtml)}</body></html>`);
    w.document.close();
    setTimeout(() => { w.focus(); w.print(); w.close(); }, 400);
}

function closeLoanPreview() {
    document.getElementById('loanPreviewModal').style.display = 'none';
}

// "Save" from inside the preview: close it and press the real Save button (same validation and checks as always)
function saveLoanFromPreview() {
    closeLoanPreview();
    const btn = document.getElementById('saveLoanBtn');
    if (btn) btn.click();
}
