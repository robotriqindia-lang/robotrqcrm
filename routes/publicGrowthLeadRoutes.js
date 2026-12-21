const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const Lead = require('../models/Lead');
const User = require('../models/User');
const { postTeamEvent } = require('../utils/teamChatHelper');

const ALLOWED_ORIGINS = new Set([
  'https://form.robotriq.com',
  'https://www.form.robotriq.com',
  'https://robotriq.in',
  'https://www.robotriq.in',
  'https://robotriq.com',
  'https://www.robotriq.com',
  'http://localhost:5173',
  'http://localhost:3000',
  'http://127.0.0.1:5173'
]);

const VALID_QUALS = new Set([
  'Diploma',
  'BE / B.Tech',
  'ME / M.Tech',
  'ITI',
  'Other'
]);

const VALID_TRAININGS = new Set([
  'PLC & HMI Programming',
  'SCADA',
  'VFD & Servo Drives',
  'Industrial IIoT',
  'Robotics Integration',
  'Complete Industrial Automation'
]);

const VALID_WHEN = new Set([
  'Immediately',
  'Within 15 days',
  'Within 30 days',
  'After 2–3 months',
  'After 2-3 months'
]);

// Dedicated rate limiter for public form submissions (20 req / 15 min per IP)
const publicRateMap = new Map();
const PUBLIC_WINDOW_MS = 15 * 60 * 1000;
const PUBLIC_MAX_REQS = 20;

const publicRateLimiter = (req, res, next) => {
  const ip =
    (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    req.socket?.remoteAddress ||
    'unknown';
  const now = Date.now();
  let rec = publicRateMap.get(ip);
  if (!rec || now - rec.startTime > PUBLIC_WINDOW_MS) {
    rec = { count: 1, startTime: now };
    publicRateMap.set(ip, rec);
  } else {
    rec.count += 1;
  }

  if (publicRateMap.size > 2000) {
    for (const [k, v] of publicRateMap.entries()) {
      if (now - v.startTime > PUBLIC_WINDOW_MS) publicRateMap.delete(k);
    }
  }

  if (rec.count > PUBLIC_MAX_REQS) {
    return res.status(429).json({
      success: false,
      message: 'Too many requests. Please try again later.'
    });
  }
  return next();
};

// Explicit CORS middleware for https://form.robotriq.com
router.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Max-Age', '86400');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  return next();
});

const sanitizeText = (val, maxLen = 200) => {
  if (val === undefined || val === null) return '';
  return String(val)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
};

const normalizePhoneDigits = (raw = '') => {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.length > 10 ? digits.slice(-10) : digits;
};

const formatDisplayPhone = (raw = '') => {
  const cleaned = String(raw || '').replace(/[^\d+]/g, '').trim();
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return cleaned || digits;
};

const mapTrainingToLevel = (training = '') => {
  const t = String(training).toLowerCase();
  if (t.includes('complete industrial automation')) return 'Certified Process Automation';
  if (t.includes('robotics') || t.includes('iiot')) return 'Advance';
  if (t.includes('scada') || t.includes('vfd')) return 'Intermediate';
  return 'Beginner';
};

const mapWhenToTemperature = (when = '') => {
  const w = String(when).toLowerCase();
  if (w.includes('immediately') || w.includes('15 days')) return 'Hot';
  if (w.includes('30 days')) return 'Warm';
  return 'Cold';
};

const generateGrowthLeadCode = () => {
  const num = Math.floor(10000 + Math.random() * 89999);
  return `GL-${num}`;
};

const getIstDateString = (d = new Date()) => {
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().split('T')[0];
};

// POST /api/public/growth-leads
router.post('/growth-leads', publicRateLimiter, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    // Silent honeypot spam check
    if (body.website_hp || body.honeypot || body._gotcha) {
      return res.status(200).json({
        success: true,
        message: 'Your enquiry has been received.'
      });
    }

    // Strict allow-list extraction (mass assignment protection)
    const name = sanitizeText(body.name, 120);
    const rawPhone = sanitizeText(body.phone, 25);
    const phoneDigits = normalizePhoneDigits(rawPhone);
    const email = sanitizeText(body.email, 160).toLowerCase();
    const qual = sanitizeText(body.qual, 100);
    const applicantStatus = sanitizeText(body.status, 120);
    const training = sanitizeText(body.training, 160);
    const knowledgeLevel = sanitizeText(body.level, 120);
    const careerGoal = sanitizeText(body.goal, 160);
    const investmentReadiness = sanitizeText(body.invest, 120);
    const when = sanitizeText(body.when, 100);
    const rawSubmitted = sanitizeText(body.submitted, 100);

    // Server-side validation
    const errors = {};
    if (!name || name.length < 2) {
      errors.name = 'Full name is required (minimum 2 characters).';
    }
    if (!phoneDigits || phoneDigits.length < 10) {
      errors.phone = 'Please enter a valid contact / WhatsApp number (at least 10 digits).';
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.email = 'Please enter a valid email address.';
    }
    if (!qual) {
      errors.qual = 'Current qualification is required.';
    } else if (!VALID_QUALS.has(qual) && qual.length > 100) {
      errors.qual = 'Invalid qualification value.';
    }
    if (!training) {
      errors.training = 'Interested training course is required.';
    } else if (!VALID_TRAININGS.has(training) && training.length > 160) {
      errors.training = 'Invalid training course value.';
    }
    if (!when) {
      errors.when = 'Planning to join timeline is required.';
    } else if (!VALID_WHEN.has(when) && when.length > 100) {
      errors.when = 'Invalid joining timeline value.';
    }

    if (Object.keys(errors).length > 0) {
      return res.status(422).json({
        success: false,
        message: 'Please check the submitted details.',
        errors
      });
    }

    // Parse client timestamp safely (accept ISO 8601 and JS Date.toString()); server time is authoritative
    let clientSubmittedAt = '';
    if (rawSubmitted) {
      const parsed = new Date(rawSubmitted);
      clientSubmittedAt = Number.isNaN(parsed.getTime()) ? rawSubmitted : parsed.toISOString();
    }
    const serverNow = new Date();
    const formattedPhone = formatDisplayPhone(rawPhone);
    const submissionHash = crypto
      .createHash('sha256')
      .update(`${phoneDigits}|${training.toLowerCase()}|${when.toLowerCase()}`)
      .digest('hex')
      .slice(0, 24);

    // Check existing Growth Lead by normalized phone (preserve notes/assignments/pipeline!)
    const existing = await Lead.findOne({
      source: 'Growth Leads',
      normalizedPhone: phoneDigits
    }).sort({ createdAt: -1 });

    if (existing) {
      const lastActivityTime = existing.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
      const isAccidentalDoubleClick =
        existing.submissionHash === submissionHash &&
        serverNow.getTime() - lastActivityTime < 2 * 60 * 1000;

      if (isAccidentalDoubleClick) {
        return res.status(200).json({
          success: true,
          message: 'Your enquiry has been received.'
        });
      }

      // Genuine repeat enquiry: append to repeatEnquiries + activityLog without overwriting CRM progress
      const repeatSnapshot = {
        name,
        phone: formattedPhone,
        email,
        qual,
        status: applicantStatus,
        training,
        level: knowledgeLevel,
        goal: careerGoal,
        invest: investmentReadiness,
        when,
        clientSubmittedAt,
        receivedAt: serverNow.toISOString()
      };

      await Lead.findByIdAndUpdate(existing._id, {
        $push: {
          repeatEnquiries: repeatSnapshot,
          activityLog: {
            action: 'Repeat Website Enquiry',
            details: `Re-submitted via form.robotriq.com — Course: ${training}, Timeline: ${when}`,
            by: 'Website Form',
            at: serverNow
          }
        },
        $set: {
          submissionHash
        }
      });

      return res.status(200).json({
        success: true,
        message: 'Your enquiry has been received.'
      });
    }

    // Create brand new Growth Lead
    const codeNo = generateGrowthLeadCode();
    const crmLevel = mapTrainingToLevel(training);
    const summaryParts = [
      `Website Enquiry (form.robotriq.com)`,
      `Qual: ${qual}`,
      applicantStatus ? `Status: ${applicantStatus}` : null,
      `Course: ${training}`,
      knowledgeLevel ? `Level: ${knowledgeLevel}` : null,
      careerGoal ? `Goal: ${careerGoal}` : null,
      investmentReadiness ? `Invest: ${investmentReadiness}` : null,
      `Joining: ${when}`
    ].filter(Boolean);

    const newLead = await Lead.create({
      codeNo,
      date: getIstDateString(serverNow),
      name,
      email,
      mobile: formattedPhone,
      whatsapp: formattedPhone,
      normalizedPhone: phoneDigits,
      submissionHash,
      website: 'https://form.robotriq.com',
      source: 'Growth Leads',
      leadSource: 'Robotriq Training Landing Page',
      stage: 'Leads',
      callStatus: 'Lead',
      temperature: mapWhenToTemperature(when),
      level: crmLevel,
      course: training,
      customService: training,
      qualification: qual,
      applicantStatus,
      trainingCourse: training,
      knowledgeLevel,
      careerGoal,
      investmentReadiness,
      joiningTimeline: when,
      clientSubmittedAt,
      notes: summaryParts.join(' | '),
      remainder: summaryParts.join(' | '),
      activityLog: [
        {
          action: 'Website Form Submitted',
          details: `Submitted on form.robotriq.com — ${training} (${when})`,
          by: 'Website Form',
          at: serverNow
        }
      ]
    });

    // Notify Robotriq Team Feed silently (never block HTTP response)
    postTeamEvent({
      req,
      company: 'Robotriq',
      eventType: 'lead_added',
      message: `🌐 New Growth Lead ${codeNo}: ${name} — ${training} (${when})`,
      eventData: {
        leadId: String(newLead._id),
        codeNo,
        source: 'Growth Leads',
        training,
        when
      },
      senderNameOverride: 'Growth Leads Bot'
    }).catch(() => {});

    return res.status(201).json({
      success: true,
      message: 'Your enquiry has been submitted successfully.'
    });
  } catch (err) {
    // Log minimal non-PII error info
    console.error('POST /api/public/growth-leads error:', err?.name, err?.message);
    return res.status(500).json({
      success: false,
      message: 'Unable to submit your enquiry. Please try again.'
    });
  }
});

const cleanPublicPhoto = (u) => {
  const raw = u?.photo || u?.profileImage || '';
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null' || trimmed.toLowerCase() === 'undefined') return '';
  return trimmed;
};

// GET /api/public/students — Read-only safe student showcase cards for robotriq.in
// Never exposes password, phone, email, address, fees, paidAmount, bank, PAN, or Aadhar data.
router.get('/students', async (req, res) => {
  try {
    const students = await User.find({
      role: 'student',
      isActive: { $ne: false }
    })
      .select('studentId fullName photo profileImage course level preferredType collegeOrCompany joiningDate isPlaced placedCompany placedRole placedLocation placedDate createdAt')
      .sort({ isPlaced: -1, createdAt: -1 })
      .lean();

    const safeData = students.map((s) => ({
      id: String(s._id),
      studentId: s.studentId || '',
      fullName: s.fullName || 'Student',
      photo: cleanPublicPhoto(s),
      course: s.course || 'Industrial Automation',
      level: s.level || '',
      preferredType: s.preferredType || '',
      collegeOrCompany: s.collegeOrCompany || '',
      joiningDate: s.joiningDate || '',
      isPlaced: Boolean(s.isPlaced),
      placedCompany: s.placedCompany || '',
      placedRole: s.placedRole || '',
      placedLocation: s.placedLocation || '',
      placedDate: s.placedDate || ''
    }));

    res.setHeader('Cache-Control', 'public, max-age=60');
    return res.status(200).json({
      success: true,
      count: safeData.length,
      data: safeData
    });
  } catch (err) {
    console.error('GET /api/public/students error:', err?.name, err?.message);
    return res.status(500).json({
      success: false,
      message: 'Unable to load students right now.'
    });
  }
});

// GET /api/public/posts — Read-only Student Posts enabled for robotriq.in
// Enriched live from User collection so Placed status & photos stay 100% synced!
router.get('/posts', async (req, res) => {
  try {
    const StudentPost = require('../models/StudentPost');
    const posts = await StudentPost
      .find({ company: 'Robotriq', showOnWebsite: true })
      .select('postType studentId studentName courseLine subLine placedRole companyName location placedDate imageDataUrl createdAt')
      .sort({ postType: -1, createdAt: -1 })
      .lean();

    const studentIds = Array.from(new Set(posts.map((p) => p.studentId).filter(Boolean)));
    const liveStudents = studentIds.length > 0
      ? await User.find({ role: 'student', studentId: { $in: studentIds } })
          .select('studentId fullName photo profileImage course isPlaced placedCompany placedRole placedLocation placedDate')
          .lean()
      : [];
    const stuMap = new Map(liveStudents.map((s) => [s.studentId, s]));

    const safeData = posts.map((p) => {
      const stu = p.studentId ? stuMap.get(p.studentId) : null;
      const isPlaced = stu ? Boolean(stu.isPlaced || p.postType === 'PLACED') : p.postType === 'PLACED';
      return {
        id: String(p._id),
        postType: isPlaced ? 'PLACED' : 'JOINED',
        studentId: p.studentId || '',
        studentName: p.studentName || stu?.fullName || 'Student',
        photo: stu ? cleanPublicPhoto(stu) : '',
        courseLine: p.courseLine || (stu?.course ? `Course : ${stu.course}` : ''),
        subLine: p.subLine || '',
        placedRole: stu?.placedRole || p.placedRole || '',
        companyName: stu?.placedCompany || p.companyName || '',
        location: stu?.placedLocation || p.location || '',
        placedDate: stu?.placedDate || p.placedDate || '',
        imageDataUrl: p.imageDataUrl || '',
        createdAt: p.createdAt || null
      };
    });

    res.setHeader('Cache-Control', 'public, max-age=30');
    return res.status(200).json({
      success: true,
      count: safeData.length,
      data: safeData
    });
  } catch (err) {
    console.error('GET /api/public/posts error:', err?.name, err?.message);
    return res.status(500).json({
      success: false,
      message: 'Unable to load posts right now.'
    });
  }
});

module.exports = router;
