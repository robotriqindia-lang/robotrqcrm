const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const router = express.Router();
const User = require('../models/User');
const LmsCourse = require('../models/LmsCourse');
const LmsProgress = require('../models/LmsProgress');

const ALLOWED_ORIGINS = new Set([
  'https://robotriq.in',
  'https://www.robotriq.in',
  'https://lms.robotriq.in',
  'https://robotriq.com',
  'https://www.robotriq.com',
  'http://localhost:3000',
  'http://localhost:5173',
  'http://127.0.0.1:3000'
]);

router.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method === 'OPTIONS') return res.status(204).end();
  return next();
});

const requireStudentToken = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) return res.status(401).json({ success: false, message: 'Please log in to continue.' });
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select('-password').lean();
    if (!user || user.isActive === false) {
      return res.status(403).json({ success: false, message: 'Account inactive or not found.' });
    }
    req.student = user;
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Invalid or expired session.' });
  }
};

// POST /api/public/lms/login — Student Login using CRM Student ID or Email + Password
router.post('/login', async (req, res) => {
  try {
    const { identifier = '', password = '' } = req.body || {};
    const cleanId = String(identifier).trim();
    if (!cleanId || !password) {
      return res.status(400).json({ success: false, message: 'Student ID / Email and password are required.' });
    }

    const rx = new RegExp(`^${cleanId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    const user = await User.findOne({
      $or: [{ email: rx }, { studentId: rx }]
    });

    if (!user) {
      return res.status(401).json({ success: false, message: 'Student ID or Email not found.' });
    }
    if (user.isActive === false) {
      return res.status(403).json({ success: false, message: 'Your account is Inactive. Contact Robotriq Admin.' });
    }

    let match = false;
    if (user.password && user.password.startsWith('$2')) {
      match = await bcrypt.compare(password, user.password);
    } else {
      match = user.password === password;
    }
    if (!match) {
      return res.status(401).json({ success: false, message: 'Incorrect password.' });
    }

    const token = jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '365d' });
    res.json({
      success: true,
      token,
      student: {
        id: String(user._id),
        studentId: user.studentId || '',
        fullName: user.fullName || 'Student',
        course: user.course || '',
        photo: user.photo && user.photo !== 'null' ? user.photo : ''
      }
    });
  } catch (err) {
    console.error('POST /api/public/lms/login error:', err?.message);
    res.status(500).json({ success: false, message: 'Login failed. Please try again.' });
  }
});

// GET /api/public/lms/catalog — Public read-only list of published courses
router.get('/catalog', async (req, res) => {
  try {
    const courses = await LmsCourse.find({ company: 'Robotriq', status: 'published' })
      .select('title slug thumbnail description duration level regularPrice salePrice sourceUrl lessonCountHint quizCountHint sections')
      .sort({ createdAt: 1 })
      .lean();

    const data = courses.map((c) => {
      let lessons = 0;
      let quizzes = 0;
      (c.sections || []).forEach((s) => (s.items || []).forEach((i) => (i.type === 'quiz' ? quizzes++ : lessons++)));
      return {
        id: String(c._id),
        title: c.title,
        slug: c.slug,
        thumbnail: c.thumbnail,
        description: c.description,
        duration: c.duration,
        level: c.level,
        regularPrice: c.regularPrice,
        salePrice: c.salePrice,
        sourceUrl: c.sourceUrl,
        lessonsCount: lessons || c.lessonCountHint || 0,
        quizzesCount: quizzes || c.quizCountHint || 0
      };
    });

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to load catalog' });
  }
});

// GET /api/public/lms/my-courses — Student's enrolled courses (or all if admin)
router.get('/my-courses', requireStudentToken, async (req, res) => {
  try {
    const stu = req.student;
    const isAdmin = stu.role === 'admin' || stu.role === 'manager';
    const filter = { company: 'Robotriq', status: 'published' };
    if (!isAdmin) {
      filter.$or = [
        { 'enrolledStudents.studentDbId': stu._id },
        ...(stu.studentId ? [{ 'enrolledStudents.studentId': stu.studentId }] : []),
        ...(stu.email ? [{ 'enrolledStudents.email': stu.email }] : [])
      ];
    }

    const courses = await LmsCourse.find(filter).sort({ createdAt: 1 }).lean();
    const progresses = await LmsProgress.find({ studentDbId: stu._id }).lean();
    const progMap = new Map(progresses.map((p) => [String(p.courseId), p]));

    const data = courses.map((c) => {
      let totalItems = 0;
      let lessons = 0;
      let quizzes = 0;
      (c.sections || []).forEach((s) => (s.items || []).forEach((i) => {
        totalItems++;
        if (i.type === 'quiz') quizzes++;
        else lessons++;
      }));
      const p = progMap.get(String(c._id));
      const completed = p ? (p.completedItemIds || []).length : 0;
      return {
        id: String(c._id),
        title: c.title,
        slug: c.slug,
        thumbnail: c.thumbnail,
        description: c.description,
        duration: c.duration,
        level: c.level,
        sourceUrl: c.sourceUrl,
        instructor: c.instructor,
        sectionsCount: (c.sections || []).length,
        lessonsCount: lessons || c.lessonCountHint || 0,
        quizzesCount: quizzes || c.quizCountHint || 0,
        totalItems,
        completedCount: completed,
        percent: totalItems > 0 ? Math.min(100, Math.round((completed / totalItems) * 100)) : 0
      };
    });

    res.json({ success: true, data });
  } catch (err) {
    console.error('GET /api/public/lms/my-courses error:', err?.message);
    res.status(500).json({ success: false, message: 'Failed to load enrolled courses' });
  }
});

// GET /api/public/lms/courses/:slug — Enrolled student reads full curriculum
router.get('/courses/:slug', requireStudentToken, async (req, res) => {
  try {
    const course = await LmsCourse.findOne({ slug: req.params.slug, status: 'published' }).lean();
    if (!course) return res.status(404).json({ success: false, message: 'Course not found' });

    const stu = req.student;
    const isAdmin = stu.role === 'admin' || stu.role === 'manager';
    const enrolled = isAdmin || (course.enrolledStudents || []).some(
      (e) => String(e.studentDbId) === String(stu._id) ||
             (stu.studentId && e.studentId === stu.studentId) ||
             (stu.email && e.email === stu.email)
    );
    if (!enrolled) {
      return res.status(403).json({ success: false, message: 'You are not enrolled in this course yet. Contact Robotriq Admin.' });
    }

    const progress = await LmsProgress.findOne({ studentDbId: stu._id, courseId: course._id }).lean();
    res.json({
      success: true,
      data: course,
      progress: progress || { completedItemIds: [], quizScores: {}, lastItemId: '' }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to load course content' });
  }
});

// POST /api/public/lms/progress — Mark lesson complete / save quiz score
router.post('/progress', requireStudentToken, async (req, res) => {
  try {
    const { courseId, itemId, completed = true, quizScore } = req.body || {};
    if (!courseId || !itemId) return res.status(400).json({ success: false, message: 'courseId and itemId required' });

    const update = { $set: { lastItemId: String(itemId), lastAccessedAt: new Date() } };
    if (completed) update.$addToSet = { completedItemIds: String(itemId) };
    if (quizScore !== undefined) update.$set[`quizScores.${String(itemId)}`] = Number(quizScore);

    const prog = await LmsProgress.findOneAndUpdate(
      { studentDbId: req.student._id, courseId },
      update,
      { upsert: true, returnDocument: 'after' }
    );
    res.json({ success: true, progress: prog });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to save progress' });
  }
});

module.exports = router;
