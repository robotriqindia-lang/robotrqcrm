const mongoose = require('mongoose');

const certificateSchema = new mongoose.Schema(
  {
    studentName: { type: String, required: true, trim: true },
    uid: { type: String, required: true, trim: true },
    courseName: { type: String, required: true, trim: true },
    brand: { type: String, default: 'ROBOTRIQ AUTOMATION', trim: true },
    products: { type: String, default: '', trim: true },
    date: { type: String, default: '' },
    issuedBy: { type: String, default: 'Admin' },
  },
  { timestamps: true }
);

certificateSchema.index({ uid: 1 });

module.exports = mongoose.model('Certificate', certificateSchema);
