# SteakBot build timeline

SteakBot lifts a fork-held steak clear of an electric griddle, turns it and lowers it again. By December 8, 2026, the builder had installed the machined plates and assembled the rotation shaft. The carriage and an integrated test with the griddle off were the next milestones.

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
