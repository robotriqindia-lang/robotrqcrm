const mongoose = require('mongoose');

const callbackEntrySchema = new mongoose.Schema({
    step: { type: Number, required: true },
    alertDate: { type: String, default: '' },
    alertTime: { type: String, default: '' },
    description: { type: String, default: '' },
    completedAt: { type: Date, default: Date.now },
    updatedBy: { type: String, default: '' }
}, { _id: false });

const activityEntrySchema = new mongoose.Schema({
    action: { type: String, default: '' },
    details: { type: String, default: '' },
    by: { type: String, default: '' },
    at: { type: Date, default: Date.now }
}, { _id: false });

const leadSchema = new mongoose.Schema({
    codeNo: { type: String, default: '' },
    date: { type: String, default: () => new Date().toISOString().split('T')[0] },
    name: { type: String, required: true },
    email: { type: String, default: '' },
    mobile: { type: String, required: true },
    whatsapp: { type: String, default: '' },
    company: { type: String, default: '' },
    website: { type: String, default: '' },
    businessType: { type: String, default: '' },
    industry: { type: String, default: '' },
    location: { type: String, default: '-' },

    // Course / Level Segmentation
    level: { type: String, default: 'Beginner' },
    course: { type: String, default: 'ABB PROCESS AUTOMATION' },
    customService: { type: String, default: '' },

    // Pipeline & Conversion Status
    source: { type: String, default: 'Meta Leads' }, // 'Meta Leads' | 'Cold Leads' | 'Growth Leads'
    leadSource: { type: String, default: '' }, // e.g. 'Robotriq Training Landing Page'
    stage: {
        type: String,
        enum: ['Leads', 'Qualified', 'Appointment', 'Convert', 'Proposal message'],
        default: 'Leads'
    },
    callStatus: { type: String, default: 'Lead' },
    temperature: {
        type: String,
        enum: ['Hot', 'Warm', 'Cold'],
        default: 'Hot'
    },
    dealValue: { type: Number, default: 0 },
    notes: { type: String, default: '' },
    rejectedReason: { type: String, default: '' },

    // Growth Leads / External Website Form Answers (form.robotriq.com)
    qualification: { type: String, default: '' },          // qual
    applicantStatus: { type: String, default: '' },        // incoming 'status' (kept separate from CRM pipeline status)
    trainingCourse: { type: String, default: '' },         // training
    knowledgeLevel: { type: String, default: '' },         // incoming 'level'
    careerGoal: { type: String, default: '' },             // goal
    investmentReadiness: { type: String, default: '' },    // invest
    joiningTimeline: { type: String, default: '' },        // when
    clientSubmittedAt: { type: String, default: '' },      // submitted
    normalizedPhone: { type: String, default: '', index: true },
    submissionHash: { type: String, default: '', index: true },
    repeatEnquiries: { type: [mongoose.Schema.Types.Mixed], default: [] },

    // Follow-up & IST Scheduling
    nextFollowUpDate: { type: String, default: '' },
    nextFollowUpTime: { type: String, default: '' },
    nextFollowUpAt: { type: String, default: '' },
    remindViaApp: { type: Boolean, default: true },
    appointmentDate: { type: String, default: '' },
    proposalSentAt: { type: Date },
    convertedAt: { type: Date },
    convertedToStudent: { type: Boolean, default: false },

    // Sequential Callback (1..5) History
    callbacks: { type: [callbackEntrySchema], default: [] },

    // FITS Qualification Assessment (Called Flow)
    fitsAssessment: {
        familiarity: { type: String, default: '' },
        intention: { type: String, default: '' },
        intentionReason: { type: String, default: '' },
        time: { type: String, default: '' },
        spend: { type: String, default: '' },
        score: { type: Number, default: 0 },
        fitTier: { type: String, default: 'Unscored' },
        fPoints: { type: Number, default: 0 },
        iPoints: { type: Number, default: 0 },
        tPoints: { type: Number, default: 0 },
        sPoints: { type: Number, default: 0 },
        assessedAt: { type: Date },
        assessedBy: { type: String, default: '' }
    },

    // WhatsApp Tracking
    lastWhatsAppSentAt: { type: Date },
    lastWhatsAppType: { type: String, default: '' }, // 'greeting' | 'followup' | 'proposal' | 'custom'

    // Legacy & Compatibility Fields
    followUpStatus: { type: String, default: 'Set Value' },
    followUpResponsibility: { type: String, default: 'Set Value' },
    remainder: { type: String, default: '' },
    remainder2Task: { type: String, default: 'Set Value' },
    remainder2Date: { type: String, default: 'Set Value' },
    followUpAction: { type: String, default: 'Pending' },
    advancePayment: { type: String, default: 'Set Value' },
    dealClosed: { type: String, default: 'No' },
    priority: { type: String, default: 'Medium' },
    managedBy: { type: String, default: '' },
    activityLog: { type: [activityEntrySchema], default: [] }
}, { timestamps: true });

module.exports = mongoose.model('Lead', leadSchema);
