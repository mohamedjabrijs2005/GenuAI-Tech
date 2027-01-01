'use strict';

/**
 * RFC 5545 iCalendar (.ics) generator for GenuAI interviews (pure, zero dependencies).
 * Respects blind screening: callers must pass a redacted label when identity is not revealed.
 */

function escapeIcsText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function formatIcsUtc(dateInput) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    throw new Error('Invalid date provided for calendar invite');
  }
  const iso = date.toISOString(); // YYYY-MM-DDTHH:mm:ss.sssZ
  return iso.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function foldIcsLine(line) {
  if (line.length <= 75) return line;
  const parts = [];
  let remaining = line;
  parts.push(remaining.slice(0, 75));
  remaining = remaining.slice(75);
  while (remaining.length > 0) {
    parts.push(' ' + remaining.slice(0, 74));
    remaining = remaining.slice(74);
  }
  return parts.join('\r\n');
}

function buildInterviewIcs({
  interviewId,
  vacancyTitle,
  candidateDisplayName,
  scheduledAt,
  durationMins = 60,
  status = 'Scheduled',
  meetingUrl = '',
  notes = '',
  updatedAt = null,
}) {
  const start = new Date(scheduledAt);
  if (Number.isNaN(start.getTime())) {
    throw new Error('Invalid interview start time');
  }
  const safeDuration = Number.isInteger(Number(durationMins)) && Number(durationMins) >= 15 && Number(durationMins) <= 480
    ? Number(durationMins)
    : 60;
  const end = new Date(start.getTime() + safeDuration * 60 * 1000);
  const stamp = formatIcsUtc(updatedAt || new Date());
  const summary = `Interview: ${vacancyTitle || 'Role'} — ${candidateDisplayName || 'Candidate'}`;
  const icsStatus = String(status || '').toLowerCase() === 'cancelled' ? 'CANCELLED' : 'CONFIRMED';

  const descriptionParts = [
    `GenuAI Interview for ${vacancyTitle || 'Role'}`,
    `Candidate: ${candidateDisplayName || 'Candidate'}`,
    `Status: ${status || 'Scheduled'}`,
  ];
  if (meetingUrl && /^https?:\/\//i.test(String(meetingUrl).trim())) {
    descriptionParts.push(`Meeting Link: ${String(meetingUrl).trim()}`);
  }
  if (notes) {
    descriptionParts.push(`Notes: ${String(notes).trim().slice(0, 500)}`);
  }

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GenuAI Technologies//Interview Scheduler//EN',
    'CALSCALE:GREGORIAN',
    icsStatus === 'CANCELLED' ? 'METHOD:CANCEL' : 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:genuai-interview-${String(interviewId || 'event').replace(/[^a-zA-Z0-9_-]/g, '')}@genuai.local`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${formatIcsUtc(start)}`,
    `DTEND:${formatIcsUtc(end)}`,
    `STATUS:${icsStatus}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(descriptionParts.join('\n'))}`,
  ];

  if (meetingUrl && /^https?:\/\//i.test(String(meetingUrl).trim())) {
    lines.push(`LOCATION:${escapeIcsText(String(meetingUrl).trim())}`);
  }

  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}

module.exports = {
  buildInterviewIcs,
  escapeIcsText,
  formatIcsUtc,
  foldIcsLine,
};
