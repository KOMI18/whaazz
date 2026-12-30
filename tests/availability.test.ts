process.env.TZ = 'Africa/Douala';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateAvailability, ResourceWithSchedule } from '../src/utils/availability.js';

const now = new Date('2026-06-01T08:00:00+01:00'); // lundi
const at = (iso: string) => new Date(`${iso}+01:00`);
const rule = (o = {}) => ({
  dayOfWeek: null, startTime: null, endTime: null, specificDate: null, maxCapacity: 1,
  isUnavailableBlock: false, blockStartDate: null, blockEndDate: null, ...o,
});
const resource = (o: Partial<ResourceWithSchedule>): ResourceWithSchedule => ({
  bookingType: 'TIME_SLOT', duration: 60, maxCapacity: 1, availabilities: [], bookings: [], ...o,
});
const booked = (iso: string, status = 'PENDING', end: Date | null = null) =>
  ({ status, startDate: at(iso), endDate: end });
const check = (r: ResourceWithSchedule, iso: string, end: Date | null = null) =>
  evaluateAvailability(r, at(iso), end, now).available;

test('TIME_SLOT : horaires, session datée, chevauchement et annulation', () => {
  const hours = [rule({ dayOfWeek: 2, startTime: '09:00', endTime: '18:00' })];
  assert.equal(check(resource({ availabilities: hours }), '2026-06-02T10:00:00'), true);
  assert.equal(check(resource({ availabilities: hours }), '2026-06-02T20:00:00'), false);
  const dated = [rule({ specificDate: at('2026-06-03T10:00:00'), startTime: '10:00' })];
  assert.equal(check(resource({ availabilities: dated }), '2026-06-03T10:00:00'), true);
  assert.equal(check(resource({ availabilities: dated }), '2026-06-03T11:00:00'), false);
  const busy = resource({ availabilities: hours, bookings: [booked('2026-06-02T10:00:00')] });
  assert.equal(check(busy, '2026-06-02T10:30:00'), false);
  assert.equal(check(busy, '2026-06-02T11:00:00'), true);
  const cancelled = resource({ availabilities: hours, bookings: [booked('2026-06-02T10:00:00', 'CANCELLED')] });
  assert.equal(check(cancelled, '2026-06-02T10:00:00'), true);
});

test('CAPACITY_RECURRENT : places restantes et session complète', () => {
  const availabilities = [rule({ specificDate: at('2026-06-03T10:00:00'), startTime: '10:00', maxCapacity: 2 })];
  const r = resource({ bookingType: 'CAPACITY_RECURRENT', availabilities, bookings: [booked('2026-06-03T10:00:00')] });
  assert.equal(evaluateAvailability(r, at('2026-06-03T10:00:00'), null, now).remainingSeats, 1);
  r.bookings.push(booked('2026-06-03T10:00:00'));
  assert.equal(check(r, '2026-06-03T10:00:00'), false);
  assert.equal(check(r, '2026-06-04T10:00:00'), false);
});

test('DATE_RANGE : fin requise, chevauchement et départ le jour d’arrivée', () => {
  const r = resource({
    bookingType: 'DATE_RANGE', duration: null,
    bookings: [booked('2026-06-10T00:00:00', 'CONFIRMED', at('2026-06-12T00:00:00'))],
  });
  assert.equal(check(r, '2026-06-11T00:00:00'), false);
  assert.equal(check(r, '2026-06-11T00:00:00', at('2026-06-13T00:00:00')), false);
  assert.equal(check(r, '2026-06-12T00:00:00', at('2026-06-13T00:00:00')), true);
});

test('refuse les dates passées et les périodes bloquées', () => {
  const block = rule({
    isUnavailableBlock: true,
    blockStartDate: at('2026-06-02T00:00:00'), blockEndDate: at('2026-06-02T23:59:00'),
  });
  const r = resource({ bookingType: 'CAPACITY', maxCapacity: 5, availabilities: [block] });
  assert.equal(check(r, '2026-06-02T10:00:00'), false);
  assert.equal(check(r, '2026-06-03T10:00:00'), true);
  assert.equal(check(r, '2026-05-30T10:00:00'), false);
});
