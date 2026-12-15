"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateInvoicePdf = generateInvoicePdf;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const pdfkit_1 = __importDefault(require("pdfkit"));
const outletCountry_1 = require("../utils/outletCountry");
/**
 * Generate a beautifully formatted PDF invoice using pdfkit
 * Supports A4, A5, and 80mm Thermal formats honoring designer template rules
 * @param saleHeader Sales Header record
 * @param saleItems Sales Items list
 * @returns Generated PDF bytes buffer
 */
function generateInvoicePdf(saleHeader, saleItems) {
    return new Promise((resolve, reject) => {
        try {
            const currencyCode = String(saleHeader.currency_code || '').toUpperCase();
            const formatter = /^[A-Z]{3}$/.test(currencyCode) && currencyCode !== 'XXX'
                ? new Intl.NumberFormat('en', { style: 'currency', currency: currencyCode, currencyDisplay: 'code' })
                : null;
            const money = (value) => {
                const amount = Number(value ?? 0);
                return formatter ? formatter.format(amount) : amount.toFixed(2);
            };
            const country = (0, outletCountry_1.outletCountryProfile)(saleHeader.billing_country).billing_country;
            const snapshot = saleHeader.local_tax_snapshot;
            const taxLabel = (0, outletCountry_1.outletTaxLabel)(country);
            const issuerLabel = {
                India: 'GSTIN', Japan: 'Issuer Registration No.', Canada: 'GST/HST Registration No.',
                Germany: 'VAT ID', France: 'VAT ID', Italy: 'VAT ID', 'United Kingdom': 'VAT Registration No.',
            }[country] || 'Tax ID';
            const profile = (0, outletCountry_1.outletCountryProfile)(country);
            const locale = {
                'United States': 'en-US', China: 'zh-CN', Germany: 'de-DE', Japan: 'ja-JP',
                'United Kingdom': 'en-GB', India: 'en-IN', France: 'fr-FR', Russia: 'ru-RU',
                Italy: 'it-IT', Canada: 'en-CA',
            }[country] || 'en';
            const issueDate = new Intl.DateTimeFormat(locale, { timeZone: snapshot?.time_zone || profile.time_zone }).format(new Date(saleHeader.sale_date || Date.now()));
            const snapshotLines = Array.isArray(snapshot?.lines) ? snapshot.lines : null;
            const taxTotal = snapshotLines
                ? snapshotLines.reduce((total, line) => total + Number(line.recorded_tax || 0), 0)
                : Number(saleHeader.total_tax ?? saleHeader.tax_amount ?? 0);
            let storedBreakup = Array.isArray(saleHeader.tax_breakup) ? saleHeader.tax_breakup : [];
            if (snapshotLines) {
                const totals = new Map();
                for (const line of snapshotLines) {
                    const parts = line.components.length ? line.components
                        : [{ code: line.treatment, label: line.treatment === 'EXEMPT' ? 'Exempt' : 'Zero-rated', rate: 0, amount: 0 }];
                    for (const part of parts) {
                        const key = JSON.stringify([part.code, part.rate]);
                        const total = totals.get(key) || { ...part, taxable_amount: 0, tax_amount: 0 };
                        total.taxable_amount += line.base;
                        total.tax_amount += part.amount;
                        totals.set(key, total);
                    }
                }
                storedBreakup = [...totals.values()];
            }
            const formatRate = new Intl.NumberFormat('en', { maximumFractionDigits: 4 });
            const taxDetails = storedBreakup.flatMap(row => {
                const base = row?.taxable_amount ?? row?.taxableAmount;
                const amount = row?.tax_amount ?? row?.taxAmount;
                if (base == null || amount == null || row.rate == null ||
                    ![base, amount, row.rate].every(value => Number.isFinite(Number(value))))
                    return [];
                const label = String(row.label || row.code || taxLabel)
                    .replace(/\s*\(?\d+(?:\.\d+)?%\)?\s*$/, '');
                return [`${label} ${formatRate.format(Number(row.rate))}% | Base ${money(base)} | Tax ${money(amount)}`];
            });
            const possibleFontDirs = [
                path_1.default.resolve(__dirname, '../assets/fonts'),
                path_1.default.resolve(__dirname, '../../assets/fonts'),
                path_1.default.resolve(__dirname, '../../../backend/assets/fonts'),
                path_1.default.resolve(process.cwd(), 'assets/fonts'),
                path_1.default.resolve(process.cwd(), 'backend/assets/fonts'),
            ];
            let fontBoldPath = null;
            let fontRegularPath = null;
            for (const fDir of possibleFontDirs) {
                const b = path_1.default.join(fDir, 'Roboto-Bold.ttf');
                const r = path_1.default.join(fDir, 'Roboto-Regular.ttf');
                if (fs_1.default.existsSync(b) && fs_1.default.existsSync(r)) {
                    fontBoldPath = b;
                    fontRegularPath = r;
                    break;
                }
            }
            // Determine active print format (A4, A5, or THERMAL_80)
            const rawFormat = (saleHeader.bill_format || saleHeader.billFormat || 'A4').toString().trim().toUpperCase();
            const isThermal = rawFormat.includes('80') || rawFormat.includes('THERMAL') || rawFormat.includes('76') || rawFormat.includes('58');
            const isA5 = !isThermal && rawFormat.includes('A5');
            // Pick applicable template configuration
            const tmplConfig = isThermal
                ? (saleHeader.receipt_template_config || {})
                : (isA5 ? (saleHeader.a5_template_config || {}) : (saleHeader.a4_template_config || {}));
            const showBrand = tmplConfig.show_brand ?? (saleHeader.show_brand ?? (saleHeader.showBrandName ?? true));
            const showHsn = country === 'India' && (tmplConfig.show_hsn_code ?? (saleHeader.show_hsn_code ?? true));
            const showDiscounts = tmplConfig.show_item_discount ?? tmplConfig.show_item_discounts ?? true;
            const showTaxBreakup = Boolean(snapshot) || (tmplConfig.show_tax_breakup ?? true);
            const showPhone = tmplConfig.show_phone ?? (saleHeader.show_phone ?? true);
            const showEmail = tmplConfig.show_email ?? (saleHeader.show_email ?? true);
            const showWebsite = tmplConfig.show_website ?? (saleHeader.show_website ?? true);
            const showPaymentMode = tmplConfig.show_payment_mode !== false;
            const showPlaceOfSupply = tmplConfig.show_place_of_supply !== false;
            const showCashier = tmplConfig.show_cashier !== false;
            const storePhone = (tmplConfig.phone || saleHeader.outlet_phone || saleHeader.mobile || '').toString().trim();
            const storeEmail = (tmplConfig.email || saleHeader.outlet_email || saleHeader.email || '').toString().trim();
            const storeWebsite = (tmplConfig.website || saleHeader.outlet_website || saleHeader.website || '').toString().trim();
            const showFssai = country === 'India' && tmplConfig.show_fssai !== false;
            const showDrugLicense = (tmplConfig.show_drug_license !== false) && (tmplConfig.show_dl_no !== false);
            const fssaiNo = (tmplConfig.fssai_no || saleHeader.fssai_no || saleHeader.fssai || '').toString().trim();
            const dlNo = (tmplConfig.drug_license_no || tmplConfig.dl_no || saleHeader.drug_license_no || saleHeader.dl_no || '').toString().trim();
            const docOptions = {};
            if (isThermal) {
                // Standard 80mm thermal roll: 80mm = ~226.77 pt
                const thermalWidth = 226.77;
                const estimatedHeight = Math.max(380, 240 + ((saleItems || []).length * 34) + taxDetails.length * 24);
                docOptions.size = [thermalWidth, estimatedHeight];
                docOptions.margin = 10;
            }
            else if (isA5) {
                // A5 sheet: 419.53 x 595.28 pt
                docOptions.size = 'A5';
                docOptions.margin = 22;
            }
            else {
                // A4 standard: 595.28 x 841.89 pt
                docOptions.size = 'A4';
                docOptions.margin = 36;
            }
            if (fontRegularPath) {
                docOptions.font = fontRegularPath;
            }
            const doc = new pdfkit_1.default(docOptions);
            const buffers = [];
            doc.on('data', buffers.push.bind(buffers));
            doc.on('error', reject);
            doc.on('end', () => {
                const pdfData = Buffer.concat(buffers);
                resolve(pdfData);
            });
            let fontBold = 'Helvetica-Bold';
            let fontRegular = 'Helvetica';
            if (fontBoldPath && fontRegularPath) {
                doc.registerFont('Roboto-Bold', fontBoldPath);
                doc.registerFont('Roboto-Regular', fontRegularPath);
                fontBold = 'Roboto-Bold';
                fontRegular = 'Roboto-Regular';
            }
            const pageWidth = doc.page.width;
            const margin = isThermal ? 10 : (isA5 ? 22 : 36);
            const contentWidth = pageWidth - (margin * 2);
            // =========================================================================
            // THERMAL 80MM LAYOUT
            // =========================================================================
            if (isThermal) {
                const storeTitle = (snapshot?.legal_name || tmplConfig.header_title || saleHeader.outlet_name || `OUTLET #${saleHeader.outlet_id || '1'}`).toString().toUpperCase();
                const invHeading = (tmplConfig.invoice_title || 'TAX INVOICE').toString().toUpperCase();
                const addressText = snapshot?.address || tmplConfig.header_subtext || saleHeader.outlet_address || '';
                const taxReg = snapshot ? (snapshot.registration ? `${issuerLabel}: ${snapshot.registration}` : '')
                    : tmplConfig.tax_reg_no || saleHeader.tax_reg_no || '';
                doc.fillColor('#000000').fontSize(11).font(fontBold).text(storeTitle, margin, doc.y, { width: contentWidth, align: 'center' });
                if (addressText) {
                    doc.fontSize(7.5).font(fontRegular).text(addressText, margin, doc.y, { width: contentWidth, align: 'center' });
                }
                if (showPhone && storePhone) {
                    doc.fontSize(7.5).font(fontRegular).text('Phone: ' + storePhone, margin, doc.y, { width: contentWidth, align: 'center' });
                }
                if (showEmail && storeEmail) {
                    doc.fontSize(7.5).font(fontRegular).text('Email: ' + storeEmail, margin, doc.y, { width: contentWidth, align: 'center' });
                }
                if (showWebsite && storeWebsite) {
                    doc.fontSize(7.5).font(fontRegular).text('Website: ' + storeWebsite, margin, doc.y, { width: contentWidth, align: 'center' });
                }
                if (taxReg) {
                    doc.fontSize(7.5).font(fontBold).text(taxReg, margin, doc.y, { width: contentWidth, align: 'center' });
                }
                if (showFssai && fssaiNo) {
                    doc.fontSize(7.5).font(fontRegular).text('FSSAI: ' + fssaiNo, margin, doc.y, { width: contentWidth, align: 'center' });
                }
                if (showDrugLicense && dlNo) {
                    doc.fontSize(7.5).font(fontBold).text('DL No: ' + dlNo, margin, doc.y, { width: contentWidth, align: 'center' });
                }
                doc.moveDown(0.3);
                doc.fontSize(9).font(fontBold).text(invHeading, margin, doc.y, { width: contentWidth, align: 'center' });
                doc.moveDown(0.3);
                // Dashed separator
                doc.fontSize(8).font(fontRegular).text('-'.repeat(44), margin, doc.y, { width: contentWidth, align: 'center' });
                // Metadata
                doc.fontSize(7.5).font(fontRegular);
                doc.text(`Bill: ${saleHeader.sale_no || 'N/A'}`);
                const cashierSuffix = (showCashier && (saleHeader.cashier_name || saleHeader.created_by)) ? ` | Cashier: ${saleHeader.cashier_name || saleHeader.created_by}` : '';
                if (showPaymentMode) {
                    doc.text(`Date: ${issueDate} | Mode: ${saleHeader.payment_mode || 'Cash'}${cashierSuffix}`);
                }
                else {
                    doc.text(`Date: ${issueDate}${cashierSuffix}`);
                }
                if (snapshot?.region)
                    doc.text(`Tax region: ${snapshot.region}`);
                if (saleHeader.customer_name && saleHeader.customer_name !== 'Walk-in Customer') {
                    doc.text(`Customer: ${saleHeader.customer_name}`);
                }
                doc.text('-'.repeat(44), margin, doc.y, { width: contentWidth, align: 'center' });
                // Items list
                for (const item of (saleItems || [])) {
                    const baseName = (item.item_name || item.itemName || item.item_code || item.itemCode || 'Item').toString().trim();
                    const brand = (item.brand || item.item_brand || '').toString().trim();
                    const displayName = (showBrand && brand && !baseName.toLowerCase().startsWith(brand.toLowerCase()))
                        ? `${brand} - ${baseName}`
                        : baseName;
                    const qty = Number(item.qty || 1).toFixed(2);
                    const rate = money(item.rate);
                    const lineTotal = money(item.line_total ?? (Number(qty) * Number(item.rate || 0)));
                    const lineY = doc.y;
                    doc.font(fontBold).fontSize(8).text(displayName, margin, lineY, { width: contentWidth - 55 });
                    doc.text(lineTotal, margin, lineY, { width: contentWidth, align: 'right' });
                    // Detail line
                    const hsnPart = (showHsn && (item.hsn_code || item.hsnSacCode)) ? `HSN ${item.hsn_code || item.hsnSacCode} | ` : '';
                    doc.font(fontRegular).fontSize(7).fillColor('#4b5563');
                    doc.text(`${hsnPart}${qty} x ${rate}`, margin, doc.y);
                    doc.fillColor('#000000');
                    doc.moveDown(0.2);
                }
                doc.fontSize(8).font(fontRegular).text('-'.repeat(44), margin, doc.y, { width: contentWidth, align: 'center' });
                // Totals
                const netAmount = money(saleHeader.net_amount ?? saleHeader.total_amount);
                const subTotal = money(saleHeader.sub_total ?? saleHeader.amount ?? saleHeader.net_amount ?? saleHeader.total_amount);
                doc.fontSize(8).font(fontRegular);
                const subY = doc.y;
                doc.text('Subtotal:', margin, subY);
                doc.text(subTotal, margin, subY, { width: contentWidth, align: 'right' });
                if (showTaxBreakup && taxTotal) {
                    const taxY = doc.y;
                    doc.text(`${taxLabel}:`, margin, taxY);
                    doc.text(money(taxTotal), margin, taxY, { width: contentWidth, align: 'right' });
                }
                if (showTaxBreakup) {
                    for (const detail of taxDetails) {
                        doc.text(detail, margin, doc.y, { width: contentWidth });
                    }
                }
                doc.fontSize(9.5).font(fontBold);
                const netY = doc.y + 2;
                doc.text('NET TOTAL:', margin, netY);
                doc.text(netAmount, margin, netY, { width: contentWidth, align: 'right' });
                doc.moveDown(0.5);
                const footerText = tmplConfig.footer_note || 'Thank you for shopping with us!';
                doc.fontSize(7.5).font(fontRegular).text(footerText, margin, doc.y, { width: contentWidth, align: 'center' });
                doc.end();
                return;
            }
            // =========================================================================
            // A4 / A5 STANDARD TAX INVOICE LAYOUT
            // =========================================================================
            const themeColor = isA5 ? '#0B5CAD' : '#1e3a8a';
            const titleFontSize = isA5 ? 18 : 22;
            const docTitle = (tmplConfig.invoice_title || 'TAX INVOICE').toString().toUpperCase();
            const storeName = snapshot?.legal_name || tmplConfig.header_title || saleHeader.outlet_name || 'RETAIL POS STORE';
            const storeAddress = snapshot?.address || tmplConfig.header_subtext || saleHeader.outlet_address || '';
            const taxReg = snapshot ? (snapshot.registration ? `${issuerLabel}: ${snapshot.registration}` : '')
                : tmplConfig.tax_reg_no || saleHeader.tax_reg_no || '';
            // Header Banner
            doc.fillColor(themeColor).fontSize(titleFontSize).font(fontBold).text(docTitle, margin, margin, { width: contentWidth, align: 'right' });
            doc.fillColor('#64748B').fontSize(isA5 ? 8 : 9).font(fontRegular).text(storeName, margin, doc.y, { width: contentWidth, align: 'right' });
            if (storeAddress) {
                doc.text(storeAddress, margin, doc.y, { width: contentWidth, align: 'right' });
            }
            if (showPhone && storePhone) {
                doc.text('Contact: ' + storePhone, margin, doc.y, { width: contentWidth, align: 'right' });
            }
            if (showEmail && storeEmail) {
                doc.text('Email: ' + storeEmail, margin, doc.y, { width: contentWidth, align: 'right' });
            }
            if (showWebsite && storeWebsite) {
                doc.text('Website: ' + storeWebsite, margin, doc.y, { width: contentWidth, align: 'right' });
            }
            if (taxReg) {
                doc.font(fontBold).text(taxReg, margin, doc.y, { width: contentWidth, align: 'right' });
            }
            if (showFssai && fssaiNo) {
                doc.font(fontRegular).text('FSSAI: ' + fssaiNo, margin, doc.y, { width: contentWidth, align: 'right' });
            }
            if (showDrugLicense && dlNo) {
                doc.font(fontBold).text('DL No: ' + dlNo, margin, doc.y, { width: contentWidth, align: 'right' });
            }
            doc.moveDown(1.2);
            // Billed From & Billed To
            const startY = doc.y;
            const colWidth = (contentWidth - 20) / 2;
            doc.fillColor('#1F2937').fontSize(isA5 ? 9.5 : 10.5).font(fontBold).text('Billed From:', margin, startY);
            doc.font(fontRegular).fontSize(isA5 ? 8 : 9).text(`Store / Outlet: ${saleHeader.outlet_id || '1'}`);
            if (showPlaceOfSupply && country)
                doc.text(`Outlet Country: ${country}`);
            if (snapshot?.region)
                doc.text(`Tax region: ${snapshot.region}`);
            doc.font(fontBold).fontSize(isA5 ? 9.5 : 10.5).text('Billed To (Customer):', margin + colWidth + 20, startY);
            doc.font(fontRegular).fontSize(isA5 ? 8 : 9).text(`Name: ${saleHeader.customer_name || 'Walk-in Customer'}`);
            if (saleHeader.customer_phone)
                doc.text(`Phone: ${saleHeader.customer_phone}`);
            if (saleHeader.customer_gstin)
                doc.text(`Tax ID: ${saleHeader.customer_gstin}`);
            doc.moveDown(1.5);
            // Transaction Details Strip
            const transY = doc.y;
            doc.rect(margin, transY, contentWidth, isA5 ? 18 : 22).fill('#F8FAFC');
            doc.fillColor('#334155').font(fontBold).fontSize(isA5 ? 7.5 : 8.5);
            doc.text(`Invoice: ${saleHeader.sale_no || 'N/A'}`, margin + 8, transY + (isA5 ? 4 : 6));
            doc.text(`Date: ${issueDate}`, margin + (contentWidth * 0.4), transY + (isA5 ? 4 : 6));
            if (showCashier && (saleHeader.cashier_name || saleHeader.created_by)) {
                doc.text(`Cashier: ${saleHeader.cashier_name || saleHeader.created_by}`, margin + (contentWidth * 0.55), transY + (isA5 ? 4 : 6));
            }
            if (showPaymentMode) {
                doc.text(`Mode: ${saleHeader.payment_mode || 'Cash'}`, margin + (contentWidth * 0.78), transY + (isA5 ? 4 : 6));
            }
            doc.y = transY + (isA5 ? 24 : 28);
            // Table Columns layout
            let currentY = doc.y;
            const hsnWidth = showHsn ? (isA5 ? 55 : 70) : 0;
            const qtyWidth = isA5 ? 40 : 50;
            const rateWidth = isA5 ? 60 : 75;
            const totalWidth = isA5 ? 65 : 85;
            const descWidth = contentWidth - hsnWidth - qtyWidth - rateWidth - totalWidth;
            // Table Header
            doc.rect(margin, currentY, contentWidth, isA5 ? 18 : 20).fill('#F1F5F9');
            doc.fillColor('#1E293B').font(fontBold).fontSize(isA5 ? 8 : 9);
            let curX = margin + 6;
            doc.text('Item Description', curX, currentY + 5, { width: descWidth });
            curX += descWidth;
            if (showHsn) {
                doc.text('HSN/SAC', curX, currentY + 5, { width: hsnWidth });
                curX += hsnWidth;
            }
            doc.text('Qty', curX, currentY + 5, { width: qtyWidth, align: 'center' });
            curX += qtyWidth;
            doc.text('Rate', curX, currentY + 5, { width: rateWidth, align: 'right' });
            curX += rateWidth;
            doc.text('Amount', curX, currentY + 5, { width: totalWidth - 6, align: 'right' });
            currentY += isA5 ? 18 : 20;
            // Table Data Rows
            doc.fillColor('#374151').font(fontRegular).fontSize(isA5 ? 7.5 : 8.5);
            let index = 0;
            for (const item of (saleItems || [])) {
                const rowHeight = isA5 ? 18 : 20;
                if (currentY + rowHeight > doc.page.height - margin) {
                    doc.addPage();
                    currentY = margin;
                }
                if (index % 2 === 1) {
                    doc.rect(margin, currentY, contentWidth, rowHeight).fill('#F8FAFC');
                    doc.fillColor('#374151');
                }
                const baseName = (item.item_name || item.itemName || item.item_code || item.itemCode || 'Item').toString().trim();
                const brand = (item.brand || item.item_brand || '').toString().trim();
                const displayName = (showBrand && brand && !baseName.toLowerCase().startsWith(brand.toLowerCase()))
                    ? `${brand} - ${baseName}`
                    : baseName;
                const qty = Number(item.qty || 1).toFixed(2);
                const rate = money(item.rate);
                const lineTotal = money(item.line_total ?? (Number(qty) * Number(item.rate || 0)));
                const hsnVal = (item.hsn_code || item.hsnSacCode || '--').toString().trim();
                let rx = margin + 6;
                doc.text(displayName, rx, currentY + 4, { width: descWidth, lineBreak: false });
                rx += descWidth;
                if (showHsn) {
                    doc.text(hsnVal, rx, currentY + 4, { width: hsnWidth });
                    rx += hsnWidth;
                }
                doc.text(qty, rx, currentY + 4, { width: qtyWidth, align: 'center' });
                rx += qtyWidth;
                doc.text(rate, rx, currentY + 4, { width: rateWidth, align: 'right' });
                rx += rateWidth;
                doc.text(lineTotal, rx, currentY + 4, { width: totalWidth - 6, align: 'right' });
                currentY += rowHeight;
                index++;
            }
            doc.y = currentY + 12;
            if (showTaxBreakup && taxDetails.length) {
                doc.fillColor('#334155').font(fontRegular).fontSize(isA5 ? 7.5 : 8.5);
                if (doc.y + 18 > doc.page.height - margin)
                    doc.addPage();
                for (const detail of taxDetails) {
                    doc.text(detail, margin, doc.y, { width: contentWidth });
                }
                doc.moveDown(0.5);
            }
            if (doc.y + (isA5 ? 54 : 64) > doc.page.height - margin)
                doc.addPage();
            // Totals Box
            const totalsBoxWidth = isA5 ? 180 : 220;
            const totalsBoxX = margin + contentWidth - totalsBoxWidth;
            const totalsBoxY = doc.y;
            doc.rect(totalsBoxX, totalsBoxY, totalsBoxWidth, isA5 ? 54 : 64).fill('#F8FAFC');
            doc.fillColor('#1E293B').font(fontBold).fontSize(isA5 ? 8 : 9);
            const netAmount = money(saleHeader.net_amount ?? saleHeader.total_amount);
            const subTotal = money(saleHeader.sub_total ?? saleHeader.amount ?? saleHeader.net_amount ?? saleHeader.total_amount);
            doc.text('Subtotal:', totalsBoxX + 10, totalsBoxY + 8);
            doc.text(subTotal, totalsBoxX + 10, totalsBoxY + 8, { width: totalsBoxWidth - 20, align: 'right' });
            if (showTaxBreakup && taxTotal) {
                doc.font(fontRegular).fontSize(isA5 ? 7.5 : 8.5);
                doc.text(`${taxLabel}:`, totalsBoxX + 10, totalsBoxY + (isA5 ? 22 : 26));
                doc.text(money(taxTotal), totalsBoxX + 10, totalsBoxY + (isA5 ? 22 : 26), { width: totalsBoxWidth - 20, align: 'right' });
            }
            doc.fontSize(isA5 ? 9.5 : 11).fillColor('#15803D').font(fontBold);
            doc.text('Net Total:', totalsBoxX + 10, totalsBoxY + (isA5 ? 36 : 42));
            doc.text(netAmount, totalsBoxX + 10, totalsBoxY + (isA5 ? 36 : 42), { width: totalsBoxWidth - 20, align: 'right' });
            // Bank settlement & Terms note
            const notesY = totalsBoxY;
            const notesWidth = contentWidth - totalsBoxWidth - 16;
            if (notesWidth > 100) {
                doc.fillColor('#64748B').fontSize(isA5 ? 7 : 8).font(fontRegular);
                const bankInfo = tmplConfig.bank_name ? `Bank: ${tmplConfig.bank_name} | Acc: ${tmplConfig.bank_account_no || '--'}` : '';
                const termsInfo = tmplConfig.terms_and_conditions || 'Goods once sold will not be accepted back without inspection.';
                if (bankInfo) {
                    doc.text(bankInfo, margin, notesY, { width: notesWidth });
                }
                doc.text(termsInfo, margin, notesY + (bankInfo ? 14 : 0), { width: notesWidth });
            }
            // Footer note
            const footerText = tmplConfig.footer_note || 'Thank you for your business! This is a computer generated invoice record.';
            doc.fillColor('#94A3B8').fontSize(isA5 ? 7 : 7.5).font(fontRegular);
            const footerY = Math.max(doc.y, totalsBoxY + (isA5 ? 54 : 64)) + 10;
            if (footerY + doc.heightOfString(footerText, { width: contentWidth }) > doc.page.height - margin) {
                doc.addPage();
                doc.text(footerText, margin, margin, { align: 'center', width: contentWidth });
            }
            else {
                doc.text(footerText, margin, footerY, { align: 'center', width: contentWidth });
            }
            doc.end();
        }
        catch (e) {
            reject(e);
        }
    });
}
exports.default = {
    generateInvoicePdf
};
