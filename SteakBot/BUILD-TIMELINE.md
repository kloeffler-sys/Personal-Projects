# SteakBot build timeline

SteakBot progressed from a USB motor bench to two whole-cut steak cooks in nine days. The December 11 trials completed this phase of the project. [Final results and project files](README.md)

## December 2 · First motor bench

The ESP32 sent five one-second heartbeats over USB, and the builder saw the onboard LED blink. A separate two-axis simulation counted step pulses. The first physical rotation test paired the ESP32 and an Adafruit TMC2209 with the STEPPERONLINE stepper motor. The builder confirmed that the motor turned. The powered run’s exact date, turn angle and load were not recorded. The [design and bench record](README.md) gives the test configuration.

## December 3 · Frame, stock and tower design

The extrusion base was partly assembled. The builder took an initial **6.75 mm** caliper reading on a 2 ft × 1 ft sheet of Kaiser 6061-T651 aluminum. Readings at several points that evening gave **about 6.60 mm**, which became the working CAD thickness. The marked nominal thickness was 0.250 in (6.35 mm). Check each blank’s thickness before setting cutting depth.

The proposed tower paired two 20 × 20 × 400 mm uprights with six 50 × 40 mm joining plates. Setup sheets covered the six plates and two motor mounts. On the brass lift nut, four threaded openings measured about 2.5 mm across on a 10 mm square in a 3.5 mm flange. M3 × 0.5 was a candidate pending a fit check. The builder also ordered a second Adafruit TMC2209 for the lift axis.

## December 4 · Viper-Slide mounted

The M4 slide nuts arrived, and the builder attached the Viper-Slide to the frame. The review drawings still used provisional positions for the lift screw and motor. The full aluminum sheet was too large to machine whole on the lab’s original Makera Carvera, prompting a review of blank sizes.

## December 6 · Bare lift screw tested

The builder observed the screw turn in both directions on the standalone bench. The apparent drop during testing came from the loose brass nut slipping on the turning screw. The final return ran smoothly. The firmware logged completed moves, but the bench had no mounted carriage to measure. The integrated emergency-stop feedback had also interrupted powered testing and still needed validation.

## December 7 · Plates machined and installed

The builder spent the day CNC machining components and reported the plates installed that evening. The [project outline](Project%20Outline) records the motivation for building SteakBot for the UATX Vibecoding Hardware D-Term class.

![Aluminum plates fastened to the upright beside the griddle](2026-12-07-tower-plates.jpg)

*Installed plates on the tower, with the griddle alongside for scale.*

![Motor and lead screw with their machined plates on the bench](2026-12-07-bench-plates.jpg)

*Bench fit of the plates around the motor and the brass lead-screw nut.*

![Machined aluminum plate profiles in the workpiece on the CNC bed](2026-12-07-cnc-plates.jpg)

*Plate profiles on the Carvera bed before removal from the sheet.*

## December 8 · Coupler machined and rotation shaft assembled

The builder CNC machined the coupler, assembled the rotation shaft and photographed the assembly. Shaft alignment under load and powered operation of the assembled mechanism remain unverified.

**Next steps.** The builder plans to machine the carriage, assemble it with the lift and rotation hardware, then finish electrical integration. Before the first cold test, check the carriage by hand through its intended travel, verify fork and cable clearance, and confirm that stopping motion leaves the lift supported. Keep the griddle off. No integrated cold test or heated run had been reported as of this entry.


![Rotation motor coupled to its supported horizontal shaft on the bench](2026-12-08-rotation-shaft.jpg)

*The December 8 shaft assembly before it was mounted on the carriage.*

## December 9 · Integrated cold demo

The builder completed the mechanical assembly. With the griddle off and the forks empty, the class demo ran a 60-second countdown, turned the forks, turned them back and returned to the marked lower position in 2 min 39 s. The builder saw both turns and confirmed that the probe cable stayed clear. Separate powered tests showed that a manual abort and a 90°F probe cutoff each lifted the carriage to its raised mark.

![Motor, carriage, shaft supports and fork installed on the vertical lift](2026-12-09-assembled-prototype.jpg)

*The assembled lift and rotation axes on presentation day.*

## December 10 · First hot cook

The builder confirmed an M6 fastener fit the fork. In cold testing, an intermittent open-probe fault stopped a lift. After the bench was rearranged, the builder confirmed clearance at the griddle rim through both turns and the raised finish.

SteakBot then cooked a pork chop. After nine full turns, the installed probe read **160.11°F** during the tenth turn. The controller stopped rotation and raised the fork to its 85 mm finish by step count. The run took **22 min 11 s**. The builder reported a cooked-through chop with a seared exterior and identified the cooking height and final placement as areas to refine.

## December 11 · Two steak cooks and project completion

The builder refined the landing so that the last 20 mm of descent was straight. On the final firmware, each cooking turn went 7.2° past a full revolution to help release the meat, then returned to 360° before the straight descent. A pork-chop trial on that revision reached **160.04°F** after seven completed flips. On the subsequent **145°F steak trial**, the builder saw the meat release onto its other face without help in both directions.

| Whole-cut steak trial | Installed probe at cutoff | Completed flips | Placement to raised finish |
| --- | ---: | ---: | ---: |
| 145°F target | 145.06°F during turn ten | 9 | 23 min 50 s |
| 135°F target | 135.05°F during the wait after flip six | 6 | 16 min 22 s |

The builder confirmed that both steaks lifted clear with the probe lead free and the griddle off. The controller reported the 85 mm finish in both runs. The 135°F run returned to the original fork angle by count. The 145°F run ended partway through a turn.

![A browned cut of meat at the griddle with the probe and fork assembly](2026-12-11-cooking-trial.jpg)

*Cooking-trial photo shared for the final build report.*

![Steak held above the cooking surface on the fork](2026-12-11-steak-trial.jpg)

*Steak-trial photo supplied with the submission. The builder shared both cooking photos without a run identifier.*

**Complete for now.** The two steak cooks met the class build goal. The operator still handles the griddle heat, probe placement and cooking-height setup. The project can reopen to refine those steps. [Final report](SteakBot-final-report.pdf) · [Firmware, design files, parts, photographs and trial logs](SteakBot-final-project.zip)
