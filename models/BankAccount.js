const mongoose = require('mongoose');

const bankAccountSchema = new mongoose.Schema(
  {
    bankName: { type: String, required: true, trim: true },
    accountHolderName: { type: String, trim: true, default: '' },
    branch: { type: String, required: true, trim: true },
    accountNumber: { type: String, required: true, trim: true },
    ifscCode: { type: String, required: true, trim: true, uppercase: true },
    micrCode: { type: String, trim: true, default: '' },
    company: {
      type: String,
      enum: ['Mine Power', 'Robotriq', 'Both'],
      default: 'Both',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.models.BankAccount || mongoose.model('BankAccount', bankAccountSchema);
