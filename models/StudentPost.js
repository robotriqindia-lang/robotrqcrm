const mongoose = require('mongoose');

const studentPostSchema = new mongoose.Schema(
  {
    company: { type: String, default: 'Robotriq', index: true },
    postType: { type: String, enum: ['JOINED', 'PLACED'], default: 'JOINED' },
    studentId: { type: String, default: '' },
    studentName: { type: String, required: true, trim: true },
    courseLine: { type: String, default: '' },
    subLine: { type: String, default: '' },
    placedRole: { type: String, default: '' },
    companyName: { type: String, default: '' },
    location: { type: String, default: '' },
    placedDate: { type: String, default: '' },
    topWord: { type: String, default: 'SUCCESSFULLY' },
    headlineWord: { type: String, default: 'JOINED' },
    scriptWord: { type: String, default: 'Congratulations' },
    footerTag: { type: String, default: 'www.robotriq.com' },
    imageDataUrl: { type: String, default: '' },
    bgRemoved: { type: Boolean, default: false },
    bgTolerance: { type: Number, default: 22 },
    protectShirt: { type: Boolean, default: true },
    photoScale: { type: Number, default: 100 },
    photoX: { type: Number, default: 0 },
    photoY: { type: Number, default: 0 },
    showChevrons: { type: Boolean, default: true },
    showQr: { type: Boolean, default: true },
    showOnWebsite: { type: Boolean, default: false, index: true },
    createdBy: { type: String, default: 'Admin' }
  },
  { timestamps: true }
);

module.exports = mongoose.model('StudentPost', studentPostSchema);
