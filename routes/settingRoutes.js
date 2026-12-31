const express = require('express');
const router = express.Router();
const Setting = require('../models/Setting');
const BankAccount = require('../models/BankAccount');

// GET all Security PINs
router.get('/pins/all', async (req, res) => {
    try {
        const [settingsPinDoc, amountEyePinDoc, robotriqSettingsPinDoc, robotriqEyePinDoc] = await Promise.all([
            Setting.findOne({ key: 'settings_pin' }),
            Setting.findOne({ key: 'amount_eye_pin' }),
            Setting.findOne({ key: 'robotriq_settings_pin' }),
            Setting.findOne({ key: 'robotriq_eye_pin' })
        ]);

        res.status(200).json({
            success: true,
            data: {
                settingsPin: settingsPinDoc ? String(settingsPinDoc.value) : '1990',
                amountEyePin: amountEyePinDoc ? String(amountEyePinDoc.value) : '1990',
                robotriqSettingsPin: robotriqSettingsPinDoc ? String(robotriqSettingsPinDoc.value) : '1990',
                robotriqEyePin: robotriqEyePinDoc ? String(robotriqEyePinDoc.value) : '2580'
            }
        });
    } catch (err) {
        console.error('Error fetching PIN settings:', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// POST update Security PINs
router.post('/pins/update', async (req, res) => {
    try {
        const { settingsPin, amountEyePin, robotriqSettingsPin, robotriqEyePin } = req.body;
        const updates = [];

        if (settingsPin !== undefined && String(settingsPin).trim()) {
            updates.push(
                Setting.findOneAndUpdate(
                    { key: 'settings_pin' },
                    { key: 'settings_pin', value: String(settingsPin).trim() },
                    { upsert: true, new: true, setDefaultsOnInsert: true }
                )
            );
        }

        if (amountEyePin !== undefined && String(amountEyePin).trim()) {
            updates.push(
                Setting.findOneAndUpdate(
                    { key: 'amount_eye_pin' },
                    { key: 'amount_eye_pin', value: String(amountEyePin).trim() },
                    { upsert: true, new: true, setDefaultsOnInsert: true }
                )
            );
        }

        if (robotriqSettingsPin !== undefined && String(robotriqSettingsPin).trim()) {
            updates.push(
                Setting.findOneAndUpdate(
                    { key: 'robotriq_settings_pin' },
                    { key: 'robotriq_settings_pin', value: String(robotriqSettingsPin).trim() },
                    { upsert: true, new: true, setDefaultsOnInsert: true }
                )
            );
        }

        if (robotriqEyePin !== undefined && String(robotriqEyePin).trim()) {
            updates.push(
                Setting.findOneAndUpdate(
                    { key: 'robotriq_eye_pin' },
                    { key: 'robotriq_eye_pin', value: String(robotriqEyePin).trim() },
                    { upsert: true, new: true, setDefaultsOnInsert: true }
                )
            );
        }

        await Promise.all(updates);

        res.status(200).json({
            success: true,
            message: 'Security PINs updated successfully',
            data: {
                settingsPin: settingsPin ? String(settingsPin).trim() : undefined,
                amountEyePin: amountEyePin ? String(amountEyePin).trim() : undefined,
                robotriqSettingsPin: robotriqSettingsPin ? String(robotriqSettingsPin).trim() : undefined,
                robotriqEyePin: robotriqEyePin ? String(robotriqEyePin).trim() : undefined
            }
        });
    } catch (err) {
        console.error('Error updating PIN settings:', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// POST verify PIN
router.post('/pins/verify', async (req, res) => {
    try {
        const { pinType, pin } = req.body; // pinType: 'settings' | 'amount_eye' | 'robotriq_settings' | 'robotriq_eye'
        const keyMap = {
            amount_eye: 'amount_eye_pin',
            robotriq_settings: 'robotriq_settings_pin',
            robotriq_eye: 'robotriq_eye_pin',
            settings: 'settings_pin'
        };
        const defaultPinMap = {
            amount_eye: '1990',
            robotriq_settings: '1990',
            robotriq_eye: '2580',
            settings: '1990'
        };
        const key = keyMap[pinType] || 'settings_pin';
        const defaultPin = defaultPinMap[pinType] || '1990';

        const setting = await Setting.findOne({ key });
        const validPin = (setting && setting.value) ? String(setting.value).trim() : defaultPin;

        const inputPin = String(pin || '').trim();
        if (inputPin === validPin) {
            return res.status(200).json({ success: true, valid: true });
        } else {
            return res.status(400).json({ success: false, valid: false, message: 'Invalid PIN entered' });
        }
    } catch (err) {
        console.error('Error verifying PIN:', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// ==========================================
// BANK ACCOUNTS CRUD (MUST BE BEFORE /:key!)
// ==========================================
router.get('/bank-accounts', async (req, res) => {
    try {
        const list = await BankAccount.find().sort({ createdAt: -1 }).lean();
        res.status(200).json({ success: true, data: list });
    } catch (err) {
        console.error('Error fetching bank accounts:', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.post('/bank-accounts', async (req, res) => {
    try {
        const { bankName, accountHolderName, branch, accountNumber, ifscCode, micrCode, company } = req.body || {};
        if (!bankName || !branch || !accountNumber || !ifscCode) {
            return res.status(400).json({
                success: false,
                message: 'Bank Name, Branch, Account Number, and IFSC Code are required.'
            });
        }
        const created = await BankAccount.create({
            bankName: String(bankName).trim(),
            accountHolderName: String(accountHolderName || '').trim(),
            branch: String(branch).trim(),
            accountNumber: String(accountNumber).trim(),
            ifscCode: String(ifscCode).trim().toUpperCase(),
            micrCode: String(micrCode || '').trim(),
            company: ['Mine Power', 'Robotriq', 'Both'].includes(company) ? company : 'Both'
        });
        res.status(201).json({ success: true, data: created, message: 'Bank account added!' });
    } catch (err) {
        console.error('Error creating bank account:', err);
        res.status(500).json({ success: false, message: err.message || 'Server error' });
    }
});

router.put('/bank-accounts/:id', async (req, res) => {
    try {
        const { bankName, accountHolderName, branch, accountNumber, ifscCode, micrCode, company } = req.body || {};
        if (!bankName || !branch || !accountNumber || !ifscCode) {
            return res.status(400).json({
                success: false,
                message: 'Bank Name, Branch, Account Number, and IFSC Code are required.'
            });
        }
        const updated = await BankAccount.findByIdAndUpdate(
            req.params.id,
            {
                $set: {
                    bankName: String(bankName).trim(),
                    accountHolderName: String(accountHolderName || '').trim(),
                    branch: String(branch).trim(),
                    accountNumber: String(accountNumber).trim(),
                    ifscCode: String(ifscCode).trim().toUpperCase(),
                    micrCode: String(micrCode || '').trim(),
                    company: ['Mine Power', 'Robotriq', 'Both'].includes(company) ? company : 'Both'
                }
            },
            { new: true }
        );
        if (!updated) return res.status(404).json({ success: false, message: 'Bank account not found' });
        res.status(200).json({ success: true, data: updated, message: 'Bank account updated!' });
    } catch (err) {
        console.error('Error updating bank account:', err);
        res.status(500).json({ success: false, message: err.message || 'Server error' });
    }
});

router.delete('/bank-accounts/:id', async (req, res) => {
    try {
        const deleted = await BankAccount.findByIdAndDelete(req.params.id);
        if (!deleted) return res.status(404).json({ success: false, message: 'Bank account not found' });
        res.status(200).json({ success: true, message: 'Bank account deleted' });
    } catch (err) {
        console.error('Error deleting bank account:', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// ==========================================
// APP AUTO-UPDATE VERSION ENDPOINT (BEFORE /:key!)
// ==========================================
router.get('/app-version', async (req, res) => {
    try {
        const doc = await Setting.findOne({ key: 'app_build_version' }).lean();
        const version = doc?.value?.version || '2.1.0';
        const buildId = doc?.value?.buildId || '2026.12.31.1';
        res.status(200).json({
            success: true,
            version,
            buildId,
            liveUrl: doc?.value?.liveUrl || 'https://crm.robotriq.in',
            notes: doc?.value?.notes || 'Latest Robotriq & Mine Power CRM updates'
        });
    } catch (err) {
        res.status(200).json({
            success: true,
            version: '2.1.0',
            buildId: '2026.12.31.1',
            liveUrl: 'https://crm.robotriq.in'
        });
    }
});

router.post('/app-version', async (req, res) => {
    try {
        const { version = '2.1.0', buildId = String(Date.now()), liveUrl = 'https://crm.robotriq.in', notes = '' } = req.body || {};
        const saved = await Setting.findOneAndUpdate(
            { key: 'app_build_version' },
            { key: 'app_build_version', value: { version, buildId, liveUrl, notes, updatedAt: new Date().toISOString() } },
            { upsert: true, new: true, setDefaultsOnInsert: true }
        );
        res.status(200).json({ success: true, data: saved.value });
    } catch (err) {
        res.status(500).json({ success: false, message: 'Failed to update app version' });
    }
});

// GET setting by key
router.get('/:key', async (req, res) => {
    try {
        const setting = await Setting.findOne({ key: req.params.key });
        if (!setting) {
            return res.status(200).json({ success: true, data: null, message: 'Setting not found' });
        }
        res.status(200).json({ success: true, data: setting.value });
    } catch (err) {
        console.error('Error fetching setting:', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// POST/PUT upsert setting by key
router.post('/:key', async (req, res) => {
    try {
        const { value } = req.body;
        if (value === undefined) {
            return res.status(400).json({ success: false, message: 'Value is required' });
        }

        const setting = await Setting.findOneAndUpdate(
            { key: req.params.key },
            { key: req.params.key, value },
            { upsert: true, new: true, setDefaultsOnInsert: true }
        );

        res.status(200).json({ success: true, data: setting.value, message: 'Setting saved successfully' });
    } catch (err) {
        console.error('Error saving setting:', err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

module.exports = router;
