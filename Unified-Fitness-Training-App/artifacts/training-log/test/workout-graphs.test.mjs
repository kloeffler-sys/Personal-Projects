import assert from "node:assert/strict"
import test from "node:test"
import { cursorAt, distanceAxis, plotSeries, plotPath, unitsFor, heightAt } from "../src/lib/recording-plot.ts"
import { matchFile } from "../src/lib/device-import.ts"

test("the same speed uses each sport's display unit and faster pace plots higher", () => {
  for (const [sport,distanceUnit,speed,expected] of [
    ["cycling", null, 8.9408, "20.0 mph"], ["run", null, 3.3528, "8:00 /mi"],
    ["hiking", null, 1.34112, "20:00 /mi"], ["swimming", "yd", 0.9144, "1:40 /100 yd"],
    ["swimming", "m", 1, "1:40 /100 m"], ["rowing", null, 4, "2:05 /500 m"],
  ]) {
    const u = unitsFor({ sport, distanceUnit })
    assert.equal(u.speed(speed) + " " + u.rate, expected)
  }
  const line = plotSeries({stats:{},readings:{time:[0,10],speed:[3,5],breaks:[]}}, "speed", {sport:"run"})
  assert.ok(heightAt(line,line.data[0]) > heightAt(line,line.data[1]))
})

test("axes select the nearest reading and use the same index across graphs", () => {
  const time = [0, 5, 10, 20, 30]
  const distance = distanceAxis({ time, distance: [0, null, 60, 60, 100] })
  assert.deepEqual(distance,[0,30,60,60,100])
  assert.equal(cursorAt(time,0.6),3)
  assert.equal(cursorAt(distance,0.6),2)
  assert.equal(cursorAt(time,-1),0)
  assert.equal(cursorAt(distance,1.2),4)
})

test("a five-minute stop, slow coast and pause don't flatten the line or bridge the gap", () => {
  const time = Array.from({length:2000}, (_,i)=>i)
  const speed = time.map(t => t >= 800 && t < 1100 ? 0 : t >= 700 && t < 800 ? 0.1 : t < 800 ? 4 : 3)
  const readings = {time,speed,breaks:[1500]}
  const line = plotSeries({stats:{},readings}, "speed", {sport:"run"})
  assert.ok(line.min > -1)
  assert.equal(line.data[950],null)
  assert.equal((plotPath(line,readings,time).match(/M/g) ?? []).length,3)
  const hr = {time:[0,1,2,33,34],heartRate:[130,132,null,161,162],breaks:[]}
  assert.equal(plotPath(plotSeries({stats:{},readings:hr},"heartRate",{sport:"run"}), hr, hr.time).match(/M/g).length,2)
})

test("file matching respects original start markers, date, sport and duration before accepting graphs", () => {
  const workout = {sport:"run",date:"2026-01-01",durationSeconds:2400}
  const file = {...workout, startTime:"2026-01-01T09:00:00Z", recording:{}}
  const check = (change, target = workout) => matchFile([{...file,...change}], target)
  assert.equal(check({durationSeconds:2640}), file.recording)
  assert.equal(check({durationSeconds:480},{...workout,durationSeconds:600}),file.recording)
  assert.throws(()=>check({durationSeconds:2641}),/duration/)
  assert.throws(()=>check({sport:"cycling"}), /different activity/)
  assert.throws(()=>check({date:"2026-01-02"}), /date/)
  assert.throws(()=>check({recording:null}), /no usable/)
  const edited = {...workout, date:"2026-01-03",durationSeconds:1234,notes:"Imported from Garmin · 2026-01-01T09:00:05Z\nChanged course"}
  assert.equal(check({},edited),file.recording)
  assert.throws(()=>check({startTime:"2026-01-01T09:00:11Z"},edited), /5 seconds/)
})
