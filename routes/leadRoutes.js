const express = require('express');
const router = express.Router();
const Lead = require('../models/Lead');
const { postTeamEvent } = require('../utils/teamChatHelper');
const { resolveRequestCompany } = require('../utils/companyHelper');

const generateLeadCode = () => {
    const num = Math.floor(10000 + Math.random() * 89999);
    return `LD-${num}`;
};

const computeFitsScore = (fits = {}) => {
    if (!fits || (!fits.familiarity && !fits.intention && !fits.time && !fits.spend)) {
        return {
            ...(fits || {}),
            score: Number(fits?.score || 0),
            fitTier: fits?.fitTier || 'Unscored',
            fPoints: Number(fits?.fPoints || 0),
            iPoints: Number(fits?.iPoints || 0),
            tPoints: Number(fits?.tPoints || 0),
            sPoints: Number(fits?.sPoints || 0)
        };
    }

    const famMap = { 'Yes': 25, 'Known': 25, 'Partial': 15, 'No': 5 };
    const intMap = { 'Yes': 30, 'High': 30, 'Moderate': 15, 'Considering': 15, 'No': 0 };
    const timeMap = { 'Move': 25, 'Immediate': 25, 'Soon': 15, 'This Month': 15, 'Stand': 5, 'Later': 5 };
    const spendMap = { 'Fast': 20, 'Ready': 20, 'EMI': 12, 'Moderate': 12, 'Slow': 0 };

    const fPoints = famMap[fits.familiarity] ?? Number(fits.fPoints || 0);
    const iPoints = intMap[fits.intention] ?? Number(fits.iPoints || 0);
    const tPoints = timeMap[fits.time] ?? Number(fits.tPoints || 0);
    const sPoints = spendMap[fits.spend] ?? Number(fits.sPoints || 0);
    const score = Math.min(100, Math.max(0, fPoints + iPoints + tPoints + sPoints));

    let fitTier = 'Unscored';
    if (fits.familiarity || fits.intention || fits.time || fits.spend) {
        if (score >= 70) fitTier = 'Strong Fit';
        else if (score >= 30) fitTier = 'Moderate Fit';
        else fitTier = 'Low Fit';
    }

    return {
        ...fits,
        fPoints,
        iPoints,
        tPoints,
        sPoints,
        score,
        fitTier,
        assessedAt: fits.assessedAt || new Date()
    };
};

// ==========================================
// 1. GET All Leads
// ==========================================
router.get('/', async (req, res) => {
    try {
        if (resolveRequestCompany(req) === 'Mine Power') {
            return res.status(200).json({ success: true, data: [] });
        }
        const leads = await Lead.find().sort({ createdAt: -1 });
        res.status(200).json({ success: true, data: leads });
    } catch (err) {
        console.error('Error fetching leads:', err);
        res.status(500).json({ success: false, message: 'Server error while fetching leads.', error: err.message });
    }
});

// ==========================================
// 2. Bulk Import Leads (Excel / CSV -> Meta Leads or Cold Leads)
// ==========================================
router.post('/import', async (req, res) => {
    try {
        const { leads = [], source = 'Meta Leads', defaultLevel = 'Beginner', managedBy = '' } = req.body;
        if (!Array.isArray(leads) || leads.length === 0) {
            return res.status(400).json({ success: false, message: 'No leads rows provided for import.' });
        }

        const today = new Date().toISOString().split('T')[0];
        const docs = [];
        const skipped = [];

        for (const row of leads) {
            const name = String(row.name || row.Name || row['Full Name'] || row['Contact person'] || '').trim();
            const rawMobile = String(row.mobile || row.Mobile || row.phone || row.Phone || row['Phone Number'] || '').trim();
            if (!name || !rawMobile) {
                skipped.push(row);
                continue;
            }

            const level = row.level || row.Level || defaultLevel || 'Beginner';
            const course = row.course || row.Course || row.service || row['Service interested'] || 'ABB PROCESS AUTOMATION';
            const temperature = ['Hot', 'Warm', 'Cold'].includes(row.temperature) ? row.temperature : 'Hot';

            docs.push({
                codeNo: row.codeNo || generateLeadCode(),
                date: row.date || today,
                name,
                email: String(row.email || row.Email || '').trim(),
                mobile: rawMobile,
                whatsapp: String(row.whatsapp || row.WhatsApp || rawMobile).trim(),
                company: String(row.company || row.Company || '').trim(),
                location: String(row.location || row.Location || row.city || row.City || '-').trim() || '-',
                industry: String(row.industry || row.Industry || '').trim(),
                level,
                course,
                customService: String(row.customService || level).trim(),
                source: row.source || source || 'Meta Leads',
                stage: 'Leads',
                callStatus: 'Lead',
                temperature,
                dealValue: Number(row.dealValue || row.Value || 0) || 0,
                notes: String(row.notes || row.Notes || row.remainder || '').trim(),
                remainder: String(row.notes || row.Notes || row.remainder || '').trim(),
                nextFollowUpDate: row.nextFollowUpDate || '',
                nextFollowUpTime: row.nextFollowUpTime || '',
                nextFollowUpAt: row.nextFollowUpAt || '',
                managedBy: row.managedBy || managedBy || 'Prabhakaran'
            });
        }

        if (docs.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'No valid leads found (Name and Phone/Mobile columns are required).'
            });
        }

        const inserted = await Lead.insertMany(docs);

        await postTeamEvent({
            req,
            company: 'Robotriq',
            eventType: 'leads_imported',
            message: `📥 Imported ${inserted.length} ${source} into ${defaultLevel} pipeline (${managedBy || 'Admin'})`,
            eventData: { count: inserted.length, source, level: defaultLevel },
            senderNameOverride: managedBy || 'Robotriq Leads Hub'
        });

        res.status(201).json({
            success: true,
            data: inserted,
            importedCount: inserted.length,
            skippedCount: skipped.length,
            message: `Successfully imported ${inserted.length} leads!`
        });
    } catch (err) {
        console.error('Error importing leads:', err);
        res.status(500).json({ success: false, message: 'Server error while importing leads.', error: err.message });
    }
});

// ==========================================
// 3. GET Single Lead
// ==========================================
router.get('/:id', async (req, res) => {
    try {
        const lead = await Lead.findById(req.params.id);
        if (!lead) {
            return res.status(404).json({ success: false, message: 'Lead not found' });
        }
        res.status(200).json({ success: true, data: lead });
    } catch (err) {
        console.error('Error fetching single lead:', err);
        res.status(500).json({ success: false, message: 'Server error while fetching the lead.', error: err.message });
    }
});

// ==========================================
// 4. POST Create Lead
// ==========================================
router.post('/', async (req, res) => {
    try {
        if (!req.body.name || !req.body.mobile) {
            return res.status(400).json({
                success: false,
                message: 'Contact Name and Phone/Mobile are required fields.'
            });
        }

        const payload = {
            ...req.body,
            codeNo: req.body.codeNo || generateLeadCode(),
            date: req.body.date || new Date().toISOString().split('T')[0],
            location: req.body.location || '-',
            level: req.body.level || 'Beginner',
            course: req.body.course || req.body.customService || 'ABB PROCESS AUTOMATION',
            managedBy: req.body.managedBy || 'Prabhakaran',
            source: req.body.source || 'Meta Leads',
            stage: req.body.stage || 'Leads',
            callStatus: req.body.callStatus || 'Lead',
            temperature: req.body.temperature || 'Hot',
            notes: req.body.notes ?? req.body.remainder ?? '',
            remainder: req.body.remainder ?? req.body.notes ?? ''
        };

        if (req.body.fitsAssessment) {
            payload.fitsAssessment = computeFitsScore(req.body.fitsAssessment);
        }

        const newLead = new Lead(payload);
        const savedLead = await newLead.save();

        await postTeamEvent({
            req,
            company: 'Robotriq',
            eventType: 'lead_added',
            message: `🎯 New ${savedLead.source}: ${savedLead.name} • Level: ${savedLead.level} (${savedLead.temperature})`,
            eventData: { leadId: savedLead._id, level: savedLead.level, source: savedLead.source, managedBy: savedLead.managedBy },
            senderNameOverride: savedLead.managedBy || 'Robotriq Admissions'
        });

        res.status(201).json({ success: true, data: savedLead, message: 'Lead created successfully!' });
    } catch (err) {
        console.error('Error creating lead:', err);
        if (err.name === 'ValidationError') {
            return res.status(400).json({ success: false, message: 'Validation Error', error: err.message });
        }
        res.status(500).json({ success: false, message: 'Server error while creating lead.', error: err.message });
    }
});

// ==========================================
// 5. PUT Update Lead
// ==========================================
router.put('/:id', async (req, res) => {
    try {
        const existingLead = await Lead.findById(req.params.id);
        if (!existingLead) {
            return res.status(404).json({ success: false, message: 'Lead not found to update.' });
        }

        const updateBody = { ...req.body };

        if (!existingLead.codeNo && !updateBody.codeNo) {
            updateBody.codeNo = generateLeadCode();
        }

        if (updateBody.notes !== undefined && updateBody.remainder === undefined) {
            updateBody.remainder = updateBody.notes;
        } else if (updateBody.remainder !== undefined && updateBody.notes === undefined) {
            updateBody.notes = updateBody.remainder;
        }

        if (updateBody.fitsAssessment) {
            updateBody.fitsAssessment = computeFitsScore(updateBody.fitsAssessment);
        }

        if (updateBody.stage === 'Convert' && existingLead.stage !== 'Convert') {
            updateBody.dealClosed = 'Yes';
            updateBody.convertedAt = updateBody.convertedAt || new Date();
        }

        const updatedLead = await Lead.findByIdAndUpdate(
            req.params.id,
            updateBody,
            { new: true, runValidators: true }
        );

        // Post milestone event to Robotriq Team Chat on stage movement (no price details)
        if (updateBody.stage && updateBody.stage !== existingLead.stage) {
            await postTeamEvent({
                req,
                company: 'Robotriq',
                eventType: 'lead_stage_moved',
                message: `🚀 Lead ${updatedLead.name} (${updatedLead.codeNo || 'LD'}) moved to ${updatedLead.stage} stage`,
                eventData: { leadId: updatedLead._id, stage: updatedLead.stage },
                senderNameOverride: updateBody.updatedBy || updatedLead.managedBy || 'Robotriq Admissions'
            });
        }

        res.status(200).json({ success: true, data: updatedLead, message: 'Lead updated successfully!' });
    } catch (err) {
        console.error('Error updating lead:', err);
        if (err.name === 'ValidationError') {
            return res.status(400).json({ success: false, message: 'Validation Error during update', error: err.message });
        }
        if (err.kind === 'ObjectId') {
            return res.status(400).json({ success: false, message: 'Invalid Lead ID format.' });
        }
        res.status(500).json({ success: false, message: 'Server error while updating lead.', error: err.message });
    }
});

// ==========================================
// 6. DELETE Lead
// ==========================================
router.delete('/:id', async (req, res) => {
    try {
        const deletedLead = await Lead.findByIdAndDelete(req.params.id);

        if (!deletedLead) {
            return res.status(404).json({ success: false, message: 'Lead not found to delete.' });
        }

        res.status(200).json({ success: true, message: 'Lead deleted successfully' });
    } catch (err) {
        console.error('Error deleting lead:', err);
        if (err.kind === 'ObjectId') {
            return res.status(400).json({ success: false, message: 'Invalid Lead ID format.' });
        }
        res.status(500).json({ success: false, message: 'Server error while deleting lead.', error: err.message });
    }
});

module.exports = router;
