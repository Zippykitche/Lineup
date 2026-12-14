import { db } from '../config/firebase.js';
import { sendNotificationToUsers } from '../services/notificationService.js';
import { getHolidays } from '../services/eventService.js';
import { sendEmail, sendEventNotification } from '../services/emailService.js';
import { getAllUsers } from '../services/userService.js';

const normalizeOutputType = (value) => {
  const mapping = {
    'TV Package': 'TV',
    'Radio Script': 'Radio',
    'Social Graphic': 'Social',
    'Web Article': 'Web',
    Video: 'Video',
    Photo: 'Photo',
    TV: 'TV',
    Radio: 'Radio',
    Social: 'Social',
    Web: 'Web',
  };

  return mapping[value] || value;
};

// Accepts a single value, an array, or nothing; returns a de-duplicated array
const normalizeOutputTypes = (value) => {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return [...new Set(list.filter(Boolean).map(normalizeOutputType))];
};

const normalizeEvent = (eventData = {}, id = null) => {
  // Ensure date is a string YYYY-MM-DD
  let date = eventData.date || '';
  if (date && typeof date === 'object' && date.toDate) {
    // Handle Firestore Timestamp
    date = date.toDate().toISOString().split('T')[0];
  } else if (date && typeof date === 'string') {
    date = date.split('T')[0];
  }

  return {
    id: id || eventData.id || null,
    title: eventData.title || null,
    date: date || null,
    startTime: eventData.startTime || eventData.start_time || '00:00',
    endTime: eventData.endTime || eventData.end_time || '23:59',
    description: eventData.description || null,
    attendeeIds: eventData.attendeeIds || eventData.assignees || eventData.attendees || [],
    createdBy: eventData.createdBy || eventData.created_by || null,
    status: eventData.status || null,
    outputTypes: normalizeOutputTypes(
      eventData.outputTypes || eventData.output_types || eventData.outputType || eventData.output_type
    ),
    type: eventData.type || null,
    category: eventData.category || 'General',
    priority: eventData.priority || 'medium',
    isPublic: eventData.isPublic || eventData.is_public || false,
    createdAt: eventData.createdAt || eventData.created_at || null,
    updatedAt: eventData.updatedAt || eventData.updated_at || null,
  };
};

/**
 * Mark events whose end time has passed as "Done".
 * Updates the given (normalized) events in place and persists the change to Firestore.
 */
const markPastEventsDone = async (events) => {
  const now = Date.now();
  const toUpdate = events.filter((event) => {
    if (!event.id || !event.date || event.status === 'Done') return false;
    const end = new Date(`${event.date}T${event.endTime || '23:59'}`).getTime();
    return !Number.isNaN(end) && end < now;
  });

  if (toUpdate.length === 0) return events;

  const updatedAt = new Date().toISOString();

  // Firestore batches are limited to 500 writes
  for (let i = 0; i < toUpdate.length; i += 500) {
    const batch = db.batch();
    toUpdate.slice(i, i + 500).forEach((event) => {
      batch.update(db.collection('events').doc(event.id), { status: 'Done', updatedAt });
    });
    await batch.commit();
  }

  toUpdate.forEach((event) => {
    event.status = 'Done';
    event.updatedAt = updatedAt;
  });

  console.log(`✅ Auto-marked ${toUpdate.length} past event(s) as Done`);
  return events;
};

const markPastEventsDoneSafely = async (events) => {
  try {
    await markPastEventsDone(events);
  } catch (err) {
    console.error('AUTO-MARK DONE ERROR:', err.message);
  }
};

// Create event - Editor only
export const createEvent = async (req, res) => {
  const {
    title,
    date,
    start_time,
    startTime,
    end_time,
    endTime,
    description,
    outputTypes,
    output_types,
    outputType,
    output_type,
    attendeeIds,
    assignees,
    type: eventType,
    category,
    priority,
    isPublic,
    is_public,
  } = req.body;

  const actualStartTime = startTime || start_time;
  const actualEndTime = endTime || end_time;
  const types = normalizeOutputTypes(outputTypes || output_types || outputType || output_type);
  const attendees = attendeeIds || assignees || [];
  const actualPriority = priority || 'medium';
  const actualIsPublic = isPublic !== undefined ? isPublic : (is_public !== undefined ? is_public : true);

  if (!title || !date || !actualStartTime || !actualEndTime) {
    return res.status(400).json({ message: 'Missing required fields: title, date, startTime, endTime' });
  }

  try {
    const eventRef = db.collection('events').doc();
    const event = {
      id: eventRef.id,
      title,
      date,
      startTime: actualStartTime,
      endTime: actualEndTime,
      description: description || '',
      status: 'Planned',
      attendeeIds: attendees,
      createdBy: req.user.uid,
      outputTypes: types,
      outputType: types[0] || null, // kept for older clients
      type: eventType || 'general',
      category: category || 'General',
      priority: actualPriority,
      isPublic: actualIsPublic,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await eventRef.set(event);
    
    // Notify attendees
    if (attendees.length > 0) {
      await sendNotificationToUsers(attendees, {
        message: `New event created: ${title} on ${date}`,
        type: 'meeting',
        targetId: eventRef.id,
        targetType: 'event'
      });
    }

    // Send email notifications to attendees
    if (attendees.length > 0) {
      await sendEventNotification(event, attendees);
    }

    res.status(201).json({ data: event, status: 201 });
  } catch (err) {
    console.error('CREATE EVENT ERROR:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * Get public events (e.g., holidays).
 * Merges events from Firestore marked as isPublic with holidays from the Nager.Date API.
 */
export const getPublicEvents = async (req, res) => {
  try {
    const snapshot = await db.collection('events')
      .where('isPublic', '==', true)
      .get();
    const firestoreEvents = snapshot.docs.map(doc => normalizeEvent(doc.data(), doc.id));
    await markPastEventsDoneSafely(firestoreEvents);
    
    const year = new Date().getFullYear();
    const holidays = await getHolidays(year);
    
    const firestoreEventKeys = new Set(firestoreEvents.map(e => `${e.title}-${e.date}`));
    
    const mergedEvents = [...firestoreEvents];
    holidays.forEach(h => {
      if (!firestoreEventKeys.has(`${h.title}-${h.date}`)) {
        mergedEvents.push(normalizeEvent(h));
      }
    });

    // Sort descending by date and time
    mergedEvents.sort((a, b) => {
      const keyA = `${a.date}T${a.startTime}`;
      const keyB = `${b.date}T${b.startTime}`;
      return keyB.localeCompare(keyA);
    });

    res.json({ data: mergedEvents, status: 200 });
  } catch (err) {
    console.error('Get public events error:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Get all events - Editor and Super Admin
export const getAllEvents = async (req, res) => {
  try {
    const snapshot = await db.collection('events').orderBy('date', 'desc').get();
    const events = snapshot.docs.map(doc => normalizeEvent(doc.data(), doc.id));
    await markPastEventsDoneSafely(events);
    
    // Final sort to handle time consistency
    events.sort((a, b) => {
      const keyA = `${a.date}T${a.startTime}`;
      const keyB = `${b.date}T${b.startTime}`;
      return keyB.localeCompare(keyA);
    });

    res.json({ data: events, status: 200 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Get events assigned to logged in user - Assignee
export const getMyEvents = async (req, res) => {
  try {
    const snapshot = await db.collection('events')
      .where('attendeeIds', 'array-contains', req.user.uid)
      .orderBy('date', 'desc')
      .get();

    const events = snapshot.docs.map(doc => normalizeEvent(doc.data(), doc.id));
    await markPastEventsDoneSafely(events);
    
    events.sort((a, b) => {
      const keyA = `${a.date}T${a.startTime}`;
      const keyB = `${b.date}T${b.startTime}`;
      return keyB.localeCompare(keyA);
    });

    res.json({ data: events, status: 200 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Update event - Editor and Super Admin
export const updateEvent = async (req, res) => {
  const { id } = req.params;

  try {
    const eventRef = db.collection('events').doc(id);
    const existingDoc = await eventRef.get();
    if (!existingDoc.exists) {
      return res.status(404).json({ message: 'Event not found' });
    }
    const previousAttendees = existingDoc.data().attendeeIds || [];

    const updatePayload = {
      ...req.body,
      updatedAt: new Date().toISOString(),
    };

    const requestedOutputs =
      req.body.outputTypes || req.body.output_types || req.body.outputType || req.body.output_type;
    if (requestedOutputs) {
      const types = normalizeOutputTypes(requestedOutputs);
      updatePayload.outputTypes = types;
      updatePayload.outputType = types[0] || null; // kept for older clients
      delete updatePayload.output_types;
      delete updatePayload.output_type;
    }
    
    if (req.body.attendeeIds || req.body.assignees) {
      updatePayload.attendeeIds = req.body.attendeeIds || req.body.assignees;
    }

    Object.keys(updatePayload).forEach(
      (key) => updatePayload[key] === undefined && delete updatePayload[key]
    );

    await eventRef.update(updatePayload);

    const updatedDoc = await eventRef.get();
    const updatedEvent = normalizeEvent(updatedDoc.data(), id);

    // Notify only people who were just added
    const newAttendees = (updatedEvent.attendeeIds || []).filter(
      (uid) => !previousAttendees.includes(uid)
    );
    if (newAttendees.length > 0) {
      await sendNotificationToUsers(newAttendees, {
        message: `You have been added to the event: ${updatedEvent.title} on ${updatedEvent.date}`,
        type: 'meeting',
        targetId: id,
        targetType: 'event',
      });
      await sendEventNotification(updatedEvent, newAttendees, { isUpdate: true });
    }

    res.json({ 
      data: updatedEvent, 
      message: 'Event updated successfully', 
      status: 200 
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Update status
export const updateStatus = async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  try {
    await db.collection('events').doc(id).update({
      status,
      updatedAt: new Date().toISOString(),
    });
    res.json({ data: { id, status }, message: 'Status updated successfully', status: 200 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Delete event
export const deleteEvent = async (req, res) => {
  const { id } = req.params;

  try {
    // Public holidays cannot be deleted
    const eventDoc = await db.collection('events').doc(id).get();
    if (!eventDoc.exists) {
      return res.status(404).json({ message: 'Event not found' });
    }

    if (eventDoc.data().type === 'holiday') {
      return res.status(403).json({ message: 'Public holidays cannot be deleted' });
    }

    await db.collection('events').doc(id).delete();
    res.json({ data: null, message: 'Event deleted successfully', status: 200 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
};
