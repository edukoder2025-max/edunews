import assert from 'node:assert/strict';
import test from 'node:test';
import { toLocalDateTimeInputValue } from '../src/lib/local-datetime';

test('datetime-local value round-trips the same instant in the local timezone', () => {
  for (const instant of ['2026-12-10T11:00:00.000Z', '2026-06-15T23:48:00.000Z']) {
    const date = new Date(instant);
    const fieldValue = toLocalDateTimeInputValue(date);
    assert.equal(new Date(fieldValue).getTime(), date.getTime());
  }
});
