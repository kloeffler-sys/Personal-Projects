import test from "node:test"
import assert from "node:assert/strict"
import {
  benchmarkLabel, benchmarks, goalInputSchema, goalProgress, matchesDistance, measureSchema,
  metricInfo, mileMeters,
} from "../../../lib/planning/src/index.ts"

const day = "2026-01-10"
const run = {sport:"run",metric:"time",distanceMeters:5000,targetValue:1200}
const session = {sport:"run",date:day,distanceMeters:5000,duration:1190,source:"run",sourceId:1}
const check = (goal,...items) => goalProgress(goal,items,day)

test("full-session 5K limits are inclusive, with no extrapolation from longer runs", () => {
  for (const miles of [3.08,3.1,3.3]) assert.ok(matchesDistance(run,miles*mileMeters))
  for (const miles of [2.91,3.07,3.31,6.2]) assert.ok(!matchesDistance(run,miles*mileMeters))
  for (const distanceMeters of [4950,5325]) assert.equal(check(run,{...session,distanceMeters}).best.value,1190)
  assert.equal(check(run,{...session,distanceMeters:10000,duration:2200}).best,null)
  assert.equal(benchmarkLabel({...run,distanceMeters:24140.16}),"15 mi")
})

test("swim, row and SkiErg distance limits distinguish pools and units",()=>{
  for (const sport of ["swimming","rowing","skiing"]) {
    const m = {...run,sport,distanceMeters:1500,activityDetail:sport==="skiing"?"ski-erg":null}
    assert.ok(matchesDistance(m,1492.5))
    assert.ok(!matchesDistance(m,1492.49))
    assert.ok(matchesDistance(m,1500))
  }
  const swim = {...run,sport:"swimming",distanceMeters:1508.76}
  assert.equal(benchmarkLabel(swim),"1,650 yd")
  assert.ok(!matchesDistance(swim,1500))
  assert.deepEqual(benchmarks.filter(b=>b.sport==="run").map(b=>b.label),["1 Mile","2 Mile","5K","10K","Half Marathon","Marathon"])
  for(const b of benchmarks) assert.equal(benchmarkLabel({ ...b, metric:"time", distanceMeters:b.meters }),b.label)
})

test("records, first achievement and a tie respect the local date",()=>{
  const earlier={...session,date:"2026-01-03",sourceId:2}
  const result={...run,source:"result",sourceId:3,value:1198,date:"2026-01-01"}
  const progress=check(run,session,earlier,result,{...session,duration:1100,date:"2026-01-11"})
  assert.equal(progress.best.sourceId,2)
  assert.equal(progress.reached.sourceId,3)
  assert.equal(check(run,{...session,duration:1210}).reached,null)
  assert.equal(check(run).best,null)
  assert.equal(check(run,{...result,metric:"distance"}).best,null)
})

test("SkiErg is separate and a ruck also counts toward all hikes",()=>{
  for (const [sport,activityDetail] of [["skiing","ski-erg"],["hiking","ruck"]]) {
    const goal={sport,metric:"duration",targetValue:100}
    const specialized={...session,sport,activityDetail,source:"activity"}
    assert.equal(!!check(goal,specialized).best,sport==="hiking")
    assert.ok(check({...goal,activityDetail},specialized).reached)
    assert.equal(check({...goal,activityDetail},{...specialized,activityDetail:null}).best,null)
  }
})

test("actual sets count with at least the goal reps, never a predicted max",()=>{
  const bench={sport:"strength",metric:"weight",exerciseName:"Bench press",reps:1,targetValue:225}
  const set={...session,sport:"strength",source:"lift",exerciseName:"  bench    PRESS ",reps:3,weight:225}
  assert.equal(check(bench,set).reached.value,225)
  assert.equal(check({...bench,reps:5},set).reached,null)
  assert.equal(check(bench,{...set,weight:205,reps:5}).reached,null)
  const body={...bench,targetValue:0,reps:20}
  assert.equal(check(body,set).best.value,3)
  assert.ok(check(body,{...set,weight:0,reps:20}).reached)
  assert.ok(check(body,{...set,reps:21}).reached)
})

test("only supported sport, detail, metric and auxiliary field combinations validate",()=>{
  const endurance="time distance duration"
  const sports={run:endurance,cycling:endurance,swimming:endurance,rowing:endurance,skiing:endurance,
    hiking:endurance+" carried_weight",strength:"weight",stairmaster:"floors steps duration",elliptical:"distance duration",
    mobility:"",conditioning:"",sports:"",sauna:""}
  for(const [sport,allowed] of Object.entries(sports)) for(const metric of Object.keys(metricInfo)) {
    for(const activityDetail of [null,"ruck","ski-erg","other"]) for(let mask=0;mask<8;mask++) {
      const m={sport,metric,activityDetail,distanceMeters:mask&1?400:null,reps:mask&2?1:null,exerciseName:mask&4?"Lift":null}
      const valid = allowed.split(" ").includes(metric) && mask === (metric==="time"?1:metric==="weight"?6:0)
        && (!activityDetail || (activityDetail==="ruck" && sport==="hiking") || (activityDetail==="ski-erg" && sport==="skiing"))
        && (metric!=="carried_weight" || activityDetail==="ruck")
      assert.equal(measureSchema.safeParse(m).success,valid,JSON.stringify(m))
    }
  }
  for(const targetValue of [0,-1,1.234,360000])assert.ok(!goalInputSchema.safeParse({...run,targetValue}).success)
})
