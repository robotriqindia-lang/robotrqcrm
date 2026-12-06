const mongoose = require('mongoose');

const expenseSchema = new mongoose.Schema({
    employeeId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    employeeName: {
        type: String,
        required: true
    },
    company: {
        type: String,
        enum: ['Mine Power', 'Robotriq'],
        default: 'Mine Power'
    },
    date: {
        type: String,
        required: true
    },
    description: {
        type: String,
        required: true
    },
    amount: {
        type: Number,
        required: true
    },
    status: {
        type: String,
        default: 'Pending',
        enum: ['Pending', 'Paid']
    },
    type: {
        type: String,
        enum: ['Expense', 'Allocation'],
        default: 'Expense'
    },
    category: {
        type: String,
        default: 'General'
    },
    paymentMode: {
        type: String,
        default: 'Cash'
    }
}, { timestamps: true });

module.exports = mongoose.model('Expense', expenseSchema);
