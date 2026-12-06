const mongoose = require('mongoose');
const ChatMessage = require('../models/ChatMessage');
const Notification = require('../models/Notification');
const User = require('../models/User');
const SalesLead = require('../models/SalesLead');
const { postTeamEvent } = require('./teamChatHelper');
const { matchesCompanyScope } = require('./companyHelper');

let schedulerTimer = null;
let isChecking = false;

const getISTParts = () => {
  const istMs = Date.now() + 5.5 * 60 * 60 * 1000;
  const istDate = new Date(istMs);
  return {
    todayIST: istDate.toISOString().slice(0, 10),
    hour: istDate.getUTCHours(),
    minute: istDate.getUTCMinutes()
  };
};

async function notifyAllStaff(company, type, title, message, reminderDate) {
  try {
    const staff = await User.find({
      role: { $in: ['employee', 'manager', 'sales', 'admin'] },
      isActive: { $ne: false }
    }).select('_id company empId email role').lean();

    const scopedStaff = staff.filter(u => matchesCompanyScope(u, company));
    if (!scopedStaff.length) return;
    await Notification.insertMany(
      scopedStaff.map(u => ({
        userId: u._id,
        company,
        type,
        title,
        message,
        data: { reminderDate, isDailyReminder: true, company },
        read: false,
        createdAt: new Date()
      }))
    );
  } catch (err) {
    console.warn('Daily reminder notification insert error:', err?.message || err);
  }
}

async function checkAndSendDailyReminders() {
  if (isChecking || mongoose.connection.readyState !== 1) return;
  isChecking = true;

  try {
    const { todayIST, hour } = getISTParts();

    // ☀️ Morning 09:00 AM IST Reminder (triggers once during 09:00 - 09:59 AM IST)
    if (hour === 9) {
      const [alreadyMinePower, alreadyRobotriq] = await Promise.all([
        ChatMessage.findOne({
          eventType: 'morning_reminder',
          'eventData.reminderDate': todayIST,
          $or: [{ company: 'Mine Power' }, { company: { $exists: false } }]
        }).lean(),
        ChatMessage.findOne({
          eventType: 'morning_reminder',
          'eventData.reminderDate': todayIST,
          company: 'Robotriq'
        }).lean()
      ]);

      if (!alreadyMinePower || !alreadyRobotriq) {
        const [wipCount, newCount] = await Promise.all([
          SalesLead.countDocuments({ status: { $in: ['Work in progress', 'Work in Process', 'In Progress'] } }),
          SalesLead.countDocuments({ status: { $in: ['New', 'Followup Leads'] } })
        ]);

        const mpMsg = `☀️ Good Morning Team! (09:00 AM Reminder): Please Check-In on duty, start Travel/Work timers for active enquiries (${wipCount} In Progress • ${newCount} New/Follow-ups), and update your daily tasks!`;
        const rqMsg = `☀️ Good Morning Robotriq Team! (09:00 AM Reminder): Please Check-In on duty, review today's batches/certificates, follow up admission & corporate leads, and update your assigned tasks!`;

        if (!alreadyMinePower) {
          await postTeamEvent({
            company: 'Mine Power',
            eventType: 'morning_reminder',
            message: mpMsg,
            eventData: { reminderDate: todayIST, slot: '09:00 AM', wipCount, newCount },
            senderIdOverride: 'system_reminder',
            senderNameOverride: 'Mine Power Reminder',
            senderRoleOverride: 'system'
          });
          await notifyAllStaff('Mine Power', 'morning_reminder', '☀️ 09:00 AM Daily Reminder', mpMsg, todayIST);
        }

        if (!alreadyRobotriq) {
          await postTeamEvent({
            company: 'Robotriq',
            eventType: 'morning_reminder',
            message: rqMsg,
            eventData: { reminderDate: todayIST, slot: '09:00 AM' },
            senderIdOverride: 'system_reminder',
            senderNameOverride: 'Robotriq Reminder',
            senderRoleOverride: 'system'
          });
          await notifyAllStaff('Robotriq', 'morning_reminder', '☀️ Robotriq 09:00 AM Daily Reminder', rqMsg, todayIST);
        }
        console.log(`✅ Sent 09:00 AM Morning Reminder for ${todayIST}`);
      }
    }

    // 🌙 Evening 08:00 PM IST Reminder (triggers once during 20:00 - 20:59 PM IST)
    if (hour === 20) {
      const [alreadyMinePower, alreadyRobotriq] = await Promise.all([
        ChatMessage.findOne({
          eventType: 'evening_reminder',
          'eventData.reminderDate': todayIST,
          $or: [{ company: 'Mine Power' }, { company: { $exists: false } }]
        }).lean(),
        ChatMessage.findOne({
          eventType: 'evening_reminder',
          'eventData.reminderDate': todayIST,
          company: 'Robotriq'
        }).lean()
      ]);

      if (!alreadyMinePower || !alreadyRobotriq) {
        const mpMsg = `🌙 Evening Wrap-Up Reminder (08:00 PM): Team, please submit your TSR / Work Reports, log today's expenses, update enquiry statuses, and complete your Check-Out!`;
        const rqMsg = `🌙 Evening Wrap-Up Reminder (08:00 PM): Robotriq Team, please update your task statuses, log student attendance & issued certificates, and complete your Check-Out!`;

        if (!alreadyMinePower) {
          await postTeamEvent({
            company: 'Mine Power',
            eventType: 'evening_reminder',
            message: mpMsg,
            eventData: { reminderDate: todayIST, slot: '08:00 PM' },
            senderIdOverride: 'system_reminder',
            senderNameOverride: 'Mine Power Reminder',
            senderRoleOverride: 'system'
          });
          await notifyAllStaff('Mine Power', 'evening_reminder', '🌙 08:00 PM Report & Check-Out Reminder', mpMsg, todayIST);
        }

        if (!alreadyRobotriq) {
          await postTeamEvent({
            company: 'Robotriq',
            eventType: 'evening_reminder',
            message: rqMsg,
            eventData: { reminderDate: todayIST, slot: '08:00 PM' },
            senderIdOverride: 'system_reminder',
            senderNameOverride: 'Robotriq Reminder',
            senderRoleOverride: 'system'
          });
          await notifyAllStaff('Robotriq', 'evening_reminder', '🌙 Robotriq 08:00 PM Report & Check-Out Reminder', rqMsg, todayIST);
        }
        console.log(`✅ Sent 08:00 PM Evening Reminder for ${todayIST}`);
      }
    }
  } catch (err) {
    console.warn('Daily reminder scheduler error:', err?.message || err);
  } finally {
    isChecking = false;
  }
}

function startDailyReminderScheduler() {
  if (schedulerTimer) return;
  setTimeout(() => {
    checkAndSendDailyReminders();
    schedulerTimer = setInterval(checkAndSendDailyReminders, 30 * 1000);
  }, 5000);
  console.log('⏰ Daily 09:00 AM & 08:00 PM Reminder Scheduler active (IST)');
}

module.exports = {
  startDailyReminderScheduler,
  checkAndSendDailyReminders
};
