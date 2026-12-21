const express = require('express');
const router = express.Router();
const StudentPost = require('../models/StudentPost');

// GET /api/posts — list saved post history (newest first)
router.get('/', async (req, res) => {
  try {
    const { search = '', postType = '' } = req.query;
    const filter = { company: 'Robotriq' };
    if (postType && (postType === 'JOINED' || postType === 'PLACED')) {
      filter.postType = postType;
    }
    if (search && search.trim()) {
      const rx = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { studentName: rx },
        { studentId: rx },
        { courseLine: rx },
        { companyName: rx },
        { location: rx }
      ];
    }
    const posts = await StudentPost.find(filter).sort({ createdAt: -1 }).limit(200);
    res.json({ success: true, data: posts });
  } catch (err) {
    console.error('GET /api/posts error:', err);
    res.status(500).json({ success: false, message: 'Failed to load post history' });
  }
});

// POST /api/posts — save a generated post to history
router.post('/', async (req, res) => {
  try {
    const {
      postType,
      studentId,
      studentName,
      courseLine,
      subLine,
      placedRole,
      companyName,
      location,
      topWord,
      headlineWord,
      scriptWord,
      footerTag,
      imageDataUrl,
      bgRemoved,
      bgTolerance,
      protectShirt,
      photoScale,
      photoX,
      photoY,
      showChevrons,
      showQr,
      showOnWebsite,
      createdBy
    } = req.body || {};

    if (!studentName) {
      return res.status(400).json({ success: false, message: 'studentName is required' });
    }

    const saved = await StudentPost.create({
      company: 'Robotriq',
      postType: postType === 'PLACED' ? 'PLACED' : 'JOINED',
      studentId: String(studentId || '').trim(),
      studentName: String(studentName).trim(),
      courseLine: String(courseLine || ''),
      subLine: String(subLine || ''),
      placedRole: String(placedRole || ''),
      companyName: String(companyName || ''),
      location: String(location || ''),
      topWord: String(topWord || 'SUCCESSFULLY'),
      headlineWord: String(headlineWord || 'JOINED'),
      scriptWord: String(scriptWord || 'Congratulations'),
      footerTag: String(footerTag || 'www.robotriq.com'),
      imageDataUrl: imageDataUrl || '',
      bgRemoved: Boolean(bgRemoved),
      bgTolerance: Number(bgTolerance) || 22,
      protectShirt: protectShirt !== false,
      photoScale: Number(photoScale) || 100,
      photoX: Number(photoX) || 0,
      photoY: Number(photoY) || 0,
      showChevrons: showChevrons !== false,
      showQr: showQr !== false,
      showOnWebsite: Boolean(showOnWebsite),
      createdBy: String(createdBy || 'Admin').trim()
    });

    // Two-way sync: if post is marked PLACED, update Student profile in Users collection too!
    if (saved.postType === 'PLACED' && (saved.studentId || saved.studentName)) {
      try {
        const User = require('../models/User');
        const stuFilter = saved.studentId
          ? { role: 'student', studentId: saved.studentId }
          : { role: 'student', fullName: new RegExp(`^${saved.studentName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') };
        const stuSet = { isPlaced: true };
        if (saved.companyName) stuSet.placedCompany = saved.companyName;
        if (saved.placedRole) stuSet.placedRole = saved.placedRole;
        if (saved.location) stuSet.placedLocation = saved.location;
        await User.updateOne(stuFilter, { $set: stuSet });
      } catch (syncErr) {
        console.warn('User placement sync from post skipped:', syncErr?.message);
      }
    }

    res.status(201).json({ success: true, data: saved });
  } catch (err) {
    console.error('POST /api/posts error:', err);
    res.status(500).json({ success: false, message: 'Failed to save post to history' });
  }
});

// PATCH /api/posts/:id/website — toggle View in Website (enable/disable)
router.patch('/:id/website', async (req, res) => {
  try {
    const { showOnWebsite } = req.body || {};
    const updated = await StudentPost.findByIdAndUpdate(
      req.params.id,
      { $set: { showOnWebsite: Boolean(showOnWebsite) } },
      { new: true }
    );
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Post not found' });
    }
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('PATCH /api/posts/:id/website error:', err);
    res.status(500).json({ success: false, message: 'Failed to update website visibility' });
  }
});

// DELETE /api/posts/:id — delete a saved post from history
router.delete('/:id', async (req, res) => {
  try {
    const deleted = await StudentPost.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Post not found' });
    }
    res.json({ success: true, message: 'Post deleted from history' });
  } catch (err) {
    console.error('DELETE /api/posts error:', err);
    res.status(500).json({ success: false, message: 'Failed to delete post' });
  }
});

module.exports = router;
