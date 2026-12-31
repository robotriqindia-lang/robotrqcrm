const mongoose = require('mongoose');

const robotriqLeadSchema = new mongoose.Schema({
    enquiryId: { 
        type: String, 
        unique: true 
    }, // e.g. RQ-ENQ-001
    customer: { 
        type: mongoose.Schema.Types.ObjectId, 
        ref: 'Customer' 
    },
    customerName: { 
        type: String, 
        trim: true,
        default: ''
    },
    companyName: { 
        type: String, 
        trim: true, 
        default: '' 
    },
    phone: { 
        type: String, 
        trim: true, 
        default: '' 
    },
    email: { 
        type: String, 
        trim: true, 
        default: '' 
    },
    application: { 
        type: String, 
        trim: true, 
        default: '' 
    },
    reference: { 
        type: String, 
        trim: true, 
        default: '' 
    },
    enquiryDetails: { 
        type: String, 
        default: '' 
    },
    status: { 
        type: String, 
        default: 'New' 
    },
    enquiryDate: { 
        type: Date, 
        default: Date.now 
    },
    type: { 
        type: String, 
        enum: ['service', 'material', 'project', 'panel', ''],
        default: ''
    },
    assignedEmployee: { 
        type: mongoose.Schema.Types.ObjectId, 
        ref: 'User' 
    },
    assignedEmployees: [{ 
        type: mongoose.Schema.Types.ObjectId, 
        ref: 'User' 
    }],
    assignedDate: { 
        type: Date, 
        default: Date.now 
    },
    targetDate: { 
        type: Date 
    },
    billNo: {
        type: String,
        trim: true,
        default: ''
    },
    billAmount: {
        type: Number,
        default: 0
    },
    advancePayment: { 
        type: Number, 
        default: 0 
    },
    fullPayment: { 
        type: Number, 
        default: 0 
    },
    balancePayment: {
        type: Number,
        default: 0
    },
    commitmentDate: { 
        type: Date 
    },
    saleCreatedDate: { 
        type: Date 
    },
    accountCompleted: { 
        type: Boolean, 
        default: false 
    },
    accountCompletedDate: { 
        type: Date 
    },
    paymentReceivedDate: {
        type: Date
    },
    paymentBankAccountId: {
        type: String,
        default: ''
    },
    paymentBankName: {
        type: String,
        default: ''
    },
    paymentBankBranch: {
        type: String,
        default: ''
    },
    paymentAccountNumber: {
        type: String,
        default: ''
    },
    paymentIfscCode: {
        type: String,
        default: ''
    },
    paymentMicrCode: {
        type: String,
        default: ''
    },
    paymentHistory: {
        type: [
            {
                amount: { type: Number, required: true },
                date: { type: Date, default: Date.now },
                paymentType: { type: String, default: 'Part Payment' },
                bankAccountId: { type: String, default: '' },
                bankName: { type: String, default: '' },
                bankBranch: { type: String, default: '' },
                accountNumber: { type: String, default: '' },
                ifscCode: { type: String, default: '' },
                micrCode: { type: String, default: '' },
                note: { type: String, default: '' },
                recordedAt: { type: Date, default: Date.now }
            }
        ],
        default: []
    },
    priority: { 
        type: String, 
        enum: ['Low', 'Medium', 'High'], 
        default: 'Medium' 
    },
    lostReason: {
        type: String,
        trim: true,
        default: ''
    },
    lostDate: {
        type: Date
    },
    createdAt: { 
        type: Date, 
        default: Date.now 
    }
});

module.exports = mongoose.model('RobotriqLead', robotriqLeadSchema);
