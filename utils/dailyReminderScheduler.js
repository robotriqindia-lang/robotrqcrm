const mongoose = require('mongoose');
const ChatMessage = require('../models/ChatMessage');
const Notification = require('../models/Notification');
const User = require('../models/User');
const SalesLead = require('../models/SalesLead');
const { postTeamEvent } = require('./teamChatHelper');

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

async function notifyAllStaff(type, title, message, reminderDate) {
  try {
    const staff = await User.find({
      role: { $in: ['employee', 'manager', 'sales', 'admin'] }
    }).select('_id').lean();

    if (!staff.length) return;
    await Notification.insertMany(
      staff.map(u => ({
        userId: u._id,
        type,
        title,
        message,
        data: { reminderDate, isDailyReminder: true },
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
      const alreadySent = await ChatMessage.findOne({
        eventType: 'morning_reminder',
        'eventData.reminderDate': todayIST
      }).lean();

      if (!alreadySent) {
        const [wipCount, newCount] = await Promise.all([
          SalesLead.countDocuments({ status: { $in: ['Work in progress', 'Work in Process', 'In Progress'] } }),
          SalesLead.countDocuments({ status: { $in: ['New', 'Followup Leads'] } })
        ]);

        const msg = `☀️ Good Morning Team! (09:00 AM Reminder): Please Check-In on duty, start Travel/Work timers for active enquiries (${wipCount} In Progress • ${newCount} New/Follow-ups), and update your daily tasks!`;

        await postTeamEvent({
          eventType: 'morning_reminder',
          message: msg,
          eventData: { reminderDate: todayIST, slot: '09:00 AM', wipCount, newCount },
          senderIdOverride: 'system_reminder',
          senderNameOverride: 'Mine Power Reminder',
          senderRoleOverride: 'system'
        });

        await notifyAllStaff(
          'morning_reminder',
          '☀️ 09:00 AM Daily Reminder',
          msg,
          todayIST
        );
        console.log(`✅ Sent 09:00 AM Morning Reminder for ${todayIST}`);
      }
    }

    // 🌙 Evening 08:00 PM IST Reminder (triggers once during 20:00 - 20:59 PM IST)
    if (hour === 20) {
      const alreadySent = await ChatMessage.findOne({
        eventType: 'evening_reminder',
        'eventData.reminderDate': todayIST
      }).lean();

      if (!alreadySent) {
        const msg = `🌙 Evening Wrap-Up Reminder (08:00 PM): Team, please submit your TSR / Work Reports, log today's expenses, update enquiry statuses, and complete your Check-Out!`;

        await postTeamEvent({
          eventType: 'evening_reminder',
          message: msg,
          eventData: { reminderDate: todayIST, slot: '08:00 PM' },
          senderIdOverride: 'system_reminder',
          senderNameOverride: 'Mine Power Reminder',
          senderRoleOverride: 'system'
        });

        await notifyAllStaff(
          'evening_reminder',
          '🌙 08:00 PM Report & Check-Out Reminder',
          msg,
          todayIST
        );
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
