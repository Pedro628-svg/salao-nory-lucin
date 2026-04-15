const SLOT_MINUTES = 30;

function toMinutes(time) {
  const [h, m] = String(time).split(":").map(Number);
  return h * 60 + m;
}

function toTime(minutes) {
  const h = String(Math.floor(minutes / 60)).padStart(2, "0");
  const m = String(minutes % 60).padStart(2, "0");
  return `${h}:${m}`;
}

export function addMinutes(time, minutesToAdd) {
  return toTime(toMinutes(time) + minutesToAdd);
}

export function getSlotCount(durationMinutes) {
  return Math.ceil(Number(durationMinutes) / SLOT_MINUTES);
}

export function hasConflict(existingAppointments, startTime, endTime) {
  const start = toMinutes(startTime);
  const end = toMinutes(endTime);
  return existingAppointments.some((item) => {
    const itemStart = toMinutes(item.start_time);
    const itemEnd = toMinutes(item.end_time);
    return start < itemEnd && end > itemStart;
  });
}

export function computeAvailableSlots({
  openTime,
  closeTime,
  serviceDurationMinutes,
  appointments,
}) {
  const slots = [];
  const openMin = toMinutes(openTime);
  const closeMin = toMinutes(closeTime);
  const duration = getSlotCount(serviceDurationMinutes) * SLOT_MINUTES;

  for (let cursor = openMin; cursor + duration <= closeMin; cursor += SLOT_MINUTES) {
    const startTime = toTime(cursor);
    const endTime = toTime(cursor + duration);
    if (!hasConflict(appointments, startTime, endTime)) {
      slots.push({
        startTime,
        endTime,
        occupiedSlots: getSlotCount(serviceDurationMinutes),
      });
    }
  }
  return slots;
}

export function isPastDateTime(date, time) {
  const candidate = new Date(`${date}T${time}:00`);
  return candidate.getTime() < Date.now();
}
