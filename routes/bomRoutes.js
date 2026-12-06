const express = require('express');
const router = express.Router();
const BOM = require('../models/BOM');
const SalesLead = require('../models/SalesLead');
const { resolveActor, postTeamEvent } = require('../utils/teamChatHelper');
const { resolveRequestCompany, buildCompanyQuery } = require('../utils/companyHelper');

router.get('/', async (req, res) => {
    try {
        const filter = buildCompanyQuery(req);
        const boms = await BOM.find(filter)
            .populate({
                path: 'lead',
                populate: { path: 'customer' }
            })
            .populate('items.item')
            .sort({ createdAt: -1 });
        res.status(200).json({ success: true, data: boms });
    } catch (error) {
        res.status(500).json({ success: false, message: "Error fetching BOMs" });
    }
});

router.post('/', async (req, res) => {
    try {
        const resolvedCompany = (req.body.company === 'Mine Power' || req.body.company === 'Robotriq')
            ? req.body.company
            : resolveRequestCompany(req, 'Mine Power');
        const newBOM = await BOM.create({ ...req.body, company: resolvedCompany });
        let leadDoc = null;
        // Automatically update lead status
        if (req.body.lead) {
            leadDoc = await SalesLead.findByIdAndUpdate(
                req.body.lead,
                { status: 'BOM Created' },
                { new: true }
            ).populate('customer');
        }

        // Auto-log BOM Created into Team Chat with timestamp (no pricing/amount details)
        const actor = await resolveActor(req, 'Sales Team');
        const enqCode = leadDoc?.enquiryId || 'Enquiry';
        const custName = leadDoc?.companyName || leadDoc?.customerName || leadDoc?.customer?.companyName || leadDoc?.customer?.customerName || 'Customer';
        await postTeamEvent({
            req,
            company: resolvedCompany,
            eventType: 'bom_created',
            message: `🔧 ${actor.name} created BOM for ${enqCode} — ${custName}`,
            eventData: {
                bomId: newBOM._id,
                leadId: leadDoc?._id || req.body.lead,
                enquiryId: enqCode,
                customer: custName
            }
        });

        res.status(201).json({ success: true, data: newBOM });
    } catch (error) {
        console.error("BOM Create Error:", error);
        res.status(500).json({ success: false, message: "Error creating BOM", error: error.message });
    }
});

router.put('/:id', async (req, res) => {
    try {
        const updatedBOM = await BOM.findByIdAndUpdate(req.params.id, req.body, { new: true });
        res.status(200).json({ success: true, data: updatedBOM });
    } catch (error) {
        console.error("BOM Update Error:", error);
        res.status(500).json({ success: false, message: "Error updating BOM", error: error.message });
    }
});

router.delete('/:id', async (req, res) => {
    try {
        await BOM.findByIdAndDelete(req.params.id);
        res.status(200).json({ success: true, message: "BOM deleted" });
    } catch (error) {
        res.status(500).json({ success: false, message: "Error deleting BOM" });
    }
});

module.exports = router;
