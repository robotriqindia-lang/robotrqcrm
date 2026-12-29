const express = require('express');
const router = express.Router();
const LmsCourse = require('../models/LmsCourse');
const LmsProgress = require('../models/LmsProgress');
const Certificate = require('../models/Certificate');
const User = require('../models/User');

const toSlug = (str = '') =>
  String(str)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `course-${Date.now()}`;

const countCourseItems = (course) => {
  let lessons = 0;
  let quizzes = 0;
  (course.sections || []).forEach((sec) => {
    (sec.items || []).forEach((item) => {
      if (item.type === 'quiz') quizzes += 1;
      else lessons += 1;
    });
  });
  return { lessons, quizzes };
};

// GET /api/lms/courses — list all courses (summary + counts)
router.get('/courses', async (req, res) => {
  try {
    const courses = await LmsCourse.find({ company: 'Robotriq' })
      .sort({ createdAt: 1 })
      .lean();

    const data = courses.map((c) => {
      const counts = countCourseItems(c);
      return {
        _id: c._id,
        title: c.title,
        slug: c.slug,
        thumbnail: c.thumbnail,
        description: c.description,
        duration: c.duration,
        level: c.level,
        regularPrice: c.regularPrice,
        salePrice: c.salePrice,
        status: c.status,
        sourceUrl: c.sourceUrl,
        instructor: c.instructor,
        sectionsCount: (c.sections || []).length,
        lessonsCount: counts.lessons || c.lessonCountHint || 0,
        quizzesCount: counts.quizzes || c.quizCountHint || 0,
        lessonCountHint: c.lessonCountHint || 0,
        quizCountHint: c.quizCountHint || 0,
        enrolledCount: (c.enrolledStudents || []).length,
        enrolledStudents: c.enrolledStudents || [],
        updatedAt: c.updatedAt
      };
    });

    res.json({ success: true, data });
  } catch (err) {
    console.error('GET /api/lms/courses error:', err);
    res.status(500).json({ success: false, message: 'Failed to load LMS courses' });
  }
});

// GET /api/lms/courses/:id — full course with all sections/lessons/quizzes
router.get('/courses/:id', async (req, res) => {
  try {
    const course = await LmsCourse.findById(req.params.id).lean();
    if (!course) return res.status(404).json({ success: false, message: 'Course not found' });
    res.json({ success: true, data: course });
  } catch (err) {
    console.error('GET /api/lms/courses/:id error:', err);
    res.status(500).json({ success: false, message: 'Failed to load course' });
  }
});

// POST /api/lms/courses — create new course
router.post('/courses', async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.title || !String(b.title).trim()) {
      return res.status(400).json({ success: false, message: 'Course title is required' });
    }
    let slug = toSlug(b.slug || b.title);
    const exists = await LmsCourse.findOne({ slug }).lean();
    if (exists) slug = `${slug}-${Date.now().toString().slice(-4)}`;

    const created = await LmsCourse.create({
      company: 'Robotriq',
      title: String(b.title).trim(),
      slug,
      thumbnail: String(b.thumbnail || '').trim(),
      description: String(b.description || '').trim(),
      duration: String(b.duration || '4 Weeks').trim(),
      level: String(b.level || 'All levels').trim(),
      regularPrice: Number(b.regularPrice) || 0,
      salePrice: Number(b.salePrice) || 0,
      status: b.status === 'draft' ? 'draft' : 'published',
      sourceUrl: String(b.sourceUrl || '').trim(),
      instructor: String(b.instructor || 'Prabhakaran.V / Technical Head').trim(),
      sections: Array.isArray(b.sections) ? b.sections : [],
      enrolledStudents: Array.isArray(b.enrolledStudents) ? b.enrolledStudents : []
    });

    res.status(201).json({ success: true, data: created });
  } catch (err) {
    console.error('POST /api/lms/courses error:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to create course' });
  }
});

// PUT /api/lms/courses/:id — update course details & full curriculum
router.put('/courses/:id', async (req, res) => {
  try {
    const b = req.body || {};
    const updateDoc = {};
    if (b.title !== undefined) updateDoc.title = String(b.title).trim();
    if (b.slug !== undefined && String(b.slug).trim()) updateDoc.slug = toSlug(b.slug);
    if (b.thumbnail !== undefined) updateDoc.thumbnail = String(b.thumbnail).trim();
    if (b.description !== undefined) updateDoc.description = String(b.description).trim();
    if (b.duration !== undefined) updateDoc.duration = String(b.duration).trim();
    if (b.level !== undefined) updateDoc.level = String(b.level).trim();
    if (b.regularPrice !== undefined) updateDoc.regularPrice = Number(b.regularPrice) || 0;
    if (b.salePrice !== undefined) updateDoc.salePrice = Number(b.salePrice) || 0;
    if (b.status !== undefined) updateDoc.status = b.status === 'draft' ? 'draft' : 'published';
    if (b.sourceUrl !== undefined) updateDoc.sourceUrl = String(b.sourceUrl).trim();
    if (b.instructor !== undefined) updateDoc.instructor = String(b.instructor).trim();
    if (Array.isArray(b.sections)) updateDoc.sections = b.sections;
    if (Array.isArray(b.enrolledStudents)) updateDoc.enrolledStudents = b.enrolledStudents;

    const updated = await LmsCourse.findByIdAndUpdate(
      req.params.id,
      { $set: updateDoc },
      { returnDocument: 'after' }
    );
    if (!updated) return res.status(404).json({ success: false, message: 'Course not found' });
    res.json({ success: true, data: updated });
  } catch (err) {
    console.error('PUT /api/lms/courses/:id error:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to update course' });
  }
});

// POST /api/lms/courses/:id/enroll — enroll or unenroll a CRM student
router.post('/courses/:id/enroll', async (req, res) => {
  try {
    const { studentDbId, action = 'enroll' } = req.body || {};
    if (!studentDbId) return res.status(400).json({ success: false, message: 'studentDbId is required' });

    const course = await LmsCourse.findById(req.params.id);
    if (!course) return res.status(404).json({ success: false, message: 'Course not found' });

    if (action === 'unenroll') {
      course.enrolledStudents = (course.enrolledStudents || []).filter(
        (s) => String(s.studentDbId) !== String(studentDbId)
      );
    } else {
      const stu = await User.findById(studentDbId).select('studentId fullName email role').lean();
      if (!stu) return res.status(404).json({ success: false, message: 'Student not found' });
      const exists = (course.enrolledStudents || []).some(
        (s) => String(s.studentDbId) === String(studentDbId)
      );
      if (!exists) {
        course.enrolledStudents.push({
          studentDbId: stu._id,
          studentId: stu.studentId || '',
          fullName: stu.fullName || '',
          email: stu.email || '',
          enrolledAt: new Date()
        });
      }
    }

    await course.save();
    res.json({ success: true, data: course });
  } catch (err) {
    console.error('POST /api/lms/courses/:id/enroll error:', err);
    res.status(500).json({ success: false, message: 'Failed to update enrollment' });
  }
});

// GET /api/lms/student-summary/:studentDbId — Full LMS progress, quiz scores, activity log & linked certificates
router.get('/student-summary/:studentDbId', async (req, res) => {
  try {
    const stu = await User.findById(req.params.studentDbId).lean();
    if (!stu) return res.status(404).json({ success: false, message: 'Student not found' });

    const courseFilter = {
      company: 'Robotriq',
      $or: [
        { 'enrolledStudents.studentDbId': stu._id },
        ...(stu.studentId ? [{ 'enrolledStudents.studentId': stu.studentId }] : []),
        ...(stu.email ? [{ 'enrolledStudents.email': stu.email }] : [])
      ]
    };

    const [courses, progresses, allCerts] = await Promise.all([
      LmsCourse.find(courseFilter).sort({ createdAt: 1 }).lean(),
      LmsProgress.find({ studentDbId: stu._id }).lean(),
      Certificate.find().sort({ createdAt: -1 }).lean()
    ]);

    const progMap = new Map(progresses.map((p) => [String(p.courseId), p]));
    const courseSummaries = [];
    const mergedLogs = [];
    let totalQuizAttempts = 0;
    let quizScoreSum = 0;
    let totalItemsAll = 0;
    let totalCompletedAll = 0;

    for (const c of courses) {
      const p = progMap.get(String(c._id));
      const completedIds = new Set((p?.completedItemIds || []).map(String));
      const quizScoresObj = p?.quizScores || {};
      let courseTotal = 0;
      let courseCompleted = 0;
      const quizResults = [];

      for (const sec of c.sections || []) {
        for (const item of sec.items || []) {
          courseTotal++;
          const idStr = String(item._id);
          if (completedIds.has(idStr)) courseCompleted++;
          if (item.type === 'quiz') {
            const scoreVal = quizScoresObj[idStr];
            const hasScore = scoreVal !== undefined && scoreVal !== null && !isNaN(Number(scoreVal));
            if (hasScore) {
              totalQuizAttempts++;
              quizScoreSum += Number(scoreVal);
              quizResults.push({
                itemId: idStr,
                title: item.title || 'Quiz',
                sectionTitle: sec.title || '',
                score: Number(scoreVal),
                completed: completedIds.has(idStr)
              });
            }
          }
        }
      }

      // Include any quizScores keys that may not have matched an itemId (fallback)
      for (const [k, v] of Object.entries(quizScoresObj)) {
        if (!quizResults.some((q) => q.itemId === String(k)) && !isNaN(Number(v))) {
          totalQuizAttempts++;
          quizScoreSum += Number(v);
          quizResults.push({
            itemId: String(k),
            title: 'Quiz Assessment',
            sectionTitle: '',
            score: Number(v),
            completed: completedIds.has(String(k))
          });
        }
      }

      totalItemsAll += courseTotal;
      totalCompletedAll += courseCompleted;

      (p?.activityLog || []).forEach((entry) => {
        mergedLogs.push({
          courseId: String(c._id),
          courseTitle: c.title,
          itemId: entry.itemId || '',
          itemTitle: entry.itemTitle || '',
          itemType: entry.itemType || 'lesson',
          action: entry.action || 'completed',
          score: entry.score !== undefined ? entry.score : null,
          timestamp: entry.timestamp || p.lastAccessedAt || p.updatedAt
        });
      });

      courseSummaries.push({
        courseId: String(c._id),
        title: c.title,
        slug: c.slug,
        thumbnail: c.thumbnail || '',
        sectionsCount: (c.sections || []).length,
        totalItems: courseTotal,
        completedCount: courseCompleted,
        percent: courseTotal > 0 ? Math.min(100, Math.round((courseCompleted / courseTotal) * 100)) : 0,
        lastAccessedAt: p?.lastAccessedAt || null,
        quizResults
      });
    }

    mergedLogs.sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));

    // Match certificates by UID prefix (studentId) or exact case-insensitive studentName
    const stuIdLow = String(stu.studentId || '').trim().toLowerCase();
    const stuNameLow = String(stu.fullName || '').trim().toLowerCase();
    const linkedCertificates = allCerts.filter((cert) => {
      const uidLow = String(cert.uid || '').trim().toLowerCase();
      const nameLow = String(cert.studentName || '').trim().toLowerCase();
      if (stuIdLow && (uidLow === stuIdLow || uidLow.startsWith(`${stuIdLow}/`) || uidLow.includes(stuIdLow))) {
        return true;
      }
      if (stuNameLow && nameLow === stuNameLow) return true;
      return false;
    });

    res.json({
      success: true,
      data: {
        overallPercent: totalItemsAll > 0 ? Math.min(100, Math.round((totalCompletedAll / totalItemsAll) * 100)) : 0,
        totalCompletedAll,
        totalItemsAll,
        totalQuizzesAttempted: totalQuizAttempts,
        avgQuizScore: totalQuizAttempts > 0 ? Math.round(quizScoreSum / totalQuizAttempts) : null,
        courses: courseSummaries,
        activityLog: mergedLogs.slice(0, 50),
        certificates: linkedCertificates
      }
    });
  } catch (err) {
    console.error('GET /api/lms/student-summary/:studentDbId error:', err);
    res.status(500).json({ success: false, message: 'Failed to load student LMS summary' });
  }
});

// DELETE /api/lms/courses/:id — delete course
router.delete('/courses/:id', async (req, res) => {
  try {
    const deleted = await LmsCourse.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: 'Course not found' });
    res.json({ success: true, message: 'Course deleted' });
  } catch (err) {
    console.error('DELETE /api/lms/courses/:id error:', err);
    res.status(500).json({ success: false, message: 'Failed to delete course' });
  }
});

module.exports = router;
