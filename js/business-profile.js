// =====================================================================
// business-profile.js — your business details as SETTINGS instead of text hard-coded in the code.
// Company name, phone numbers, Telegram / Facebook and the payment QR images used on the login page,
// the page footers and (step 1b) the printed documents.
//
//  * Defaults = the values that used to be hard-coded, so an existing installation looks the same
//    until someone edits the settings (Admin > ការកំណត់ផ្សេងៗ > ព័ត៌មានអាជីវកម្ម).
//  * Stored in the Supabase table `business_profile` (one row, id = 'main'; see business_profile.sql).
//  * Read WITHOUT logging in (public branding), so the login page already shows the right business.
//  * Only users with canManageSystem (admin) see the editor.
// =====================================================================

const BUSINESS_DEFAULTS = {
    companyName: 'Sopheak Loan Management (Hem Sopheak)',
    phones: ['096 666 7292', '088 887 6150'],
    telegramUser: 'Samross_Ph_Care',      // https://t.me/<telegramUser>
    telegramLabel: 'Hem Sopheak',
    facebookLabel: 'Hem Sopheak',
    address: '',                 // used in the contract (if switched on)
    lateFeeRate: '2.25',         // % per month, printed in the late-payment notice under the schedule
    contractLender: false        // true = fill the lender's name / address / phone in the printed contract
};
// !! When you SELL a copy: replace the owner values above with neutral ones (e.g. 'Your Company', phones []),
// and delete the QR_PAYMENT_* images at the top of loans.js, so a client never prints YOUR contact details or bank QR.

let __bizStored = {};            // what is saved in the database (only the overrides)
let __bizPendingQr = {};         // QR images chosen in the form but not saved yet: { 0: dataUrl, 1: dataUrl }

function bizEsc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// QR defaults come from the images that were embedded in loans.js (if they still exist)
function bizDefaultQr() {
    return [
        { label: 'Wing Bank — SOPHEAK HEM', src: typeof QR_PAYMENT_WING_BANK !== 'undefined' ? QR_PAYMENT_WING_BANK : '' },
        { label: 'KHQR — HEM SOPHEAK', src: typeof QR_PAYMENT_KHQR !== 'undefined' ? QR_PAYMENT_KHQR : '' }
    ];
}

// The effective profile = defaults + saved overrides
function getBusinessProfile() {
    const s = __bizStored || {};
    const phones = Array.isArray(s.phones) && s.phones.filter(Boolean).length ? s.phones.filter(Boolean) : BUSINESS_DEFAULTS.phones;
    const defQr = bizDefaultQr();
    // Never configured -> use the images embedded in loans.js. Once saved with this version (qrConfigured), the saved
    // list is authoritative: an empty slot stays empty, so a client's printouts can never fall back to YOUR payment QR.
    // Rows written by the first version of this editor have no qrConfigured flag: they keep the old per-slot fallback.
    const qr = (s.qrConfigured === true && Array.isArray(s.qr))
        ? defQr.map((d, i) => ({ label: (s.qr[i] && s.qr[i].label) || '', src: (s.qr[i] && s.qr[i].src) || '' }))
        : defQr.map((d, i) => {
            const o = (Array.isArray(s.qr) && s.qr[i]) || {};
            return { label: o.label || d.label, src: o.src || d.src };
        });
    return {
        companyName: s.companyName || BUSINESS_DEFAULTS.companyName,
        phones,
        telegramUser: s.telegramUser !== undefined && s.telegramUser !== null ? s.telegramUser : BUSINESS_DEFAULTS.telegramUser,
        telegramLabel: s.telegramLabel || BUSINESS_DEFAULTS.telegramLabel,
        facebookLabel: s.facebookLabel || BUSINESS_DEFAULTS.facebookLabel,
        address: s.address !== undefined && s.address !== null ? s.address : BUSINESS_DEFAULTS.address,
        lateFeeRate: s.lateFeeRate !== undefined && s.lateFeeRate !== null ? String(s.lateFeeRate) : BUSINESS_DEFAULTS.lateFeeRate,
        contractLender: s.contractLender !== undefined ? !!s.contractLender : BUSINESS_DEFAULTS.contractLender,
        qr
    };
}

// ---- helpers other files (e.g. loans.js printouts) can call ----
function getBusinessQrImages() { return getBusinessProfile().qr.filter(q => q.src); }
function getBusinessPhonesText(sep) { return getBusinessProfile().phones.join(sep === undefined ? ' / ' : sep); }
function getBusinessTelegramUrl() { const p = getBusinessProfile(); return p.telegramUser ? 'https://t.me/' + encodeURIComponent(p.telegramUser) : ''; }

function bizContactLineHtml(p) {
    const parts = [];
    if (p.telegramLabel) parts.push(`<i class="fab fa-telegram"></i> Telegram: ${bizEsc(p.telegramLabel)}`);
    if (p.facebookLabel) parts.push(`<i class="fab fa-facebook"></i> Facebook: ${bizEsc(p.facebookLabel)}`);
    if (p.phones.length) parts.push(`<i class="fas fa-phone-alt"></i> ${p.phones.map(bizEsc).join(' - ')}`);
    return parts.join(' &nbsp;|&nbsp; ');
}

// QR source must be an embedded image or an https link (never "javascript:" etc.)
function bizSafeImageSrc(src) {
    return /^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+\/=]+$/.test(src || '') || /^https:\/\/[^\s"'<>]+$/.test(src || '') ? src : '';
}

// The block printed under every loan schedule (late-payment notice, how to pay, contact line, payment QR codes).
// Same wording as before; every business-specific part now comes from the profile.
function buildPrintFooterNoteHtml() {
    const p = getBusinessProfile();
    const tgAnchor = p.telegramUser ? `<a href="https://t.me/${encodeURIComponent(p.telegramUser)}">@${bizEsc(p.telegramUser)}</a>` : '';
    const tg = tgAnchor ? tgAnchor + (p.telegramLabel ? ` (${bizEsc(p.telegramLabel)})` : '') : '';
    const fb = p.facebookLabel ? `Facebook: ${bizEsc(p.facebookLabel)}` : '';
    const phones = p.phones.map(x => bizEsc(String(x).replace(/\s+/g, ''))).join(' / ');
    const rate = String(p.lateFeeRate || '').replace(/%/g, '').trim();

    const paras = [];
    if (rate) paras.push(`<p>ប្រសិនបើប្រាក់កម្ចីរបស់អ្នកមិនទាន់បានបង់ទាន់ពេលវេលា—សូមចងចាំថា ថ្លៃសេវាបន្ថែមលើការទូទាត់យឺតដែលមានអត្រា ${bizEsc(rate)}% ក្នុងមួយខែ នឹងត្រូវបានគណនាជារៀងរាល់ថ្ងៃ។ ដូច្នេះ សូមធ្វើការទូទាត់ឲ្យបានទាន់ពេលវេលា ដើម្បីជៀសវាងការគិតថ្លៃសេវាបន្ថែម និងរក្សាប្រវត្តិខ្ចីប្រាក់របស់អ្នក។</p>`);
    const sendTo = [fb, tg ? `តេលេក្រាម ${tg}` : ''].filter(Boolean).join(' ឬ ');
    if (sendTo) paras.push(`<p>សូមបញ្ជាក់រាល់ពេលបង់ប្រាក់៖ សូមពិនិត្យឈ្មោះគណនី និងលេខគណនីឲ្យបានច្បាស់លាស់ មុននឹងធ្វើការផ្ទេរប្រាក់។ បន្ទាប់ពីផ្ទេរប្រាក់រួច សូមផ្ញើវិក្កយបត្រ (Receipt) មកកាន់ ${sendTo}។</p>`);
    const contactBits = [tg ? `តេលេក្រាម ${tg}` : '', fb].filter(Boolean).join(' ឬ ');
    if (contactBits || phones) paras.push(`<p class="contact-line">សូមទាក់ទងមក ${contactBits}${phones ? ' — ខលទូរសព្ទ ' + phones : ''}</p>`);
    paras.push('<p>សូមអគុណ!</p>');

    const qrItems = p.qr.map(q => { const src = bizSafeImageSrc(q.src); return src ? `<div class="print-qr-item"><img src="${src}" alt="${bizEsc(q.label)}" /><div class="qr-label">${bizEsc(q.label)}</div></div>` : ''; }).join('');
    return `<div class="print-footer-note">${paras.join('')}</div>` + (qrItems ? `<div class="print-qr-section">${qrItems}</div>` : '');
}

// Contract (loans.js): fill the lender's details from the profile when switched on
function applyBusinessProfileToContract() {
    if (typeof CONTRACT_LENDER === 'undefined') return;
    const p = getBusinessProfile();
    if (!p.contractLender) return;
    CONTRACT_LENDER.name = p.companyName;
    CONTRACT_LENDER.address = p.address || '';
    CONTRACT_LENDER.phone = p.phones.join(' / ');
}

// ---------------------------------------------------------------------
// Apply the profile to the page (login contact + footers)
// ---------------------------------------------------------------------
function applyBusinessProfileToPage() {
    if (typeof document === 'undefined') return;
    const p = getBusinessProfile();
    const all = sel => Array.from(document.querySelectorAll(sel));
    const tg = getBusinessTelegramUrl();

    all('[data-biz="telegramLink"]').forEach(a => {
        if (tg) { a.setAttribute('href', tg); a.style.display = ''; } else { a.style.display = 'none'; }
    });
    all('[data-biz-block="phonesLine"]').forEach(el => {
        el.innerHTML = `<i class="fas fa-phone"></i> ${p.phones.map(bizEsc).join(' &nbsp;/&nbsp; ')}`;
    });
    const year = new Date().getFullYear();
    all('[data-biz-block="footerCopyright"]').forEach(el => {
        el.innerHTML = `&copy; <span class="footer-year">${year}</span> ${bizEsc(p.companyName)} — រក្សាសិទ្ធិគ្រប់យ៉ាង។`;
    });
    all('[data-biz-block="footerContact"]').forEach(el => { el.innerHTML = bizContactLineHtml(p); });
    applyBusinessProfileToContract();
}

// ---------------------------------------------------------------------
// Load (public, no login needed) and save (admin only)
// ---------------------------------------------------------------------
async function loadBusinessProfile() {
    try {
        if (typeof getSupabaseAuthConfig === 'function') {
            const { url, key } = getSupabaseAuthConfig();
            if (url && key) {
                const res = await fetch(`${url}/rest/v1/business_profile?select=data&id=eq.main`, {
                    headers: { apikey: key, Authorization: `Bearer ${key}` }
                });
                if (res.ok) {
                    const rows = await res.json();
                    if (rows && rows[0] && rows[0].data && typeof rows[0].data === 'object') __bizStored = rows[0].data;
                }   // not ok (table missing / no access yet): simply keep the defaults
            }
        }
    } catch (e) {
        console.warn('Business profile not loaded, using defaults:', e);
    }
    applyBusinessProfileToPage();
    renderBusinessProfileForm();
}

function renderBusinessProfileForm() {
    const card = document.getElementById('bizSettingsCard');
    if (!card) return;
    const allowed = typeof hasPermission === 'function' && typeof currentUser !== 'undefined' && currentUser && hasPermission('canManageSystem');
    card.style.display = allowed ? '' : 'none';
    if (!allowed) return;
    const p = getBusinessProfile();
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v == null ? '' : v; };
    set('bizCompanyName', p.companyName);
    set('bizPhone1', p.phones[0] || '');
    set('bizPhone2', p.phones[1] || '');
    set('bizTelegramUser', p.telegramUser);
    set('bizTelegramLabel', p.telegramLabel);
    set('bizFacebookLabel', p.facebookLabel);
    set('bizAddress', p.address);
    set('bizLateFeeRate', p.lateFeeRate);
    const cl = document.getElementById('bizContractLender'); if (cl) cl.checked = !!p.contractLender;
    p.qr.forEach((q, i) => {
        set(`bizQr${i + 1}Label`, q.label);
        const img = document.getElementById(`bizQr${i + 1}Preview`);
        const shown = (i in __bizPendingQr) ? (__bizPendingQr[i] || '') : (q.src || '');
        if (img) { img.src = shown; img.style.display = shown ? '' : 'none'; }
    });
}

// Choose a QR image: shrink it (max 500px) so it stays small in the database
function bizHandleQrFile(slot, input) {
    const file = input && input.files && input.files[0];
    if (!file) return;
    if (!/^image\//.test(file.type)) { showToast('សូមជ្រើសរើសឯកសាររូបភាព', 'error'); return; }
    const reader = new FileReader();
    reader.onload = () => {
        const img = new Image();
        img.onload = () => {
            const max = 500;
            const scale = Math.min(1, max / Math.max(img.width, img.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(img.width * scale);
            canvas.height = Math.round(img.height * scale);
            canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/png');
            if (dataUrl.length > 400000) { showToast('រូប QR ធំពេក សូមប្រើរូបតូចជាងនេះ', 'error'); return; }
            __bizPendingQr[slot] = dataUrl;
            renderBusinessProfileForm();
        };
        img.onerror = () => showToast('មិនអាចអានរូបភាពបានទេ', 'error');
        img.src = reader.result;
    };
    reader.readAsDataURL(file);
}

function bizClearQr(slot) {
    __bizPendingQr[slot] = '';                      // '' = remove this QR on the next save
    const f = document.getElementById(`bizQr${slot + 1}Label`); if (f) f.value = '';
    renderBusinessProfileForm();
}

function bizCollectForm() {
    const v = id => { const el = document.getElementById(id); return el ? String(el.value).trim() : ''; };
    const current = getBusinessProfile();           // what is shown now (defaults if nothing was saved yet)
    const qr = [0, 1].map(i => ({
        label: v(`bizQr${i + 1}Label`),
        src: (i in __bizPendingQr) ? (__bizPendingQr[i] || '') : (current.qr[i] ? current.qr[i].src : '')
    }));
    return {
        companyName: v('bizCompanyName'),
        phones: [v('bizPhone1'), v('bizPhone2')].filter(Boolean),
        telegramUser: v('bizTelegramUser').replace(/^@/, ''),
        telegramLabel: v('bizTelegramLabel'),
        facebookLabel: v('bizFacebookLabel'),
        address: v('bizAddress'),
        lateFeeRate: v('bizLateFeeRate').replace(/%/g, ''),
        contractLender: !!(document.getElementById('bizContractLender') && document.getElementById('bizContractLender').checked),
        qrConfigured: true,
        qr
    };
}

async function saveBusinessProfile() {
    if (typeof hasPermission !== 'function' || !hasPermission('canManageSystem')) { showToast('Permission Denied.', 'error'); return; }
    const data = bizCollectForm();
    if (!data.companyName) { showToast('សូមបញ្ចូលឈ្មោះអាជីវកម្ម', 'error'); return; }
    if (data.phones.length === 0) { showToast('សូមបញ្ចូលលេខទូរសព្ទយ៉ាងតិចមួយ', 'error'); return; }
    if (data.telegramUser && !/^[A-Za-z0-9_]{3,64}$/.test(data.telegramUser)) { showToast('Telegram username មិនត្រឹមត្រូវ (អក្សរ លេខ និង _ ប៉ុណ្ណោះ)', 'error'); return; }
    if (data.lateFeeRate && !(Number(data.lateFeeRate) >= 0 && Number(data.lateFeeRate) <= 100)) { showToast('អត្រាថ្លៃសេវាយឺតមិនត្រឹមត្រូវ (0-100)', 'error'); return; }
    try {
        await dbUpsertRows('business_profile', [{ id: 'main', data }]);
    } catch (e) {
        console.error(e);
        showToast('មិនអាចរក្សាទុកបានទេ (សូមពិនិត្យថាបានរត់ business_profile.sql ហើយ)', 'error');
        return;
    }
    __bizStored = data;
    __bizPendingQr = {};
    applyBusinessProfileToPage();
    renderBusinessProfileForm();
    showToast('បានរក្សាទុកព័ត៌មានអាជីវកម្ម', 'success');
}

async function resetBusinessProfile() {
    if (typeof hasPermission !== 'function' || !hasPermission('canManageSystem')) { showToast('Permission Denied.', 'error'); return; }
    if (!(await customConfirm('តើអ្នកចង់ត្រឡប់ទៅតម្លៃលំនាំដើមឬ?'))) return;
    try { await dbUpsertRows('business_profile', [{ id: 'main', data: {} }]); }
    catch (e) { console.error(e); showToast('មិនអាចត្រឡប់បានទេ', 'error'); return; }
    __bizStored = {}; __bizPendingQr = {};
    applyBusinessProfileToPage();
    renderBusinessProfileForm();
    showToast('បានត្រឡប់ទៅតម្លៃលំនាំដើម', 'info');
}

// ---------------------------------------------------------------------
// Start-up: show the saved profile on the login page, then reveal the editor once an admin is logged in
// ---------------------------------------------------------------------
(function startBusinessProfile() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const run = () => {
        loadBusinessProfile();
        setTimeout(loadBusinessProfile, 2500);          // the cloud settings may not be ready on the very first call
        let tries = 0;
        const t = setInterval(() => {
            tries++;
            if (typeof currentUser !== 'undefined' && currentUser) { clearInterval(t); renderBusinessProfileForm(); }
            else if (tries > 120) clearInterval(t);
        }, 2000);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();
