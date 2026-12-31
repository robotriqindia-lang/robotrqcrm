const express = require('express');
const router = express.Router();
const SalesLead = require('../models/SalesLead');
const Customer = require('../models/Customer');
const ServiceReport = require('../models/ServiceReport');
const { resolveActor, postTeamEvent } = require('../utils/teamChatHelper');
const { resolveRequestCompany, buildCompanyQuery } = require('../utils/companyHelper');

// Helper to sync Customer data when Sale Created
const syncCustomerSaleData = async (lead, saleData) => {
    try {
        const custCompany = lead.company || 'Mine Power';
        let customerId = lead.customer;
        // If not linked to Customer, find or create customer inside the lead's own company
        if (!customerId) {
            let cust = null;
            if (lead.phone && lead.phone.trim()) {
                cust = await Customer.findOne({ company: custCompany, phone: lead.phone.trim() });
            }
            if (!cust && lead.companyName && lead.companyName.trim()) {
                cust = await Customer.findOne({ company: custCompany, companyName: new RegExp(`^${lead.companyName.trim()}$`, 'i') });
            }
            if (!cust && lead.customerName && lead.customerName.trim()) {
                cust = await Customer.findOne({ company: custCompany, customerName: new RegExp(`^${lead.customerName.trim()}$`, 'i') });
            }
            if (!cust && (lead.customerName || lead.companyName)) {
                cust = await Customer.create({
                    company: custCompany,
                    companyName: lead.companyName || '',
                    customerName: lead.customerName || lead.companyName || 'Unknown Customer',
                    phone: lead.phone || '',
                    email: lead.email || '',
                    address: ''
                });
            }
            if (cust) {
                customerId = cust._id;
                await SalesLead.findByIdAndUpdate(lead._id, { customer: customerId });
            }
        }

        if (customerId) {
            const billNo = saleData.billNo || lead.billNo || '';
            const billAmount = Number(saleData.fullPayment !== undefined ? saleData.fullPayment : (saleData.billAmount !== undefined ? saleData.billAmount : lead.fullPayment)) || 0;
            const advance = Number(saleData.advancePayment !== undefined ? saleData.advancePayment : lead.advancePayment) || 0;
            const balance = billAmount - advance;
            const saleDate = saleData.saleCreatedDate || lead.saleCreatedDate || new Date();

            await Customer.findByIdAndUpdate(customerId, {
                $set: {
                    billNo: billNo,
                    lastBillNo: billNo,
                    lastSaleDate: saleDate,
                    lastBillAmount: billAmount,
                    lastAdvancePayment: advance,
                    lastBalancePayment: balance
                }
            });

            // Recalculate totals for this customer across all closed leads
            const allLeads = await SalesLead.find({ 
                $or: [{ customer: customerId }, { phone: lead.phone }] 
            });
            const closedLeads = allLeads.filter(l => l.status === 'Sale Created' || l.status === 'Full Payment Received' || l.accountCompleted);
            const totalSales = closedLeads.reduce((sum, l) => sum + (Number(l.fullPayment) || Number(l.billAmount) || 0), 0);
            const totalAdv = closedLeads.reduce((sum, l) => sum + (Number(l.advancePayment) || 0), 0);
            
            await Customer.findByIdAndUpdate(customerId, {
                totalSalesValue: totalSales,
                totalAdvance: totalAdv,
                balanceDue: totalSales - totalAdv
            });
        }
    } catch (err) {
        console.error("Error syncing customer sale data:", err);
    }
};

// 1. Get all leads (Company Scoped)
router.get('/', async (req, res) => {
    try {
        const filter = buildCompanyQuery(req);
        const leads = await SalesLead.find(filter)
            .populate('customer')
            .populate('assignedEmployee')
            .populate('assignedEmployees')
            .sort({ createdAt: -1 });
        res.status(200).json({ success: true, data: leads });
    } catch (error) {
        res.status(500).json({ success: false, message: "Error fetching leads" });
    }
});

// 2. Create new lead (Auto-generate enquiryId)
router.post('/', async (req, res) => {
    try {
        // Find the latest ENQ id explicitly (sorting by enquiryId to correctly get the highest number)
        const lastLead = await SalesLead.findOne({}, { enquiryId: 1 }).sort({ enquiryId: -1 });
        let nextIdNumber = 1;
        if (lastLead && lastLead.enquiryId && lastLead.enquiryId.startsWith('ENQ-')) {
            const lastIdNum = parseInt(lastLead.enquiryId.split('-')[1]);
            if (!isNaN(lastIdNum)) {
                nextIdNumber = lastIdNum + 1;
            }
        } else {
            const count = await SalesLead.countDocuments();
            nextIdNumber = count + 1;
        }
        const nextId = `ENQ-${nextIdNumber.toString().padStart(3, '0')}`;
        
        if (Array.isArray(req.body.assignedEmployees) && req.body.assignedEmployees.length > 0) {
            req.body.assignedEmployee = req.body.assignedEmployee || req.body.assignedEmployees[0];
        } else if (!req.body.assignedEmployee) {
            delete req.body.assignedEmployee;
        }
        if (req.body.fullPayment !== undefined || req.body.billAmount !== undefined) {
            const bill = Number(req.body.fullPayment !== undefined ? req.body.fullPayment : req.body.billAmount) || 0;
            const adv = Number(req.body.advancePayment !== undefined ? req.body.advancePayment : 0) || 0;
            req.body.billAmount = bill;
            req.body.fullPayment = bill;
            req.body.balancePayment = bill - adv;
        }
        if (req.body.status === 'Lost Lead' && req.body.lostReason) {
            req.body.lostDate = req.body.lostDate || new Date();
            const currentDetails = req.body.enquiryDetails || '';
            if (!currentDetails.includes(req.body.lostReason)) {
                req.body.enquiryDetails = currentDetails 
                    ? `${currentDetails}\n\n[Lost Lead Reason: ${req.body.lostReason}]` 
                    : `Lost Lead Reason: ${req.body.lostReason}`;
            }
        }
        if (req.body.status === 'Sale Created') {
            const billNo = String(req.body.billNo || '').trim();
            const billAmt = Number(req.body.fullPayment !== undefined ? req.body.fullPayment : (req.body.billAmount || 0)) || 0;
            if (!billNo || billAmt <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Bill No and Bill Amount (greater than ₹0) are required before creating a Sale!'
                });
            }
            req.body.saleCreatedDate = req.body.saleCreatedDate || new Date();
        }
        const resolvedCompany = (req.body.company === 'Mine Power' || req.body.company === 'Robotriq')
            ? req.body.company
            : resolveRequestCompany(req, 'Mine Power');
        const newLead = await SalesLead.create({ ...req.body, company: resolvedCompany, enquiryId: nextId });
        if (newLead.status === 'Sale Created') {
            await syncCustomerSaleData(newLead, req.body);
        }

        // Auto-log Enquiry Added into Team Chat with timestamp
        const actor = await resolveActor(req, 'Sales Team');
        const custName = newLead.companyName || newLead.customerName || 'Customer';
        const scopeStr = newLead.application ? ` — ${newLead.application}` : '';
        const detailsStr = newLead.enquiryDetails ? ` | Details: ${String(newLead.enquiryDetails).replace(/\s+/g, ' ').trim().slice(0, 120)}` : '';
        await postTeamEvent({
            req,
            company: resolvedCompany,
            eventType: 'enquiry_added',
            message: `🆕 ${actor.name} added Enquiry ${newLead.enquiryId} (${newLead.status || 'New'}) — ${custName}${scopeStr}${detailsStr}`,
            eventData: {
                leadId: newLead._id,
                enquiryId: newLead.enquiryId,
                customer: custName,
                type: newLead.type || 'Enquiry'
            }
        });

        res.status(201).json({ success: true, data: newLead });
    } catch (error) {
        console.error("Error creating lead:", error);
        res.status(500).json({ success: false, message: "Error creating lead", error: error.message });
    }
});

// 3. Update lead (e.g., status update)
router.put('/:id', async (req, res) => {
    try {
        const existingLead = await SalesLead.findById(req.params.id).populate('customer').lean();
        if (!existingLead) {
            return res.status(404).json({ success: false, message: "Lead not found" });
        }

        if (Array.isArray(req.body.assignedEmployees) && req.body.assignedEmployees.length > 0) {
            req.body.assignedEmployee = req.body.assignedEmployee || req.body.assignedEmployees[0];
        } else if (req.body.assignedEmployee === '') {
            req.body.assignedEmployee = null;
        }
        if (req.body.fullPayment !== undefined || req.body.billAmount !== undefined) {
            const bill = Number(req.body.fullPayment !== undefined ? req.body.fullPayment : req.body.billAmount) || 0;
            const adv = Number(req.body.advancePayment !== undefined ? req.body.advancePayment : 0) || 0;
            req.body.billAmount = bill;
            req.body.fullPayment = bill;
            req.body.balancePayment = bill - adv;
        }
        if (req.body.status === 'Lost Lead') {
            req.body.lostDate = req.body.lostDate || new Date();
            if (req.body.lostReason) {
                const currentDetails = req.body.enquiryDetails !== undefined ? req.body.enquiryDetails : (existingLead?.enquiryDetails || '');
                if (!currentDetails.includes(req.body.lostReason)) {
                    req.body.enquiryDetails = currentDetails 
                        ? `${currentDetails}\n\n[Lost Lead Reason: ${req.body.lostReason}]` 
                        : `Lost Lead Reason: ${req.body.lostReason}`;
                }
            }
        }
        if (req.body.status === 'Sale Created') {
            const effectiveBillNo = String(
                req.body.billNo !== undefined ? req.body.billNo : (existingLead.billNo || '')
            ).trim();
            const effectiveBillAmt = Number(
                req.body.fullPayment !== undefined
                    ? req.body.fullPayment
                    : (req.body.billAmount !== undefined ? req.body.billAmount : (existingLead.fullPayment || existingLead.billAmount || 0))
            ) || 0;

            if (!effectiveBillNo || effectiveBillAmt <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Bill No and Bill Amount (greater than ₹0) are required before changing status to Sale Created!'
                });
            }
            const effAdv = Number(req.body.advancePayment !== undefined ? req.body.advancePayment : existingLead.advancePayment) || 0;
            req.body.billAmount = effectiveBillAmt;
            req.body.fullPayment = effectiveBillAmt;
            req.body.balancePayment = Math.max(0, effectiveBillAmt - effAdv);
            if (!existingLead.saleCreatedDate && !req.body.saleCreatedDate) {
                req.body.saleCreatedDate = new Date();
            }
        }
        if (String(req.body.status || '').trim().toLowerCase() === 'full payment received') {
            const effSale = Number(
                req.body.fullPayment !== undefined
                    ? req.body.fullPayment
                    : (req.body.billAmount !== undefined ? req.body.billAmount : (existingLead.fullPayment || existingLead.billAmount || 0))
            ) || 0;
            const effAdv = Number(
                req.body.advancePayment !== undefined ? req.body.advancePayment : (existingLead.advancePayment || 0)
            ) || 0;
            const effBal = Math.round((effSale - effAdv) * 100) / 100;
            if (effSale <= 0 || effBal !== 0 || effAdv !== effSale) {
                return res.status(400).json({
                    success: false,
                    message: 'Full Payment Received requires Balance = ₹0 and Advance Amount equal to Sale Amount!'
                });
            }
            req.body.billAmount = effSale;
            req.body.fullPayment = effSale;
            req.body.advancePayment = effSale;
            req.body.balancePayment = 0;
            req.body.accountCompleted = true;
            req.body.accountCompletedDate = req.body.accountCompletedDate || new Date();
            req.body.paymentReceivedDate = req.body.paymentReceivedDate || new Date();
        }
        const updatedLead = await SalesLead.findByIdAndUpdate(req.params.id, req.body, { new: true }).populate('customer');
        if (req.body.status && updatedLead) {
            await ServiceReport.updateMany(
                { $or: [{ leadId: updatedLead._id }, { enquiryId: updatedLead.enquiryId }] },
                { $set: { status: req.body.status } }
            ).catch(() => {});
        }
        if (req.body.status === 'Sale Created' || (updatedLead && updatedLead.status === 'Sale Created')) {
            await syncCustomerSaleData(updatedLead, req.body);
        }

        // Auto-log ALL Enquiry status changes into Mine Power Team Feed & Chat (NO Amt/Adv/Bal/Bank!)
        const prevNorm = String(existingLead.status || '').trim().toLowerCase();
        const nextNorm = String(updatedLead?.status || '').trim().toLowerCase();
        const statusChanged = Boolean(req.body.status) && updatedLead && prevNorm !== nextNorm;

        if (statusChanged) {
            const actor = await resolveActor(req, 'Sales Team');
            const custName =
                updatedLead.companyName ||
                updatedLead.customerName ||
                updatedLead.customer?.companyName ||
                updatedLead.customer?.customerName ||
                'Customer';
            const enqCode = updatedLead.enquiryId || 'Enquiry';
            const detailParts = [];
            if (updatedLead.application) detailParts.push(`Scope: ${updatedLead.application}`);
            if (updatedLead.type) detailParts.push(`Type: ${updatedLead.type}`);
            if (updatedLead.priority) detailParts.push(`Priority: ${updatedLead.priority}`);
            if (updatedLead.status === 'Lost Lead' && (updatedLead.lostReason || req.body.lostReason)) {
                detailParts.push(`Reason: ${updatedLead.lostReason || req.body.lostReason}`);
            }
            if (updatedLead.billNo) {
                detailParts.push(`Bill No: ${updatedLead.billNo}`);
            }
            const rawNotes = String(updatedLead.enquiryDetails || '').replace(/\s+/g, ' ').trim();
            if (rawNotes && updatedLead.status !== 'Lost Lead') {
                detailParts.push(`Details: ${rawNotes.length > 110 ? `${rawNotes.slice(0, 110)}...` : rawNotes}`);
            }

            const detailsSuffix = detailParts.length > 0 ? ` | ${detailParts.join(' • ')}` : '';
            const targetCompany = updatedLead.company === 'Robotriq' ? 'Robotriq' : 'Mine Power';

            await postTeamEvent({
                req,
                company: targetCompany,
                eventType: 'enquiry_status_changed',
                message: `🔄 ${actor.name} updated ${enqCode} (${custName}): "${existingLead.status}" → "${updatedLead.status}"${detailsSuffix}`,
                eventData: {
                    leadId: updatedLead._id,
                    enquiryId: enqCode,
                    customer: custName,
                    previousStatus: existingLead.status,
                    newStatus: updatedLead.status,
                    application: updatedLead.application || '',
                    lostReason: updatedLead.lostReason || '',
                    billNo: updatedLead.billNo || ''
                }
            });
        }

        res.status(200).json({ success: true, data: updatedLead });
    } catch (error) {
        console.error("Error updating lead:", error);
        res.status(500).json({ success: false, message: "Error updating lead" });
    }
});

// 4. Delete lead
router.delete('/:id', async (req, res) => {
    try {
        await SalesLead.findByIdAndDelete(req.params.id);
        res.status(200).json({ success: true, message: "Lead deleted" });
    } catch (error) {
        res.status(500).json({ success: false, message: "Error deleting lead" });
    }
});

// Record a Part / Advance Payment entry in paymentHistory & auto-recalculate balance
router.post('/:id/part-payment', async (req, res) => {
    try {
        const lead = await SalesLead.findById(req.params.id);
        if (!lead) return res.status(404).json({ success: false, message: 'Account record not found' });

        const {
            amount,
            date,
            paymentType,
            bankAccountId,
            bankName,
            bankBranch,
            accountNumber,
            ifscCode,
            micrCode,
            note
        } = req.body || {};

        const payAmt = Number(amount) || 0;
        if (payAmt <= 0) {
            return res.status(400).json({ success: false, message: 'Payment amount must be greater than ₹0.' });
        }
        if (!bankName || !accountNumber) {
            return res.status(400).json({ success: false, message: 'Please select a Bank Account.' });
        }

        const saleAmt = Number(lead.fullPayment || lead.billAmount || 0) || 0;
        const prevPaid = Number(lead.advancePayment || 0) || 0;
        const newTotalPaid = Math.round((prevPaid + payAmt) * 100) / 100;
        if (saleAmt > 0 && newTotalPaid > saleAmt) {
            return res.status(400).json({
                success: false,
                message: `Payment exceeds remaining balance (₹${(saleAmt - prevPaid).toLocaleString('en-IN')}).`
            });
        }

        const newBalance = saleAmt > 0 ? Math.max(0, Math.round((saleAmt - newTotalPaid) * 100) / 100) : 0;
        const entryType = newBalance === 0 && saleAmt > 0
            ? 'Full Payment'
            : (prevPaid === 0 ? 'Advance' : (paymentType || 'Part Payment'));

        lead.paymentHistory = lead.paymentHistory || [];
        lead.paymentHistory.push({
            amount: payAmt,
            date: date ? new Date(date) : new Date(),
            paymentType: entryType,
            bankAccountId: String(bankAccountId || ''),
            bankName: String(bankName || ''),
            bankBranch: String(bankBranch || ''),
            accountNumber: String(accountNumber || ''),
            ifscCode: String(ifscCode || ''),
            micrCode: String(micrCode || ''),
            note: String(note || '').trim(),
            recordedAt: new Date()
        });

        lead.advancePayment = newTotalPaid;
        lead.balancePayment = newBalance;
        lead.paymentReceivedDate = date ? new Date(date) : new Date();
        lead.paymentBankAccountId = String(bankAccountId || '');
        lead.paymentBankName = String(bankName || '');
        lead.paymentBankBranch = String(bankBranch || '');
        lead.paymentAccountNumber = String(accountNumber || '');
        lead.paymentIfscCode = String(ifscCode || '');
        lead.paymentMicrCode = String(micrCode || '');

        const prevStatus = lead.status;
        if (saleAmt > 0 && newBalance === 0) {
            lead.status = 'Full Payment Received';
            lead.accountCompleted = true;
            lead.accountCompletedDate = date ? new Date(date) : new Date();
        } else if (String(lead.status || '').toLowerCase() === 'new' || String(lead.status || '').toLowerCase() === 'quotation created') {
            lead.status = 'Advance Received';
        }

        await lead.save();

        // Auto-log status transition in Mine Power Team Feed (NO Amt/Adv/Bal/Bank!)
        if (prevStatus !== lead.status) {
            const actor = await resolveActor(req, 'Accounts Team');
            const custName = lead.companyName || lead.customerName || 'Customer';
            await postTeamEvent({
                req,
                company: lead.company === 'Robotriq' ? 'Robotriq' : 'Mine Power',
                eventType: 'enquiry_status_changed',
                message: `🔄 ${actor.name} updated ${lead.enquiryId || 'Enquiry'} (${custName}): "${prevStatus}" → "${lead.status}"${lead.billNo ? ` | Bill No: ${lead.billNo}` : ''}`,
                eventData: {
                    leadId: lead._id,
                    enquiryId: lead.enquiryId || '',
                    customer: custName,
                    previousStatus: prevStatus,
                    newStatus: lead.status,
                    billNo: lead.billNo || ''
                }
            });
        }

        res.status(200).json({ success: true, data: lead });
    } catch (err) {
        console.error('Error recording part payment:', err);
        res.status(500).json({ success: false, message: 'Failed to record payment' });
    }
});

module.exports = router;
