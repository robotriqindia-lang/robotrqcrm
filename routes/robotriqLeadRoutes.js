const express = require('express');
const router = express.Router();
const RobotriqLead = require('../models/RobotriqLead');
const Customer = require('../models/Customer');
const { postTeamEvent } = require('../utils/teamChatHelper');
const { resolveRequestCompany } = require('../utils/companyHelper');

// Helper to sync Customer data when Sale Created
const syncCustomerSaleData = async (lead, saleData) => {
    try {
        let customerId = lead.customer?._id || lead.customer;
        // If not linked to Customer, find or create customer in Robotriq workspace
        if (!customerId) {
            let cust = null;
            if (lead.phone && lead.phone.trim()) {
                cust = await Customer.findOne({ company: 'Robotriq', phone: lead.phone.trim() });
            }
            if (!cust && lead.companyName && lead.companyName.trim()) {
                cust = await Customer.findOne({ company: 'Robotriq', companyName: new RegExp(`^${lead.companyName.trim()}$`, 'i') });
            }
            if (!cust && lead.customerName && lead.customerName.trim()) {
                cust = await Customer.findOne({ company: 'Robotriq', customerName: new RegExp(`^${lead.customerName.trim()}$`, 'i') });
            }
            if (!cust && (lead.customerName || lead.companyName)) {
                cust = await Customer.create({
                    company: 'Robotriq',
                    companyName: lead.companyName || '',
                    customerName: lead.customerName || lead.companyName || 'Unknown Customer',
                    phone: lead.phone || '',
                    email: lead.email || '',
                    address: ''
                });
            }
            if (cust) {
                customerId = cust._id;
                await RobotriqLead.findByIdAndUpdate(lead._id, { customer: customerId });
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
            const allLeads = await RobotriqLead.find({ 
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
        console.error("Error syncing customer sale data in RobotriqLead:", err);
    }
};

// 1. Get all Robotriq leads (only inside Robotriq workspace)
router.get('/', async (req, res) => {
    try {
        const company = resolveRequestCompany(req);
        if (company === 'Mine Power') {
            return res.status(200).json({ success: true, data: [] });
        }
        const leads = await RobotriqLead.find()
            .populate('customer')
            .populate('assignedEmployee', 'fullName email')
            .sort({ createdAt: -1 });
        res.status(200).json({ success: true, data: leads });
    } catch (error) {
        console.error("Error fetching Robotriq leads:", error);
        res.status(500).json({ success: false, message: "Error fetching leads", error: error.message });
    }
});

// 2. Create new Robotriq lead (Auto-generate enquiryId: RQ-ENQ-001)
router.post('/', async (req, res) => {
    try {
        // Compute numeric max across all existing RQ-ENQ-xxx IDs to avoid string sort collisions
        const existingEnqs = await RobotriqLead.find({}, { enquiryId: 1 }).lean();
        let maxNum = 0;
        for (const doc of existingEnqs) {
            const match = String(doc.enquiryId || '').match(/RQ-ENQ-(\d+)/i);
            if (match) {
                const n = parseInt(match[1], 10);
                if (!isNaN(n) && n > maxNum) maxNum = n;
            }
        }
        const nextId = `RQ-ENQ-${String(maxNum + 1).padStart(3, '0')}`;

        const payload = { ...req.body };
        delete payload._id;
        delete payload.enquiryId;
        if (!payload.assignedEmployee) delete payload.assignedEmployee;
        if (!payload.customer) delete payload.customer;

        // Clean empty date strings so Mongoose Date casting never fails on ''
        for (const dateField of ['enquiryDate', 'assignedDate', 'targetDate', 'saleCreatedDate', 'commitmentDate', 'lostDate', 'accountCompletedDate']) {
            if (payload[dateField] === '' || payload[dateField] === null) {
                delete payload[dateField];
            }
        }

        payload.customerName = String(payload.customerName || payload.companyName || '').trim() || 'Client';

        if (payload.fullPayment !== undefined || payload.billAmount !== undefined) {
            const bill = Number(payload.fullPayment !== undefined ? payload.fullPayment : payload.billAmount) || 0;
            const adv = Number(payload.advancePayment !== undefined ? payload.advancePayment : 0) || 0;
            payload.billAmount = bill;
            payload.fullPayment = bill;
            payload.balancePayment = bill - adv;
        }

        if (payload.status === 'Lost Lead' && payload.lostReason) {
            payload.lostDate = payload.lostDate || new Date();
            const currentDetails = payload.enquiryDetails || '';
            if (!currentDetails.includes(payload.lostReason)) {
                payload.enquiryDetails = currentDetails 
                    ? `${currentDetails}\n\n[Lost Lead Reason: ${payload.lostReason}]` 
                    : `Lost Lead Reason: ${payload.lostReason}`;
            }
        }

        const newLead = await RobotriqLead.create({
            ...payload,
            enquiryId: nextId
        });

        if (newLead.status === 'Sale Created') {
            await syncCustomerSaleData(newLead, payload);
        }

        const populatedLead = await RobotriqLead.findById(newLead._id)
            .populate('customer')
            .populate('assignedEmployee', 'fullName email') || newLead;

        const clientLabel = populatedLead.companyName || populatedLead.customerName || 'Client';
        const addDetails = [
            populatedLead.application ? `Scope: ${populatedLead.application}` : null,
            populatedLead.type ? `Type: ${populatedLead.type}` : null,
            populatedLead.priority ? `Priority: ${populatedLead.priority}` : null,
            populatedLead.enquiryDetails ? `Details: ${String(populatedLead.enquiryDetails).replace(/\s+/g, ' ').trim().slice(0, 110)}` : null
        ].filter(Boolean).join(' • ');
        await postTeamEvent({
            req,
            company: 'Robotriq',
            eventType: 'lead_added',
            message: `🎯 New Robotriq Enquiry ${nextId}: ${clientLabel} (${populatedLead.status || 'New'})${addDetails ? ` | ${addDetails}` : ''}`,
            eventData: {
                enquiryId: nextId,
                customer: clientLabel,
                status: populatedLead.status || 'New',
                type: populatedLead.type || '',
                application: populatedLead.application || ''
            },
            senderNameOverride: populatedLead.assignedEmployee?.fullName || 'Robotriq Sales'
        });

        res.status(201).json({ success: true, data: populatedLead });
    } catch (error) {
        console.error("Error creating Robotriq lead:", error);
        res.status(500).json({ success: false, message: error.message || "Error creating lead", error: error.message });
    }
});

// 3. Update Robotriq lead
router.put('/:id', async (req, res) => {
    try {
        const existingLead = await RobotriqLead.findById(req.params.id).lean();
        if (!existingLead) {
            return res.status(404).json({ success: false, message: "Lead not found" });
        }
        const payload = { ...req.body };
        delete payload._id;
        if (!payload.assignedEmployee) payload.assignedEmployee = null;
        if (!payload.customer) delete payload.customer;
        for (const dateField of ['enquiryDate', 'assignedDate', 'targetDate', 'saleCreatedDate', 'commitmentDate', 'lostDate', 'accountCompletedDate']) {
            if (payload[dateField] === '') {
                payload[dateField] = null;
            }
        }

        if (payload.fullPayment !== undefined || payload.billAmount !== undefined) {
            const bill = Number(payload.fullPayment !== undefined ? payload.fullPayment : payload.billAmount) || 0;
            const adv = Number(payload.advancePayment !== undefined ? payload.advancePayment : 0) || 0;
            payload.billAmount = bill;
            payload.fullPayment = bill;
            payload.balancePayment = bill - adv;
        }

        if (payload.status === 'Lost Lead') {
            payload.lostDate = payload.lostDate || new Date();
            if (payload.lostReason) {
                const currentDetails = payload.enquiryDetails !== undefined ? payload.enquiryDetails : (existingLead?.enquiryDetails || '');
                if (!currentDetails.includes(payload.lostReason)) {
                    payload.enquiryDetails = currentDetails 
                        ? `${currentDetails}\n\n[Lost Lead Reason: ${payload.lostReason}]` 
                        : `Lost Lead Reason: ${payload.lostReason}`;
                }
            }
        }

        if (payload.status === 'Sale Created') {
            const effectiveBillNo = String(
                payload.billNo !== undefined ? payload.billNo : (existingLead.billNo || '')
            ).trim();
            const effectiveBillAmt = Number(
                payload.fullPayment !== undefined
                    ? payload.fullPayment
                    : (payload.billAmount !== undefined ? payload.billAmount : (existingLead.fullPayment || existingLead.billAmount || 0))
            ) || 0;
            if (!effectiveBillNo || effectiveBillAmt <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Bill No and Bill Amount (greater than ₹0) are required before changing status to Sale Created!'
                });
            }
            const effAdv = Number(payload.advancePayment !== undefined ? payload.advancePayment : existingLead.advancePayment) || 0;
            payload.billAmount = effectiveBillAmt;
            payload.fullPayment = effectiveBillAmt;
            payload.balancePayment = Math.max(0, effectiveBillAmt - effAdv);
            if (existingLead && !existingLead.saleCreatedDate && !payload.saleCreatedDate) {
                payload.saleCreatedDate = new Date();
            }
        }
        if (String(payload.status || '').trim().toLowerCase() === 'full payment received') {
            const effSale = Number(
                payload.fullPayment !== undefined
                    ? payload.fullPayment
                    : (payload.billAmount !== undefined ? payload.billAmount : (existingLead.fullPayment || existingLead.billAmount || 0))
            ) || 0;
            const effAdv = Number(
                payload.advancePayment !== undefined ? payload.advancePayment : (existingLead.advancePayment || 0)
            ) || 0;
            const effBal = Math.round((effSale - effAdv) * 100) / 100;
            if (effSale <= 0 || effBal !== 0 || effAdv !== effSale) {
                return res.status(400).json({
                    success: false,
                    message: 'Full Payment Received requires Balance = ₹0 and Advance Amount equal to Sale Amount!'
                });
            }
            payload.billAmount = effSale;
            payload.fullPayment = effSale;
            payload.advancePayment = effSale;
            payload.balancePayment = 0;
            payload.accountCompleted = true;
            payload.accountCompletedDate = payload.accountCompletedDate || new Date();
            payload.paymentReceivedDate = payload.paymentReceivedDate || new Date();
        }

        const updatedLead = await RobotriqLead.findByIdAndUpdate(
            req.params.id,
            payload,
            { new: true, runValidators: true }
        ).populate('customer').populate('assignedEmployee', 'fullName email');

        if (!updatedLead) {
            return res.status(404).json({ success: false, message: "Lead not found" });
        }

        if (payload.status === 'Sale Created' || (updatedLead && updatedLead.status === 'Sale Created')) {
            await syncCustomerSaleData(updatedLead, payload);
        }

        const clientLabel = updatedLead.companyName || updatedLead.customerName || 'Client';
        const prevStatus = existingLead.status || 'New';
        const nextStatus = updatedLead.status || prevStatus;
        const updateParts = [];
        if (updatedLead.application) updateParts.push(`Scope: ${updatedLead.application}`);
        if (updatedLead.type) updateParts.push(`Type: ${updatedLead.type}`);
        if (updatedLead.priority) updateParts.push(`Priority: ${updatedLead.priority}`);
        if (nextStatus === 'Lost Lead' && (updatedLead.lostReason || payload.lostReason)) {
            updateParts.push(`Reason: ${updatedLead.lostReason || payload.lostReason}`);
        }
        if (updatedLead.billNo) updateParts.push(`Bill No: ${updatedLead.billNo}`);
        const notesSnippet = String(updatedLead.enquiryDetails || '').replace(/\s+/g, ' ').trim();
        if (notesSnippet && nextStatus !== 'Lost Lead') {
            updateParts.push(`Details: ${notesSnippet.length > 100 ? `${notesSnippet.slice(0, 100)}...` : notesSnippet}`);
        }
        const statusTransition = prevStatus !== nextStatus ? `"${prevStatus}" → "${nextStatus}"` : `Updated (${nextStatus})`;
        const detailSuffix = updateParts.length > 0 ? ` | ${updateParts.join(' • ')}` : '';

        await postTeamEvent({
            req,
            company: 'Robotriq',
            eventType: 'lead_updated',
            message: `📝 Robotriq Enquiry ${updatedLead.enquiryId || ''} (${clientLabel}): ${statusTransition}${detailSuffix}`,
            eventData: {
                enquiryId: updatedLead.enquiryId || '',
                customer: clientLabel,
                previousStatus: prevStatus,
                status: nextStatus,
                application: updatedLead.application || '',
                lostReason: updatedLead.lostReason || ''
            },
            senderNameOverride: updatedLead.assignedEmployee?.fullName || 'Robotriq Sales'
        });

        res.status(200).json({ success: true, data: updatedLead });
    } catch (error) {
        console.error("Error updating Robotriq lead:", error);
        res.status(500).json({ success: false, message: "Error updating lead", error: error.message });
    }
});

// 4. Delete Robotriq lead
router.delete('/:id', async (req, res) => {
    try {
        const deletedLead = await RobotriqLead.findByIdAndDelete(req.params.id);
        if (!deletedLead) {
            return res.status(404).json({ success: false, message: "Lead not found" });
        }
        res.status(200).json({ success: true, message: "Lead deleted successfully" });
    } catch (error) {
        console.error("Error deleting Robotriq lead:", error);
        res.status(500).json({ success: false, message: "Error deleting lead", error: error.message });
    }
});

module.exports = router;
