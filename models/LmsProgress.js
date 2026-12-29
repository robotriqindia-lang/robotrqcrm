const mongoose = require('mongoose');

const lmsProgressSchema = new mongoose.Schema({
  studentDbId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'LmsCourse', required: true, index: true },
  completedItemIds: { type: [String], default: [] },
  quizScores: { type: mongoose.Schema.Types.Mixed, default: {} },
  lastItemId: { type: String, default: '' },
  lastAccessedAt: { type: Date, default: Date.now },
  activityLog: {
    type: [
      {
        itemId: { type: String, default: '' },
        itemTitle: { type: String, default: '' },
        itemType: { type: String, default: 'lesson' },
        action: { type: String, default: 'completed' },
        score: { type: Number, default: null },
        timestamp: { type: Date, default: Date.now }
      }
    ],
    default: []
  }
}, { timestamps: true });

lmsProgressSchema.index({ studentDbId: 1, courseId: 1 }, { unique: true });

module.exports = mongoose.models.LmsProgress || mongoose.model('LmsProgress', lmsProgressSchema);
