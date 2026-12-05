const express = require('express');
const router = express.Router();
const Attendance = require('../models/Attendance');
const User = require('../models/User');
const { protect } = require('../middleware/authMiddleware');
const mongoose = require('mongoose');
const { inferUserCompany, matchesCompanyScope } = require('../utils/companyHelper');

// 1. IST Helper
const getIST = () => {
  const now = new Date();
  const dateIST = now.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' });
  const timeIST = now.toLocaleTimeString('en-US', { 
    timeZone: 'Asia/Kolkata', 
    hour: '2-digit', 
    minute: '2-digit', 
    hour12: true 
  }).toUpperCase();
  const istDateObj = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const totalMinutes = (istDateObj.getHours() * 60) + istDateObj.getMinutes();
  return { dateIST, timeIST, totalMinutes };
};

const parseTimeToMinutes = (timeStr) => {
  if (!timeStr || timeStr === "--") return 0;
  const match = timeStr.match(/(\d+):(\d+)\s*(AM|PM)/i);
  if (!match) return 0;
  let hours = parseInt(match[1], 10);
  let minutes = parseInt(match[2], 10);
  const modifier = match[3].toUpperCase();
  if (modifier === 'PM' && hours !== 12) hours += 12;
  if (modifier === 'AM' && hours === 12) hours = 0;
  return (hours * 60) + minutes;
};

// ===============================
// 1. ADMIN LOGS (With Company Separation)
// ===============================
router.get('/logs', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit, 10) || 1000;
    const companyQuery = String(req.query.company || '').trim();
    const [logs, users] = await Promise.all([
      Attendance.find().sort({ createdAt: -1 }).limit(limit),
      User.find({}, '_id empId email role company').lean()
    ]);

    const userMap = new Map(users.map(u => [String(u._id), u]));
    const { dateIST: today, totalMinutes: currentMins } = getIST();
    const cutoff = 1440;

    let updatedLogs = logs.map(log => {
      const l = log.toObject();
      const matchedUser = userMap.get(String(l.userId?._id || l.userId || ''));

      // Backfill/resolve company accurately from employee record if missing on legacy rows
      if (!l.company || (l.company !== 'Mine Power' && l.company !== 'Robotriq' && l.company !== 'Both')) {
        l.company = l.role === 'student'
          ? 'Robotriq'
          : inferUserCompany(matchedUser || { empId: l.empId, email: l.email, role: l.role });
      }
      if (!l.empId && matchedUser?.empId) {
        l.empId = matchedUser.empId;
      }

      if (l.status === 'In Office') {
        if (l.date !== today || currentMins >= cutoff) {
          l.status = 'Absent';
          l.checkOut = '--';
          l.duration = '0h 0m';
        }
      }

      if (!l.checkOut || l.checkOut === "") l.checkOut = '--';
      if (!l.duration || l.duration === "") l.duration = '0h 0m';

      return l;
    });

    if (companyQuery === 'Mine Power' || companyQuery === 'Robotriq') {
      updatedLogs = updatedLogs.filter(l => matchesCompanyScope(l, companyQuery));
    }

    res.status(200).json({ success: true, data: updatedLogs });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Error fetching logs!' });
  }
});

// ===============================
// 2. USER DASHBOARD LOGS
// ===============================
router.get('/logs/my/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const { dateIST: today } = getIST();
    const logs = await Attendance.find({ userId, date: today }).sort({ createdAt: -1 });
    res.status(200).json({ success: true, data: logs });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server Error' });
  }
});

// 2b. GET ALL ATTENDANCE HISTORY FOR A SPECIFIC EMPLOYEE
router.get('/history/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const logs = await Attendance.find({ userId }).sort({ createdAt: -1 });
    res.status(200).json({ success: true, data: logs });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server Error' });
  }
});

// ===============================
// 3. CHECK-IN (With Place: Office, Customer, Service, Other)
// ===============================
router.post('/check-in', async (req, res) => {
  try {
    const { 
      userId, 
      locationType = 'office', 
      locationName = 'Main Office', 
      customerId = null, 
      serviceId = null, 
      locationDetails = '',
      coordinates = '',
      latitude = null,
      longitude = null,
      mapUrl = ''
    } = req.body;
    const user = await User.findById(userId);
    const { dateIST: today, timeIST: nowTime } = getIST();

    const activeLog = await Attendance.findOne({ userId, date: today, checkOut: { $in: [null, ""] } });
    if (activeLog) return res.status(400).json({ success: false, message: "Already Checked-In!" });

    // Validate ObjectIds if passed
    const safeCustomerId = customerId && mongoose.Types.ObjectId.isValid(customerId) ? customerId : null;
    const safeServiceId = serviceId && mongoose.Types.ObjectId.isValid(serviceId) ? serviceId : null;

    const resolvedCoords = coordinates || (latitude && longitude ? `${latitude}, ${longitude}` : '');
    const latVal = latitude || (resolvedCoords && resolvedCoords.includes(',') ? parseFloat(resolvedCoords.split(',')[0].trim()) : null);
    const lngVal = longitude || (resolvedCoords && resolvedCoords.includes(',') ? parseFloat(resolvedCoords.split(',')[1].trim()) : null);
    const resolvedMapUrl = mapUrl || (latVal && lngVal ? `https://www.google.com/maps?q=${latVal},${lngVal}` : '');
    const normalizedLocType = (locationType === 'enquiry' || locationType === 'project') ? 'service' : (locationType || 'office');

    const resolvedCompany = user?.role === 'student' ? 'Robotriq' : inferUserCompany(user);
    const resolvedRole = user?.role === 'student' ? 'student' : 'employee';

    const newLog = new Attendance({
      userId,
      userName: user?.fullName || "User",
      role: resolvedRole,
      company: resolvedCompany,
      empId: user?.empId || '',
      date: today,
      checkIn: nowTime,
      status: 'In Office',
      locationType: normalizedLocType,
      locationName: locationName || 'Main Office',
      customerId: safeCustomerId,
      serviceId: safeServiceId,
      locationDetails: locationDetails || '',
      coordinates: resolvedCoords,
      latitude: latVal,
      longitude: lngVal,
      mapUrl: resolvedMapUrl
    });

    await newLog.save();
    res.status(200).json({ 
      success: true, 
      message: `Checked-In Successfully at ${locationName || 'Office'}!`, 
      time: nowTime,
      company: resolvedCompany,
      locationType,
      locationName: locationName || 'Main Office',
      coordinates: resolvedCoords,
      mapUrl: resolvedMapUrl
    });
  } catch (error) {
    console.error("Check-in error:", error);
    res.status(500).json({ success: false, message: error.message || 'Server Error' });
  }
});

// ===============================
// 4. CHECK-OUT
// ===============================
router.post('/check-out', async (req, res) => {
  try {
    const { 
      userId, 
      workSummary,
      checkOutCoordinates,
      checkOutLatitude,
      checkOutLongitude,
      checkOutMapUrl,
      coordinates,
      latitude,
      longitude,
      mapUrl
    } = req.body;
    const { dateIST: today, timeIST: outTimeStr, totalMinutes: outMins } = getIST();
    const cutoffMins = 1440;

    const lastLog = await Attendance.findOne({ 
      userId, date: today, checkOut: { $in: [null, "", "--"] } 
    }).sort({ createdAt: -1 });

    if (!lastLog) return res.status(400).json({ success: false, message: "No active session!" });

    const inMins = parseTimeToMinutes(lastLog.checkIn);
    let diffMins = outMins - inMins;
    if (diffMins < 0) diffMins += 1440;
    const diffHrs = diffMins / 60;

    let finalStatus = "Absent";
    if (outMins >= cutoffMins) finalStatus = "Absent";
    else if (diffHrs >= 6) finalStatus = "Present";
    else if (diffHrs >= 4) finalStatus = "Halfday";
    else finalStatus = "Absent";

    const outCoords = checkOutCoordinates || coordinates || (checkOutLatitude && checkOutLongitude ? `${checkOutLatitude}, ${checkOutLongitude}` : (latitude && longitude ? `${latitude}, ${longitude}` : ''));
    const outLat = checkOutLatitude || latitude || (outCoords && outCoords.includes(',') ? parseFloat(outCoords.split(',')[0].trim()) : null);
    const outLng = checkOutLongitude || longitude || (outCoords && outCoords.includes(',') ? parseFloat(outCoords.split(',')[1].trim()) : null);
    const outMap = checkOutMapUrl || mapUrl || (outLat && outLng ? `https://www.google.com/maps?q=${outLat},${outLng}` : '');

    lastLog.checkOut = outTimeStr;
    lastLog.duration = `${Math.floor(diffMins / 60)}h ${diffMins % 60}m`;
    lastLog.status = finalStatus;
    lastLog.workSummary = workSummary || "Completed Session";
    if (outCoords) lastLog.checkOutCoordinates = outCoords;
    if (outLat) lastLog.checkOutLatitude = outLat;
    if (outLng) lastLog.checkOutLongitude = outLng;
    if (outMap) lastLog.checkOutMapUrl = outMap;

    await lastLog.save();

    res.status(200).json({ 
      success: true, 
      message: `Status: ${finalStatus}`, 
      time: outTimeStr,
      checkOutCoordinates: outCoords,
      checkOutMapUrl: outMap
    });
  } catch (error) {
    console.error("Checkout Route Error:", error);
    res.status(500).json({ success: false, message: 'Server Error' });
  }
});

// ===============================
// 4B. IP LOCATION FALLBACK
// ===============================
router.get('/ip-location', async (req, res) => {
  try {
    const rawIp = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || '';
    if (!rawIp || rawIp === '127.0.0.1' || rawIp === '::1' || rawIp.startsWith('192.168.') || rawIp.startsWith('10.')) {
      return res.json({ success: true, isLocal: true });
    }
    const ipRes = await fetch(`https://ipwho.is/${rawIp}`);
    if (ipRes.ok) {
      const data = await ipRes.json();
      if (data.success && data.latitude && data.longitude) {
        return res.json({
          success: true,
          latitude: Number(Number(data.latitude).toFixed(6)),
          longitude: Number(Number(data.longitude).toFixed(6)),
          coordinates: `${Number(data.latitude).toFixed(6)}, ${Number(data.longitude).toFixed(6)}`,
          mapUrl: `https://www.google.com/maps?q=${data.latitude},${data.longitude}`
        });
      }
    }
    res.json({ success: false });
  } catch (err) {
    res.json({ success: false, message: err.message });
  }
});

// ===============================
// 5. DELETE MULTIPLE
// ===============================
router.post('/delete-multiple', async (req, res) => {
  try {
    const { ids } = req.body;
    await Attendance.deleteMany({ _id: { $in: ids } });
    res.status(200).json({ success: true, message: "Records deleted successfully!" });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to delete' });
  }
});

// ===============================
// 6. GET BY ID
// ===============================
router.get('/employee/:id', protect, async (req, res) => {
  try {
    const userId = req.params.id;
    const logs = await Attendance.find({ userId }).sort({ date: -1 });
    res.status(200).json({ success: true, data: logs });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server Error' });
  }
});

// ===============================
// 7. UPDATE STATUS (🔥 SIMPLE & DIRECT)
// ===============================
router.put('/status/:id', async (req, res) => {
  try {
    const { status } = req.body;
    
    // 🚀 எந்த ஹேக்கும் கிடையாது. நீங்க என்ன ஸ்டேட்டஸ் மாத்துறீங்களோ, அதை அப்படியே டேட்டாபேஸ்ல ஏத்துறோம்!
    const updatedLog = await Attendance.findByIdAndUpdate(
      req.params.id, 
      { status: status }, 
      { new: true }
    );
    
    res.status(200).json({ success: true, message: "Status updated successfully", data: updatedLog });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server Error' });
  }
});

// ===============================
// 8. FORGOT CHECKOUT REQUESTS
// ===============================
router.post('/forgot-checkout', async (req, res) => {
  try {
    const { userId, userName, date, reason } = req.body;
    const db = mongoose.connection;
    const emp = userId && mongoose.Types.ObjectId.isValid(userId) ? await User.findById(userId).lean() : null;
    const company = emp?.role === 'student' ? 'Robotriq' : inferUserCompany(emp);
    await db.collection('forgotcheckouts').insertOne({
      userId, userName: emp?.fullName || userName, company, date, reason, createdAt: new Date()
    });
    res.status(200).json({ success: true, message: "Reason submitted successfully" });
  } catch (error) {
    res.status(500).json({ success: false, message: "Server error" });
  }
});

router.get('/forgot-requests', async (req, res) => {
  try {
    const db = mongoose.connection;
    const companyQuery = String(req.query.company || '').trim();
    const [requests, users] = await Promise.all([
      db.collection('forgotcheckouts').find({}).sort({ createdAt: -1 }).toArray(),
      User.find({}, '_id empId email role company').lean()
    ]);
    const userMap = new Map(users.map(u => [String(u._id), u]));

    let enriched = requests.map(r => {
      if (r.company === 'Mine Power' || r.company === 'Robotriq' || r.company === 'Both') return r;
      const u = userMap.get(String(r.userId || ''));
      return { ...r, company: inferUserCompany(u) };
    });

    if (companyQuery === 'Mine Power' || companyQuery === 'Robotriq') {
      enriched = enriched.filter(r => matchesCompanyScope(r, companyQuery));
    }

    res.status(200).json({ success: true, data: enriched });
  } catch (error) {
    res.status(500).json({ success: false, message: "Server error" });
  }
});

router.delete('/forgot-request/:id', async (req, res) => {
  try {
    const db = mongoose.connection;
    const requestId = new mongoose.Types.ObjectId(req.params.id);
    
    const request = await db.collection('forgotcheckouts').findOne({ _id: requestId });
    if (!request) return res.status(404).json({ success: false, message: "Request not found" });

    await db.collection('forgotcheckouts').deleteOne({ _id: requestId });

    // Notification Logic
    await db.collection('notifications').insertOne({
        userId: request.userId,
        type: 'checkout_accepted',
        title: 'Check-Out Accepted',
        message: `Your check-out request for ${request.date} has been accepted by Admin.`,
        read: false,
        createdAt: new Date()
    });

    res.status(200).json({ success: true, message: "Request accepted successfully" });
  } catch (error) {
    res.status(500).json({ success: false, message: "Server error" });
  }
});

module.exports = router;