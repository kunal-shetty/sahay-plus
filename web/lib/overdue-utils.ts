/**
 * @file overdue-utils.ts
 * @description Helper functions to detect overdue medications and format delay durations.
 */

import { allDoses, planOf } from "@/lib/doses";
import { momentOf, slotOf, timesOf, type Dose } from "@/lib/schedule";
import { type Medication, type TimelineEvent, formatTime12h } from "@/lib/types";
import { APP_TIME_ZONE } from "@/lib/utils";

export interface OverdueMedInfo {
  medication: Medication;
  dose: Dose;
  /** Different for every planned dose. */
  key: string;
  scheduledTimeFormatted: string;
  delayMinutes: number;
  delayFormatted: string;
}

export interface SlotDelayMetric {
  slot: "morning" | "afternoon" | "evening";
  label: string;
  totalScheduled: number;
  totalTaken: number;
  consistencyRate: number; // percentage (0-100)
  avgDelayMinutes: number;
  delayedCount: number; // doses taken > 15m late
  severeDelayCount: number; // doses taken > 45m late
  status: "optimal" | "moderate" | "needs_attention";
}

export interface HabitPatternAnalysis {
  slots: Record<"morning" | "afternoon" | "evening", SlotDelayMetric>;
  proactiveRecommendations: string[];
  /** 0-100, or null when no doses were recorded in the window. */
  overallStabilityScore: number | null; // 0-100
}

const minutesOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

/** "HH:MM" in India, whatever the device is set to. */
const clockOf = (moment: Date) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: APP_TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(moment);

/** Minutes from one clock time to another, the short way round: 23:30 to 00:10 is 40. */
const minutesPast = (planned: string, at: string) =>
  ((minutesOf(at) - minutesOf(planned) + 720 + 1440) % 1440) - 720;

/** The band of the insights a time belongs to. Night counts as evening. */
function bandOf(time: string): "morning" | "afternoon" | "evening" {
  const slot = slotOf(time);
  return slot === "night" ? "evening" : slot;
}

/**
 * Formats a delay duration in minutes to human-readable format (e.g. '35m late', '1h 15m late').
 */
export function formatDelay(delayMinutes: number): string {
  if (delayMinutes < 60) {
    return `${delayMinutes}m late`;
  }
  const hours = Math.floor(delayMinutes / 60);
  const mins = delayMinutes % 60;
  if (mins === 0) {
    return `${hours}h late`;
  }
  return `${hours}h ${mins}m late`;
}

/**
 * Evaluates a list of medications and returns those that are untaken
 * and at least `thresholdMinutes` (default 30 mins) past their scheduled dose time today.
 */
export function getOverdueMeds(
  medications: Medication[],
  thresholdMinutes = 30
): OverdueMedInfo[] {
  const overdueList: OverdueMedInfo[] = [];

  for (const { med, dose, key } of allDoses(medications)) {
    if (dose.taken || dose.skipped) continue;

    const delayMinutes = Math.floor((Date.now() - momentOf(dose.date, dose.time)) / 60_000);

    // Check if overdue by at least thresholdMinutes, up to 12 hours late
    if (delayMinutes >= thresholdMinutes && delayMinutes <= 12 * 60) {
      overdueList.push({
        medication: med,
        dose,
        key,
        scheduledTimeFormatted: formatTime12h(dose.time),
        delayMinutes,
        delayFormatted: formatDelay(delayMinutes),
      });
    }
  }

  // Sort by highest delay first
  return overdueList.sort((a, b) => b.delayMinutes - a.delayMinutes);
}

/**
 * Analyzes dose timing patterns over rolling windows (7-day or 30-day),
 * computes slot-specific delay metrics, and generates proactive schedule recommendations.
 */
export function computeHabitPatternInsights(
  medications: Medication[],
  timeline: TimelineEvent[],
  windowDays = 7
): HabitPatternAnalysis {
  const cutoffTime = Date.now() - windowDays * 24 * 60 * 60 * 1000;
  const recentEvents = (timeline || []).filter(
    (e) => new Date(e.timestamp).getTime() >= cutoffTime
  );

  const slotsData: Record<"morning" | "afternoon" | "evening", {
    scheduled: number;
    taken: number;
    delays: number[];
    severeDelays: number;
    onTime: number;
  }> = {
    morning: { scheduled: 0, taken: 0, delays: [], severeDelays: 0, onTime: 0 },
    afternoon: { scheduled: 0, taken: 0, delays: [], severeDelays: 0, onTime: 0 },
    evening: { scheduled: 0, taken: 0, delays: [], severeDelays: 0, onTime: 0 },
  };

  // 1. Tally scheduled medications per slot
  medications.forEach((med) => {
    const plan = planOf(med);
    const days = plan.weekdays?.length ? Math.round((windowDays * plan.weekdays.length) / 7) : windowDays;
    for (const time of timesOf(plan)) slotsData[bandOf(time)].scheduled += days;
  });

  // 2. Analyze timeline intake events
  recentEvents.forEach((event) => {
    if (event.type === "medication_taken") {
      const matchedMed = medications.find((m) => m.id === event.medicationId);
      if (!matchedMed) return; // removed since, so there is no time to compare with
      const at = clockOf(new Date(event.timestamp));
      // The planned time it is closest to, also across midnight.
      const [closest] = timesOf(planOf(matchedMed)).sort((a, b) => Math.abs(minutesPast(a, at)) - Math.abs(minutesPast(b, at)));
      const slot = bandOf(closest);
      const delay = Math.max(0, minutesPast(closest, at));
      slotsData[slot].taken += 1;
      slotsData[slot].delays.push(delay);

      if (delay > 45) {
        slotsData[slot].severeDelays += 1;
      } else if (delay <= 15) {
        slotsData[slot].onTime += 1;
      }
    }
  });

  // 3. Compile slot metrics and status
  const slots: Record<"morning" | "afternoon" | "evening", SlotDelayMetric> = {
    morning: {
      slot: "morning",
      label: "Morning Routine",
      totalScheduled: Math.max(slotsData.morning.scheduled, slotsData.morning.taken),
      totalTaken: slotsData.morning.taken,
      consistencyRate: 0,
      avgDelayMinutes: 0,
      delayedCount: 0,
      severeDelayCount: slotsData.morning.severeDelays,
      status: "optimal",
    },
    afternoon: {
      slot: "afternoon",
      label: "Afternoon Routine",
      totalScheduled: Math.max(slotsData.afternoon.scheduled, slotsData.afternoon.taken),
      totalTaken: slotsData.afternoon.taken,
      consistencyRate: 0,
      avgDelayMinutes: 0,
      delayedCount: 0,
      severeDelayCount: slotsData.afternoon.severeDelays,
      status: "optimal",
    },
    evening: {
      slot: "evening",
      label: "Evening Routine",
      totalScheduled: Math.max(slotsData.evening.scheduled, slotsData.evening.taken),
      totalTaken: slotsData.evening.taken,
      consistencyRate: 0,
      avgDelayMinutes: 0,
      delayedCount: 0,
      severeDelayCount: slotsData.evening.severeDelays,
      status: "optimal",
    },
  };

  (["morning", "afternoon", "evening"] as const).forEach((key) => {
    const raw = slotsData[key];
    const target = slots[key];
    const count = raw.delays.length;

    target.avgDelayMinutes = count > 0 ? Math.round(raw.delays.reduce((a, b) => a + b, 0) / count) : 0;
    target.delayedCount = raw.delays.filter((d) => d > 15).length;

    const effectiveTotal = Math.max(target.totalScheduled, target.totalTaken, 1);
    const onTimeTotal = raw.onTime > 0 ? raw.onTime : Math.max(target.totalTaken - target.delayedCount, 0);
    target.consistencyRate = Math.min(100, Math.max(0, Math.round((onTimeTotal / effectiveTotal) * 100)));

    if (raw.severeDelays >= 2 || target.avgDelayMinutes >= 45) {
      target.status = "needs_attention";
    } else if (target.delayedCount >= 2 || target.avgDelayMinutes >= 20) {
      target.status = "moderate";
    } else {
      target.status = "optimal";
    }
  });

  // 4. Generate Proactive Recommendations
  const hasIntakes = Object.values(slots).some((s) => s.totalTaken > 0);
  const proactiveRecommendations: string[] = [];

  // Evening delay pattern detection
  if (slots.evening.severeDelayCount >= 2 || slots.evening.avgDelayMinutes >= 45 || slots.evening.status === "needs_attention") {
    proactiveRecommendations.push(
      "Evening doses are often delayed by 45+ minutes. Consider shifting the schedule from 9:00 PM to 8:15 PM."
    );
  } else if (slots.evening.delayedCount >= 2) {
    proactiveRecommendations.push(
      "Evening doses are occasionally taken after dinner. An earlier chime reminder at 8:00 PM can improve adherence."
    );
  }

  if (slots.morning.consistencyRate >= 85) {
    proactiveRecommendations.push(
      "Morning doses are on time at least 85% of the time."
    );
  } else if (slots.morning.status === "needs_attention") {
    proactiveRecommendations.push(
      "Morning doses show delay. Aligning morning medication directly with breakfast timing is recommended."
    );
  }

  if (slots.afternoon.totalScheduled > 0 && slots.afternoon.delayedCount >= 2) {
    proactiveRecommendations.push(
      "Afternoon doses have occasional variance. A light notification around lunchtime can help stabilize the habit."
    );
  }

  if (proactiveRecommendations.length === 0) {
    proactiveRecommendations.push(
      hasIntakes
        ? "No timing problems found this week."
        : "No doses recorded this week yet. Suggestions appear once there is a pattern to look at."
    );
  }

  // 5. Compute overall stability score (0-100)
  const activeSlots = Object.values(slots).filter((s) => s.totalScheduled > 0);
  const overallStabilityScore = hasIntakes
    ? Math.round(
        activeSlots.reduce((sum, s) => sum + s.consistencyRate, 0) / Math.max(activeSlots.length, 1)
      )
    : null;

  return {
    slots,
    proactiveRecommendations,
    overallStabilityScore,
  };
}
