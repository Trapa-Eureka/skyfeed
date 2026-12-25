import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allParts, getJson, retrying } from "../lib/load";
import { extendTrack, mergeReadings, mergeTrack } from "../lib/store";

describe("loading stored data", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("R-UI-03 a failed load is tried again, waiting longer each time, until it works", async () => {
    let calls = 0;
    const errors: string[] = [];
    retrying(async () => {
      if (++calls < 4) throw new Error(`failure ${calls}`);
    }, (message) => errors.push(message));
    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toBe(2);
    await vi.advanceTimersByTimeAsync(2000 + 4000);
    expect(calls).toBe(4);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toBe(4);
    expect(errors).toEqual(["failure 1", "failure 2", "failure 3"]);
  });

  it("R-UI-03 after cancelling, nothing is tried or reported, also by a request still on its way", async () => {
    let fail = () => {};
    let calls = 0;
    const errors: string[] = [];
    const cancel = retrying(
      () => {
        calls++;
        return new Promise((_, reject) => (fail = () => reject(new Error("late"))));
      },
      (message) => errors.push(message),
    );
    cancel();
    fail();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toBe(1);
    expect(errors).toEqual([]);
  });

  it("R-UI-03 one failing part does not throw away the others, and the load still counts as failed", async () => {
    const applied: string[] = [];
    const later = Promise.resolve().then(() => void applied.push("sensors"));
    await expect(allParts([Promise.reject(new Error("aircraft answered 502")), later])).rejects.toThrow("aircraft answered 502");
    expect(applied).toEqual(["sensors"]);
  });

  it("R-UI-03 an error answer fails, except a 404 that has a stand-in", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
    await expect(getJson("/x")).rejects.toThrow("/x answered 404");
    await expect(getJson("/x", undefined, [])).resolves.toEqual([]);
  });

  const reading = (ts: string, seq: number) => ({ ts, seq, temperatureC: 1, signalDbm: -50, messageRate: 1 });

  it("R-UI-03 readings missed during an outage are filled in, each once, within the window", () => {
    const held = [reading("2026-11-17T06:00:00Z", 1), reading("2026-11-17T06:01:00Z", 4)];
    const stored = [reading("2026-11-17T06:00:00.000Z", 1), reading("2026-11-17T06:00:20Z", 2), reading("2026-11-17T06:00:40Z", 3)];
    expect(mergeReadings(held, stored, 15 * 60_000).map((r) => r.seq)).toEqual([1, 2, 3, 4]);
    expect(mergeReadings(held, stored, 30_000).map((r) => r.seq)).toEqual([3, 4]);
  });

  it("R-UI-03 the stored track replaces the held one, and newer live positions stay", () => {
    const point = (second: number) => ({ ts: `2026-11-17T06:00:${String(second).padStart(2, "0")}Z`, lat: second, lon: 0 });
    expect(mergeTrack([point(0), point(30), point(50)], [point(0), point(10), point(40)]).map((p) => p.lat)).toEqual([0, 10, 40, 50]);
    expect(mergeTrack([point(5)], [])).toEqual([point(5)]);
  });

  it("R-UI-03 a live position older than the end of the track is not added to it", () => {
    const track = [{ ts: "2026-11-17T06:00:40Z", lat: 2, lon: 2 }];
    expect(extendTrack(track, { ts: "2026-11-17T06:00:10Z", lat: 1, lon: 1 })).toBe(track); // held from before the outage
    expect(extendTrack(track, { ts: "2026-11-17T06:00:50Z", lat: 2, lon: 2 })).toBe(track); // has not moved
    expect(extendTrack(track, { ts: "2026-11-17T06:00:50Z", lat: 3, lon: 3 }).map((p) => p.lat)).toEqual([2, 3]);
  });

  it("R-UI-03 a request with no answer is given up, so that it can be tried again", async () => {
    vi.stubGlobal("fetch", (_: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted")))));
    const answer = expect(getJson("/x")).rejects.toThrow("aborted");
    await vi.advanceTimersByTimeAsync(15_000);
    await answer;
  });
});
