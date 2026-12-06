const express = require('express');
const router = express.Router();
const Certificate = require('../models/Certificate');
const { postTeamEvent } = require('../utils/teamChatHelper');
const { resolveRequestCompany } = require('../utils/companyHelper');

// GET all issued certificates (newest first)
router.get('/', async (req, res) => {
  try {
    if (resolveRequestCompany(req) === 'Mine Power') {
      return res.status(200).json({ success: true, data: [] });
    }
    const certificates = await Certificate.find().sort({ createdAt: -1 });
    res.status(200).json({ success: true, data: certificates });
  } catch (err) {
    console.error('Error fetching certificates:', err);
    res.status(500).json({ success: false, message: 'Server error fetching certificates' });
  }
});

// POST save or upsert a certificate by UID so Save + Download never duplicates
router.post('/', async (req, res) => {
  try {
    const { studentName, uid, courseName, brand, products, date, issuedBy } = req.body;
    if (!studentName || !uid || !courseName) {
      return res.status(400).json({
        success: false,
        message: 'Student Name, UID, and Course Name are required',
      });
    }

    const cleanUid = String(uid).trim();
    const payload = {
      studentName: String(studentName).trim(),
      uid: cleanUid,
      courseName: String(courseName).trim(),
      brand: brand ? String(brand).trim() : 'ROBOTRIQ AUTOMATION',
      products: products ? String(products).trim() : '',
      date: date || new Date().toISOString().split('T')[0],
      issuedBy: issuedBy || 'Admin',
    };

    const saved = await Certificate.findOneAndUpdate(
      { uid: cleanUid },
      payload,
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    await postTeamEvent({
      req,
      company: 'Robotriq',
      eventType: 'certificate_issued',
      message: `🎓 Certificate issued to ${payload.studentName} (${payload.courseName}) • UID: ${cleanUid}`,
      eventData: { uid: cleanUid, studentName: payload.studentName, courseName: payload.courseName },
      senderNameOverride: payload.issuedBy || 'Robotriq Certification'
    });

    res.status(200).json({ success: true, data: saved, message: 'Certificate saved to history' });
  } catch (err) {
    console.error('Error saving certificate:', err);
    res.status(500).json({ success: false, message: 'Server error saving certificate' });
  }
});

// DELETE a certificate by ID
router.delete('/:id', async (req, res) => {
  try {
    const deleted = await Certificate.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Certificate not found' });
    }
    res.status(200).json({ success: true, message: 'Certificate deleted from history' });
  } catch (err) {
    console.error('Error deleting certificate:', err);
    res.status(500).json({ success: false, message: 'Server error deleting certificate' });
  }
});

module.exports = router;
