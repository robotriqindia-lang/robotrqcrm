const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const router = express.Router();
const User = require('../models/User');
const LmsCourse = require('../models/LmsCourse');
const LmsProgress = require('../models/LmsProgress');
const Attendance = require('../models/Attendance');
const Certificate = require('../models/Certificate');

const getIST = () => {
  const now = new Date();
  const dateIST = now.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' });
  const timeIST = now.toLocaleTimeString('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }).toUpperCase();
  return { dateIST, timeIST };
};

const parseMinutes = (timeStr = '') => {
  const m = String(timeStr).match(/(\d+):(\d+)\s*(AM|PM)/i);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const mod = m[3].toUpperCase();
  if (mod === 'PM' && h !== 12) h += 12;
  if (mod === 'AM' && h === 12) h = 0;
  return h * 60 + min;
};

const calcDuration = (inStr, outStr) => {
  const s = parseMinutes(inStr);
  const e = parseMinutes(outStr);
  if (s === null || e === null) return '0h 0m';
  let diff = e - s;
  if (diff < 0) diff += 1440;
  return `${Math.floor(diff / 60)}h ${diff % 60}m`;
};

const buildStudentProgressSummary = async (stu) => {
  const filter = {
    company: 'Robotriq',
    $or: [
      { 'enrolledStudents.studentDbId': stu._id },
      ...(stu.studentId ? [{ 'enrolledStudents.studentId': stu.studentId }] : []),
      ...(stu.email ? [{ 'enrolledStudents.email': stu.email }] : [])
    ]
  };
  const [courses, progresses] = await Promise.all([
    LmsCourse.find(filter).select('title sections').lean(),
    LmsProgress.find({ studentDbId: stu._id }).lean()
  ]);
  const pMap = new Map(progresses.map((p) => [String(p.courseId), p]));
  const parts = [];
  for (const c of courses) {
    let total = 0;
    (c.sections || []).forEach((s) => (total += (s.items || []).length));
    const p = pMap.get(String(c._id));
    const done = p ? (p.completedItemIds || []).length : 0;
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    const scores = Object.values(p?.quizScores || {}).filter((v) => typeof v === 'number' && !isNaN(v));
    const avgQ = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
    parts.push(`${c.title.split(' ').slice(0, 2).join(' ')}: ${pct}% (${done}/${total})${avgQ !== null ? ` • Quiz ${avgQ}%` : ''}`);
  }
  return parts.join(' | ');
};

const recordLmsAttendance = async (stu, eventType = 'login') => {
  try {
    if (!stu || (stu.role && stu.role !== 'student')) return;
    const { dateIST, timeIST } = getIST();
    const summary = await buildStudentProgressSummary(stu);
    const existing = await Attendance.findOne({ userId: stu._id, date: dateIST });

    if (!existing) {
      await Attendance.create({
        userId: stu._id,
        userName: stu.fullName || 'Student',
        role: 'student',
        company: 'Robotriq',
        studentId: stu.studentId || '',
        date: dateIST,
        checkIn: timeIST,
        checkOut: eventType === 'logout' ? timeIST : '--',
        duration: '0h 0m',
        status: 'Present',
        source: 'LMS',
        locationType: 'online',
        locationName: 'LMS Portal',
        lmsProgressSummary: summary,
        workSummary: summary ? `LMS Auto-Attendance • ${summary}` : 'LMS Portal Login'
      });
    } else {
      if (!existing.checkIn || existing.checkIn === '--') existing.checkIn = timeIST;
      if (eventType === 'logout') {
        existing.checkOut = timeIST;
        existing.duration = calcDuration(existing.checkIn, timeIST);
      }
      if (existing.status === 'Absent' || !existing.status) existing.status = 'Present';
      if (!existing.source || existing.source === 'Manual') existing.source = 'LMS';
      if (!existing.studentId && stu.studentId) existing.studentId = stu.studentId;
      if (summary) {
        existing.lmsProgressSummary = summary;
        existing.workSummary = `LMS Auto-Attendance • ${summary}`;
      }
      await existing.save();
    }
  } catch (e) {
    console.warn('Auto LMS attendance log error:', e?.message);
  }
};

const ALLOWED_ORIGINS = new Set([
  'https://robotriq.in',
  'https://www.robotriq.in',
  'https://lms.robotriq.in',
  'https://robotriq.com',
  'https://www.robotriq.com',
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:3001'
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
    // Automatically mark today's student attendance on LMS login
    recordLmsAttendance(user, 'login');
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

// GET /api/public/lms/profile — Student's full CRM profile, resume & linked certificates
router.get('/profile', requireStudentToken, async (req, res) => {
  try {
    const u = req.student;
    const allCerts = await Certificate.find().sort({ createdAt: -1 }).lean();
    const stuIdLow = String(u.studentId || '').trim().toLowerCase();
    const stuNameLow = String(u.fullName || '').trim().toLowerCase();
    const certificates = allCerts.filter((cert) => {
      const uidLow = String(cert.uid || '').trim().toLowerCase();
      const nameLow = String(cert.studentName || '').trim().toLowerCase();
      if (stuIdLow && (uidLow === stuIdLow || uidLow.startsWith(`${stuIdLow}/`) || uidLow.includes(stuIdLow))) return true;
      if (stuNameLow && nameLow === stuNameLow) return true;
      return false;
    });

    res.json({
      success: true,
      data: {
        id: String(u._id),
        studentId: u.studentId || '',
        fullName: u.fullName || 'Student',
        email: u.email || '',
        phone: u.phone || '',
        course: u.course || '',
        level: u.level || '',
        joiningDate: u.joiningDate || u.courseJoiningDate || '',
        endingDate: u.endingDate || u.courseEndDate || '',
        fees: u.fees || '0',
        paidAmount: Number(u.paidAmount) || 0,
        isPlaced: Boolean(u.isPlaced),
        placedCompany: u.placedCompany || '',
        placedRole: u.placedRole || '',
        placedLocation: u.placedLocation || '',
        placedDate: u.placedDate || '',
        googleReviewDone: Boolean(u.googleReviewDone),
        testimonialVideoDone: Boolean(u.testimonialVideoDone),
        photo: u.photo && u.photo !== 'null' ? u.photo : '',
        resume: u.resume || '',
        resumeName: u.resumeName || '',
        certificates
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to load profile' });
  }
});

// POST /api/public/lms/resume — Upload student resume (PDF / DOC / DOCX)
router.post('/resume', requireStudentToken, async (req, res) => {
  try {
    const { resumeDataUrl = '', resumeName = '' } = req.body || {};
    if (!resumeDataUrl || !String(resumeDataUrl).startsWith('data:')) {
      return res.status(400).json({ success: false, message: 'Valid resume file is required.' });
    }
    if (String(resumeDataUrl).length > 5_500_000) {
      return res.status(400).json({ success: false, message: 'Resume file is too large (max ~3.5 MB).' });
    }
    const cleanName = String(resumeName || 'resume.pdf').trim().slice(0, 120);
    await User.findByIdAndUpdate(req.student._id, {
      $set: { resume: resumeDataUrl, resumeName: cleanName }
    });
    res.json({ success: true, message: 'Resume uploaded successfully!', resumeName: cleanName });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to upload resume.' });
  }
});

// POST /api/public/lms/logout — Automatically record student check-out time in Attendance
router.post('/logout', requireStudentToken, async (req, res) => {
  try {
    await recordLmsAttendance(req.student, 'logout');
    res.json({ success: true, message: 'Logged out and attendance check-out recorded.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to log out.' });
  }
});

// POST /api/public/lms/progress — Mark lesson complete / save quiz score
router.post('/progress', requireStudentToken, async (req, res) => {
  try {
    const { courseId, itemId, completed = true, quizScore } = req.body || {};
    if (!courseId || !itemId) return res.status(400).json({ success: false, message: 'courseId and itemId required' });

    let itemTitle = '';
    let itemType = quizScore !== undefined ? 'quiz' : 'lesson';
    try {
      const course = await LmsCourse.findById(courseId).select('sections').lean();
      if (course) {
        for (const sec of course.sections || []) {
          const found = (sec.items || []).find((i) => String(i._id) === String(itemId));
          if (found) {
            itemTitle = found.title || '';
            itemType = found.type || itemType;
            break;
          }
        }
      }
    } catch (_) {}

    const logEntry = {
      itemId: String(itemId),
      itemTitle,
      itemType,
      action: quizScore !== undefined ? 'quiz_submitted' : 'completed',
      score: quizScore !== undefined ? Number(quizScore) : null,
      timestamp: new Date()
    };

    const update = {
      $set: { lastItemId: String(itemId), lastAccessedAt: new Date() },
      $push: { activityLog: { $each: [logEntry], $slice: -100 } }
    };
    if (completed) update.$addToSet = { completedItemIds: String(itemId) };
    if (quizScore !== undefined) update.$set[`quizScores.${String(itemId)}`] = Number(quizScore);

    const prog = await LmsProgress.findOneAndUpdate(
      { studentDbId: req.student._id, courseId },
      update,
      { upsert: true, returnDocument: 'after' }
    );

    // Refresh today's attendance row with live course progress summary
    recordLmsAttendance(req.student, 'progress');

    res.json({ success: true, progress: prog });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to save progress' });
  }
});

module.exports = router;
