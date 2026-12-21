// SPDX-License-Identifier: AGPL-3.0-only
export const annualCsv = (year, count, flow) => {
  const rows = ["timestamp," + (flow ? "Flow (m3/s)" : "Depth (m)")];
  for (
    let time = Date.UTC(year - 1, 11, 1);
    time <= Date.UTC(year + 1, 0, 1);
    time += 3600000
  ) {
    const hours = (time - Date.UTC(year, 0, 2)) / 3600000;
    const spill =
      hours >= 0 &&
      Math.floor(hours / (12 * 24)) < count &&
      hours % (12 * 24) < 6;
    rows.push(
      new Date(time).toISOString().slice(0, 19) + "," + (spill ? 2 : 0),
    );
  }
  return Buffer.from(rows.join("\n"));
};
