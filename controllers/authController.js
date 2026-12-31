const User = require('../models/User');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const blacklist = require("../controllers/Utils/Blacklist"); 
const mongoose = require('mongoose');
const { inferUserCompany, resolveRequestCompany } = require('../utils/companyHelper');
const { resolveActor, postTeamEvent } = require('../utils/teamChatHelper');

// 📌 1. REGISTER: மாணவர் அல்லது ஊழியர்களைப் பதிவு செய்ய
exports.register = async (req, res) => {
    const { 
        email, password, role, company,
        fullName, dob, course, studentId, orderId, address, paidAmount, 
        joiningDate, endingDate, courseJoiningDate, courseEndDate, 
        fees, level, collegeOrCompany, preferredType,
        designation, aadharNumber, dateOfJoining, bankName, accNumber, ifscCode,
        salary, perDaySalary, empId, panNumber, phone, emergencyPhone, emergencyContact
    } = req.body; 

    try {
        // Handle photo and documents upload
        let photoUrl = req.body.photo || null;
        let certificateUrl = req.body.certificate || null;
        let certificateName = req.body.certificateName || '';
        let resumeUrl = req.body.resume || null;
        let resumeName = req.body.resumeName || '';

        if (req.files) {
            if (req.files['photo'] && req.files['photo'][0]) {
                const f = req.files['photo'][0];
                photoUrl = `data:${f.mimetype};base64,${f.buffer.toString('base64')}`;
            }
            const certFile = (req.files['certificate'] && req.files['certificate'][0]) || (req.files['certificates'] && req.files['certificates'][0]);
            if (certFile) {
                certificateUrl = `data:${certFile.mimetype};base64,${certFile.buffer.toString('base64')}`;
                certificateName = certFile.originalname;
            }
            if (req.files['resume'] && req.files['resume'][0]) {
                const f = req.files['resume'][0];
                resumeUrl = `data:${f.mimetype};base64,${f.buffer.toString('base64')}`;
                resumeName = f.originalname;
            }
        } else if (req.file) {
            photoUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
        }

        const cleanEmail = String(email || '').trim().toLowerCase();
        const cleanStudentId = studentId ? String(studentId).trim() : '';
        const cleanOrderId = orderId ? String(orderId).trim() : '';
        const cleanFullName = fullName ? String(fullName).trim() : '';
        const cleanPhone = phone ? String(phone).trim() : '';
        const cleanAddress = address ? String(address).trim() : '';

        if (!cleanEmail) {
            return res.status(400).json({ success: false, message: "Email / User ID is required!" });
        }

        // மின்னஞ்சல் ஏற்கனவே உள்ளதா எனச் சரிபார்க்கவும்
        let user = await User.findOne({ email: cleanEmail });
        if (user) return res.status(400).json({ success: false, message: "User ID/Email already exists!" });

        if (cleanStudentId) {
            const existingStu = await User.findOne({ studentId: cleanStudentId });
            if (existingStu) return res.status(400).json({ success: false, message: `Student ID "${cleanStudentId}" is already assigned to ${existingStu.fullName}!` });
        }

        // பாஸ்வேர்ட் ஹேஷிங் (Hashing)
        const finalPassword = password || "123456";
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(finalPassword, salt);

        // ரோல் லாஜிக் (Manager designation இருந்தால் தானாகவே manager role செட் ஆகும்)
        let finalRole = role || req.body.empRole; 
        if (designation && designation.toLowerCase().trim() === 'manager') {
            finalRole = 'manager';
        }
        if (!finalRole) {
            finalRole = (empId || designation || aadharNumber || bankName) ? 'employee' : 'student'; 
        }

        if (finalRole === 'student') {
            const phoneDigits = cleanPhone.replace(/\D/g, '');
            if (!phoneDigits || phoneDigits.length < 10) {
                return res.status(400).json({ success: false, message: "Valid 10-digit Phone / WhatsApp Number is required for students!" });
            }
            if (!photoUrl) {
                return res.status(400).json({ success: false, message: "Student photo is compulsory! Please upload a photo." });
            }
        }

        // சம்பளம் & தேதிகள் கால்குலேஷன்
        const finalSalary = Number(salary || perDaySalary || 0);
        const finalJoiningDate = joiningDate || dateOfJoining || courseJoiningDate || "";
        const finalEndDate = endingDate || courseEndDate || "";

        const resolvedCompany = (company === 'Mine Power' || company === 'Robotriq' || company === 'Both')
            ? company
            : inferUserCompany({ empId, email, role: finalRole });

        let parsedPermissions = req.body.dashboardPermissions;
        if (typeof parsedPermissions === 'string') {
            try {
                parsedPermissions = JSON.parse(parsedPermissions);
            } catch (e) {
                parsedPermissions = undefined;
            }
        }

        // புதிய பயனர் உருவாக்கம்
        user = new User({ 
            email: cleanEmail, 
            password: hashedPassword,
            role: finalRole,
            company: finalRole === 'student' ? 'Robotriq' : resolvedCompany,
            ...(parsedPermissions && typeof parsedPermissions === 'object' ? { dashboardPermissions: parsedPermissions } : {}),
            fullName: cleanFullName, dob, course, studentId: cleanStudentId, orderId: cleanOrderId, address: cleanAddress, 
            paidAmount: paidAmount ? Number(paidAmount) : 0, 
            joiningDate: finalJoiningDate,
            endingDate: finalEndDate,
            courseJoiningDate: finalJoiningDate, 
            courseEndDate: finalEndDate, 
            fees,
            level,
            collegeOrCompany,
            preferredType,
            photo: photoUrl,
            profileImage: photoUrl,
            phone: cleanPhone,
            emergencyPhone: emergencyPhone || emergencyContact || '',
            emergencyContact: emergencyContact || emergencyPhone || '',
            certificate: certificateUrl,
            certificateName: certificateName,
            resume: resumeUrl,
            resumeName: resumeName,
            empId,
            designation, 
            panNumber, 
            aadharNumber, 
            dateOfJoining: finalJoiningDate, 
            bankName, 
            accNumber, 
            ifscCode,
            salary: finalSalary,
            perDaySalary: finalSalary 
        });

        await user.save();

        res.status(201).json({ 
            success: true, 
            message: `${finalRole.toUpperCase()} registered successfully!`,
            data: { email: user.email, role: user.role } 
        });

    } catch (error) {
        console.error("Registration Error:", error.message);
        res.status(500).json({ 
            success: false, 
            message: "Database Validation Failed!", 
            error: error.message 
        });
    }
};

// 📌 2. LOGIN: Email / Student ID / Employee ID என எதை வைத்தும் லாகின் செய்யலாம் 🚀
exports.login = async (req, res) => {
    console.log("LOGIN REQUEST BODY:", req.body);
    const { email, userId, password } = req.body;
    
    try {
        const loginKey = (email || userId || "").trim();

        if (!loginKey || !password) {
             return res.status(400).json({ success: false, message: "Please provide ID/Email and Password!" });
        }

        // 🚀 MASTER FIX: Case-Insensitive Search with regex-escape & multi-match password check
        const escapedKey = loginKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const keyRegex = new RegExp(`^${escapedKey}$`, 'i');

        const candidates = await User.find({ 
            $or: [
                { email: keyRegex },
                { studentId: keyRegex },
                { empId: keyRegex },
                { userName: keyRegex },
                { fullName: keyRegex }
            ]
        });

        if (!candidates || candidates.length === 0) {
            return res.status(400).json({ success: false, message: "Invalid ID or Email! Check your entry." });
        }

        // Prioritize exact email/empId/studentId match, then fall back across shared names so password match wins
        const ordered = [...candidates].sort((a, b) => {
            const lk = loginKey.toLowerCase();
            const aExact = [a.email, a.empId, a.studentId].some(v => String(v || '').toLowerCase() === lk) ? 0 : 1;
            const bExact = [b.email, b.empId, b.studentId].some(v => String(v || '').toLowerCase() === lk) ? 0 : 1;
            return aExact - bExact;
        });

        let user = null;
        for (const candidate of ordered) {
            const matched = await bcrypt.compare(password, candidate.password);
            if (matched) {
                user = candidate;
                break;
            }
        }

        if (!user) return res.status(400).json({ success: false, message: "Incorrect Password!" });

        // Strict dedicated-APK company isolation: Mine Power APK rejects Robotriq-only staff and vice versa
        const reqCompany = req.body.company;
        const strictCompanyLock = req.body.strictCompanyLock === true || req.body.strictCompanyLock === 'true';
        const userComp = inferUserCompany(user);
        const isPrabhakaran =
            String(user.email || '').trim().toLowerCase() === 'ceo.prabhakaran@gmail.com' ||
            String(user.empId || '').trim().toUpperCase() === 'PRABHAKARAN' ||
            String(user.fullName || '').trim().toLowerCase().includes('prabhakaran');

        if (
            strictCompanyLock &&
            (reqCompany === 'Mine Power' || reqCompany === 'Robotriq') &&
            user.role !== 'admin' &&
            !isPrabhakaran &&
            userComp !== 'Both' &&
            userComp !== reqCompany
        ) {
            return res.status(403).json({
                success: false,
                code: 'COMPANY_MISMATCH',
                message: `This ID belongs to ${userComp}. Please login through the ${userComp} App!`
            });
        }

        // Active / Inactive check: Inactive staff cannot enter CRM
        if (user.isActive === false && user.role !== 'admin') {
            return res.status(403).json({
                success: false,
                code: 'ACCOUNT_INACTIVE',
                message: "Your account is Inactive. Please contact Administrator."
            });
        }

        // 💡 Manager Role Auto-Fix
        if (user.designation && user.designation.toLowerCase().trim() === 'manager' && user.role !== 'manager') {
            user.role = 'manager';
            await user.save(); 
        }

        // JWT Token உருவாக்கம் — Long-lived persistent login (logs out only on explicit Logout or Admin deactivation)
        const token = jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '3650d' });

        res.json({ 
            success: true, 
            token, 
            user: { 
                _id: user._id,
                email: user.email, 
                role: user.role, 
                company: inferUserCompany(user),
                fullName: user.fullName,
                studentId: user.studentId,
                empId: user.empId,
                designation: user.designation || (user.role === 'admin' ? 'Administrator' : 'Staff'),
                course: user.course || 'N/A',
                isActive: user.isActive !== false,
                dashboardPermissions: user.dashboardPermissions || {}
            } 
        });
    } catch (error) {
        console.error("Login Error:", error);
        res.status(500).json({ success: false, message: "Server error occurred during login." });
    }
};

// 📌 3. GET STUDENTS: அனைத்து மாணவர்களின் பட்டியலை எடுக்க
exports.getStudents = async (req, res) => {
    try {
        const companyQuery = resolveRequestCompany(req);
        if (companyQuery === 'Mine Power') {
            return res.json({ success: true, data: [] });
        }
        const students = await User.find({ role: 'student' }).select('-password').sort({ createdAt: -1 });
        res.json({ success: true, data: students });
    } catch (error) {
        res.status(500).json({ success: false, message: "Error fetching students" });
    }
};

// 📌 4. GET EMPLOYEES: ஊழியர்கள் மற்றும் மேலாளர்களின் பட்டியலை எடுக்க
exports.getEmployees = async (req, res) => {
    try {
        const employees = await User.find({ role: { $in: ['employee', 'manager', 'sales'] } }).select('-password').sort({ createdAt: -1 });
        const companyQuery = resolveRequestCompany(req);
        const enriched = employees.map(emp => {
            const obj = emp.toObject();
            obj.company = inferUserCompany(obj);
            obj.isActive = obj.isActive !== false;
            return obj;
        });
        const includeInactive = String(req.query.includeInactive || '').toLowerCase() === 'true';
        const byCompany = (companyQuery === 'Mine Power' || companyQuery === 'Robotriq')
            ? enriched.filter(emp => emp.company === companyQuery || emp.company === 'Both')
            : enriched;
        // Hide inactive employees everywhere outside Settings
        const filtered = includeInactive
            ? byCompany
            : byCompany.filter(emp => emp.isActive !== false);
        res.json({ success: true, data: filtered });
    } catch (error) {
        res.status(500).json({ success: false, message: "Error fetching employees" });
    }
};

// 📌 5. GET USER BY ID: ஒரு குறிப்பிட்ட பயனரின் தகவலை எடுக்க
exports.getUserById = async (req, res) => {
    try {
        const id = req.params.id;
        let user;
        if (mongoose.Types.ObjectId.isValid(id)) {
            user = await User.findById(id).select('-password');
        } else {
            user = await User.findOne({ email: id }).select('-password');
        }
        
        if (!user) return res.status(404).json({ success: false, message: "User not found" });
        res.json({ success: true, data: user });
    } catch (error) {
        res.status(500).json({ success: false, message: "Server error" });
    }
};

// 📌 6. UPDATE USER INFO: பயனர் தகவல்களை மாற்ற
exports.updateUser = async (req, res) => {
    try {
        const id = req.params.id;
        let query = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { email: id };
        
        if (req.body.empRole && !req.body.role) {
            req.body.role = req.body.empRole;
        }
        // அப்டேட் செய்யும் போது designation மாற்றினால் ரோலும் மாறும்
        if(req.body.designation && req.body.designation.toLowerCase().trim() === 'manager') {
            req.body.role = 'manager';
        }

        if (req.body.perDaySalary !== undefined) {
            req.body.salary = req.body.perDaySalary;
        }

        if (req.files) {
            if (req.files['photo'] && req.files['photo'][0]) {
                const f = req.files['photo'][0];
                const photoUrl = `data:${f.mimetype};base64,${f.buffer.toString('base64')}`;
                req.body.photo = photoUrl;
                req.body.profileImage = photoUrl;
            }
            const certFile = (req.files['certificate'] && req.files['certificate'][0]) || (req.files['certificates'] && req.files['certificates'][0]);
            if (certFile) {
                req.body.certificate = `data:${certFile.mimetype};base64,${certFile.buffer.toString('base64')}`;
                req.body.certificateName = certFile.originalname;
            }
            if (req.files['resume'] && req.files['resume'][0]) {
                const f = req.files['resume'][0];
                req.body.resume = `data:${f.mimetype};base64,${f.buffer.toString('base64')}`;
                req.body.resumeName = f.originalname;
            }
        } else if (req.file) {
            const photoUrl = `data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
            req.body.photo = photoUrl;
            req.body.profileImage = photoUrl;
        }

        if (req.body.emergencyPhone) {
            req.body.emergencyContact = req.body.emergencyPhone;
        } else if (req.body.emergencyContact) {
            req.body.emergencyPhone = req.body.emergencyContact;
        }

        if (req.body.joiningDate) {
            req.body.courseJoiningDate = req.body.joiningDate;
            req.body.dateOfJoining = req.body.joiningDate;
        }
        if (req.body.dateOfJoining) {
            req.body.joiningDate = req.body.dateOfJoining;
        }
        if (req.body.endingDate && !req.body.courseEndDate) {
            req.body.courseEndDate = req.body.endingDate;
        }
        if (req.body.courseJoiningDate && !req.body.joiningDate) {
            req.body.joiningDate = req.body.courseJoiningDate;
        }
        if (req.body.courseEndDate && !req.body.endingDate) {
            req.body.endingDate = req.body.courseEndDate;
        }
        if (req.body.salary !== undefined) {
            req.body.perDaySalary = Number(req.body.salary);
        }
        if (req.body.perDaySalary !== undefined && req.body.salary === undefined) {
            req.body.salary = Number(req.body.perDaySalary);
        }
        if (req.body.isActive !== undefined) {
            req.body.isActive = req.body.isActive === true || req.body.isActive === 'true';
        }

        // 🔑 Password update: if admin sets new password, hash it; otherwise leave existing password untouched
        if (req.body.password && String(req.body.password).trim() !== '') {
            const salt = await bcrypt.genSalt(10);
            req.body.password = await bcrypt.hash(String(req.body.password).trim(), salt);
        } else {
            delete req.body.password;
        }
        delete req.body.newPassword;

        if (req.body.email !== undefined) {
            req.body.email = String(req.body.email).trim().toLowerCase();
            if (!req.body.email) {
                delete req.body.email;
            } else {
                const dupEmail = await User.findOne({ email: req.body.email, _id: { $ne: id } });
                if (dupEmail && mongoose.Types.ObjectId.isValid(id)) {
                    return res.status(400).json({ success: false, message: `Email "${req.body.email}" is already used by ${dupEmail.fullName}!` });
                }
            }
        }
        if (req.body.studentId !== undefined) {
            req.body.studentId = String(req.body.studentId).trim();
            if (req.body.studentId && mongoose.Types.ObjectId.isValid(id)) {
                const dupStu = await User.findOne({ studentId: req.body.studentId, _id: { $ne: id } });
                if (dupStu) {
                    return res.status(400).json({ success: false, message: `Student ID "${req.body.studentId}" is already assigned to ${dupStu.fullName}!` });
                }
            }
        }
        if (req.body.orderId !== undefined) req.body.orderId = String(req.body.orderId).trim();
        if (req.body.fullName !== undefined) req.body.fullName = String(req.body.fullName).trim();
        if (req.body.phone !== undefined) {
            req.body.phone = String(req.body.phone).trim();
            // Do not block placement / profile updates on legacy empty phone numbers
        }
        if (req.body.googleReviewDone !== undefined) {
            req.body.googleReviewDone = req.body.googleReviewDone === true || req.body.googleReviewDone === 'true';
        }
        if (req.body.testimonialVideoDone !== undefined) {
            req.body.testimonialVideoDone = req.body.testimonialVideoDone === true || req.body.testimonialVideoDone === 'true';
        }
        if (req.body.isPlaced !== undefined) {
            req.body.isPlaced = req.body.isPlaced === true || req.body.isPlaced === 'true';
        }
        if (req.body.placedCompany !== undefined) req.body.placedCompany = String(req.body.placedCompany).trim();
        if (req.body.placedRole !== undefined) req.body.placedRole = String(req.body.placedRole).trim();
        if (req.body.placedLocation !== undefined) req.body.placedLocation = String(req.body.placedLocation).trim();
        if (req.body.placedDate !== undefined) req.body.placedDate = String(req.body.placedDate).trim();
        if (req.body.address !== undefined) req.body.address = String(req.body.address).trim();

        const existingBeforeUpdate = (req.body.googleReviewDone !== undefined || req.body.testimonialVideoDone !== undefined)
            ? await User.findOne(query, 'fullName studentId googleReviewDone testimonialVideoDone').lean()
            : null;

        const updatedUser = await User.findOneAndUpdate(query, req.body, { returnDocument: 'after' }).select('-password');
        if (!updatedUser) return res.status(404).json({ success: false, message: "User not found" });

        // Sync Student Placement / Name / Course changes -> StudentPost History & robotriq.in live showcase
        if (
            updatedUser.role === 'student' &&
            (req.body.isPlaced !== undefined ||
             req.body.placedCompany !== undefined ||
             req.body.placedRole !== undefined ||
             req.body.placedLocation !== undefined ||
             req.body.placedDate !== undefined ||
             req.body.fullName !== undefined ||
             req.body.course !== undefined)
        ) {
            try {
                const StudentPost = require('../models/StudentPost');
                const isPlaced = Boolean(updatedUser.isPlaced);
                const postFilter = updatedUser.studentId
                    ? { company: 'Robotriq', studentId: updatedUser.studentId }
                    : { company: 'Robotriq', studentName: new RegExp(`^${String(updatedUser.fullName || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') };

                const primaryCourse = updatedUser.course
                    ? String(updatedUser.course).split(',').map((c) => c.trim()).filter(Boolean).join(', ')
                    : 'Industrial Automation';

                const syncSet = {
                    postType: isPlaced ? 'PLACED' : 'JOINED',
                    headlineWord: isPlaced ? 'PLACED' : 'JOINED',
                    placedRole: updatedUser.placedRole || '',
                    companyName: updatedUser.placedCompany || '',
                    location: updatedUser.placedLocation || '',
                    placedDate: updatedUser.placedDate || '',
                    courseLine: `Course : ${primaryCourse}`,
                    studentName: String(updatedUser.fullName || '').trim().toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase())
                };
                // Clear stale JOINED/PLACED snapshot PNG only when placement status itself changed
                // so the UI & website re-render the fresh status card immediately.
                if (req.body.isPlaced !== undefined) {
                    syncSet.imageDataUrl = '';
                }
                const updateRes = await StudentPost.updateMany(postFilter, { $set: syncSet });
                // If student had no Post History record yet, auto-create one immediately!
                if (!updateRes || updateRes.matchedCount === 0) {
                    await StudentPost.create({
                        company: 'Robotriq',
                        ...syncSet,
                        studentId: updatedUser.studentId || '',
                        subLine: `${updatedUser.studentId ? `ID: ${updatedUser.studentId} • ` : ''}Joined ${primaryCourse}${updatedUser.preferredType ? ` • ${updatedUser.preferredType} Batch` : ''}`,
                        topWord: 'SUCCESSFULLY',
                        scriptWord: 'Congratulations',
                        footerTag: 'www.robotriq.com',
                        imageDataUrl: '',
                        showOnWebsite: false,
                        createdBy: 'Auto Sync'
                    });
                }
            } catch (syncErr) {
                console.warn('StudentPost sync skipped:', syncErr?.message);
            }
        }

        // Log Google Review / Testimonial Video updates to Robotriq Team Feed (no amounts)
        if (existingBeforeUpdate) {
            const actor = await resolveActor(req, 'Robotriq Team');
            const stuLabel = `${updatedUser.fullName}${updatedUser.studentId ? ` (${updatedUser.studentId})` : ''}`;

            if (
                req.body.googleReviewDone !== undefined &&
                Boolean(existingBeforeUpdate.googleReviewDone) !== Boolean(updatedUser.googleReviewDone)
            ) {
                const statusWord = updatedUser.googleReviewDone ? 'Completed' : 'Pending';
                await postTeamEvent({
                    req,
                    company: 'Robotriq',
                    eventType: 'google_review_updated',
                    message: `⭐ ${actor.name} marked Google Review ${statusWord} for ${stuLabel}`,
                    eventData: {
                        studentDbId: updatedUser._id,
                        studentId: updatedUser.studentId || '',
                        studentName: updatedUser.fullName,
                        googleReviewDone: Boolean(updatedUser.googleReviewDone)
                    }
                });
            }

            if (
                req.body.testimonialVideoDone !== undefined &&
                Boolean(existingBeforeUpdate.testimonialVideoDone) !== Boolean(updatedUser.testimonialVideoDone)
            ) {
                const statusWord = updatedUser.testimonialVideoDone ? 'Completed' : 'Pending';
                await postTeamEvent({
                    req,
                    company: 'Robotriq',
                    eventType: 'testimonial_video_updated',
                    message: `🎥 ${actor.name} marked Testimonial Video ${statusWord} for ${stuLabel}`,
                    eventData: {
                        studentDbId: updatedUser._id,
                        studentId: updatedUser.studentId || '',
                        studentName: updatedUser.fullName,
                        testimonialVideoDone: Boolean(updatedUser.testimonialVideoDone)
                    }
                });
            }
        }
        
        res.json({ success: true, message: "User updated successfully", data: updatedUser });
    } catch (error) {
        res.status(500).json({ success: false, message: "Error updating user" });
    }
};

// 📌 7. UPDATE PASSWORD: பாஸ்வேர்ட் மாற்ற
exports.updatePassword = async (req, res) => {
    try {
        const id = req.params.id;
        const { newPassword } = req.body;
        let query = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { email: id };
        const user = await User.findOne(query);
        if (!user) return res.status(404).json({ success: false, message: "User not found" });

        const salt = await bcrypt.genSalt(10);
        user.password = await bcrypt.hash(newPassword, salt);
        await user.save();
        res.json({ success: true, message: "Password updated successfully" });
    } catch (error) {
        res.status(500).json({ success: false, message: "Error updating password" });
    }
};

// 📌 8. LOGOUT: வெளியேற
exports.logout = (req, res) => {
  const token = req.headers.authorization?.split(" ")[1];
  if (token) blacklist.add(token);
  res.json({ success: true, message: "Logged out successfully" });
};

// 📌 9. DELETE USER: பயனரை நீக்க 🗑️
exports.deleteUser = async (req, res) => {
    try {
        const id = req.params.id;
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ success: false, message: "Invalid User ID format" });
        }

        const deletedUser = await User.findByIdAndDelete(id);
        if (!deletedUser) {
            return res.status(404).json({ success: false, message: "User not found" });
        }

        res.json({ success: true, message: "User deleted successfully!" });
    } catch (error) {
        console.error("Delete Error:", error.message);
        res.status(500).json({ success: false, message: "Server error while deleting user" });
    }
};