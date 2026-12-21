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
      placedDate,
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
      placedDate: String(placedDate || ''),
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

    // Two-way sync: ALWAYS sync JOINED / PLACED status & details to Student profile in Users collection!
    let updatedStudent = null;
    if (saved.studentId || saved.studentName) {
      try {
        const User = require('../models/User');
        const stuFilter = saved.studentId
          ? { role: 'student', studentId: saved.studentId }
          : { role: 'student', fullName: new RegExp(`^${saved.studentName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') };
        const isPlaced = saved.postType === 'PLACED';
        const stuSet = { isPlaced };
        if (isPlaced) {
          if (saved.companyName !== undefined) stuSet.placedCompany = saved.companyName;
          if (saved.placedRole !== undefined) stuSet.placedRole = saved.placedRole;
          if (saved.location !== undefined) stuSet.placedLocation = saved.location;
          if (saved.placedDate !== undefined) stuSet.placedDate = saved.placedDate;
        }
        updatedStudent = await User.findOneAndUpdate(
          stuFilter,
          { $set: stuSet },
          { returnDocument: 'after' }
        ).select('-password');
      } catch (syncErr) {
        console.warn('User placement sync from post skipped:', syncErr?.message);
      }
    }

    res.status(201).json({ success: true, data: saved, updatedStudent });
  } catch (err) {
    console.error('POST /api/posts error:', err);
    res.status(500).json({ success: false, message: 'Failed to save post to history' });
  }
});

// PUT /api/posts/:id — update an existing post & sync student placement status
router.put('/:id', async (req, res) => {
  try {
    const b = req.body || {};
    const updateDoc = {
      postType: b.postType === 'PLACED' ? 'PLACED' : 'JOINED',
      studentId: String(b.studentId || '').trim(),
      studentName: String(b.studentName || 'Student').trim(),
      courseLine: String(b.courseLine || ''),
      subLine: String(b.subLine || ''),
      placedRole: String(b.placedRole || ''),
      companyName: String(b.companyName || ''),
      location: String(b.location || ''),
      placedDate: String(b.placedDate || ''),
      topWord: String(b.topWord || 'SUCCESSFULLY'),
      headlineWord: String(b.headlineWord || (b.postType === 'PLACED' ? 'PLACED' : 'JOINED')),
      scriptWord: String(b.scriptWord || 'Congratulations'),
      footerTag: String(b.footerTag || 'www.robotriq.com'),
      bgRemoved: Boolean(b.bgRemoved),
      bgTolerance: Number(b.bgTolerance) || 22,
      protectShirt: b.protectShirt !== false,
      photoScale: Number(b.photoScale) || 100,
      photoX: Number(b.photoX) || 0,
      photoY: Number(b.photoY) || 0,
      showChevrons: b.showChevrons !== false,
      showQr: b.showQr !== false
    };
    if (b.imageDataUrl !== undefined) updateDoc.imageDataUrl = b.imageDataUrl;
    if (b.showOnWebsite !== undefined) updateDoc.showOnWebsite = Boolean(b.showOnWebsite);

    const updated = await StudentPost.findByIdAndUpdate(
      req.params.id,
      { $set: updateDoc },
      { returnDocument: 'after' }
    );
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Post not found' });
    }

    let updatedStudent = null;
    if (updated.studentId || updated.studentName) {
      try {
        const User = require('../models/User');
        const stuFilter = updated.studentId
          ? { role: 'student', studentId: updated.studentId }
          : { role: 'student', fullName: new RegExp(`^${updated.studentName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') };
        const isPlaced = updated.postType === 'PLACED';
        const stuSet = { isPlaced };
        if (isPlaced) {
          stuSet.placedCompany = updated.companyName;
          stuSet.placedRole = updated.placedRole;
          stuSet.placedLocation = updated.location;
          stuSet.placedDate = updated.placedDate;
        }
        updatedStudent = await User.findOneAndUpdate(
          stuFilter,
          { $set: stuSet },
          { returnDocument: 'after' }
        ).select('-password');
      } catch (syncErr) {
        console.warn('User placement sync from PUT post skipped:', syncErr?.message);
      }
    }

    res.json({ success: true, data: updated, updatedStudent });
  } catch (err) {
    console.error('PUT /api/posts/:id error:', err);
    res.status(500).json({ success: false, message: 'Failed to update post' });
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
