// SPDX-License-Identifier: AGPL-3.0-only
// Version-specific, read-only counters from EPA SWMM 5.2.4 globals.h.
// The rounded human-readable report cannot prove a zero failure count.
extern long TotalStepCount, NonConvergeCount;
long hb_steps(void) { return TotalStepCount; }
long hb_unconverged(void) { return NonConvergeCount; }
