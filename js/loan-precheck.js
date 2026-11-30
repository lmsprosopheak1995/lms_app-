// =====================================================================
// loan-precheck.js — Pre-approval check for the loan form (works for returning customers).
//   1) CHECK:   when a customer is chosen, a summary box shows their loan history, outstanding balance,
//               days late + risk class, last collection contact, ID status, and payment-to-income ratio.
//   2) DECIDE:  on save of a NEW loan / refinance, risky cases ask for confirmation (never silently blocked,
//               unless you switch on blockBlacklistedForNonApprovers below).
//   3) RECORD:  if the officer proceeds despite warnings, the override is written to the customer's history.
// This file does not modify loans.js: it wraps saveLoan() and is refreshed from customers.js
// (displaySelectedCustomerInfo) and from edits in the loan form.
// =====================================================================

// ---- Policy: adjust to your institution's rules ----
const LOAN_PRECHECK_POLICY = {
    maxPaymentToIncome: 0.5,               // total monthly payments / monthly income above this -> confirm
    blockBlacklistedForNonApprovers: false, // true = only users with canApproveLoan may create a loan for a blacklisted customer
    idExpiryWarnDays: 60                   // info warning when the ID expires within this many days
};

function precheckToday() { return formatDateISO(new Date()); }

// "Typical" installment of a schedule: the 2nd unpaid row if present (the 1st can be partial/waived), else the 1st.
function precheckTypicalInstallment(schedule) {
    const unpaid = schedule.filter(s => s.status !== 'paid');
    const row = unpaid[1] || unpaid[0];
    return row ? Number(row.total) || 0 : 0;
}

// Estimated installment of the loan currently typed in the form (null if the form is incomplete).
function precheckEstimateNewInstallment(customerId) {
    try {
        const d = createLoanDataFromForm();
        if (!(d.loanAmount > 0) || !(d.loanTerm >= 1) || !d.loanDate) return null;
        const temp = { ...d, loanId: '__precheck__', customerId, status: 'active' };
        const rows = buildSchedule(temp, true);
        if (typeof scheduleCache !== 'undefined') delete scheduleCache['__precheck__'];
        const amount = precheckTypicalInstallment(rows);
        return amount > 0 ? { amount, currency: d.currency } : null;
    } catch (e) {
        return null;
    }
}

function buildLoanPrecheck(customerId) {
    const customer = getCustomer(customerId);
    if (!customer || !customer.id) return null;
    const today = precheckToday();

    const refiEl = document.getElementById('refinanceLoanId');
    const refinanceOf = (document.getElementById('refinanceSection') || {}).style && document.getElementById('refinanceSection').style.display === 'block' && refiEl ? refiEl.value : '';

    const sum = getCustomerLoanSummary(customer);              // all open loans (used for days late / risk)
    const risk = getCustomerRisk(sum);
    const col = typeof getCollectionSummary === 'function' ? getCollectionSummary(customer.id) : { last: null, brokenPromise: false };

    const myLoans = loans.filter(l => l.customerId === customerId);
    const countedLoans = myLoans.filter(l => !['pending', 'rejected'].includes(getLoanComputedStatus(l).key));
    // Open loans that remain after this one (the loan being refinanced is replaced, so it is excluded)
    const remainingOpen = myLoans.filter(l => l.loanId !== refinanceOf).filter(l => {
        const k = getLoanComputedStatus(l).key;
        return k === 'active' || k === 'overdue';
    });
    const outstanding = {};
    const existingMonthly = {};
    remainingOpen.forEach(l => {
        const sched = buildSchedule(l);
        outstanding[l.currency] = (outstanding[l.currency] || 0) + sched.reduce((s, p) => s + (p.remainingAmount || 0), 0);
        existingMonthly[l.currency] = (existingMonthly[l.currency] || 0) + precheckTypicalInstallment(sched);
    });

    // Payment-to-income ratio (needs the customer's recorded monthly income)
    const income = Number(customer.monthlyIncome) > 0 ? Number(customer.monthlyIncome) : 0;
    const incomeCur = customer.incomeCurrency || 'USD';
    const newInst = precheckEstimateNewInstallment(customerId);
    let monthlyPayments = null, ratio = null;
    if (income > 0) {
        monthlyPayments = Object.keys(existingMonthly).reduce((s, cur) => s + convertCurrency(existingMonthly[cur], cur, incomeCur), 0);
        if (newInst) monthlyPayments += convertCurrency(newInst.amount, newInst.currency, incomeCur);
        ratio = monthlyPayments / income;
    }

    // ID document status
    let idStatus = 'none';
    if (customer.idExpiryDate) {
        const days = Math.round((parseDate(customer.idExpiryDate) - parseDate(today)) / 86400000);
        idStatus = days < 0 ? 'expired' : (days <= LOAN_PRECHECK_POLICY.idExpiryWarnDays ? 'soon' : 'ok');
    }
    const kycMissing = getCustomerKycMissing(customer);

    // ---- warnings: confirm=true ones ask for confirmation on save ----
    const warnings = [];
    if (customer.isBlacklisted) warnings.push({ confirm: true, text: `អតិថិជននេះស្ថិតក្នុងបញ្ជីខ្មៅ${customer.blacklistReason ? ` (មូលហេតុ៖ ${customer.blacklistReason})` : ''}` });
    if (sum.maxDaysLate > 0) warnings.push({ confirm: true, text: `មានកម្ចីយឺត ${sum.maxDaysLate} ថ្ងៃ (ចំណាត់ថ្នាក់៖ ${risk.label})` });
    if (col.brokenPromise) warnings.push({ confirm: true, text: 'បានសន្យាបង់ តែមិនបានគោរពសន្យា (កំណត់ហេតុតាមទារ)' });
    if (idStatus === 'expired') warnings.push({ confirm: true, text: `ឯកសារអត្តសញ្ញាណផុតកំណត់ហើយ (${formatDateDMY(customer.idExpiryDate)})` });
    if (ratio !== null && ratio > LOAN_PRECHECK_POLICY.maxPaymentToIncome) {
        warnings.push({ confirm: true, text: `ការបង់ប្រចាំខែសរុប ${(ratio * 100).toFixed(0)}% នៃចំណូល លើសកម្រិត ${(LOAN_PRECHECK_POLICY.maxPaymentToIncome * 100).toFixed(0)}%` });
    }
    if (remainingOpen.length > 0 && !refinanceOf) {
        warnings.push({ confirm: false, text: `មានកម្ចីសកម្មស្រាប់ ${remainingOpen.length} (បើចង់ជំនួសកម្ចីចាស់ សូមប្រើ Refinance)` });
    }
    if (income <= 0) warnings.push({ confirm: false, text: 'មិនទាន់មានព័ត៌មានចំណូលរបស់អតិថិជន ដូច្នេះមិនអាចពិនិត្យសមាមាត្រការបង់បាន' });
    if (idStatus === 'soon') warnings.push({ confirm: false, text: `ឯកសារអត្តសញ្ញាណជិតផុតកំណត់ (${formatDateDMY(customer.idExpiryDate)})` });
    if (kycMissing.length) warnings.push({ confirm: false, text: `ព័ត៌មាន KYC ខ្វះ ${kycMissing.length}៖ ${kycMissing.join(', ')}` });

    return { customer, sum, risk, col, countedLoans, remainingOpen, outstanding, income, incomeCur, newInst, monthlyPayments, ratio, idStatus, warnings, refinanceOf };
}

// ---------------------------------------------------------------------
// Summary box shown under the customer picker in the loan form
// ---------------------------------------------------------------------
function renderLoanPrecheck() {
    const box = document.getElementById('loanPrecheckBox');
    if (!box) return;
    const customerId = (document.getElementById('customerSelect') || {}).value;
    if (!customerId) { box.innerHTML = ''; return; }
    let pc;
    try { pc = buildLoanPrecheck(customerId); } catch (e) { console.error('Loan precheck failed:', e); box.innerHTML = ''; return; }
    if (!pc) { box.innerHTML = ''; return; }

    const outstandingHtml = Object.keys(pc.outstanding).map(cur => fmtMoney(pc.outstanding[cur], cur)).join(' + ') || '-';
    const riskHtml = pc.risk.color
        ? `<span class="status-badge" style="background:${pc.risk.color};color:#fff;padding:2px 10px;border-radius:12px;">${pc.risk.label}</span>`
        : '-';
    const lastContact = pc.col.last
        ? `${formatDateDMY(pc.col.last.date)} (${esc(typeof COLLECTION_OUTCOMES !== 'undefined' ? (COLLECTION_OUTCOMES[pc.col.last.outcome] || pc.col.last.outcome) : pc.col.last.outcome)})`
        : '-';
    const idText = { none: 'មិនទាន់កត់ត្រា', ok: 'ត្រឹមត្រូវ', soon: 'ជិតផុតកំណត់', expired: 'ផុតកំណត់ហើយ' }[pc.idStatus];
    const idColor = pc.idStatus === 'expired' ? 'var(--danger)' : (pc.idStatus === 'soon' ? 'var(--warning, #e0a800)' : 'inherit');

    let ratioHtml = '-';
    if (pc.ratio !== null) {
        const over = pc.ratio > LOAN_PRECHECK_POLICY.maxPaymentToIncome;
        ratioHtml = `<span style="${over ? 'color:var(--danger);font-weight:bold' : ''}">${(pc.ratio * 100).toFixed(0)}%</span> <small>(${fmtMoney(pc.monthlyPayments, pc.incomeCur)} / ${fmtMoney(pc.income, pc.incomeCur)})</small>`;
        if (!pc.newInst) ratioHtml += ' <small>(មិនទាន់រាប់កម្ចីថ្មី)</small>';
    }

    const warnHtml = pc.warnings.length
        ? '<ul style="margin:8px 0 0;padding-left:18px;">' + pc.warnings.map(w =>
            `<li style="color:${w.confirm ? 'var(--danger)' : 'var(--warning, #e0a800)'}">${esc(w.text)}</li>`).join('') + '</ul>'
        : '<div style="margin-top:8px;color:var(--success)"><i class="fas fa-check-circle"></i> គ្មានការព្រមាន</div>';

    box.innerHTML = `
        <div style="margin-top:10px;padding:10px 12px;border:1px solid var(--border, #ccc);border-radius:8px;font-size:13px;">
            <div style="font-weight:bold;margin-bottom:6px;"><i class="fas fa-clipboard-check"></i> សង្ខេបមុនអនុម័តកម្ចី</div>
            <div class="summary-grid">
                <div>កម្ចីសរុប / សកម្ម</div><div>${pc.countedLoans.length} / ${pc.remainingOpen.length}</div>
                <div>សរុបនៅសល់</div><div>${outstandingHtml}</div>
                <div>ថ្ងៃយឺតអតិបរមា / ចំណាត់ថ្នាក់</div><div>${pc.sum.maxDaysLate > 0 ? pc.sum.maxDaysLate + ' ថ្ងៃ' : '-'} ${riskHtml}</div>
                <div>ទំនាក់ទំនងតាមទារចុងក្រោយ</div><div>${lastContact}</div>
                <div>ឯកសារអត្តសញ្ញាណ</div><div style="color:${idColor}">${idText}</div>
                <div>ការបង់ប្រចាំខែ ÷ ចំណូល</div><div>${ratioHtml}</div>
            </div>
            ${warnHtml}
        </div>`;
}

// ---------------------------------------------------------------------
// Confirmation on save (new loan / refinance only) + override record
// ---------------------------------------------------------------------
async function confirmLoanPrecheck() {
    const customerId = (document.getElementById('customerSelect') || {}).value;
    const amount = Number(document.getElementById('loanAmount').value);
    const term = Number(document.getElementById('loanTerm').value);
    // incomplete form: let saveLoan() show its own validation errors first
    if (!customerId || !(amount > 0) || !(term >= 1)) return { ok: true, overrides: [] };

    const pc = buildLoanPrecheck(customerId);
    if (!pc) return { ok: true, overrides: [] };
    const blocking = pc.warnings.filter(w => w.confirm);
    if (blocking.length === 0) return { ok: true, overrides: [] };

    if (LOAN_PRECHECK_POLICY.blockBlacklistedForNonApprovers && pc.customer.isBlacklisted && !hasPermission('canApproveLoan')) {
        showToast('អតិថិជននេះស្ថិតក្នុងបញ្ជីខ្មៅ។ មានតែអ្នកមានសិទ្ធិអនុម័តទេដែលអាចបង្កើតកម្ចីបាន។', 'error');
        return { ok: false, overrides: [] };
    }

    const msgEl = document.getElementById('customConfirmMessage');
    if (msgEl) msgEl.style.whiteSpace = 'pre-line';
    const ok = await customConfirm(
        'មានការព្រមានសម្រាប់អតិថិជននេះ៖\n' + blocking.map(w => '• ' + w.text).join('\n') + '\n\nតើអ្នកចង់បន្តរក្សាទុកកម្ចីនេះដែរឬទេ?',
        'ការព្រមាន មុនអនុម័តកម្ចី'
    );
    if (msgEl) msgEl.style.whiteSpace = '';
    return { ok, overrides: blocking.map(w => w.text) };
}

(function wrapSaveLoanWithPrecheck() {
    const original = window.saveLoan;
    if (typeof original !== 'function') return;
    window.saveLoan = async function () {
        const isEdit = !!(document.getElementById('loanId') || {}).value && document.getElementById('loanId').value.trim();
        if (isEdit) return original.apply(this, arguments);       // editing an existing loan: no precheck

        const customerId = document.getElementById('customerSelect').value;
        const { ok, overrides } = await confirmLoanPrecheck();
        if (!ok) return;

        const before = loans.length;
        const result = await original.apply(this, arguments);
        if (overrides.length && loans.length > before && typeof logCustomerChange === 'function') {
            const created = loans[loans.length - 1];
            logCustomerChange(customerId, 'Loan Precheck Override', {
                'លេខកម្ចី': created ? created.loanId : '-',
                'ចំនួនកម្ចី': created ? fmtMoney(created.loanAmount, created.currency) : '-',
                'ការព្រមាន': overrides.join(' | ')
            });
        }
        return result;
    };
})();

// Keep the ratio / estimate fresh while the officer edits the loan form
(function attachPrecheckRefresh() {
    const attach = () => {
        const form = document.getElementById('loanForm');
        if (!form || form.dataset.precheckBound) return;
        form.dataset.precheckBound = '1';
        const refresh = typeof debounce === 'function' ? debounce(renderLoanPrecheck, 400) : renderLoanPrecheck;
        form.addEventListener('input', refresh);
        form.addEventListener('change', refresh);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attach); else attach();
})();
