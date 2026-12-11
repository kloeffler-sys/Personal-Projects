# SteakBot

**Project status · Complete for now, December 11, 2026.** SteakBot cooked two whole-cut steaks on an electric griddle. The fork rolled the meat onto its other face, and the lift raised it when the probe reached the selected temperature. This concludes the UATX December Term build. The project can reopen for a future round of experiments.

![The fork holding a browned steak above the griddle beside the lift carriage](2026-12-11-steak-trial.jpg)

### Final steak trials

| Installed probe at cutoff | Completed flips | Placement to raised finish | What happened at cutoff |
| --- | ---: | ---: | --- |
| 145.06°F | 9 | 23 min 50 s | The probe reached target during the tenth turn. The fork rose with the shaft partway through its rotation. |
| 135.05°F | 6 | 16 min 22 s | The probe reached target during the wait after the sixth flip. The fork returned to its loading angle by step count. |

The builder saw the steak release and land flat in both directions during the 145°F trial. After each run, the builder confirmed the steak lifted clear, the probe lead was free and the griddle was off. The temperatures are readings from the installed K-type probe. Fork angles and the 85 mm finish height come from commanded motor steps.

### Project files

- [Final build report (one-page PDF)](SteakBot-final-report.pdf)
- [Build timeline and captioned photos](BUILD-TIMELINE.md)
- [Download the complete project (ZIP)](SteakBot-final-project.zip) and open its README. The archive contains the cooking firmware and operator dashboard, mechanical drawings and CNC files, parts and wiring, nine build and cooking photos, and the trial logs.

### If the project reopens

The operator currently sets the cooking height for each cut, inserts the probe by hand and controls the griddle heat. A future build could make the probe mount adjustable and repeatable, test the landing height with different steak thicknesses, and add position feedback so the fork can recover its reference after a mid-turn cutoff.

## Original design and bench record

**2026-12-03 · Prototype design review**

For later measurements, installation photos and assembly progress, see the [build timeline](BUILD-TIMELINE.md).

SteakBot is a two-axis fixture for a removable electric griddle. The lift raises a fork-held steak clear of the cooking surface, the rotation axis turns it half a revolution, and the lift lowers it for contact. A probe travels with the food. The builder has reported the first successful rotation-motor test and measured the aluminum plate at **6.75 mm**. The next mechanical milestone is a cold tower dry fit. Powered lift, loaded flipping and cooking remain open milestones.

## How the project reached this point

| Milestone | Evidence | What it establishes |
| --- | --- | --- |
| Dec 2 · Controller bring-up | The USB log records a verified upload to the DOIT ESP32 DevKit V1, a startup message and five one-second heartbeats at 115200 baud. The builder saw the onboard LED blink. | The controller runs the sketch and communicates with the host. |
| Dec 2 · Two-axis simulation | With motor outputs unused and 1/16 microstepping assumed, the ESP32 reported ±1,600 pulses for ±180° rotation and ±4,000 for ±10 mm lift. Stop, disable and reset were exercised. | The software calculated and timed both moves. The pulse counts describe simulation. |
| Dec 2 · Rotation bench | The builder described the assembled ESP32, Adafruit TMC2209 and STEPPERONLINE motor. During the USB-only upload check, the board reported idle, EN high, STEP low and zero pulses. Only `STATUS` was sent in that session. | The uploaded single-axis firmware started disabled. The bench guide recorded this before the physical test. |
| First powered motor test | The subsequent mechanical brief records a successful test of the **STEPPERONLINE 17HS19-2004S1** with the ESP32 and TMC2209. | Builder-reported confirmation of rotation-motor operation. The available record gives no measured angle, applied load, current setting or powered-test trace. Lift travel and loaded torque remain unverified. |
| Dec 3 · Tower and stock | The builder reported a partly assembled extrusion frame and one digital-caliper reading of 6.75 mm. The local CAD uses that thickness for its custom aluminum plates. A later tower sketch proposed a wider carriage and an adjustable lift mount. | Thickness is a measured input. The CAD and the later sketch are review alternatives pending a fit check. |

## Mechanical architecture

| Assembly | Proposed arrangement | Dimension or decision still open |
| --- | --- | --- |
| Base | An open extrusion frame surrounds the Chefman griddle. The griddle stands on its own feet, lifts out for cleaning and keeps its factory controls. Reinforced angles brace a crossmember carrying the tower. | **600 × 400 mm** is a layout estimate. Measure the frame, griddle, tray and control clearances. Add a tower adapter only if the stock brackets cannot join the hole patterns. |
| Tower and guide | One outer Viper-Slide member bolts to the stationary 384 mm channel. Its inner member carries the deck. The remaining stages and belt stay out of this lift design. | The kit manual lists the low-side **1121-0015-0384** and shows six M4 × 10 mm button-head screws with locknuts for this joint. The local CAD uses **1120-0015-0384** as a placeholder. Identify the physical channel before locating holes. [Kit manual, pp. 2–3](https://www.gobilda.com/content/user_manuals/3210-0003-0004_assembly_instructions.min.pdf) |
| Lift drive | The stationary NEMA 17 turns its integrated TR8×8 screw alongside the slide. The brass flange nut moves with the carriage. The slide guides the load and the screw supplies thrust. | The 336 mm slide has **244 mm catalog travel**. The assembly target is **150 mm usable**. The suggested **50–65 mm** screw-to-slide centerline offset and **70–100 mm** lift per flip both need measurement. [Slide specifications](https://www.gobilda.com/steel-viper-slide-14-ball-carriage-336mm-length-244mm-travel/) |
| Rotation and probe | A horizontal motor on the carriage drives a short 8 mm REX shaft through a coupler. Two bearings carry the shaft load. Collars retain it axially. A removable metal adapter carries the forks and an independently adjustable probe clamp. Alternating between 0° and 180° lets the probe lead unwind on the return flip. | Fit the 5 mm D shaft to the actual coupler and REX profile. Measure the fork socket, clamp engagement, shaft overhang and cable sweep. The initial food-load target is **500 g**, in addition to the moving hardware. |

### Aluminum parts under review

Use `aluminum_thickness_mm = 6.75` for the structural plates. Each footprint below is provisional. The two layouts capture decisions that are still reversible.

| Part | Local CAD review | Latest tower discussion |
| --- | --- | --- |
| A · stationary lift-motor plate | 75 × 60 mm | Try 80 × 60 mm to make room for adjustment. Candidate geometry is a 31 mm square bolt pattern, Ø3.4 mm M3 clearances, Ø24 mm pilot opening and 5.5 × 12 mm M5 slots. Survey the **lift motor** and bracket before cutting. |
| B and D · nut adapter and carriage | A separate 70 × 40 mm adapter overlaps a 160 × 80 mm deck | Try bolting the nut directly to a stock section or to one combined plate, initially about 180 × 100 mm. The actual flange and rail holes determine whether B is needed. |
| C · rotation-motor plate | 65 × 65 mm | Check motor, bearing and coupler centers from one deck datum. A nominal 24 mm shaft projects 17.25 mm beyond one plate before stand-off. Check the D-flat and clamping depth on the actual shaft. |
| E and F · tower adapter and bearing supports | Conditional | Try the existing angles and bearing seats first. Machine adapters only where the dry fit identifies a missing interface. |

## Electronics and inventory

| Status in the project record | Items | Use or remaining check |
| --- | --- | --- |
| Assembled first bench | DOIT ESP32 DevKit V1 over USB, Adafruit TMC2209 breakout, 17HS19-2004S1 rotation motor | GPIO25 STEP, GPIO26 DIR, GPIO27 active-low EN, 3V3 to VDD and common ground. Motor specification is 200 full steps/rev, 2 A/phase and 0.59 N·m holding torque. Running torque under load is open. |
| Reported on hand | Adjustable 12 V / 3 A motor supply, WAGO 221-415 connectors, 18 AWG wire, 25 V electrolytics, 5 A blade fuse and holder, breadboard, jumpers and 10 kΩ resistors | Record actual supply voltage, capacitor value, fuse selection, driver current limit and cooling for the installed circuit. Keep motor current off the signal breadboard. |
| Reported on hand | Black extrusion, Iverntech 78 × 78 mm angles, M5 T-nuts and screws, goBILDA hardware, aluminum plate, black Delrin 150 × 200 × 10 mm and white Delrin 100 × 150 × 5 mm | Aluminum carries structural loads. Reserve Delrin for cool-side templates, electronics, switch brackets and spacers. |
| Reported on hand | goBILDA kit 3210-0003-0004, slide 2500-0014-0336, lift motor 42HBRL0448C-400Tr8×8 and brass nut | Specified 400 mm screw, 8 mm diameter, 8 mm advance/rev and 1.7 A/phase motor rating. Record the motor face, flange and achievable installed stroke. |
| Kit acquired, contents to count | goBILDA 3201-0008-0001 REX shaft pack | Identify shaft length, two compatible bearings, collars, hub and spacers at the bench. [Manufacturer’s kit contents](https://www.gobilda.com/8mm-rex-shaft-starter-pack/) |
| Listed in cooking design | Chefman griddle B0HM41N2CV and Onlyfire forks B07LCFHYV8 | Brief lists 88.9 mm fork length, 68.6 mm gap and a 5/16-inch square socket. Measure actual geometry and the locking screw before designing the REX adapter. |
| Ordered or expected | Auber WRNK-171S K-type probe with spade connectors, specified 150 mm long with approximately 3 mm tip. Two BIGTREETECH TMC2209 carriers were expected Dec 3. | Confirm receipt, probe fit and carrier revisions. The first rotation bench used the Adafruit breakout. |
| Integration open | Thermocouple amplifier, limit/home switches, compatible 5 mm-to-REX coupler, fork adapter, probe clamp, shield, guards, contact-force protection and independent fall arrest | Fit and validate on the cold assembly. Record the amplifier model and probe reading before using temperature feedback. |

The single-axis bench firmware defaults to 1/8 microstepping, 1,600 pulses/revolution and 3 RPM. Its `TEST` requests +45°, holds one second, then returns 45° and disables the driver. Each leg commands 200 pulses. A half-turn commands 800. These are firmware expectations. The powered-test record does not identify which command was used. The proposed second-axis STEP/DIR/EN pins are GPIO32/33/14. The pin plan reserves GPIO18/19/23/21 for thermocouple SPI, GPIO34/35 for upper/lower limits with external pull-ups, and GPIO13 for rotation home.

## Measurements and release gates

| Before | Evidence needed to proceed | Status on Dec 3 |
| --- | --- | --- |
| Locating tower and carriage holes | Record extrusion profile, both frame diagonals and bracket pattern. Identify channel and moving-rail holes. Measure lift-motor pilot, mounting pitch and usable thread depth, nut body/flange and bolt circle or hole coordinates. Compare screw-to-slide spacing at low, middle and high positions. Check fastener heads and inner-rail extension throughout travel. | Open. First fit check is the tower, one slide and the supported motor on the cold frame. |
| Releasing plates for the Carvera | Measure usable stock length, width, flatness and thickness near each corner and blank. Establish alloy or lab-confirmed machinability, final hole/slot positions and screw engagement. Confirm clamp and tool clearance, usable travel, stock zero and lab-approved cutter and cutting parameters. | One thickness reading. Layout, toolpaths and machining release are on hold. |
| Repeating powered motion or adding a driver | Record coil pairs, supply voltage/polarity, current limit, cooling, local capacitance and circuit protection. Verify the breakout stays disabled while the ESP32 is held in reset. The reported 10 kΩ EN pull-up and Adafruit’s 20 kΩ pull-down imply about 2.20 V at 3.3 V, below the 2.31 V guaranteed HIGH. Measure at the actual breakout. Check each replacement carrier against its own schematic. [Adafruit schematic](https://github.com/adafruit/Adafruit-TMC2209-Breakout-PCB/blob/main/Adafruit%20TMC2209%20Stepper%20Motor%20Driver.sch) · [TMC2209 input thresholds](https://www.analog.com/media/en/technical-documentation/data-sheets/TMC2209_Datasheet_rev1.09.pdf#page=79) | Startup idle verified after reset. Held-reset voltage, current setting and sustained thermal behavior are unrecorded. |
| Powering the vertical carriage | Weigh the complete moving assembly, locate its center of mass and check tower stiffness, bearing reactions and overturning. Fit travel stops, upper/lower limits, pinch guards and an independent mechanical fall arrest. Prove power-loss behavior with the carriage restrained and a cold dummy load. Provide a reachable motor-power cutoff. | Open. Disabling a stepper releases its holding torque. |
| Flipping over the griddle | Hand-sweep the full 180° in both directions with the griddle cold, a representative 500 g dummy, forks, clamp screw, probe and cable fitted. Record the minimum lift giving clearance over the entire surface and rim. Verify axial retention, contact-force limiting on descent and the stop response to a failed limit or blocked move. | Open. Record actual clearance and force before a powered loaded flip. |
| Applying heat or handling food | Confirm removable, cleanable food-contact metalwork, a shield between food and lubricated bearings, cable strain relief and heat/grease separation. Verify griddle ventilation, tray access, temperature sensing and access to the factory shutoff. V1 leaves griddle power and temperature control independent of the robot. | Open. Cooking trials follow cold validation. |

**Evidence trail.** The builder’s *Steak Cooking Robot Design* discussion and mechanical brief supply the measured thickness, physical-test report and later tower proposal. The Arduino project’s `docs/development-log.md` records USB and simulation observations. Its `docs/rotation-bench.md` documents the assembled bench, and `mechanical/parameters.py`, `mechanical/bom.md` and `mechanical/measurements.md` identify the CAD assumptions, inventory and open surveys. Catalog dimensions above describe purchased components. Installed dimensions require a bench measurement.
