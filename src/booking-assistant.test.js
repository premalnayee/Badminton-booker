const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildBookingRequest,
  formatBookingDate,
  getAvailableRows,
  getRowsForTarget,
  getNextLoginTime,
  getRequestedTargets,
  isTargetBookable,
  parseMaxAutoBookings,
  serializeBookingRequest,
} = require("./booking-assistant");
const {
  getPortalCredentials,
  parseRequestedOptions,
} = require("../scripts/booking-assistant");

test("MAX_AUTO_BOOKINGS defaults to two and only accepts one or two", () => {
  assert.equal(parseMaxAutoBookings(undefined), 2);
  assert.equal(parseMaxAutoBookings("1"), 1);
  assert.equal(parseMaxAutoBookings("2"), 2);
  assert.throws(() => parseMaxAutoBookings("0"), /must be set to 1 or 2/);
  assert.throws(() => parseMaxAutoBookings("3"), /must be set to 1 or 2/);
});

test("date and time arguments accept separated and equals formats", () => {
  assert.deepEqual(parseRequestedOptions([]), {
    requestedDate: undefined,
    requestedTime: "18:00",
  });
  assert.deepEqual(
    parseRequestedOptions(["--date", "2026-10-24", "--time", "15:00"]),
    { requestedDate: "2026-10-24", requestedTime: "15:00" },
  );
  assert.deepEqual(
    parseRequestedOptions(["--date=2026-10-24", "--time=15:00"]),
    { requestedDate: "2026-10-24", requestedTime: "15:00" },
  );
  assert.throws(() => parseRequestedOptions(["--unknown"]), /Usage:/);
  assert.throws(
    () => parseRequestedOptions(["--date", "2026-10-24", "--date", "2026-10-25"]),
    /Usage:/,
  );
});

test("Hills Road login credentials are optional but must be configured together", () => {
  assert.equal(getPortalCredentials({}), null);
  assert.deepEqual(
    getPortalCredentials({
      HILLS_ROAD_EMAIL: "player@example.com",
      HILLS_ROAD_PASSWORD: "example-password",
    }),
    { email: "player@example.com", password: "example-password" },
  );
  assert.throws(
    () => getPortalCredentials({ HILLS_ROAD_EMAIL: "player@example.com" }),
    /Set both HILLS_ROAD_EMAIL and HILLS_ROAD_PASSWORD/,
  );
  assert.throws(
    () => getPortalCredentials({ HILLS_ROAD_PASSWORD: "example-password" }),
    /Set both HILLS_ROAD_EMAIL and HILLS_ROAD_PASSWORD/,
  );
});

test("requested dates support any future date and a configurable time", () => {
  assert.deepEqual(getRequestedTargets("2026-10-15", "2026-10-22"), [
    { date: "2026-10-22", time: "18:00" },
  ]);
  assert.deepEqual(getRequestedTargets("2026-10-20", "2026-10-24", "15:00"), [
    { date: "2026-10-24", time: "15:00" },
  ]);
  assert.deepEqual(getRequestedTargets("2026-10-15", undefined, "19:30"), [
    { date: "2026-10-15", time: "19:30" },
    { date: "2026-10-21", time: "19:30" },
    { date: "2026-10-22", time: "19:30" },
  ]);
  assert.throws(
    () => getRequestedTargets("2026-10-15", "2026-02-30"),
    /valid date/,
  );
  assert.throws(
    () => getRequestedTargets("2026-10-15", "2026-10-14"),
    /today or a future date/,
  );
  assert.throws(
    () => getRequestedTargets("2026-10-15", "2026-10-24", "24:00"),
    /24-hour HH:MM/,
  );
});

test("target monitoring starts at midnight UK time seven days before booking", () => {
  const target = { date: "2026-10-28", time: "18:00" };

  assert.equal(
    isTargetBookable(target, new Date("2026-10-20T22:59:59.999Z")),
    false,
  );
  assert.equal(isTargetBookable(target, new Date("2026-10-20T23:00:00.000Z")), true);
  assert.equal(isTargetBookable(target, new Date("2026-10-21T00:00:00.000Z")), true);
  assert.equal(isTargetBookable(target, new Date("2026-10-28T18:00:00.000Z")), false);
});

test("login is scheduled ten seconds before the nearest future booking release", () => {
  const targets = [
    { date: "2026-10-28", time: "18:00" },
    { date: "2026-11-04", time: "18:00" },
  ];

  assert.equal(
    getNextLoginTime(targets, new Date("2026-10-20T22:00:00.000Z")).toISOString(),
    "2026-10-20T22:59:50.000Z",
  );
  assert.equal(
    getNextLoginTime(targets, new Date("2026-10-21T00:00:00.000Z")).toISOString(),
    "2026-10-21T00:00:00.000Z",
  );
  assert.equal(
    getNextLoginTime(
      [{ date: "2026-10-20", time: "18:00" }],
      new Date("2026-10-20T18:00:00.000Z"),
    ),
    null,
  );
});

test("availability selection includes only matching available courts", () => {
  const rows = [
    { StartTime: "2026-10-22T18:00:00", SlotId: 10, AvailableSlots: 2 },
    { StartTime: "2026-10-22T18:00:00", SlotId: 11, AvailableSlots: 0 },
    { StartTime: "2026-10-22T19:00:00", SlotId: 12, AvailableSlots: 3 },
    { StartTime: "2026-10-23T18:00:00", SlotId: 13, AvailableSlots: 1 },
  ];

  assert.deepEqual(
    getAvailableRows(rows, { date: "2026-10-22", time: "18:00" })
      .map((row) => row.SlotId),
    [10],
  );
});

test("target rows include zero-availability slots for an early booking attempt", () => {
  const rows = [
    { StartTime: "2026-10-22T18:00:00", SlotId: 10, AvailableSlots: 0 },
    { StartTime: "2026-10-22T18:00:00", SlotId: 11, AvailableSlots: 2 },
    { StartTime: "2026-10-22T19:00:00", SlotId: 12, AvailableSlots: 0 },
  ];

  assert.deepEqual(
    getRowsForTarget(rows, { date: "2026-10-22", time: "18:00" })
      .map((row) => row.SlotId),
    [10, 11],
  );
  assert.deepEqual(
    getAvailableRows(rows, { date: "2026-10-22", time: "18:00" })
      .map((row) => row.SlotId),
    [11],
  );
});

test("booking requests retain site slot data and serialize nested locations", () => {
  const target = { date: "2026-10-22", time: "18:00" };
  const row = {
    SlotId: 492755,
    FacilityId: 1,
    FacilityName: "Hills Road STC",
    ActivityId: 41,
    ActivityName: "Badminton",
    AvailableSlots: 2,
    StartTime: "2026-10-22T18:00:00",
    ProductId: 512,
    Duration: 60,
    ResourceLocationSelectionEnabled: false,
  };

  const request = buildBookingRequest(target, [row], row);
  const params = serializeBookingRequest(request);

  assert.equal(request.StartTime, "2026-10-22T18:00:00");
  assert.equal(request.Date, "Thursday, October 22nd 2026");
  assert.equal(request.SlotId, 492755);
  assert.equal(params.get("Locations[0][SlotId]"), "492755");
  assert.equal(params.get("ResourceLocationSelectionEnabled"), "false");
});

test("booking request can use a matching slot the timetable reports as unavailable", () => {
  const target = { date: "2026-10-22", time: "18:00" };
  const row = {
    SlotId: 492755,
    FacilityId: 1,
    FacilityName: "Hills Road STC",
    ActivityId: 41,
    ActivityName: "Badminton",
    AvailableSlots: 0,
    StartTime: "2026-10-22T18:00:00",
    ProductId: 512,
    Duration: 60,
    ResourceLocationSelectionEnabled: false,
  };

  const request = buildBookingRequest(target, [row], row);

  assert.equal(request.SlotId, 492755);
  assert.equal(request.AvailableSlots, 0);
  assert.equal(request.Text, "0 Slots");
  assert.deepEqual(request.Locations, [row]);
});

test("booking dates use the portal's English ordinal date format", () => {
  assert.equal(formatBookingDate("2026-10-21"), "Wednesday, October 21st 2026");
  assert.equal(formatBookingDate("2026-10-22"), "Thursday, October 22nd 2026");
  assert.equal(formatBookingDate("2026-10-23"), "Friday, October 23rd 2026");
  assert.equal(formatBookingDate("2026-10-11"), "Sunday, October 11th 2026");
});
