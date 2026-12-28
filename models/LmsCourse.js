const mongoose = require('mongoose');

const quizQuestionSchema = new mongoose.Schema({
  question: { type: String, default: '' },
  options: { type: [String], default: [] },
  correctIndex: { type: Number, default: 0 }
}, { _id: true });

const curriculumItemSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  type: { type: String, enum: ['lesson', 'quiz'], default: 'lesson' },
  content: { type: String, default: '' },
  videoUrl: { type: String, default: '' },
  resourceUrl: { type: String, default: '' },
  duration: { type: String, default: '' },
  isPreview: { type: Boolean, default: false },
  quizQuestions: { type: [quizQuestionSchema], default: [] }
}, { _id: true });

const sectionSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  items: { type: [curriculumItemSchema], default: [] }
}, { _id: true });

const enrolledStudentSchema = new mongoose.Schema({
  studentDbId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  studentId: { type: String, default: '' },
  fullName: { type: String, default: '' },
  email: { type: String, default: '' },
  enrolledAt: { type: Date, default: Date.now }
}, { _id: false });

const lmsCourseSchema = new mongoose.Schema({
  company: { type: String, default: 'Robotriq', index: true },
  title: { type: String, required: true, trim: true },
  slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
  thumbnail: { type: String, default: '' },
  description: { type: String, default: '' },
  duration: { type: String, default: '4 Weeks' },
  level: { type: String, default: 'All levels' },
  regularPrice: { type: Number, default: 0 },
  salePrice: { type: Number, default: 0 },
  status: { type: String, enum: ['published', 'draft'], default: 'published' },
  sourceUrl: { type: String, default: '' },
  instructor: { type: String, default: 'Prabhakaran.V / Technical Head' },
  lessonCountHint: { type: Number, default: 0 },
  quizCountHint: { type: Number, default: 0 },
  sections: { type: [sectionSchema], default: [] },
  enrolledStudents: { type: [enrolledStudentSchema], default: [] }
}, { timestamps: true });

module.exports = mongoose.models.LmsCourse || mongoose.model('LmsCourse', lmsCourseSchema);
