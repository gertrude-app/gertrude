import { describe, expect, test } from 'vitest';
import type { Schedule } from '../types';
import {
  blockedAppScheduleLabels,
  formatSchedule,
  unrestrictedAppScheduleLabels,
} from '../utils';

const weekdays: Schedule = {
  type: `active`,
  days: {
    sunday: false,
    monday: true,
    tuesday: true,
    wednesday: true,
    thursday: true,
    friday: true,
    saturday: false,
  },
  startTime: { hour: 8, minute: 0 },
  endTime: { hour: 16, minute: 0 },
};

describe(`formatSchedule`, () => {
  test(`uses keychain wording by default`, () => {
    expect(formatSchedule(weekdays)).toBe(`Active on weekdays from 8:00 AM to 4:00 PM`);
    expect(formatSchedule({ ...weekdays, type: `inactive` })).toBe(
      `Inactive on weekdays from 8:00 AM to 4:00 PM`,
    );
  });

  test(`describes blocked app schedules as blocked or allowed`, () => {
    expect(formatSchedule(weekdays, blockedAppScheduleLabels)).toBe(
      `Blocked on weekdays from 8:00 AM to 4:00 PM`,
    );
    expect(
      formatSchedule({ ...weekdays, type: `inactive` }, blockedAppScheduleLabels),
    ).toBe(`Allowed on weekdays from 8:00 AM to 4:00 PM`);
  });

  test(`describes unrestricted app schedules as online or offline`, () => {
    expect(formatSchedule(weekdays, unrestrictedAppScheduleLabels)).toBe(
      `Online on weekdays from 8:00 AM to 4:00 PM`,
    );
    expect(
      formatSchedule({ ...weekdays, type: `inactive` }, unrestrictedAppScheduleLabels),
    ).toBe(`Offline on weekdays from 8:00 AM to 4:00 PM`);
  });
});
