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
      createdBy
    } = req.body || {};

    if (!studentName || !imageDataUrl) {
      return res.status(400).json({ success: false, message: 'studentName and imageDataUrl are required' });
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
      imageDataUrl,
      bgRemoved: Boolean(bgRemoved),
      bgTolerance: Number(bgTolerance) || 22,
      protectShirt: protectShirt !== false,
      photoScale: Number(photoScale) || 100,
      photoX: Number(photoX) || 0,
      photoY: Number(photoY) || 0,
      showChevrons: showChevrons !== false,
      showQr: showQr !== false,
      createdBy: String(createdBy || 'Admin').trim()
    });

    res.status(201).json({ success: true, data: saved });
  } catch (err) {
    console.error('POST /api/posts error:', err);
    res.status(500).json({ success: false, message: 'Failed to save post to history' });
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
