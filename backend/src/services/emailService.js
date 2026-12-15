import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
import { db } from '../config/firebase.js';

dotenv.config();

// SMTP settings come from .env (see EMAIL_SETUP_GUIDE.md)
const smtpConfigured = Boolean(
  process.env.EMAIL_HOST && process.env.EMAIL_USER && process.env.EMAIL_PASSWORD
);

const transporter = smtpConfigured
  ? nodemailer.createTransport({
      host: process.env.EMAIL_HOST,
      port: Number(process.env.EMAIL_PORT) || 587,
      secure: process.env.EMAIL_SECURE === 'true', // true for port 465
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASSWORD,
      },
    })
  : null;

const FROM_ADDRESS = process.env.EMAIL_FROM || `Lineup <${process.env.EMAIL_USER}>`;

if (!smtpConfigured) {
  console.warn('⚠️ EMAIL_HOST / EMAIL_USER / EMAIL_PASSWORD not set: emails will NOT be sent.');
}

/**
 * Send an email through SMTP. Each recipient gets their own copy, so
 * attendees don't see each other's addresses.
 * Every attempt is also logged to the Firestore 'emailLog' collection with its result.
 */
export const sendEmail = async (to, subject, text, html) => {
  const recipients = [...new Set((Array.isArray(to) ? to : [to]).filter(Boolean))];
  if (recipients.length === 0) return;

  for (const recipient of recipients) {
    let delivery;

    if (!transporter) {
      delivery = { state: 'ERROR', error: 'SMTP is not configured' };
    } else {
      try {
        const info = await transporter.sendMail({ from: FROM_ADDRESS, to: recipient, subject, text, html });
        delivery = { state: 'SUCCESS', messageId: info.messageId || null };
        console.log(`✅ Email sent to ${recipient}: ${subject}`);
      } catch (error) {
        delivery = { state: 'ERROR', error: error.message };
        console.error(`❌ Email to ${recipient} failed:`, error.message);
      }
    }

    try {
      await db.collection('emailLog').add({
        to: [recipient],
        message: { subject, text, html },
        delivery: { ...delivery, endTime: new Date().toISOString() },
        createdAt: new Date().toISOString(),
      });
    } catch (logError) {
      console.error('❌ Could not log email:', logError.message);
    }
  }
};

/** Check the SMTP login works (used by the email test script). */
export const verifyEmailConnection = async () => {
  if (!transporter) throw new Error('SMTP is not configured (EMAIL_HOST, EMAIL_USER, EMAIL_PASSWORD)');
  await transporter.verify();
  return true;
};

/**
 * Get emails of users by their UIDs
 */
const getUserEmails = async (uids) => {
  const emails = [];
  for (const uid of uids) {
    const doc = await db.collection('users').doc(uid).get();
    if (doc.exists) {
      const data = doc.data();
      const email = data.email || data.workEmail;
      if (email) emails.push(email);
    }
  }
  return emails;
};

const APP_URL = process.env.FRONTEND_URL || 'https://lineup-eta-nine.vercel.app';

// Escape user-supplied text before putting it in email HTML
const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const formatLongDate = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || 'Not set';
  return date.toLocaleDateString('en-GB', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });
};

const emailLayout = (heading, intro, details) => `
  <h2>${heading}</h2>
  <p>${intro}</p>
  <div style="background-color:#f5f5f5;padding:15px;border-radius:5px;margin:20px 0;">
    ${details}
  </div>
  <p><a href="${APP_URL}">Open Lineup</a> to see the full details.</p>
`;

/**
 * Email attendees about an event.
 * isUpdate: true when they were added to an existing event.
 */
export const sendEventNotification = async (eventData, attendeeIds, { isUpdate = false } = {}) => {
  try {
    if (!attendeeIds || attendeeIds.length === 0) return true;

    const attendeeEmails = await getUserEmails(attendeeIds);
    if (attendeeEmails.length === 0) return true;

    const date = formatLongDate(eventData.date);
    const time = `${eventData.startTime || ''} - ${eventData.endTime || ''}`;
    const heading = isUpdate ? 'You have been added to an event' : 'New Event';
    const subject = isUpdate
      ? `Added to event: ${eventData.title}`
      : `New Event: ${eventData.title}`;

    const html = emailLayout(
      heading,
      isUpdate ? 'You have been added as an attendee to this event:' : 'You have been added to a new event:',
      `<h3 style="margin-top:0;">${escapeHtml(eventData.title)}</h3>
       <p><strong>Date:</strong> ${escapeHtml(date)}</p>
       <p><strong>Time:</strong> ${escapeHtml(time)}</p>
       ${eventData.description ? `<p><strong>Description:</strong> ${escapeHtml(eventData.description)}</p>` : ''}
       ${eventData.priority ? `<p><strong>Priority:</strong> ${escapeHtml(eventData.priority)}</p>` : ''}`
    );

    const text = `${heading}\n\n${eventData.title}\nDate: ${date}\nTime: ${time}\n${
      eventData.description ? `Description: ${eventData.description}\n` : ''
    }\nOpen Lineup: ${APP_URL}`;

    await sendEmail(attendeeEmails, subject, text, html);
    return true;
  } catch (error) {
    console.error('❌ Event notification error:', error.message);
  }
};

/**
 * Email assignees about a task.
 * isUpdate: true when they were added to an existing task.
 */
export const sendTaskNotification = async (taskData, assigneeIds, { isUpdate = false } = {}) => {
  try {
    if (!assigneeIds || assigneeIds.length === 0) return true;

    const assigneeEmails = await getUserEmails(assigneeIds);
    if (assigneeEmails.length === 0) return true;

    const dueDate = formatLongDate(taskData.dueDate);
    const heading = isUpdate ? 'You have been assigned a task' : 'New Task Assigned';

    const html = emailLayout(
      heading,
      'A task has been assigned to you:',
      `<h3 style="margin-top:0;">${escapeHtml(taskData.title)}</h3>
       <p><strong>Due Date:</strong> ${escapeHtml(dueDate)}</p>
       ${taskData.priority ? `<p><strong>Priority:</strong> ${escapeHtml(taskData.priority)}</p>` : ''}
       ${taskData.description ? `<p><strong>Description:</strong> ${escapeHtml(taskData.description)}</p>` : ''}`
    );

    const text = `${heading}\n\n${taskData.title}\nDue: ${dueDate}\n${
      taskData.priority ? `Priority: ${taskData.priority}\n` : ''
    }${taskData.description ? `Description: ${taskData.description}\n` : ''}\nOpen Lineup: ${APP_URL}`;

    await sendEmail(assigneeEmails, `Task assigned: ${taskData.title}`, text, html);
    return true;
  } catch (error) {
    console.error('❌ Task notification error:', error.message);
  }
};

/**
 * Welcome email for a newly created user.
 * Firebase sends a separate email with the link to set their password.
 */
export const sendWelcomeEmail = async (email, name, role) => {
  try {
    if (!email) return true;

    const roleLabel = {
      super_admin: 'Super Admin',
      editor: 'Editor',
      assignee: 'Assignee',
    }[role] || role;

    const html = emailLayout(
      `Welcome to Lineup, ${escapeHtml(name)}!`,
      'An administrator has created a Lineup account for you.',
      `<p><strong>Email:</strong> ${escapeHtml(email)}</p>
       <p><strong>Role:</strong> ${escapeHtml(roleLabel)}</p>
       <p>You will receive a separate email with a link to set your password. After that, sign in at
       <a href="${APP_URL}">${APP_URL}</a>.</p>`
    );

    const text = `Welcome to Lineup, ${name}!\n\nAn administrator has created a Lineup account for you.\nEmail: ${email}\nRole: ${roleLabel}\n\nYou will receive a separate email with a link to set your password. After that, sign in at ${APP_URL}`;

    await sendEmail(email, 'Welcome to Lineup', text, html);
    return true;
  } catch (error) {
    console.error('❌ Welcome email error:', error.message);
  }
};
