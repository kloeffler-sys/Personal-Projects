import test from "node:test"
import assert from "node:assert/strict"
import {
  activityDetailSchema, allowedMetrics, benchmarks, bestPerformance, bestTrack, formatTrack, goalInputSchema,
  goalProgress, matchesDistance, measureSchema, parseTrack, resultInputSchema, sessionSchema, sportMatches,
  trackAxis, trackChartValue, trackEvents, trackKeys, trackMeasure, trackResultSchema, trackSpeed, trackSummary,
  trackText, workoutTypes,
} from "../../../lib/planning/src/index.ts"
import { improvedEvents } from "../src/lib/pr-display.ts"
import { goalTitle } from "../src/lib/goal-format.ts"

const today = "2026-11-18"
const record = (key,value,date=today,sourceId=1) => ({...trackMeasure(key),value,date,source:"activity",sourceId})
const input = (key,major,minor="") => parseTrack(key,{major,minor})
const rows = [
  ["fly-10m","1.16","",1.16,"1.16 s"],["40yd","4.705","",4.705,"4.705 s"],["100m","11.80","",11.8,"11.80 s"],
  ["400m","0","52.30",52.3,"52.30 s"],["400m","0","59.999",59.999,"59.999 s"],["400m","1","0",60,"1:00.00"],
  ["800m","1","58.42",118.42,"1:58.42"],["1500m","4","12.36",252.36,"4:12.36"],
  ["vertical-jump","28.50","",72.39,"28.5 in"],["approach-jump","28.25","",71.755,"28.25 in"],
  ["broad-jump","8","4",254,"8 ft 4 in"],["long-jump","17","6.5",534.67,"17 ft 6.5 in"],
  ["triple-jump","31","2.03",950.036,"31 ft 2.03 in"],["high-jump","5","11.99",182.855,"5 ft 11.99 in"],
  ["rsi","2.14","",2.14,"2.14"],["peak-power","4850","",4850,"4,850 W"],
]
test("Track & Jumps codecs round-trip the display units after storing milliseconds or centimeters",()=>{
  for (const [key,major,minor,value,display] of rows) {
    assert.deepEqual(input(key,major,minor),{value},key)
    assert.equal(formatTrack(key,value),display)
    assert.deepEqual(parseTrack(key,trackText(key,value)),{value})
    assert.ok(trackResultSchema.safeParse({event:key,value}).success)
  }
  assert.equal(trackChartValue("vertical-jump",71.755),28.25)
  assert.equal(trackAxis("broad-jump"),"in")
  assert.equal(trackAxis("100m"),"s")
  assert.equal(trackSpeed("40yd",4.705),(36.576/4.705/0.44704).toFixed(1)+" mph")
  assert.equal(trackSpeed("400m",50),"")
})

test("blanks differ from partial, invalid, over-precision and out-of-range attempts",()=>{
  for(const key of trackKeys) assert.deepEqual(input(key,""),{})
  for(const [key,major,minor] of [
    ["400m","","5"],["800m","1",""],["800m","1","60"],["1500m","60","0.001"],["400m","1.1","30"],
    ["40yd","4.7051"],["100m","-1"],["100m","1e3"],["100m","0"],["100m","12:34"],
    ["rsi","20.01"],["rsi","2.001"],["broad-jump","8","12"],["long-jump","0",""],["high-jump","70","0"],
    ["vertical-jump","1.001"],["peak-power","4850.5"],["peak-power","20001"],
  ])assert.ok(input(key,major,minor).error,key + " " + major)
  for(const [event,value] of [["100m",3600],["vertical-jump",2000],["rsi",20],["peak-power",20000]]) {
    assert.ok(trackResultSchema.safeParse({event,value}).success)
    for(const v of [0,-1,value+1])assert.ok(!trackResultSchema.safeParse({event,value:v}).success)
  }
})

test("event keys are measures only, determine meters and metrics, and never match as run distances",()=>{
  assert.equal(trackKeys.length,19)
  assert.equal(benchmarks.filter(b=>b.sport==="track").length,19)
  for(const e of trackEvents){
    const measure=trackMeasure(e.key)
    assert.equal(activityDetailSchema.safeParse(e.key).success,false)
    assert.equal(measureSchema.parse({...measure,distanceMeters:999}).distanceMeters,measure.distanceMeters)
    assert.equal(measureSchema.safeParse({...measure,activityDetail:null}).success,false)
    assert.equal(measureSchema.safeParse({...measure,metric:e.metric==="jump"?"time":"jump"}).success,false)
    assert.equal(measureSchema.safeParse({...measure,sport:"run"}).success,false)
    assert.equal(matchesDistance(measure,e.meters),false)
    assert.equal(resultInputSchema.safeParse({...measure,timing:"hand",value:1,date:today}).success,e.metric==="time")
  }
  assert.equal(goalInputSchema.parse({...trackMeasure("40yd"),distanceMeters:36.576,targetValue:4.705}).distanceMeters,36.58)
  assert.equal(resultInputSchema.safeParse({sport:"run",metric:"time",distanceMeters:5000,value:1200.001,date:today}).success,false)
  assert.equal(goalTitle({...trackMeasure("40yd"),targetValue:4.6}),"40 yd under 4.6 s")
  assert.equal(goalTitle({...trackMeasure("vertical-jump"),targetValue:76.2}),"Vertical jump 30 in")
})

test("timing, tie dates, hand-added and session results use one event key with the right direction",()=>{
  const gates={...record("40yd",4.71,"2026-11-10"),timing:"gates"}
  const hand={...record("40yd",4.60,"2026-11-11",2),timing:"hand",source:"result"}
  const goal={...trackMeasure("40yd"),targetValue:4.65}
  const {best,reached}=goalProgress(goal,[record("40yd",4.6),gates,hand],today)
  assert.deepEqual(best,reached)
  assert.deepEqual(best,{source:"result",sourceId:2,value:4.60,date:hand.date,timing:"hand"})
  assert.equal(bestPerformance(trackMeasure("10m"),[record("fly-10m",1.07)],today),null)
  assert.equal(bestPerformance(trackMeasure("1500m"),[{source:"run",date:today,sport:"run",duration:200,distanceMeters:1496.68}],today),null)
  for(const key of trackKeys) {
    const m = trackMeasure(key)
    assert.equal(bestPerformance(m,[record(key,2),record(key,1)],today).value,m.metric==="time"?1:2)
  }
})

test("summary keeps event order, flags only improvements over prior efforts, and never implies time",()=>{
  const attempts = [{event:"40yd",value:4.85},{event:"vertical-jump",value:72.39},{event:"40yd",value:4.71},
    {event:"rsi",value:2},{event:"peak-power",value:4850}]
  assert.deepEqual(bestTrack(attempts).map(r=>r.value),[4.71,72.39,2,4850])
  assert.equal(trackSummary(attempts,2),"40 yd 4.71 s · Vertical jump 28.5 in · +2 more")
  assert.deepEqual(improvedEvents(attempts,[],today),[])
  assert.deepEqual(improvedEvents(attempts,[record("40yd",4.79),record("vertical-jump",72),record("rsi",2)],today),
    ["40 yd 4.71 s","Vertical jump 28.5 in"])
})

test("track plans use minutes or sessions and only a track activity completes them",()=>{
  assert.equal(workoutTypes[workoutTypes.indexOf("run")+1],"track")
  assert.deepEqual(allowedMetrics("track"),["sessions","minutes"])
  const session={id:"38690503-d949-4102-af5e-3b888f93cde0",sport:"track",title:"Testing",date:today}
  assert.deepEqual(sessionSchema.parse(session),session)
  assert.equal(sessionSchema.safeParse({...session,distanceMiles:0.93}).success,false)
  assert.equal(sportMatches("track","run"),false)
  assert.equal(sportMatches("track","activity","running"),false)
  assert.equal(sportMatches("track","activity","track"),true)
})
